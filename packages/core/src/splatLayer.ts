/**
 * The splat layer: studio characters' points added up the way the Gameable studio adds them, inside a lit 3D scene
 * (`createEngine`'s `renderer.splatBlend`: `'characters'`, the default, or `'studio'`; `'pass'` is the sRGB pass
 * of `render/srgbPass.ts` instead, the team's trunk's way, and `'linear'` neither).
 *
 * The studio draws a character on its own see-through canvas: every point's colour is the file's own value (the
 * character files are display-ready sRGB, trained against photographs), the points blend over each other in that
 * space, and the finished layer is laid over the page. The engine decoded every point to linear light and blended
 * there, which lifts and flattens every place where points overlap: measured on four studio characters, the
 * engine's picture was 3 to 5 lightness units lighter than the studio's, colour difference 3 to 5 against it; with
 * this layer, 1.1 to 1.4.
 *
 * One frame is five steps:
 *   1. the scene's opaque things (not the splats, not the see-through things), into a half-float target with a depth
 *      texture, in linear light as always; then (1b) any see-through thing the game flags
 *      `object.userData.underCharacters = true` (a room's haze it wants under its heroes, as before the layer);
 *   2. the splats alone, into a second target that shares that depth (walls still hide them), cleared to see-through,
 *      each point's finished colour (lit and shadowed in linear light) encoded back to the file's space and blended
 *      there (the fork's `setBlendSpace('file')`, edit 22). Beside the colour the points write how far away they are,
 *      weighted by what they cover, and what they cover. When the layer takes the places too (`'studio'`), a place
 *      draws in two parts with the characters between them, what is further than the nearest character and then what
 *      stands in front of it, so a chair nearer the camera still hides a character (the fork's edit 49);
 *   3. a full-screen pass lays the layer over the scene exactly as the studio's page composites its canvas, in the
 *      file's space: out = decode(C + encode(scene) x (1 - A)), C and A the layer's premultiplied colour and coverage;
 *   4. a second full-screen pass writes the layer's own depth wherever it covers half or more of a pixel, so
 *   5. the scene's see-through things (rain, sparks, a weapon's trail, glows, glass), drawn last as three draws them,
 *      pass in front of a character where they are nearer and stay hidden behind it where they are further;
 * and the result is copied to the screen. With a lens blur set (`setLensBlur`), the scene under the layer (steps 1 and
 * 1b: the room and anything flagged under the characters) is blurred by its distance from the sharp plane before step
 * 3, as a camera lens blurs the room behind a hero it is focused on; the characters on their layer stay sharp.
 * Splats are moved to their own camera layer (SPLAT_LAYER); the renderer's
 * `opaque` and `transparent` switches split steps 1 and 5, so nothing of the game's own objects is changed (a flagged
 * thing is on UNDER_LAYER for the frame only). A see-through thing that lights with the scene's shadowed lights makes
 * three draw those shadow maps once more in step 5; the effects games use (unlit, adding light) do not.
 *
 * An sRGB splat of the fork draws, by default, only while an sRGB pass sets its `srgbOutput` to 1 (the fork's edit
 * 20). The layer is that pass for the splats it takes: it sets their blend space to `'file'` (edit 22) and, in step
 * 2, their `srgbOutput` to 1, and takes along any other object carrying an `srgbOutput` uniform under the same flag
 * (a character's mouth composite, which `render/srgbPass.ts` draws the same way). Step 2 draws into two pictures,
 * so for that step the renderer carries the layer's own MRT: a member whose material has no MRT of its own (the
 * composite, a plain mesh) writes the colour and, beside it, its distance from the camera weighted by its alpha,
 * exactly what the points write; a material with its own MRT (the fork's) keeps it, since three lays a material's
 * outputs over the renderer's. The sRGB splats it does not take are set to blend in linear light (`'linear'`), so
 * they draw in the scene as the line drew them before the pass.
 */
import {
  BlendMode,
  Color,
  DepthTexture,
  HalfFloatType,
  MaterialBlending,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
  Vector2,
  Vector3,
  type Camera,
  type Node,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  Discard,
  Fn,
  If,
  Loop,
  cos,
  float,
  max,
  min,
  mrt,
  output,
  perspectiveDepthToViewZ,
  positionView,
  sin,
  smoothstep,
  sqrt,
  vec2,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  screenUV,
  select,
  texture,
  uniform,
  vec4,
  viewZToOrthographicDepth,
  viewZToPerspectiveDepth,
} from 'three/tsl';

