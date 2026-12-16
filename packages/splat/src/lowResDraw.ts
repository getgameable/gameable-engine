/**
 * A splat drawn into a smaller buffer and scaled up: for a headset chip whose fill is the limit (the
 * Quest 2: 16 M blended fragments a frame for one character at the 512 level).
 *
 * How: the splat leaves the camera's layers for one of its own; a full-screen triangle (`quad`) takes its place in
 * the scene at its draw order. Before the frame's own render (`renderBefore`, from the character's update), the
 * splat alone is rendered into a half-float target per eye, `scale` times the eye's size, with a camera that sees
 * only the splat's layer; the triangle then samples its eye's target (three draws the eyes inside its backend and
 * tells them apart by `cameraIndex`) at the eye's viewport uv, blended over the frame as premultiplied colour (the
 * target holds colour times coverage: the splat's own blending over transparent black). The page's other objects
 * stay sharp; the splat's depth test against the scene is lost (it is drawn alone), which a floor under the feet
 * does not show. A render nested inside the frame's pass is not possible: re-binding the eye's target clears what
 * the frame had drawn (tried first).
 *
 * In a headset the eyes' cameras hold the previous frame's pose at update time; this frame's head pose (the user
 * camera's, which the xr module writes before the update) is carried onto them, so the small pictures are of this
 * frame's view: the eye-to-head offsets do not change within a session.
 *
 * Not with both eyes in one pass (multiview: one camera for both eyes, which a plain target cannot take): the helper
 * steps aside while `renderer.xr.useMultiview()` says so and the splat draws as before.
 */
import {
  Color,
  CustomBlending,
  Matrix4,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  RenderTarget,
  BufferGeometry,
  Float32BufferAttribute,
  Vector2,
  Vector4,
  type Camera,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  cameraIndex,
  positionGeometry,
  screenCoordinate,
  select,
  texture,
  uint,
  uniform,
  vec4,
} from 'three/tsl';

/** The layer the splat moves to while drawn small (the splat layer keeps 30 and 29; the shadows their own). */
export const LOW_RES_LAYER = 28;

/** What `attachLowResDraw` returns. */
export interface LowResDraw {
  /** The share of each eye's size the splat is drawn at (0.25 to 1; 1 steps aside: the splat draws as before). */
  setScale(scale: number): void;
  readonly scale: number;
  /** Whether the small draw is in force now (false at scale 1, and while both eyes draw in one pass). */
  readonly active: boolean;
  /** Before the frame's own render: draw the splat small for each eye of `camera` (or of the headset's view). */
  renderBefore(camera: Camera): void;
  /** The target's size last frame, pixels. */
  readonly size: { width: number; height: number };
  /** The eyes' targets (a test reads their pixels). */
  readonly targets: readonly RenderTarget[];
  /** Put the splat back and release the target. */
  dispose(): void;
}

/**
 * Draw a splat into a smaller buffer and scale it up.
 *
 * @param renderer The renderer (the WebGL fallback or WebGPU; proven on the fallback).
 * @param splat The splat's scene object (the fork instance).
 * @param options The share to start at (default 1: off).
 * @param options.scale
 * @returns The helper.
 * @example
 * ```ts
 * const lowRes = attachLowResDraw(renderer, splat.object3D, { scale: 0.5 });
 * lowRes.setScale(0.7);
 * ```
 */
