import { CaptureCube } from './cube';
import { CaptureShowFlags } from './showFlags';
import { CaptureSchedule } from './schedule';
import type { SceneCapturePostProcess } from '@gameable/sdk';
import { CaptureComposite } from './composite';
import type { Engine } from '@gameable/core';
import {
  ClippingGroup,
  Color,
  FloatType,
  LinearSRGBColorSpace,
  NoToneMapping,
  Plane,
  RenderTarget,
  SRGBColorSpace,
  Vector3,
  Vector4,
  type Object3D,
} from 'three/webgpu';
import { CaptureVisibility } from '../view/captureVisibility';
import { CaptureMaterials } from './materials';
import { CaptureLod } from './lod';

const NO_POST: SceneCapturePostProcess = Object.freeze({});

/** One independent target and its reusable render transactions. */
export class CaptureRender extends CaptureSchedule {
  readonly composite = new CaptureComposite();
  readonly feedback: Object3D[] = [];
  readonly materials = new CaptureMaterials();
  private readonly lod = new CaptureLod();
  private readonly visibility = new CaptureVisibility();
  private readonly hidden: Object3D[] = [];
  private readonly shown: Object3D[] = [];
  private readonly viewport = new Vector4();
  private readonly scissor = new Vector4();
  private readonly color = new Color();
  private readonly clear = new Color();
  private readonly clip = new Plane();
  private readonly point = new Vector3();
  private readonly normal = new Vector3();
  private readonly clipping = new ClippingGroup();
  private readonly clippingChildren = [this.clipping];
  private readonly emptyChildren: Object3D[] = [];
  target: RenderTarget | undefined;
  private cube: CaptureCube | undefined;
  private readonly flags = new CaptureShowFlags();
  constructor(entity: number) {
    super(entity);
    this.clipping.clippingPlanes.push(this.clip);
  }