/**
 * The camera layer the splats draw on while the splat layer is on (out of the default layer 0).
 *
 * @example
 * ```ts
 * import { SPLAT_LAYER } from 'gameable/core';
 * camera.layers.enable(SPLAT_LAYER); // a second camera that should see the characters too
 * ```
 */
export const SPLAT_LAYER = 28;

/**
 * The camera layer a see-through thing flagged `userData.underCharacters = true` draws on for one step each frame
 * (a room's haze a game wants under its heroes, as before the layer); given back its own layers after.
 *
 * @example
 * ```ts
 * import { UNDER_LAYER } from 'gameable/core';
 * hazeSheet.userData.underCharacters = true; // drawn under the characters, on UNDER_LAYER for that step
 * console.log(UNDER_LAYER); // 29
 * ```
 */
export const UNDER_LAYER = 29;

/** A layer pixel counts as the character's (for effects behind it) from this much coverage. */
const COVERS = 0.5;

/** A place's points stand in front of a character from this far before it, metres: its arms and feet reach so far. */
const FRONT_M = 0.5;
/** The camera layer the places' near parts draw on, alone. */
const FRONT_LAYER = 27;

/** Taps a pixel of the lens blur gathers (a golden-angle spiral over its blur's disc). */
const BLUR_TAPS = 32;
/** The golden angle, radians. */
const GOLDEN = 2.399963229728653;
/** A full-frame sensor's height, metres: the lens blur's lens is the camera's field of view on it. */
const SENSOR_M = 0.024;

/**
 * A lens blur of the scene behind the characters (`SplatLayer.setLensBlur`).
 *
 * @example
 * ```ts
 * const blur: LensBlur = { focus: 2.02, fStop: 1.4 }; // the studio's desk camera on a hero 2 m away
 * engine.splatLayer?.setLensBlur(blur);
 * ```
 */
export interface LensBlur {
  /** Distance from the camera to the sharp plane, metres (the hero's face; set it every frame as the hero moves). */
  focus: number;
  /** The lens's f-number: 1.4 (the studio's desk camera, wide open) blurs most; larger blurs less. Default 1.4. */
  fStop?: number;
  /** A share of the real lens's blur (1: as a lens of the camera's field of view on a full-frame sensor). Default 1. */
  strength?: number;
  /** The widest blur, as a radius in pixels at 1080 lines (scaled with the drawing's height). Default 24. */
  maxRadius?: number;
}

/**
 * The layer's per-frame renderer (`createEngine({ renderer: { splatBlend: 'studio' } })` makes one: `engine.splatLayer`).
 *
 * @example
 * ```ts
 * const layer = engine.splatLayer;
 * layer?.setLensBlur({ focus: 1.5 });
 * ```
 */
export interface SplatLayer {
  /**
   * Blur the scene under the characters by its distance from a sharp plane, as a camera lens does (off by default).
   * The lens is the camera's own field of view on a full-frame sensor (24 mm high) at `fStop`; things the game flags
   * `underCharacters` blur with the scene, the characters and the see-through things drawn over them stay sharp.
   *
   * @param blur The focus and the lens, or null for none.
   * @returns Nothing.
   * @example
   * ```ts
   * engine.splatLayer?.setLensBlur({ focus: 2.0, fStop: 1.4 });
   * engine.splatLayer?.setLensBlur(null);
   * ```
   */
  setLensBlur(blur: LensBlur | null): void;
  /**
   * Draw one frame: the scene, the splats on their own layer, the two laid together, the see-through things over
   * them, onto the screen or a linear render target. Leaves the render target null.
   *
   * @param scene The scene.
   * @param camera The camera.
   * @param output Destination, or null for the canvas and its output transform.
   * @returns Nothing.
   */
  render(scene: Scene, camera: Camera, output?: RenderTarget | null): void;
  /**
   * Draw one frame without the layer: the splats it has taken drawn in the scene as any other splat (linear blend),
   * the camera seeing them. For a headset or a phone's camera view, where the frame is drawn once per eye to the
   * device and the layer's full-screen passes do not apply; the next `render` takes the splats back onto the layer.
   *
   * @param scene The scene.
   * @param camera The camera.
   * @returns Nothing.
   * @example
   * ```ts
   * if (renderer.xr.isPresenting) engine.splatLayer?.renderPlain(scene, camera);
   * ```
   */
  renderPlain(scene: Scene, camera: Camera): void;
  /** Free the three targets and the materials. */
  dispose(): void;
}

