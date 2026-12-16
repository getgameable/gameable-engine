/**
 * A drawn face on a character (`face2d.json` beside `character.json`): a cartoon eye and mouth drawn as
 * pictures, one picture per shape (`rest`, `aa`, `oh`, `closed` ... for the mouth; `open`, `half`,
 * `closed` ... for the eye), laid on the head as the studio lays them and carried by the head joint.
 *
 * What the studio does, and what this does the same way (Gameable studio, `webapp/src/viewer`):
 *
 * - Where: each feature's place is given in its joint's own frame at rest (the exporter turned the
 *   studio's placement, `faceGizmoMath.ts elementFrame`, into it), so hung on the joint it rides the
 *   head through every move (`FaceHeadFollow.tsx`).
 * - Its surface: a grid of 24 x 12 cells bent round the head (`faceRig.ts bendPoint`: the drawing
 *   wrapped, its length kept), laid on the head's own relief when the build measured one.
 * - Its picture: the shape's picture stretched over the feature's box, its look (colour, edge fade:
 *   `spriteLook.ts`) and its feather (`featherAlpha`) made once at load, a canvas per shape.
 * - One shape at a time, whole (`spriteMotion.ts`): the strongest once it is clearly on, a hold, a pop
 *   or a short dissolve; a smile or a frown is the mouth's base, not a viseme; the eye steps open,
 *   half, closed. While a sentence plays the mouth is planned over its frames (`spriteLipSync.ts`).
 * - Hidden by whatever is in front of it, as the engine hides every see-through thing behind a
 *   character: drawn with the scene's see-through things, after the splat layer has written the
 *   characters' depth (core `splatLayer.ts`, steps 4 and 5), depth-tested against it and against the
 *   room. So his own head and body hide it when he turns away, and a table or a book in front of him
 *   hides it too. Its front side only (a drawing on a head has no back), and, as in the studio
 *   (`faceFacing.ts`), each drawing fades where its surface turns away from the camera (whole up to
 *   78 degrees, gone from 88), the way an eye painted on a head narrows.
 *
 * Not done here (the studio has them): the eye's small glance with the gaze, an open mouth drawn a
 * little taller with the jaw, a face mask.
 */
import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Node,
  type Object3D,
  type Texture,
} from 'three/webgpu';
import {
  cameraFar,
  cameraNear,
  dot,
  float,
  normalView,
  normalize,
  positionView,
  smoothstep,
  texture,
  uniform,
  viewZToPerspectiveDepth,
} from 'three/tsl';
import { lookedSprite, spriteLook, type SpriteLook } from './spriteLook.js';
import {
  ExpressionLatch,
  EYE_HOLD_MS,
  motionSettings,
  PoseStepper,
  type DrawList,
  type MotionSettings,
} from './spriteMotion.js';
import {
  mouthAt,
  planMouth,
  resolveMouth,
  type LipFrame,
  type MouthPlan,
} from './spriteLipSync.js';

/** The ARKit-52 names, in the order the speech frames carry them. */
export const ARKIT_52 = [
  'eyeBlinkLeft',
  'eyeLookDownLeft',
  'eyeLookInLeft',
  'eyeLookOutLeft',
  'eyeLookUpLeft',
  'eyeSquintLeft',
  'eyeWideLeft',
  'eyeBlinkRight',
  'eyeLookDownRight',
  'eyeLookInRight',
  'eyeLookOutRight',
  'eyeLookUpRight',
  'eyeSquintRight',
  'eyeWideRight',
  'jawForward',
  'jawLeft',
  'jawRight',
  'jawOpen',
  'mouthClose',
  'mouthFunnel',
  'mouthPucker',
  'mouthLeft',
  'mouthRight',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthFrownLeft',
  'mouthFrownRight',
  'mouthDimpleLeft',
  'mouthDimpleRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthRollLower',
  'mouthRollUpper',
  'mouthShrugLower',
  'mouthShrugUpper',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
  'browDownLeft',
  'browDownRight',
  'browInnerUp',
  'browOuterUpLeft',
  'browOuterUpRight',
  'cheekPuff',
  'cheekSquintLeft',
  'cheekSquintRight',
  'noseSneerLeft',
  'noseSneerRight',
  'tongueOut',
] as const;