export function attachLowResDraw(
  renderer: WebGPURenderer,
  splat: Object3D,
  options: { scale?: number } = {},
): LowResDraw {
  let scale = Math.max(0.25, Math.min(1, options.scale ?? 1));
  let active = false;
  const size = { width: 0, height: 0 };
  const savedLayers = splat.layers.mask;
  // One target per eye: three hands `onBeforeRender` the array camera once and draws the eyes inside its backend
  // (the `cameraIndex` uniform tells them apart), so both eyes' pictures are made here and the triangle picks its
  // eye's by that index. A flat page uses the first.
  const makeTarget = (): RenderTarget =>
    new RenderTarget(4, 4, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
    });
  const targets = [makeTarget(), makeTarget()];
  const lowCamera = new PerspectiveCamera();
  lowCamera.matrixAutoUpdate = false;
  lowCamera.layers.set(LOW_RES_LAYER);
  // A full-screen triangle in clip space; the material samples its eye's target at the eye's own viewport uv.
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const material = new NodeMaterial();
  material.vertexNode = vec4(positionGeometry.xy, 0, 1);
  // The eye's own uv: the fragment's place on the screen less the eye's viewport origin, over its size. three's
  // viewport uniform is not per eye (the backend sets the eyes' viewports itself), so the eyes' are kept here.
  const eyeViewports = [uniform(new Vector4(0, 0, 1, 1)), uniform(new Vector4(0, 0, 1, 1))];
  const eyeUv = (i: number) => screenCoordinate.xy.sub(eyeViewports[i].xy).div(eyeViewports[i].zw);
  const left = texture(targets[0].texture).sample(eyeUv(0));
  const right = texture(targets[1].texture).sample(eyeUv(1));
  material.colorNode = select(cameraIndex.equal(uint(0)), left, right);
  material.transparent = true;
  material.depthTest = false;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = OneFactor;
  material.blendDstAlpha = OneMinusSrcAlphaFactor;
  material.premultipliedAlpha = true;
  const quad = new Mesh(geometry, material);
  quad.name = 'LowResSplatDraw';
  quad.frustumCulled = false;
  quad.renderOrder = splat.renderOrder;
  quad.visible = false;
  const viewport = new Vector4();
  const drawingSize = new Vector2();
  const clearColor = new Color();
  const headNow = new Matrix4();
  const headThen = new Matrix4();
  const eyeOffset = new Matrix4();
  let warned = false;

  const multiviewNow = (): boolean => {
    const xr = renderer.xr as unknown as { isPresenting: boolean; useMultiview?: () => boolean };
    return xr.isPresenting && typeof xr.useMultiview === 'function' && xr.useMultiview();
  };

  // The triangle lives in the scene beside the splat, not under it: three does not visit the children of an object
  // the camera's layers leave out. The splat may not be in a scene yet when the helper is made (the host adds it
  // after), so the home is checked whenever the helper is asked whether it is active (each frame).
  const home = (): void => {
    let root: Object3D = splat;
    while (root.parent !== null) root = root.parent;
    if ((root as { isScene?: boolean }).isScene === true && quad.parent !== root) root.add(quad);
  };

  const apply = (): void => {
    const wanted = scale < 1 && !multiviewNow();
    if (wanted === active) return;
    active = wanted;
    if (active) {
      splat.layers.set(LOW_RES_LAYER);
      home();
      quad.visible = true;
    } else {
      splat.layers.mask = savedLayers;
      quad.visible = false;
    }
  };

  const renderBefore = (camera: Camera): void => {
    apply();
    if (!active) return;
    home();
    const scene = quad.parent as Scene | null;
    if (scene === null) return;
    const rend = renderer;
    const xr = rend.xr as unknown as {
      enabled: boolean;
      isPresenting: boolean;
      getCamera(): { matrixWorld: Matrix4; cameras: Camera[] };
    };
    let eyes: Camera[] = [camera];
    eyeOffset.identity();
    if (xr.isPresenting) {
      const view = xr.getCamera();
      if (view.cameras.length > 0) {
        eyes = view.cameras.slice(0, 2);
        // This frame's head onto last frame's eyes: eye = head_now * head_then^-1 * eye_then. The head now is the
        // eyes' view the xr module keeps on the camera (`userData.xrView`, the head's inverse at the frame's start),
        // never the camera's own matrix: a page may point its camera elsewhere during its update (the talk page
        // aims 20 degrees down at the character), and that pose drew the small picture from the wrong place (the
        // character 70 % of its size and raised on the talk page, right in the hall). Without the view
        // the eyes stay as they are (one frame late, never wrong).
        const xrView = camera.userData.xrView as Matrix4 | undefined;
        if (xrView !== undefined) {
          headNow.copy(xrView).invert();
          headThen.copy(view.matrixWorld).invert();
          eyeOffset.multiplyMatrices(headNow, headThen);
        }
      }
    }
    const xrWas = xr.enabled;
    const targetWas = rend.getRenderTarget();
    const clearWas = rend.autoClear;
    const alphaWas = rend.getClearAlpha();
    rend.getClearColor(clearColor);
    // The card's timer (a test readout's) is of the frame's own render; these draws stay out of it.
    const timed = rend as { trackTimestamp?: boolean };
    const timerWas = timed.trackTimestamp;
    // The scene's background would fill the target (opaque); the small picture is the splat over nothing.
    const backgroundWas = scene.background;
    try {
      xr.enabled = false;
      timed.trackTimestamp = false;
      scene.background = null;
      rend.setClearColor(0x000000, 0);
      rend.autoClear = true;
      eyes.forEach((eye, i) => {
        // The eye's size: its viewport in a headset (pixels of the layer), else the drawing buffer.
        const cam = eye as PerspectiveCamera & { viewport?: Vector4 };
        if (cam.viewport !== undefined && cam.viewport.z > 0) viewport.copy(cam.viewport);
        else {
          rend.getDrawingBufferSize(drawingSize);
          viewport.set(0, 0, drawingSize.x, drawingSize.y);
        }
        eyeViewports[i].value.copy(viewport);
        const w = Math.max(1, Math.round(viewport.z * scale));
        const h = Math.max(1, Math.round(viewport.w * scale));
        const target = targets[i];
        if (target.width !== w || target.height !== h) target.setSize(w, h);
        size.width = w;
        size.height = h;
        lowCamera.layers.set(LOW_RES_LAYER);
        lowCamera.matrixWorld.multiplyMatrices(eyeOffset, cam.matrixWorld);
        lowCamera.matrixWorldInverse.copy(lowCamera.matrixWorld).invert();
        lowCamera.projectionMatrix.copy(cam.projectionMatrix);
        lowCamera.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
        rend.setRenderTarget(target);
        rend.render(scene, lowCamera);
      });
    } catch (error) {
      if (!warned) {
        warned = true;
        console.warn('@gameable/splat: the small-buffer draw failed and is off', error);
      }
      scale = 1;
      apply();
    } finally {
      scene.background = backgroundWas;
      timed.trackTimestamp = timerWas;
      rend.setRenderTarget(targetWas);
      rend.setClearColor(clearColor, alphaWas);
      rend.autoClear = clearWas;
      xr.enabled = xrWas;
    }
  };

  apply();
  return {
    setScale(next) {
      scale = Math.max(0.25, Math.min(1, next));
      apply();
    },
    get scale() {
      return scale;
    },
    get active() {
      apply();
      if (active) home();
      return active;
    },
    renderBefore,
    get size() {
      return size;
    },
    targets,
    dispose() {
      scale = 1;
      apply();
      quad.removeFromParent();
      geometry.dispose();
      material.dispose();
      for (const target of targets) target.dispose();
    },
  };
}