type BlendableSplat = Object3D & {
  isGaussianSplat?: boolean;
  colorSpace?: 'linear' | 'srgb';
  setBlendSpace?: (space: 'pass' | 'linear' | 'file') => void;
  srgbOutput?: { value: number } | null;
  pointsBeyond?: (camera: Camera, distance: number) => number | null;
  setDrawSpan?: (first?: number, count?: number) => void;
};

/** A place's points, drawn in two parts this frame. */
interface SplitPlace {
  readonly splat: Object3D & { setDrawSpan: (first?: number, count?: number) => void };
  /** How many of them are further than the characters. */
  readonly beyond: number;
}

/** An object the sRGB pass would draw: it carries an `srgbOutput` uniform (the fork's edit 20, or a mouth's composite). */
type PassMember = Object3D & { srgbOutput: { value: number } };

/**
 * Whether an object carries the sRGB pass's switch.
 *
 * @param o Any object.
 * @returns True when it has an `srgbOutput` uniform.
 */
function isPassMember(o: Object3D): o is PassMember {
  const s = (o as { srgbOutput?: unknown }).srgbOutput;
  return (
    typeof s === 'object' && s !== null && typeof (s as { value?: unknown }).value === 'number'
  );
}

type ProjectionCamera = Camera & { near?: number; far?: number; isPerspectiveCamera?: boolean };

/**
 * Which splats the layer takes: the ones flagged for it (`object.userData.splatLayer === true`: the character bridge
 * flags every character whose look blends as stored, the default), every studio splat (`'srgb'` colours) in the
 * scene, places included (`renderer.splatBlend: 'studio'`), or none (`'linear'`: every sRGB splat is set to blend
 * in linear light and the frame is drawn plainly).
 *
 * @example
 * ```ts
 * const layer = createSplatLayer(renderer, { take: 'all' });
 * ```
 */
export interface SplatLayerOptions {
  readonly take?: 'flagged' | 'all' | 'none';
}

/**
 * The flag on a splat's object the layer looks for with `take: 'flagged'` (the default): `userData[SPLAT_LAYER_FLAG]`
 * true takes it onto the layer, false or absent leaves it in the scene.
 *
 * @example
 * ```ts
 * import { SPLAT_LAYER_FLAG } from 'gameable/core';
 * splat.object3D.userData[SPLAT_LAYER_FLAG] = true; // this splat's colours add up as stored, on the layer
 * ```
 */
export const SPLAT_LAYER_FLAG = 'splatLayer';

/**
 * An object whose `userData` carries this as `true` holds no splat and nothing flagged under the
 * characters anywhere below it (a world's loose thing's model, say): the layer's walk of the scene
 * each frame looks at the object itself and not its children. A world of a thousand things spent a
 * ninth of a phone's frame walking their models for splats that were never there.
 */
export const SPLAT_FREE = 'splatFree';

/**
 * Every object of `root` the splat layer looks at each frame: all of them, except the children of an
 * object flagged {@link SPLAT_FREE}.
 *
 * @param root The scene.
 * @param visit Called for each object looked at.
 * @returns Nothing.
 */
export function walkForSplats(root: Object3D, visit: (o: Object3D) => void): void {
  const stack: Object3D[] = [root];
  while (stack.length > 0) {
    const o = stack.pop();
    if (o === undefined) break;
    visit(o);
    if (o.userData[SPLAT_FREE] === true) continue;
    const kids = o.children;
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
  }
}

/**
 * Create the splat layer for a renderer.
 *
 * @param renderer An initialised WebGPU renderer.
 * @param options Which splats the layer takes; the flagged ones by default.
 * @returns The layer.
 * @example
 * ```ts
 * const layer = createSplatLayer(renderer);
 * layer.render(scene, camera); // instead of renderer.render(scene, camera)
 * ```
 */
