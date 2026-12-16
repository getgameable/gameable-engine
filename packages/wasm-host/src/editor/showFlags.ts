import {
  AxesHelper,
  CameraHelper,
  type Camera,
  EdgesGeometry,
  LineSegments,
  LineBasicMaterial,
  NoToneMapping,
  Box3,
  Box3Helper,
  GridHelper,
  Group,
  Vector3,
  type Material,
  type Mesh,
  type Object3D,
} from 'three/webgpu';
import { EditorFrames } from './frames';
import type { EditorHost } from './editor';
import type { EditorVisibility } from './hide';
import type { EditorViewModes } from './viewModes';
import type { EditorColliders } from './colliders';
import { boundsOf } from '../view/bounds';
import type { Scene } from 'three/webgpu';
import type { Bounds } from '../view/types';

import { DEFAULTS, modeFlag, type EditorShowFlag } from './showFlagDefaults';
export type { EditorShowFlag } from './showFlagDefaults';

/** Reversible scene filtering and editor helpers. */
export class EditorShowFlags {
  private readonly values = { ...DEFAULTS };
  private readonly frames: EditorFrames;
  private readonly helpers = new Group();
  private readonly grid = new GridHelper(100, 100, 0x5f6069, 0x2e2f36);
  private readonly fog: Scene['fog'];
  private readonly toneMapping: EditorHost['engine']['renderer']['toneMapping'];
  private readonly environment: Scene['environment'];
  private readonly background: Scene['background'];
  private readonly lights = new Map<Object3D, { cast: boolean; receive: boolean }>();
  private readonly hud = new Map<HTMLElement, string>();
  constructor(
    private readonly host: EditorHost,
    private readonly visibility: EditorVisibility,
    private readonly modes: EditorViewModes,
    private readonly colliders: EditorColliders,
    private readonly selection: () => Bounds | null,
    private readonly gizmo: Object3D,
  ) {
    this.frames = new EditorFrames(host.engine.renderer.domElement);
    this.toneMapping = host.engine.renderer.toneMapping;
    this.fog = host.engine.scene.fog;
    this.environment = host.engine.scene.environment;
    this.background = host.engine.scene.background;
    this.helpers.userData.editorHelper = true;
    this.grid.userData.editorHelper = true;
    host.engine.scene.add(this.helpers, this.grid);
    this.refresh();
  }
  /** Query support before presenting a menu.
   *
   * @example
   * ```ts
   * editor.showFlags.supports('grid');
   * ```
   */
  supports(flag: string): flag is EditorShowFlag {
    return Object.hasOwn(DEFAULTS, flag);
  }
  /** Snapshot supported menu flags without exposing mutable editor state. */
  list(): { id: EditorShowFlag; enabled: boolean }[] {
    return (Object.keys(DEFAULTS) as EditorShowFlag[]).map((id) => ({ id, enabled: this.get(id) }));
  }
  /** Read a draw flag.
   *
   * @example
   * ```ts
   * editor.showFlags.get('grid');
   * ```
   */
  get(flag: EditorShowFlag): boolean {
    if (!this.supports(flag)) throw new Error('editor: unsupported show flag');
    if (flag === 'pivot') return this.values.pivots;
    if (flag === 'randomColor') return this.modes.randomColor();
    if (flag === 'buffer') return this.modes.buffer() !== null;
    if (flag === 'collision') return this.colliders.get();
    if (modeFlag(flag)) return this.modes.get() === flag;
    return this.values[flag];
  }
  /** Set a draw flag.
   *
   * @example
   * ```ts
   * editor.showFlags.set('grid', true);
   * ```
   */
  set(flag: EditorShowFlag, on: boolean): void {
    if (!this.supports(flag)) throw new Error('editor: unsupported show flag');
    if (flag === 'pivot') flag = 'pivots';
    this.values[flag] = on;
    if (flag === 'buffer') this.modes.set(on ? 'normal' : 'lit');
    if (flag === 'collision') this.colliders.set(on);
    if (modeFlag(flag)) this.modes.set(on ? flag : 'lit');
    if (flag === 'materials') this.modes.set(on ? 'lit' : 'clay');
    if (flag === 'materialNormal' || flag === 'materialAmbientOcclusion') {
      this.modes.materialFlags.normal = this.values.materialNormal;
      this.modes.materialFlags.ambientOcclusion = this.values.materialAmbientOcclusion;
      this.modes.set(this.modes.get());
    }
    if (flag === 'lighting') this.modes.set(on ? 'lit' : 'unlit');
    this.refresh();
  }
  /** Toggle a flag and return its new state.
   *
   * @example
   * ```ts
   * editor.showFlags.toggle('grid');
   * ```
   */
  toggle(flag: EditorShowFlag): boolean {
    const on = !this.get(flag);
    this.set(flag, on);
    return on;
  }
  /** Reset the editor defaults.
   *
   * @example
   * ```ts
   * editor.showFlags.reset();
   * ```
   */
  reset(): void {
    Object.assign(this.values, DEFAULTS);
    this.modes.materialFlags.normal = true;
    this.modes.materialFlags.ambientOcclusion = true;
    this.modes.reset();
    this.colliders.set(false);
    this.refresh();
  }
  /** Configure a preview aspect, optionally swapping landscape and portrait. */
  aspect(ratio: number, flipped = false): void {
    this.frames.configure(ratio, flipped);
  }
  /** Query the preview aspect policy. */
  aspectSettings(): { ratio: number; flipped: boolean } {
    return this.frames.get();
  }
  /** Rebuild overlays after selection or an editor edit, never on the render hot path. */
  refresh(): void {
    const v = this.values;
    const editor = v.editor && !v.game;
    this.disposeHelpers();
    this.frames.set(editor && v.aspectRatioBars, editor && v.safeFrames);
    this.grid.visible = editor && v.grid;
    this.gizmo.visible = editor && v.widgets && v.selection;
    this.host.engine.renderer.toneMapping = v.tonemapper ? this.toneMapping : NoToneMapping;
    this.host.engine.scene.environment = v.skyLighting ? this.environment : null;
    this.host.engine.scene.fog = v.fog ? this.fog : null;
    this.host.engine.scene.background = v.sky ? this.background : null;
    this.host.engine.scene.traverse((object) => {
      for (let root: Object3D | null = object; root; root = root.parent)
        if (root.userData.editorHelper === true || root.userData.debug === true) return;
      const draw = object as Object3D & {
        isMesh?: boolean;
        isSkinnedMesh?: boolean;
        isGaussianSplat?: boolean;
        isPoints?: boolean;
        isDirectionalLight?: boolean;
        isPointLight?: boolean;
        isSpotLight?: boolean;
        isHemisphereLight?: boolean;
        isAmbientLight?: boolean;
        isSprite?: boolean;
        isCamera?: boolean;
      };
      let character = draw.isSkinnedMesh === true;
      for (let root: Object3D | null = object; root; root = root.parent)
        if (root.name.startsWith('character:') || root.name.startsWith('character-root:'))
          character = true;
      if (editor && draw.isCamera === true && object !== this.host.engine.camera) {
        const camera = object as Camera;
        camera.updateWorldMatrix(true, false);
        if (v.cameraFrustums) this.helpers.add(new CameraHelper(camera));
        if (v.cameras) {
          const marker = new AxesHelper(0.5);
          marker.setColors(0x74ecc6, 0x9a9ba3, 0xff7ab8);
          object.getWorldPosition(marker.position);
          this.helpers.add(marker);
        }
      }
      const mesh = object as Mesh;
      const particle =
        draw.isPoints === true ||
        (draw.isMesh === true &&
          mesh.geometry.hasAttribute('a0') &&
          mesh.geometry.hasAttribute('a1') &&
          mesh.geometry.hasAttribute('a2') &&
          mesh.geometry.hasAttribute('a3') &&
          mesh.geometry.hasAttribute('a4') &&
          mesh.geometry.hasAttribute('a5'));
      const material = (object as Partial<Mesh>).material;
      const transparent =
        material !== undefined &&
        (Array.isArray(material) ? material.some((m) => m.transparent) : material.transparent);
      const hidden =
        (draw.isGaussianSplat === true && !v.splats) ||
        (character && (!v.characters || !v.skeletalMeshes)) ||
        (draw.isMesh === true && !character && !particle && !v.staticMeshes) ||
        (particle && !v.particles) ||
        (transparent && !v.translucency) ||
        (draw.isDirectionalLight === true && (!v.directionalLights || !v.directLighting)) ||
        (draw.isPointLight === true && (!v.pointLights || !v.directLighting)) ||
        (draw.isSpotLight === true && (!v.spotLights || !v.directLighting)) ||
        ((draw.isAmbientLight === true || draw.isHemisphereLight === true) && !v.skyLighting) ||
        (draw.isSprite === true && !v.billboardSprites);
      this.visibility.mask(object, 'showFlags', hidden);
      if (!this.lights.has(object))
        this.lights.set(object, { cast: object.castShadow, receive: object.receiveShadow });
      const saved = this.lights.get(object);
      if (saved) {
        object.castShadow = v.shadows && saved.cast;
        object.receiveShadow = v.shadows && saved.receive;
      }
      if (editor && v.bounds && (draw.isMesh === true || draw.isGaussianSplat === true))
        this.box(boundsOf(object), 0x9a9ba3);
      if (editor && v.meshEdges && draw.isMesh === true && !character) {
        const mesh = object as Mesh;
        mesh.updateWorldMatrix(true, false);
        const edges = new LineSegments(
          new EdgesGeometry(mesh.geometry),
          new LineBasicMaterial({ color: 0x74ecc6 }),
        );
        edges.matrixAutoUpdate = false;
        edges.matrix.copy(mesh.matrixWorld);
        this.helpers.add(edges);
      }
      if (editor && (v.pivots || v.pivot) && this.host.engine.graph.idOf(object) !== 0) {
        const pivot = new AxesHelper(0.5);
        pivot.setColors(0x74ecc6, 0x9a9ba3, 0xff7ab8);
        object.getWorldPosition(pivot.position);
        this.helpers.add(pivot);
      }
    });
    if (editor && v.selection) this.box(this.selection(), 0x74ecc6);
    const canvas = this.host.engine.renderer.domElement;
    const doc = (canvas as { ownerDocument?: Document }).ownerDocument;
    for (const element of doc?.querySelectorAll<HTMLElement>('.aos-hud') ?? []) {
      if (!this.hud.has(element)) this.hud.set(element, element.style.visibility);
      element.style.visibility = v.hud ? (this.hud.get(element) ?? '') : 'hidden';
    }
  }
  private box(bounds: Bounds | null, color: number): void {
    if (!bounds) return;
    this.helpers.add(
      new Box3Helper(new Box3(new Vector3(...bounds.min), new Vector3(...bounds.max)), color),
    );
  }
  private disposeHelpers(): void {
    for (const object of this.helpers.children) {
      const helper = object as Box3Helper;
      helper.geometry.dispose();
      if (Array.isArray(helper.material))
        helper.material.forEach((material) => {
          material.dispose();
        });
      else helper.material.dispose();
    }
    this.helpers.clear();
  }
  dispose(): void {
    this.frames.dispose();
    this.disposeHelpers();
    this.helpers.removeFromParent();
    this.grid.removeFromParent();
    this.grid.geometry.dispose();
    if (Array.isArray(this.grid.material))
      this.grid.material.forEach((material: Material) => {
        material.dispose();
      });
    else this.grid.material.dispose();
    this.host.engine.renderer.toneMapping = this.toneMapping;
    this.host.engine.scene.fog = this.fog;
    this.host.engine.scene.background = this.background;
    this.host.engine.scene.environment = this.environment;
    for (const [object, saved] of this.lights) {
      object.castShadow = saved.cast;
      object.receiveShadow = saved.receive;
    }
    for (const [element, visibility] of this.hud) element.style.visibility = visibility;
  }
}