/**
 * How far in front of the head's surface a character's fur may stand and still be behind its drawn
 * face, metres: the depth lead the drawing is tested at. 6 cm: Reading Monster's head is 45 cm deep
 * at the face (measured on his points), so from behind it is hidden with room to spare; a thing
 * nearer his face than 6 cm does not hide it.
 */
export const DEPTH_LEAD = 0.06;

/** A float the frame sets (the dissolve's share). */
const makeAlpha = () => uniform(0);
type FloatUniform = ReturnType<typeof makeAlpha>;

/** Face weights by name, 0..1. */
export type FaceWeights = Record<string, number>;

/** One feature of `face2d.json`. */
export interface DrawnFeature {
  readonly name: string;
  /** The joint it rides. */
  readonly joint: string;
  /** Its place in the joint's own frame at rest: metres, a turn (x y z w), a scale per axis. */
  readonly position: readonly [number, number, number];
  readonly quaternion: readonly [number, number, number, number];
  readonly scale: readonly [number, number, number];
  /** The drawing's width and height before the scale, metres. */
  readonly width: number;
  readonly height: number;
  /** The picture's size on its canvas, pixels (the studio's layer). */
  readonly layerPx: readonly [number, number];
  /** Degrees the drawing is wrapped across (`h`), up and down (`v`) and twisted. */
  readonly bend: { readonly h: number; readonly v: number; readonly twist: number };
  /** The head's own depth under each grid point, centimetres (13 x 25), when measured. */
  readonly relief?: readonly number[] | null;
  readonly feather: number;
  readonly opacity: number;
  readonly order: number;
  readonly mirror: boolean;
  readonly look: Partial<SpriteLook>;
  readonly motion: Partial<MotionSettings>;
  /** The shape it rests on. */
  readonly rest: string;
  /** Each shape's picture, relative to the file. */
  readonly poses: Readonly<Record<string, string>>;
  /** A still picture under every shape (it covers the feature's whole travel), when it has one. */
  readonly underlay?: string;
}

/** `face2d.json`. */
export interface DrawnFaceFile {
  readonly format: 'gameable-face2d';
  readonly version: 1;
  readonly joint: string;
  readonly features: readonly DrawnFeature[];
  readonly facing?: { readonly shownDeg: number; readonly goneDeg: number };
  readonly grid?: readonly [number, number];
}

/**
 * Read `face2d.json`, checking what this module draws from.
 *
 * @param value The parsed JSON.
 * @returns The file.
 * @throws {Error} When it is not a drawn face this reads, in words.
 * @example
 * ```ts
 * const file = parseDrawnFace(await (await fetch(url)).json());
 * console.log(file.features.map((f) => f.name)); // ['mouth', 'eye']
 * ```
 */
export function parseDrawnFace(value: unknown): DrawnFaceFile {
  const d = (value ?? {}) as Partial<DrawnFaceFile>;
  if (d.format !== 'gameable-face2d' || d.version !== 1 || !Array.isArray(d.features))
    throw new Error('face2d.json: not a drawn face (gameable-face2d, version 1)');
  for (const raw of d.features as unknown[]) {
    const f = (raw ?? {}) as Record<string, unknown>;
    const list = (v: unknown, n: number): boolean =>
      Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number');
    const ok =
      typeof f.name === 'string' &&
      typeof f.joint === 'string' &&
      list(f.position, 3) &&
      list(f.quaternion, 4) &&
      typeof f.width === 'number' &&
      f.width > 0 &&
      typeof f.height === 'number' &&
      f.height > 0 &&
      typeof f.poses === 'object' &&
      f.poses !== null &&
      Object.keys(f.poses).length > 0;
    if (!ok) throw new Error(`face2d.json: the feature ${String(f.name)} is not complete`);
  }
  return d as DrawnFaceFile;
}

// ------------------------------------------------------------------------------------------- the surface
const rad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * A point of the flat drawing (x right, y up, about its centre) after the bend: the studio's
 * `faceRig.ts bendPoint` (the drawing wrapped on a cylinder whose arc over its width is `h`
 * degrees, its length kept; the same up and down; the twist about its own horizontal axis).
 *
 * @param x Across, metres.
 * @param y Up, metres.
 * @param w The drawing's width.
 * @param h Its height.
 * @param bend The bend.
 * @returns The bent point.
 */