export function createSplatLayer(
  renderer: WebGPURenderer,
  options: SplatLayerOptions = {},
): SplatLayer {
  const take = options.take ?? 'flagged';
  const takeAll = take === 'all';
  /** The flag on the splat's object or the nearest ancestor that carries one (a character's holder may). */
  const flagOf = (o: Object3D): unknown => {
    for (let at: Object3D | null = o; at !== null; at = at.parent) {
      const flag: unknown = at.userData[SPLAT_LAYER_FLAG];
      if (flag !== undefined) return flag;
    }
    return undefined;
  };
  /**
   * Whether Three can reach this object when it walks the visible scene.
   *
   * @param o The splat in the scene.
   * @returns True if the splat and its ancestors are visible.
   */
  const visibleInScene = (o: Object3D): boolean => {
    for (let at: Object3D | null = o; at !== null; at = at.parent) {
      if (!at.visible) return false;
    }
    return true;
  };
  const depth = new DepthTexture(1, 1);
  const sceneTarget = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true });
  sceneTarget.depthTexture = depth;
  // the layer: its colour ('output') and, beside it, its distance x coverage and its coverage ('splatDepth')
  const splatTarget = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true, count: 2 });
  splatTarget.depthTexture = depth;
  splatTarget.textures[0].name = 'output';
  splatTarget.textures[1].name = 'splatDepth';
  const outTarget = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: true });
  outTarget.depthTexture = depth;
  const sceneTex = texture(sceneTarget.texture);
  const splatTex = texture(splatTarget.textures[0]);
  const splatDepthTex = texture(splatTarget.textures[1]);
  const outTex = texture(outTarget.texture);
  // the lens blur: the scene under the layer, blurred by its distance from the sharp plane, into a target of its own
  const blurTarget = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const blurTex = texture(blurTarget.texture);
  const sceneDepthTex = texture(depth);
  const blurOn = uniform(0);
  const focusU = uniform(2);
  const cocK = uniform(0);
  const maxR = uniform(24);
  const texel = uniform(new Vector2(1, 1));
  let lensBlur: LensBlur | null = null;

  // 4. the layer's own depth needs these; the lens blur too
  const near = uniform(0.1);
  const far = uniform(1000);
  const perspective = uniform(1);

  // 2b. the lens blur: each pixel gathers the scene round it over its own blur's disc, a tap counting where its own
  // blur reaches back to the pixel (so a sharp thing never smears over the blurred room round it)
  const blurAt = (uv: Node<'vec2'>): Node<'float'> => {
    const z = perspectiveDepthToViewZ(
      sceneDepthTex.sample(uv).level(float(0)).x,
      near,
      far,
    ).negate();
    return min(cocK.mul(z.sub(focusU).abs()).div(max(z, 1e-3)), maxR);
  };
  const blur = new NodeMaterial();
  blur.fragmentNode = Fn(() => {
    const centre = sceneTex.sample(screenUV).level(float(0));
    const radius = blurAt(screenUV);
    const sum = centre.rgb.toVar();
    const weight = float(1).toVar();
    If(radius.greaterThan(0.5), () => {
      Loop(BLUR_TAPS, ({ i }: { i: Node<'int'> }) => {
        const k = float(i).add(0.5);
        const r = sqrt(k.div(BLUR_TAPS)).mul(radius);
        const a = k.mul(GOLDEN);
        const at = screenUV.add(vec2(cos(a), sin(a)).mul(r).mul(texel));
        const w = smoothstep(r.sub(1), r.add(1), blurAt(at));
        sum.addAssign(sceneTex.sample(at).level(float(0)).rgb.mul(w));
        weight.addAssign(w);
      });
    });
    return vec4(sum.div(weight), centre.a);
  })();
  blur.depthTest = false;
  blur.depthWrite = false;
  const blurQuad = new QuadMesh(blur);

  // 3. the layer over the scene, in the file's space
  const compose = new NodeMaterial();
  compose.fragmentNode = Fn(() => {
    const s = select(blurOn.greaterThan(0.5), blurTex.sample(screenUV), sceneTex.sample(screenUV));
    const c = splatTex.sample(screenUV);
    const a = c.a.clamp(0, 1);
    // (three's typings give the two transfer functions an untyped node; they return the vec3 they are given)
    const sceneInFileSpace = sRGBTransferOETF(max(s.rgb, 0)) as unknown as Node<'vec3'>;
    const fileSpace = c.rgb.add(sceneInFileSpace.mul(float(1).sub(a)));
    // the coverage carries on: a see-through canvas (nothing behind the character but the page) stays see-through
    // there, as without the layer; an opaque scene stays opaque
    return vec4(
      sRGBTransferEOTF(fileSpace) as unknown as Node<'vec3'>,
      s.a.add(a.mul(float(1).sub(s.a))),
    );
  })();
  compose.depthTest = false;
  compose.depthWrite = false;
  const composeQuad = new QuadMesh(compose);

  // 4. the layer's own depth where it covers the pixel
  const layerDepth = new NodeMaterial();
  const covered = splatDepthTex.sample(screenUV);
  layerDepth.colorNode = Fn(() => {
    If(covered.g.lessThan(COVERS), () => {
      Discard();
    });
    return vec4(0, 0, 0, 1);
  })();
  const viewZ = covered.r.div(max(covered.g, 1e-4)).negate();
  layerDepth.depthNode = select(
    perspective.greaterThan(0.5),
    viewZToPerspectiveDepth(viewZ, near, far),
    viewZToOrthographicDepth(viewZ, near, far),
  );
  layerDepth.colorWrite = false;
  layerDepth.depthTest = true;
  layerDepth.depthWrite = true;
  const depthQuad = new QuadMesh(layerDepth);

  // the finished picture onto the screen (the renderer's own output conversion applies there)
  const copy = new NodeMaterial();
  copy.fragmentNode = outTex.sample(screenUV);
  copy.depthTest = false;
  copy.depthWrite = false;
  const copyQuad = new QuadMesh(copy);

  const size = new Vector2();
  const clearColor = new Color();
  const taken = new WeakSet<Object3D>();
  /** How many splats the layer has taken: none, and the frame is drawn exactly as without the layer. */
  let takenCount = 0;
  /** True while the taken splats blend linearly in the scene (`renderPlain`), false while they are on the layer. */
  let plain = false;
  /** The splats set to blend linearly since the headset's frames began, each set once. */
  let plainSet = new WeakSet<Object3D>();
  // the objects carrying the pass's switch that the layer draws in step 2, set to 1 for that step only
  const members: PassMember[] = [];
  // the places and the characters on the layer this frame ('all' alone: else the places are in the scene)
  const places: BlendableSplat[] = [];
  const heroes: Object3D[] = [];
  const at = new Vector3();
  /**
   * The places that have points in front of the nearest character, and where their order is cut.
   *
   * @param camera The camera, its matrices current.
   * @returns Those places: none without a character, or with nothing standing before it.
   */
  const placesInFront = (camera: Camera): SplitPlace[] => {
    let nearest = Infinity;
    for (const hero of heroes) {
      // its feet and a metre above them, whichever the camera is nearer to (it may look down)
      hero.getWorldPosition(at).applyMatrix4(camera.matrixWorldInverse);
      const lift = camera.matrixWorldInverse.elements[6];
      nearest = Math.min(nearest, -at.z, -at.z - lift);
    }
    const cut = nearest - FRONT_M;
    if (!(cut > 0 && cut < Infinity)) return [];
    const split: SplitPlace[] = [];
    for (const splat of places) {
      const beyond = splat.setDrawSpan ? (splat.pointsBeyond?.(camera, cut) ?? Infinity) : Infinity;
      if (beyond < Infinity) split.push({ splat: splat as SplitPlace['splat'], beyond });
    }
    return split;
  };
  // The layer's two outputs for a member whose material has no MRT of its own (a mouth's composite mesh): the colour
  // as it writes it, and 'splatDepth' as the points write it (the fork's edit 22): the distance from the camera and
  // 1, both weighted by the alpha under the material's own blending, so red / green is the distance where it covers.
  // Set on the renderer for step 2 alone; a material with its own MRT (the fork's) keeps it over this.
  const memberMRT = mrt({
    output,
    splatDepth: vec4(positionView.z.negate(), 1, 0, output.a),
  }).setBlendMode('splatDepth', new BlendMode(MaterialBlending));
  // the see-through things a game wants under the characters this frame, and their own layer masks
  const under: Object3D[] = [];
  const underMasks: number[] = [];

  return {
    setLensBlur(next) {
      if (next !== null) {
        if (!(Number.isFinite(next.focus) && next.focus > 0))
          throw new RangeError('Lens blur focus must be a positive distance');
        for (const key of ['fStop', 'strength', 'maxRadius'] as const) {
          const v = next[key];
          if (v !== undefined && !(Number.isFinite(v) && v > 0))
            throw new RangeError(`Lens blur ${key} must be positive`);
        }
      }
      lensBlur = next === null ? null : { ...next };
    },
    render(scene, camera, output = null) {
      // A splat seen for the first time goes onto the layer and adds up in its file's space from now on; a thing the
      // game flags `underCharacters` is set aside for step 1b.
      under.length = 0;
      members.length = 0;
      places.length = 0;
      heroes.length = 0;
      walkForSplats(scene, (o) => {
        if (o.userData.underCharacters === true && o.visible) under.push(o);
        const s = o as BlendableSplat;
        const fork =
          s.isGaussianSplat === true &&
          typeof s.setBlendSpace === 'function' &&
          s.colorSpace === 'srgb';
        const wanted = take !== 'none' && (takeAll || flagOf(o) === true);
        // only the fork's splats whose colours are the file's sRGB (the studio's characters and places), and of
        // those the flagged ones unless the layer takes all; another sRGB splat of the fork stays in the scene,
        // blending in linear light as the line drew it, with the see-through things after the layer
        // Back from a headset's frames (`renderPlain`): a taken splat blends in the file's space again. Nothing is
        // kept of the taken splats but the weak set, so a character that left the scene is let go.
        if (plain && fork && taken.has(s)) s.setBlendSpace?.('file');
        if (fork && !wanted) {
          if (!taken.has(s)) s.setBlendSpace?.('linear');
          return;
        }
        // an object with the pass's switch that is wanted draws in step 2 with it set, as the pass would draw it
        if (wanted && isPassMember(o) && (!fork || taken.has(s))) members.push(o);
        if (takeAll && fork && visibleInScene(o)) {
          const character = o.userData.splatCharacter === true || flagOf(o) === true;
          (character ? heroes : places).push(s);
        }
        if (!fork || taken.has(s) || !wanted) return;
        taken.add(s);
        takenCount += 1;
        s.layers.set(SPLAT_LAYER);
        s.setBlendSpace?.('file');
        if (isPassMember(o)) members.push(o);
      });
      if (plain) plainSet = new WeakSet<Object3D>();
      plain = false;
      for (const m of members) if (m.layers.mask !== 1 << SPLAT_LAYER) m.layers.set(SPLAT_LAYER);
      // Nothing on the layer yet (no character asked for its colours as stored): the frame is drawn exactly as it
      // was without the layer, no target, no pass.
      if (takenCount === 0) {
        if (output !== null) renderer.setRenderTarget(output);
        try {
          renderer.render(scene, camera);
        } finally {
          if (output !== null) renderer.setRenderTarget(null);
        }
        return;
      }
      renderer.getDrawingBufferSize(size);
      if (sceneTarget.width !== size.x || sceneTarget.height !== size.y) {
        sceneTarget.setSize(size.x, size.y);
        splatTarget.setSize(size.x, size.y);
        outTarget.setSize(size.x, size.y);
        if (lensBlur !== null) blurTarget.setSize(size.x, size.y);
      }
      const cam = camera as ProjectionCamera & { fov?: number };
      near.value = cam.near ?? 0.1;
      far.value = cam.far ?? 1000;
      perspective.value = cam.isPerspectiveCamera === true ? 1 : 0;
      // the lens: the camera's field of view on a full-frame sensor, at the f-number, focused at `focus`
      const blurring = lensBlur !== null && cam.isPerspectiveCamera === true;
      blurOn.value = blurring ? 1 : 0;
      if (blurring && lensBlur !== null) {
        if (blurTarget.width !== size.x || blurTarget.height !== size.y)
          blurTarget.setSize(size.x, size.y);
        const f = SENSOR_M / 2 / Math.tan(((cam.fov ?? 50) * Math.PI) / 360);
        const s = Math.max(lensBlur.focus, f * 1.01);
        const n = lensBlur.fStop ?? 1.4;
        // the blur's radius in pixels for a thing at z: K |z - s| / z
        cocK.value = ((f * f) / (n * (s - f)) / SENSOR_M) * size.y * 0.5 * (lensBlur.strength ?? 1);
        focusU.value = s;
        maxR.value = (lensBlur.maxRadius ?? 24) * (size.y / 1080);
        texel.value.set(1 / size.x, 1 / size.y);
      }
      const autoClear = renderer.autoClear;
      const opaque = renderer.opaque;
      const transparent = renderer.transparent;
      const background = scene.background;
      const cameraLayers = camera.layers.mask;
      renderer.getClearColor(clearColor);
      const clearAlpha = renderer.getClearAlpha();
      // 1. the opaque scene, no splats
      camera.layers.disable(SPLAT_LAYER);
      renderer.transparent = false;
      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene, camera);
      scene.background = null;
      renderer.autoClear = false;
      // 1b. the see-through things the game wants under the characters (as before the layer)
      if (under.length > 0) {
        underMasks.length = 0;
        for (const o of under) {
          underMasks.push(o.layers.mask);
          o.layers.set(UNDER_LAYER);
        }
        camera.layers.set(UNDER_LAYER);
        renderer.transparent = true;
        renderer.opaque = false;
        renderer.render(scene, camera);
        renderer.opaque = opaque;
      }
      // 2b. the scene under the layer blurred by the lens (the depth holds the scene's own now)
      if (blurring) {
        renderer.setRenderTarget(blurTarget);
        blurQuad.render(renderer);
      }
      // 2. the splats alone, over the scene's depth, on see-through; the pass's switch on while they draw
      camera.layers.set(SPLAT_LAYER);
      renderer.transparent = true;
      renderer.setRenderTarget(splatTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      for (const m of members) m.srgbOutput.value = 1;
      const previousMRT = renderer.getMRT();
      renderer.setMRT(memberMRT);
      const split = placesInFront(camera);
      try {
        for (const { splat, beyond } of split) splat.setDrawSpan(0, beyond);
        renderer.render(scene, camera);
        // then, over the characters, what of the places stands in front of them
        if (split.length > 0) {
          for (const { splat, beyond } of split) {
            splat.setDrawSpan(beyond);
            splat.layers.set(FRONT_LAYER);
          }
          camera.layers.set(FRONT_LAYER);
          renderer.render(scene, camera);
        }
      } finally {
        for (const { splat } of split) {
          splat.setDrawSpan();
          splat.layers.set(SPLAT_LAYER);
        }
        renderer.setMRT(previousMRT);
        for (const m of members) m.srgbOutput.value = 0;
      }
      // 3. and 4. laid over the scene, then the layer's own depth
      renderer.setRenderTarget(outTarget);
      composeQuad.render(renderer);
      depthQuad.render(renderer);
      // 5. the see-through things, over or under the characters by their depth
      camera.layers.mask = cameraLayers;
      camera.layers.disable(SPLAT_LAYER);
      renderer.opaque = false;
      renderer.render(scene, camera);
      for (let i = 0; i < under.length; i += 1) under[i].layers.mask = underMasks[i];
      // onto the screen
      renderer.opaque = opaque;
      renderer.transparent = transparent;
      camera.layers.mask = cameraLayers;
      scene.background = background;
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.autoClear = autoClear;
      // r186 currentToneMapping/currentColorSpace use the output transform only for the canvas;
      // an ordinary half-float target receives the same linear values before that transform.
      renderer.setRenderTarget(output);
      try {
        copyQuad.render(renderer);
      } finally {
        renderer.setRenderTarget(null);
      }
    },
    renderPlain(scene, camera) {
      plain = true;
      // Every sRGB splat of the fork blends in linear light here: the taken ones, and one that came into the scene
      // after these frames began (a character still loading when a phone opened its camera view). Looked for each
      // frame: left in its own `'pass'` space such a splat drew nothing, and only her shadow showed.
      walkForSplats(scene, (o) => {
        const s = o as BlendableSplat;
        if (s.isGaussianSplat !== true || s.colorSpace !== 'srgb' || typeof s.setBlendSpace !== 'function') return;
        if (plainSet.has(s)) return;
        plainSet.add(s);
        s.setBlendSpace('linear');
      });
      // The taken splats sit on the layer's own camera layer; the camera sees it for this frame only.
      const cameraLayers = camera.layers.mask;
      camera.layers.enable(SPLAT_LAYER);
      renderer.render(scene, camera);
      camera.layers.mask = cameraLayers;
    },
    dispose() {
      sceneTarget.dispose();
      splatTarget.dispose();
      outTarget.dispose();
      blurTarget.dispose();
      blur.dispose();
      depth.dispose();
      compose.dispose();
      layerDepth.dispose();
      copy.dispose();
    },
  };
}