  /** Create a texture only when read; cube size or kind edits replace its identity. */
  ensureTarget(): RenderTarget {
    const cube = this.parameters.config.kind === 'cube';
    // CubeRenderTarget's inherited setSize does not resize its six face images.
    // Recreate on structural size edits so the WebGPU texture has matching dimensions.
    if (
      this.target &&
      (cube !== (this.cube !== undefined) ||
        (cube && this.target.width !== this.parameters.config.width))
    ) {
      this.target.dispose();
      this.target = undefined;
      this.cube = undefined;
    }
    if (!this.target) {
      if (cube) {
        this.cube = new CaptureCube(this.parameters.config.width);
        this.target = this.cube.target;
      } else this.target = new RenderTarget(this.width, this.height, { type: FloatType });
    }
    return this.target;
  }
  /** Render synchronously; all shared state is restored even if the renderer throws. */
  render(
    engine: Engine,
    resolve: (entity: number) => Object3D | undefined,
    mainPost: SceneCapturePostProcess = NO_POST,
  ): void {
    this.ensureTarget();
    const cube = this.cube;
    if (!cube) {
      this.renderFace(engine, resolve, mainPost, 0);
      return;
    }
    const camera = this.lens.camera;
    const requested = this.parameters.requested;
    const rendered = this.rendered;
    const version = this.version;
    cube.prepare(engine, this.lens, this.parameters);
    try {
      for (let face = 0; face < 6; face++) {
        this.lens.camera = cube.faces[face];
        this.renderFace(engine, resolve, mainPost, face);
      }
      cube.target.texture.needsPMREMUpdate = true;
    } catch (error) {
      this.parameters.requested = requested;
      this.rendered = rendered;
      this.version = version;
      throw error;
    } finally {
      this.lens.camera = camera;
    }
  }
  private renderFace(
    engine: Engine,
    resolve: (entity: number) => Object3D | undefined,
    mainPost: SceneCapturePostProcess,
    face: number,
  ): void {
    const c = this.parameters.config;
    const output = this.ensureTarget();
    output.setSize(this.width, c.kind === 'cube' ? this.width : this.height);
    const target = this.composite.source(output, c, mainPost, c.kind === 'cube');
    target.viewport.set(0, 0, this.width, this.height);
    target.scissor.set(0, 0, this.width, this.height);
    const unlit = c.unlit || c.showFlags.lighting === false;
    const diagnostic =
      c.source === 'depth' || c.source === 'normal' || c.source === 'baseColor' || unlit;
    output.texture.colorSpace =
      c.source === 'finalColor' && !diagnostic ? SRGBColorSpace : LinearSRGBColorSpace;
    this.hidden.length = 0;
    for (let i = 0; i < this.feedback.length; i++) this.hidden.push(this.feedback[i]);
    this.shown.length = 0;
    this.resolveList(c.hiddenActors, this.hidden, resolve);
    this.resolveList(c.hiddenComponents, this.hidden, resolve);
    this.resolveList(c.showOnlyActors, this.shown, resolve);
    this.resolveList(c.showOnlyComponents, this.shown, resolve);
    const showOnly =
      c.primitiveRenderMode === 'showOnlyList' || c.primitiveRenderMode === 'showOnly';
    const renderer = engine.renderer;
    const previous = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMip = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    renderer.getViewport(this.viewport);
    renderer.getScissor(this.scissor);
    renderer.getClearColor(this.color);
    const scissorTest = renderer.getScissorTest();
    const alpha = renderer.getClearAlpha();
    const autoClear = renderer.autoClear;
    const toneMapping = renderer.toneMapping;
    const children = engine.scene.children;
    const opaque = renderer.opaque;
    const transparent = renderer.transparent;
    const mrt = renderer.getMRT();
    const background = engine.scene.background;
    const mask = this.lens.camera.layers.mask;
    try {
      if (c.kind === 'cube') renderer.xr.enabled = false;
      this.flags.apply(engine.scene, renderer, c.showFlags);
      this.lod.apply(engine.scene, this.lens.camera, c.lodDistanceFactor);
      this.visibility.apply(engine.scene, showOnly ? this.shown : undefined, this.hidden);
      this.materials.apply(engine.scene, c.source, unlit);
      if (c.lightingLayers !== 0xffffffff) this.lens.camera.layers.mask = c.lightingLayers;
      renderer.setMRT(null);
      this.clear.setRGB(c.backgroundColor.r, c.backgroundColor.g, c.backgroundColor.b);
      if (c.showFlags.sky !== true) engine.scene.background = null;
      renderer.setClearColor(this.clear, c.backgroundColor.a);
      renderer.setRenderTarget(target);
      renderer.setViewport(0, 0, this.width, this.height);
      renderer.setScissorTest(false);
      renderer.autoClear = true;
      if (c.tiling.enabled && c.projection === 'orthographic' && !c.useCustomProjection) {
        const columns = Math.min(c.tiling.columns, this.width);
        const rows = Math.min(c.tiling.rows, this.height);
        const tile = this.tile % (columns * rows);
        if (tile === 0) renderer.clear(true, true, false);
        const column = tile % columns;
        const row = Math.floor(tile / columns);
        const x = Math.floor((column * this.width) / columns);
        const y = Math.floor((row * this.height) / rows);
        const width = Math.floor(((column + 1) * this.width) / columns) - x;
        const height = Math.floor(((row + 1) * this.height) / rows) - y;
        this.lens.orthographic.setViewOffset(this.width, this.height, x, y, width, height);
        target.viewport.set(x, this.height - y - height, width, height);
        target.scissor.copy(target.viewport);
        renderer.autoClear = false;
        renderer.setViewport(x, this.height - y - height, width, height);
        renderer.setScissor(x, this.height - y - height, width, height);
        renderer.setScissorTest(true);
      }
      renderer.opaque = true;
      renderer.transparent = true;
      if (c.source !== 'finalColor' || unlit || this.composite.active)
        renderer.toneMapping = NoToneMapping;
      if (c.clipPlane.enabled) {
        this.normal
          .set(c.clipPlane.normal.x, c.clipPlane.normal.y, c.clipPlane.normal.z)
          .normalize();
        this.point.set(c.clipPlane.point.x, c.clipPlane.point.y, c.clipPlane.point.z);
        this.clip.setFromNormalAndCoplanarPoint(this.normal, this.point);
        // Borrow child references for traversal; original parent links and world
        // transforms remain intact, and no add/remove events are emitted.
        this.clipping.children = children;
        this.clipping.parent = engine.scene;
        engine.scene.children = this.clippingChildren;
      }
      // Splat composition supports the engine's perspective pipeline. Mesh diagnostic
      // passes use the scene directly, sharing the page capture's diagnostic policy.
      if (!diagnostic && c.projection === 'perspective' && engine.splatLayer != null)
        engine.splatLayer.render(
          engine.scene,
          c.kind === 'cube' ? this.lens.camera : this.lens.perspective,
          target,
        );
      else renderer.render(engine.scene, this.lens.camera);
      renderer.toneMapping = c.showFlags.tonemapper === false ? NoToneMapping : toneMapping;
      this.composite.present(renderer, output, c, face);
      if (c.tiling.enabled) this.tile++;
      this.rendered = true;
      this.version = this.parameters.version;
      this.parameters.requested = false;
    } finally {
      if (c.tiling.enabled && c.projection === 'orthographic')
        this.lens.orthographic.clearViewOffset();
      this.materials.restore();
      this.visibility.restore();
      this.lod.restore();
      this.flags.restore(engine.scene, renderer);
      engine.scene.background = background;
      this.lens.camera.layers.mask = mask;
      renderer.setRenderTarget(previous, previousFace, previousMip);
      renderer.xr.enabled = xr;
      renderer.setViewport(this.viewport);
      renderer.setScissor(this.scissor);
      renderer.setScissorTest(scissorTest);
      renderer.setClearColor(this.color, alpha);
      renderer.autoClear = autoClear;
      renderer.toneMapping = toneMapping;
      engine.scene.children = children;
      this.clipping.children = this.emptyChildren;
      this.clipping.parent = null;
      renderer.opaque = opaque;
      renderer.transparent = transparent;
      renderer.setMRT(mrt);
    }
  }
  private resolveList(
    ids: number[],
    out: Object3D[],
    resolve: (entity: number) => Object3D | undefined,
  ): void {
    for (let i = 0; i < ids.length; i++) {
      const object = resolve(ids[i]);
      if (object) out.push(object);
    }
  }
  /** Release target and source materials when the capture/owner is destroyed. */
  dispose(): void {
    this.target?.dispose();
    this.target = undefined;
    this.materials.dispose();
    this.composite.dispose();
  }
}