export function bendPoint(
  x: number,
  y: number,
  w: number,
  h: number,
  bend: DrawnFeature['bend'],
): [number, number, number] {
  let X = x,
    Y = y,
    Z = 0;
  const tw = rad(bend.twist) * (w > 0 ? x / w : 0) * 2;
  if (tw) {
    Y = y * Math.cos(tw);
    Z = y * Math.sin(tw);
  }
  const th = rad(bend.h);
  if (Math.abs(th) > 1e-6 && w > 0) {
    const R = w / th,
      a = X / R,
      r = R + Z;
    X = r * Math.sin(a);
    Z = r * Math.cos(a) - R;
  }
  const tv = rad(bend.v);
  if (Math.abs(tv) > 1e-6 && h > 0) {
    const R = h / tv,
      b = Y / R,
      r = R + Z;
    Y = r * Math.sin(b);
    Z = r * Math.cos(b) - R;
  }
  return [X, Y, Z];
}

/**
 * The feature's surface: a plane of `cols` x `rows` cells with every point bent (and laid on the
 * head's relief when there is one), its normals from the bent grid.
 *
 * @param f The feature.
 * @param cols Cells across.
 * @param rows Cells up.
 * @returns The geometry.
 */
export function featureGeometry(f: DrawnFeature, cols = 24, rows = 12): PlaneGeometry {
  const g = new PlaneGeometry(f.width, f.height, cols, rows);
  const pos = g.attributes.position.array as Float32Array;
  const relief = f.relief && f.relief.length === (cols + 1) * (rows + 1) ? f.relief : null;
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    const y = f.height / 2 - (j * f.height) / rows;
    for (let i = 0; i <= cols; i++) {
      const x = -f.width / 2 + (i * f.width) / cols;
      const p = bendPoint(x, y, f.width, f.height, f.bend);
      pos[k * 3] = p[0];
      pos[k * 3 + 1] = p[1];
      pos[k * 3 + 2] = p[2] + (relief ? relief[k] / 100 : 0);
      k++;
    }
  }
  g.attributes.position.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * The feather as alpha (0..255) over a w x h canvas: whole inside, eased to 0 at the edge over
 * `feather` of the smaller side (the studio's `faceRig.ts featherAlpha`).
 *
 * @param w Width, pixels.
 * @param h Height, pixels.
 * @param feather Share of the smaller side, 0..0.5.
 * @returns One alpha a pixel.
 */
export function featherAlpha(w: number, h: number, feather: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);
  const f = Math.max(0, Math.min(0.5, feather)) * Math.min(w, h);
  for (let y = 0; y < h; y++) {
    const dy = Math.min(y + 0.5, h - y - 0.5);
    for (let x = 0; x < w; x++) {
      const d = Math.min(dy, x + 0.5, w - x - 0.5);
      const t = f <= 0 ? 1 : Math.max(0, Math.min(1, d / f));
      out[y * w + x] = Math.round(255 * t * t * (3 - 2 * t));
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------- the shapes
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const at = (w: FaceWeights, k: string): number => w[k] ?? 0;

/**
 * How much each mouth picture is asked for (the studio's `face2d.ts spriteMouthWeights`).
 *
 * @param w The face's weights now.
 * @returns Each shape's weight.
 */
export function spriteMouthWeights(w: FaceWeights): Record<string, number> {
  const smile = 0.5 * (at(w, 'mouthSmileLeft') + at(w, 'mouthSmileRight'));
  const frown = 0.5 * (at(w, 'mouthFrownLeft') + at(w, 'mouthFrownRight'));
  const open = clamp(at(w, 'jawOpen') * (1 - 0.85 * at(w, 'mouthClose')), 0, 1);
  const stretch = clamp(0.5 * (at(w, 'mouthStretchLeft') + at(w, 'mouthStretchRight')), 0, 1);
  const round = clamp(Math.max(at(w, 'mouthFunnel'), at(w, 'mouthPucker')), 0, 1);
  return {
    aa: open * (1 - round) * (1 - 0.5 * stretch),
    oh: clamp(at(w, 'mouthFunnel') + 0.6 * open * round, 0, 1) * (1 - 0.6 * at(w, 'mouthPucker')),
    oo: clamp(at(w, 'mouthPucker'), 0, 1),
    ee: clamp(stretch * (1 + 0.5 * open), 0, 1) * (1 - round),
    fv: clamp(
      Math.max(at(w, 'mouthRollLower'), at(w, 'mouthRollUpper'), at(w, 'mouthShrugUpper')) -
        0.5 * open,
      0,
      1,
    ),
    closed: clamp(
      Math.max(at(w, 'mouthClose'), 0.5 * (at(w, 'mouthPressLeft') + at(w, 'mouthPressRight'))) -
        0.5 * open,
      0,
      1,
    ),
    smile: clamp(smile, 0, 1) * (1 - 0.7 * open),
    frown: clamp(frown, 0, 1) * (1 - 0.7 * open),
  };
}

/**
 * How much each eye picture is asked for (the studio's `face2d.ts spriteEyeWeights`; one eye, the
 * stronger side of each pair).
 *
 * @param w The face's weights now.
 * @returns Each shape's weight.
 */
export function spriteEyeWeights(w: FaceWeights): Record<string, number> {
  const one = (k: string): number => Math.max(at(w, `${k}Left`), at(w, `${k}Right`));
  const b = clamp(one('eyeBlink'), 0, 1);
  const happy = clamp(
    0.7 * one('eyeSquint') +
      0.6 * one('cheekSquint') +
      0.35 * 0.5 * (at(w, 'mouthSmileLeft') + at(w, 'mouthSmileRight')),
    0,
    1,
  );
  return {
    closed: b > 0.55 ? (b - 0.55) / 0.45 : 0,
    half: clamp(1 - Math.abs(b - 0.5) / 0.35, 0, 1),
    wide: clamp(one('eyeWide'), 0, 1) * (1 - b),
    happy: happy * (1 - b),
  };
}

/** A sentence's speech frames on its own clock: `t` seconds, the 52 weights by name, the loudness. */
export interface DrawnFaceSpeech {
  readonly frames: readonly LipFrame[];
  /** Seconds on the frames' clock now. */
  readonly clock: () => number;
}

/**
 * The blink on a timer: a blink every 2.5 to 6 s (now and then a double), 0.18 s long, as the
 * studio's idle face blinks; its weight on both lids.
 */
export class BlinkTimer {
  private next = 1.2;
  private startedAt = -1;
  private double = false;
  constructor(private readonly random: () => number = Math.random) {}

  /**
   * The lids' weight now.
   *
   * @param seconds A clock, seconds.
   * @returns 0 (open) to 1 (shut).
   */
  weight(seconds: number): number {
    if (this.startedAt < 0 && seconds >= this.next) {
      this.startedAt = seconds;
      this.double = this.random() < 0.15;
    }
    if (this.startedAt < 0) return 0;
    const u = (seconds - this.startedAt) / 0.18;
    if (u >= 1) {
      this.startedAt = -1;
      this.next = seconds + (this.double ? 0.12 : 2.5 + 3.5 * this.random());
      this.double = false;
      return 0;
    }
    return Math.sin(Math.PI * u);
  }
}

interface FeatureState {
  readonly f: DrawnFeature;
  readonly group: Group;
  readonly base: Mesh;
  readonly over: Mesh;
  readonly baseMap: ReturnType<typeof texture>;
  readonly overMap: ReturnType<typeof texture>;
  readonly overAlpha: FloatUniform;
  readonly textures: Map<string, Texture>;
  readonly stepper: PoseStepper;
  readonly latch: ExpressionLatch;
  readonly motion: MotionSettings;
  shown: string;
}

/** What `createDrawnFace` makes. */
export interface DrawnFace {
  /** Hang this on the joint `file.joint` (the character bridge's `attach`). */
  readonly object: Group;
  /** The joint the face rides. */
  readonly joint: string;
  /**
   * Choose each feature's shape for now and show it.
   *
   * @param seconds A clock, seconds (the page's).
   * @param weights The face's weights now (ARKit names; a speech frame's), or null at rest.
   */
  update(seconds: number, weights: FaceWeights | null): void;
  /** A sentence starts: its mouth is planned over all its frames. `null` when it ends. */
  speak(speech: DrawnFaceSpeech | null): void;
  /** What each feature shows now (a recording, a test). */
  readonly showing: Readonly<Record<string, string>>;
  dispose(): void;
}

/** Options for {@link createDrawnFace}. */
export interface DrawnFaceOptions {
  /** The parsed `face2d.json`. */
  readonly file: DrawnFaceFile;
  /** The folder its pictures are relative to (the package's). */
  readonly base: string;
  /** The draw order the face takes (after the character's points). */
  readonly renderOrder?: number;
  /**
   * Metres toward the camera the drawing's depth is tested at against the character's points and the
   * room (default {@link DEPTH_LEAD}): the fur in front of the face stays behind it, his head from
   * behind and a thing standing in front of him still hide it.
   */
  readonly depthLead?: number;
  /** Blink on a timer (on by default). */
  readonly blink?: boolean;
  /** How a picture's file is read, from its address (the browser's own load by default). */
  readonly load?: (address: string) => Promise<Blob>;
  /**
   * Make each drawing's rest shape alone before the face is handed back, and its other shapes after, one at a time,
   * this awaited before each. Making a shape holds the page for a few hundredths of a second (its edge is measured on
   * every pixel), and a face has twenty: all of them first put a character on screen more than a second later. Until a
   * shape is made, the one before it stays. Without this every shape is made first.
   */
  readonly between?: () => Promise<unknown>;
}

/**
 * A picture, decoded.
 *
 * @param url Its address.
 * @param load How its file is read, when not by the browser itself.
 * @returns The picture.
 */
async function picture(url: string, load?: DrawnFaceOptions['load']): Promise<HTMLImageElement> {
  const held = load ? URL.createObjectURL(await load(url)) : null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = held ?? url;
  try {
    await img.decode();
  } finally {
    if (held !== null) URL.revokeObjectURL(held);
  }
  return img;
}

/**
 * One shape's picture as the studio draws it on the feature's layer: stretched over the box, its
 * look, mirrored when asked, feathered.
 *
 * @param img The picture.
 * @param f The feature.
 * @param under The feature's underlay, drawn first, or null.
 * @param feather The feature's feather on its layer (`featherAlpha`), or null for none.
 * @returns The texture.
 */
function layerTexture(
  img: HTMLImageElement,
  f: DrawnFeature,
  under: HTMLImageElement | null,
  feather: Uint8ClampedArray | null,
): Texture {
  const [w, h] = f.layerPx;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('drawn face: no 2D canvas');
  ctx.save();
  if (f.mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  if (under) ctx.drawImage(under, 0, 0, w, h);
  ctx.drawImage(lookedSprite(img, spriteLook(f.look)), 0, 0, w, h);
  ctx.restore();
  if (feather) {
    const px = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < feather.length; i++)
      px.data[i * 4 + 3] = (px.data[i * 4 + 3] * feather[i]) / 255;
    ctx.putImageData(px, 0, 0);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * The drawing's material: its picture, its opacity, faded where its surface turns away from the
 * camera (the studio's `faceFacing.ts`), its front side only, depth-tested like every see-through
 * thing (never written).
 *
 * @param map The picture's node.
 * @param opacity The feature's opacity (times `alpha`).
 * @param alpha A uniform the dissolve drives.
 * @param facing The fade's angles.
 * @param lead Metres toward the camera its depth is tested at.
 * @returns The material.
 */
function drawingMaterial(
  map: ReturnType<typeof texture>,
  opacity: number,
  alpha: FloatUniform | null,
  facing: { shownDeg: number; goneDeg: number },
  lead: number,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  // The depth it is tested at: its own, brought `lead` metres toward the camera. The splat layer's depth is
  // where a character's points are on average over a pixel, and his fur stands a few centimetres in front of
  // the head's surface the drawing lies on; without the lead the fur over his face hides it in streaks.
  m.depthNode = viewZToPerspectiveDepth(positionView.z.add(lead), cameraNear, cameraFar);
  m.toneMapped = false;
  const cosShown = Math.cos(rad(facing.shownDeg));
  const cosGone = Math.cos(rad(facing.goneDeg));
  const facingNow = dot(normalize(normalView), normalize(positionView.negate()));
  const fade = smoothstep(float(cosGone), float(cosShown), facingNow);
  // (the texture node read as a colour: its picture at the surface's own uv)
  const texel = map as unknown as Node<'vec4'>;
  m.colorNode = texel.rgb;
  const a = texel.a.mul(fade).mul(float(opacity));
  m.opacityNode = alpha ? a.mul(alpha) : a;
  return m;
}

/**
 * Build a character's drawn face from its `face2d.json`: every shape's picture loaded and made
 * once, a bent surface per feature, nothing shown until all are in (or, with `between`, until the
 * rest shapes are).
 *
 * @param options The file, where its pictures are, the draw order.
 * @returns The face; hang `object` on its joint and call `update` every frame.
 * @example
 * ```ts
 * const file = parseDrawnFace(await (await fetch(`${base}face2d.json`)).json());
 * const face = await createDrawnFace({ file, base });
 * bridge.attach(entity, face.joint, face.object);
 * // every frame: face.update(seconds, speechWeightsOrNull);
 * ```
 */
export async function createDrawnFace(options: DrawnFaceOptions): Promise<DrawnFace> {
  const { file } = options;
  const order = options.renderOrder ?? 2000;
  const lead = options.depthLead ?? DEPTH_LEAD;
  const facing = file.facing ?? { shownDeg: 78, goneDeg: 88 };
  const [cols, rows] = file.grid ?? [24, 12];
  const root = new Group();
  root.name = 'drawn-face';
  const states: FeatureState[] = [];
  const blink = options.blink === false ? null : new BlinkTimer();
  let speech: DrawnFaceSpeech | null = null;
  let plans: MouthPlan[] = [];
  const showing: Record<string, string> = {};
  /** Aborted when the face is let go: what is still being made is dropped. */
  const gone = new AbortController();
  /** The shapes left for after the face is handed back (`between`). */
  const later: (() => Promise<void>)[] = [];
  const sorted = file.features
    .map((f, index) => ({ f, index }))
    .sort((a, b) => a.f.order - b.f.order || a.index - b.index);
  for (const { f, index } of sorted) {
    const textures = new Map<string, Texture>();
    const read = (rel: string): Promise<HTMLImageElement> =>
      picture(new URL(rel, options.base).href, options.load);
    const under = f.underlay ? await read(f.underlay) : null;
    const feather = f.feather > 0 ? featherAlpha(f.layerPx[0], f.layerPx[1], f.feather) : null;
    const make = async (pose: string): Promise<void> => {
      const img = await read(f.poses[pose]);
      if (!gone.signal.aborted) textures.set(pose, layerTexture(img, f, under, feather));
    };
    const rest = f.rest in f.poses ? f.rest : Object.keys(f.poses)[0];
    const others = Object.keys(f.poses).filter((pose) => pose !== rest);
    await Promise.all([rest, ...(options.between ? [] : others)].map(make));
    if (options.between) later.push(...others.map((pose) => () => make(pose)));
    const restTexture = textures.get(rest);
    if (!restTexture) throw new Error(`drawn face: ${f.name} has no picture at rest`);
    const geometry = featureGeometry(f, cols, rows);
    const baseMap = texture(restTexture);
    const overMap = texture(restTexture);
    const overAlpha = makeAlpha();
    const base = new Mesh(geometry, drawingMaterial(baseMap, f.opacity, null, facing, lead));
    const over = new Mesh(geometry, drawingMaterial(overMap, f.opacity, overAlpha, facing, lead));
    base.renderOrder = order + f.order + index * 0.01;
    over.renderOrder = base.renderOrder + 0.005;
    over.visible = false;
    for (const m of [base, over]) {
      m.frustumCulled = false;
      m.raycast = () => undefined;
    }
    const group = new Group();
    group.name = `drawn-face:${f.name}`;
    group.position.set(f.position[0], f.position[1], f.position[2]);
    group.quaternion.set(f.quaternion[0], f.quaternion[1], f.quaternion[2], f.quaternion[3]);
    group.scale.set(f.scale[0], f.scale[1], f.scale[2]);
    group.add(base, over);
    root.add(group);
    states.push({
      f,
      group,
      base,
      over,
      baseMap,
      overMap,
      overAlpha,
      textures,
      stepper: new PoseStepper(rest),
      latch: new ExpressionLatch(rest),
      motion: motionSettings(f.motion),
      shown: rest,
    });
    showing[f.name] = rest;
  }

  const show = (s: FeatureState, list: DrawList): void => {
    // the first shape whole; a second only while it dissolves in over it
    const first = list[0];
    const second = list.length > 1 ? list[1] : null;
    const t0 = s.textures.get(first[0]);
    // (not made yet: the one before it stays)
    if (!t0) return;
    s.baseMap.value = t0;
    s.shown = first[0];
    showing[s.f.name] = first[0];
    const t1 = second ? s.textures.get(second[0]) : undefined;
    if (second && t1) {
      s.overMap.value = t1;
      s.overAlpha.value = second[1];
      s.over.visible = true;
    } else s.over.visible = false;
  };

  /** The mouth the sentence's plan shows now, or null outside it (the studio's `plannedMouth`). */
  const planned = (s: FeatureState, base: string): DrawList | null => {
    if (!speech) return null;
    const now = speech.clock();
    const has = (p: string): boolean => p in s.f.poses;
    const closed = resolveMouth('closed', has);
    let k = plans.length - 1;
    while (k >= 0 && now < plans[k].start) k--;
    const list = k >= 0 ? mouthAt(plans[k], now, s.motion.style === 'smooth', closed) : null;
    if (list) return list;
    if (!has(base)) return null;
    const next = plans[k + 1] as MouthPlan | undefined;
    if (next && next.start - now < 0.6) return [[base, 1]];
    return k >= 0 && now <= plans[k].last + 0.35 ? [[base, 1]] : null;
  };

  const { between } = options;
  if (between)
    void (async () => {
      for (const make of later) {
        await between();
        if (gone.signal.aborted) return;
        await make().catch((cause: unknown) => {
          console.warn(`gameable: a drawn face is without one of its shapes (${String(cause)})`);
        });
      }
    })();

  return {
    object: root,
    joint: file.joint,
    showing,
    speak(next) {
      speech = next;
      plans = [];
      if (!next) return;
      const mouth = states.find((s) => s.f.name === 'mouth');
      if (!mouth) return;
      const has = (p: string): boolean => p in mouth.f.poses;
      // a sentence's frames that are apart by more than 0.12 s are two stretches, planned each on its own
      let block: LipFrame[] = [];
      const flush = (): void => {
        const p = planMouth(block, has, { holdS: mouth.motion.holdMs / 1000, base: mouth.f.rest });
        if (p) plans.push(p);
        block = [];
      };
      for (const f of next.frames) {
        if (block.length && f.t - block[block.length - 1].t > 0.12) flush();
        block.push(f);
      }
      if (block.length) flush();
    },
    update(seconds, weights) {
      const w: FaceWeights = { ...weights };
      if (blink) {
        const b = blink.weight(seconds);
        w.eyeBlinkLeft = Math.max(at(w, 'eyeBlinkLeft'), b);
        w.eyeBlinkRight = Math.max(at(w, 'eyeBlinkRight'), b);
      }
      const now = seconds * 1000;
      for (const s of states) {
        const poses = s.f.poses;
        let all: Record<string, number> = {};
        let base = s.f.rest;
        if (s.f.name === 'mouth') {
          const { smile, frown, ...visemes } = spriteMouthWeights(w);
          all = visemes;
          const ex: Record<string, number> = {};
          if ('smile' in poses) ex.smile = smile;
          if ('frown' in poses) ex.frown = frown;
          base = s.latch.step(ex, now);
        } else if (s.f.name === 'eye') {
          const { happy, wide, ...lids } = spriteEyeWeights(w);
          all = lids;
          const ex: Record<string, number> = {};
          if ('happy' in poses) ex.happy = happy;
          if ('wide' in poses) ex.wide = wide;
          base = s.latch.step(ex, now);
        }
        // only the shapes this feature has a picture of
        const weightsOf = Object.fromEntries(Object.entries(all).filter(([k]) => k in poses));
        let list: DrawList | null = null;
        if (s.f.name === 'mouth') {
          list = planned(s, base);
          if (list) s.stepper.show(list[list.length - 1][0], now);
        }
        list ??= s.stepper.step(
          weightsOf,
          base,
          now,
          s.f.name === 'eye'
            ? { style: 'snappy', holdMs: Math.min(s.motion.holdMs, EYE_HOLD_MS) }
            : s.motion,
        );
        show(s, list);
      }
    },
    dispose() {
      gone.abort();
      root.removeFromParent();
      for (const s of states) {
        s.base.geometry.dispose();
        (s.base.material as MeshBasicNodeMaterial).dispose();
        (s.over.material as MeshBasicNodeMaterial).dispose();
        for (const t of s.textures.values()) t.dispose();
      }
    },
  };
}

/**
 * The face weights of one speech frame (52 numbers in ARKit order) by name.
 *
 * @param frame The frame's weights.
 * @returns The weights by name.
 */
export function arkitWeights(frame: ArrayLike<number>): FaceWeights {
  const out: FaceWeights = {};
  for (let i = 0; i < ARKIT_52.length && i < frame.length; i++) out[ARKIT_52[i]] = frame[i];
  return out;
}

/** The object a drawn face hangs on, for a host that holds the bone itself. */
export type DrawnFaceJoint = Object3D;
