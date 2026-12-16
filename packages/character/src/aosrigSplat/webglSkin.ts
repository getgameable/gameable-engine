/**
 * A moving character on the WebGL fallback: the compute pass's records skinned in the vertex
 * stage (`webglSkinNodes.ts`) and sorted on the CPU in a worker (`webglSkinWorker.ts`), through
 * the same rules (`skinRules.ts`) and the same package as the WebGPU runtime (`runtime.ts`).
 *
 * What differs from the WebGPU runtime: the head's expression blend runs in the worker (the
 * engine's own CPU reference of it, sparse) and its vertices go up as a texture; the bones go
 * up as a uniform array (8 KB a frame); the draw order comes from the worker whenever the pose
 * moves past the studio's gate or the camera turns past the sort's own threshold. Not carried
 * here: the mouth's inside (its window and meshes need the WebGPU pass today) and the shadows
 * (the bridge keeps them off on the fallback: the receiver tears the edge there).
 */
import {
  Fn,
  instanceIndex,
  int,
  ivec2,
  packUnorm4x8,
  storage,
  textureLoad,
  uint,
  vec4,
  vertexIndex,
} from 'three/tsl';
import {
  RGBAFormat,
  HalfFloatType,
  FloatType,
  Frustum,
  NearestFilter,
  RedIntegerFormat,
  Sphere,
  UnsignedIntType,
  Vector2,
} from 'three/webgpu';
import {
  Matrix4,
  StorageInstancedBufferAttribute,
  Vector3,
  type Camera,
  type ComputeNode,
  DataTexture,
  type Node,
  type Object3D,
  type StorageBufferAttribute,
  type WebGPURenderer,
} from 'three/webgpu';

/** The fork's view test: a re-sort when the view turned past about 1.81 degrees (cos 0.9995). */
const SORT_DIRECTION_THRESHOLD = 0.9995;

/**
 * How the fallback skin spends a headset chip's time. Every field is a switch the xr levers and the device speed
 * test can flip at run time (`WebglAosrigSplat.setSkinOptions`); the defaults draw today's picture today's way.
 */
export interface WebglSkinOptions {
  /**
   * Where the skin runs. `'vertex'` (the default): in the draw's vertex stage, once per corner of every point's
   * square and once per eye (eight times a point a frame in a headset, more where the chip bins its tiles first).
   * `'pass'`: once a point a frame, in a compute pass over the sink's four buffers (three's WebGL backend runs it as
   * transform feedback and copies the result into the textures the draw reads), so the draw's vertex stage reads
   * five texels (the order and the posed point) instead of about twenty-eight and does no skinning, no face binding
   * and no harmonics. The same rules, the same picture; the frame order is one frame later on the first frame after
   * a switch (the copy lands a frame after the pass). `'stream'`: the same pass, but each slot of the pass takes
   * the point the draw order puts there, so its output is already in draw order and goes to the draw as four
   * per-instance attributes (no texture copy, no texture fetch in the draw's vertex stage: the chip streams the posed
   * points as it streams any mesh). The order is read by the pass, so a new order shows a frame after it arrives.
   */
  readonly skin?: 'vertex' | 'pass' | 'stream';
  /** The binding texels fetched only where needed (see `WebglSkinTuning`). Default true; no change to the picture. */
  readonly lazyFetch?: boolean;
  /** Bands of the view-dependent colour evaluated, 0 to 3. Default 3 (the package's look); fewer flattens the sheen. */
  readonly shBands?: 0 | 1 | 2 | 3;
  /**
   * The fill switches (the second cost on a headset chip: 16 M blended fragments a frame at 512). Each is a uniform
   * or a helper, no rebuild; each changes the picture, so the defaults keep it.
   *
   * `extentSigma`: how far each point's square reaches, in sigma of the engine's point (2 = the whole shape, the
   * default; 1.7 draws 72 % of the fragments, 1.5 56 %). The fall-off stays the shape's, its tail pulled to zero at
   * the new edge.
   */
  readonly extentSigma?: number;
  /**
   * `minContribution`: a point whose whole contribution on screen (opacity x 2 pi x the root of its footprint's
   * determinant, pixels) is under this is not drawn: the faintest and the sub-pixel ones at a distance go first.
   * 0 (the default) draws every point; SuperSplat's viewer uses 1.
   */
  readonly minContribution?: number;
  /**
   * `drawScale`: the character drawn into a buffer this share of each eye's size and scaled up with the linear
   * filter (`attachLowResDraw`): 1 (the default) draws as before; 0.7 draws half the fragments, 0.5 a quarter. The
   * page stays sharp; the character's depth test against the scene is lost (drawn alone). Not with both eyes in one
   * pass (the helper steps aside while multiview is in force).
   */
  readonly drawScale?: number;
  /**
   * `leanOrderUpload`: a new draw order goes up as its texture alone (the fallback's vertex stage reads the texture,
   * never the buffer): half the bytes a re-sort (0.58 MB instead of 1.2 at 146k points). Default false; the same
   * picture.
   */
  readonly leanOrderUpload?: boolean;
  /**
   * `boneMask`: draw only the points bound mainly to a set of bones, decided at load as a compacted set (the rest
   * never uploaded, sorted or fetched): `'all'` (the default), `'arms and hands'` (a first-person hero's arms, the
   * shoulder a soft edge), `'upper body'` (the waist a soft edge), or a list of the rig's joint names. Taken when the
   * character is made (`setWebglSkinDefaults` or the `skin` option before the load); a later `setSkinOptions` with
   * another mask is noted in `stats.mask.wanted` and takes the next load.
   */
  readonly boneMask?: BoneMaskChoice;
  /**
   * `maskMode`: how the bone mask is applied. `'compact'` (default, today's way): the points left out are dropped
   * at load into a compact set, the lightest draw, and another mask needs another load. `'live'`: the runtime keeps
   * every point and the mask is a weight a point (a texture) plus the order's keep array: `boneMask` then switches
   * in place (the arms and the whole body are one runtime; a swap costs one texture update and one order, no
   * load), at the cost of the pass posing every point and a copy of the records kept for the weights.
   */
  readonly maskMode?: 'compact' | 'live';
  /**
   * `swapBands`: make the records and harmonics textures with room for two levels (two regions, each the sink's
   * capacity), so `swapLevel` copies the new level into the other region in bands over frames and flips a base
   * uniform in its apply frame: no whole-texture upload in any frame. Costs the second region's memory (about
   * 270 B a point of capacity on the GPU). Default false: a swap refills the textures whole (one frame's upload).
   */
  readonly swapBands?: boolean;
  /**
   * `nearCutM`: a point nearer the eye than this many metres is not drawn (nothing balloons in the face when the
   * hero is seen through his own eyes). 0 draws every point; the arms preset takes 0.2 unless told otherwise.
   */
  readonly nearCutM?: number;
  /**
   * `poseHz`: this character's own posing rate, poses a second; 0 (the default) poses every frame the scene budget
   * allows (`setPoseBudgetPoints`). A frame without a pose draws the last posed buffers: the bones, the head and the
   * pass stand still for it, the picture does not.
   */
  readonly poseHz?: number;
  /**
   * `streamLean` (the `'stream'` skin only): the draw reads no texture at all: the fork's four stand-in reads and
   * its order read become constants, and the pass reads the order from the skin's own texture, so the fork's order
   * uploads (buffer and texture) stop too. Default true; false is the earlier stream for an A/B.
   */
  readonly streamLean?: boolean;
  /**
   * `drawShape`: the vertex stage that draws the points: `'full'` (today's: the covariance projected, the eigen
   * split), `'disc'` (the cheap round point for a far or small character, fork edit 35), or `'auto'` (the disc
   * once the character stands under `discBelowPx` on screen, the full stage back above it, a 15 % band between).
   * Default 'full'.
   */
  readonly drawShape?: 'full' | 'disc' | 'auto';
  /** `discBelowPx`: the height on screen under which `'auto'` draws the disc. Default 220. */
  readonly discBelowPx?: number;
  /**
   * `maxPointPx`: cap a point's square on screen at this many pixels from its centre along either axis (the big
   * blurry points near the eye cost the most fill); 0 = no cap. Default 0.
   */
  readonly maxPointPx?: number;
  /**
   * `sortMaxPerSecond`: at most this many re-sorts (and order uploads) a second; 0 (the default) is as many as the
   * gates ask. A walking character's pose gate can ask every frame; a mobile chip stalls on an upload onto a texture
   * in use.
   */
  readonly sortMaxPerSecond?: number;
}

/** The options as they stand after the defaults. */
export type WebglSkinOptionsInForce = Readonly<Required<WebglSkinOptions>>;

const SKIN_DEFAULTS: WebglSkinOptionsInForce = {
  skin: 'vertex',
  lazyFetch: true,
  shBands: 3,
  extentSigma: 2,
  minContribution: 0,
  drawScale: 1,
  leanOrderUpload: false,
  boneMask: 'all',
  maskMode: 'compact',
  swapBands: false,
  sortMaxPerSecond: 0,
  nearCutM: 0,
  poseHz: 0,
  streamLean: true,
  drawShape: 'full',
  discBelowPx: 220,
  maxPointPx: 0,
};
let skinDefaults: WebglSkinOptionsInForce = SKIN_DEFAULTS;

/**
 * The options every fallback skin made from now on starts with (a page sets them before its characters load;
 * `setSkinOptions` on a runtime changes one that is already drawn).
 *
 * @param options The fields to change; the rest keep the built-in defaults.
 * @returns The options now in force for new skins.
 * @example
 * ```ts
 * setWebglSkinDefaults({ skin: 'pass' });
 * ```
 */
export function setWebglSkinDefaults(options: WebglSkinOptions): WebglSkinOptionsInForce {
  skinDefaults = resolveSkinOptions(options, SKIN_DEFAULTS);
  return skinDefaults;
}

/**
 * Options over a base, fields left out keeping the base's.
 *
 * @param options The fields given.
 * @param base What they change.
 * @returns The whole set.
 */
export function resolveSkinOptions(
  options: WebglSkinOptions | undefined,
  base: WebglSkinOptionsInForce,
): WebglSkinOptionsInForce {
  return {
    skin: options?.skin ?? base.skin,
    lazyFetch: options?.lazyFetch ?? base.lazyFetch,
    shBands: options?.shBands ?? base.shBands,
    extentSigma: options?.extentSigma ?? base.extentSigma,
    minContribution: options?.minContribution ?? base.minContribution,
    drawScale: options?.drawScale ?? base.drawScale,
    leanOrderUpload: options?.leanOrderUpload ?? base.leanOrderUpload,
    boneMask: options?.boneMask ?? base.boneMask,
    maskMode: options?.maskMode ?? base.maskMode,
    swapBands: options?.swapBands ?? base.swapBands,
    sortMaxPerSecond: options?.sortMaxPerSecond ?? base.sortMaxPerSecond,
    nearCutM: options?.nearCutM ?? base.nearCutM,
    poseHz: options?.poseHz ?? base.poseHz,
    streamLean: options?.streamLean ?? base.streamLean,
    drawShape: options?.drawShape ?? base.drawShape,
    discBelowPx: options?.discBelowPx ?? base.discBelowPx,
    maxPointPx: options?.maxPointPx ?? base.maxPointPx,
  };
}

/** The named sets the levers and the speed test flip between (the skin's work); `'as is'` is today's way. */
export const SKIN_PRESETS = {
  'as is': { skin: 'vertex', lazyFetch: true, shBands: 3 },
  'one pass': { skin: 'pass', lazyFetch: true, shBands: 3 },
  'sorted stream': { skin: 'stream', lazyFetch: true, shBands: 3 },
  'sorted stream, colour 1 band': { skin: 'stream', lazyFetch: true, shBands: 1 },
  'one pass, colour 1 band': { skin: 'pass', lazyFetch: true, shBands: 1 },
  'as is, colour 1 band': { skin: 'vertex', lazyFetch: true, shBands: 1 },
  'as is, eager': { skin: 'vertex', lazyFetch: false, shBands: 3 },
} as const satisfies Record<
  string,
  Pick<WebglSkinOptionsInForce, 'skin' | 'lazyFetch' | 'shBands'>
>;

/** A preset's name. */
export type WebglSkinPreset = keyof typeof SKIN_PRESETS;

/** Every preset's name, in order (the speed test's list). */
export const SKIN_PRESET_NAMES_ALL = Object.keys(SKIN_PRESETS) as readonly WebglSkinPreset[];

/**
 * The presets a lever offers a person, in order: the colour-band cuts are out (on the Quest 2 the
 * flat lighting compromised the look for no frames), the eager fetch is the speed test's control only.
 */
export const SKIN_PRESET_NAMES = SKIN_PRESET_NAMES_ALL.filter(
  (name) => !name.includes('colour') && name !== 'as is, eager',
);

/**
 * The fill's named sets, a second lever beside the skin's (the two are independent: a fill preset leaves the skin's
 * fields as they are, and the other way round); `'off'` is today's picture.
 */
export const FILL_PRESETS = {
  off: { extentSigma: 2, minContribution: 0, drawScale: 1, maxPointPx: 0 },
  'tighter 1.7': { extentSigma: 1.7, minContribution: 0, drawScale: 1, maxPointPx: 0 },
  'tighter 1.5': { extentSigma: 1.5, minContribution: 0, drawScale: 1, maxPointPx: 0 },
  'faint dropped': { extentSigma: 2, minContribution: 1, drawScale: 1, maxPointPx: 0 },
  // the fragment cut the cost model asks for four heroes at 256 on a Quest 3: the square at 1.5 sigma (x 0.56), the
  // drawing buffer at 0.7 (x 0.49), the biggest points capped at 48 px: about 0.27 of the blended fragments
  'fill for 72': { extentSigma: 1.5, minContribution: 0, drawScale: 0.7, maxPointPx: 48 },
  'tighter 1.7, faint dropped': {
    extentSigma: 1.7,
    minContribution: 1,
    drawScale: 1,
    maxPointPx: 0,
  },
  'smaller buffer 0.7': { extentSigma: 2, minContribution: 0, drawScale: 0.7, maxPointPx: 0 },
  'smaller buffer 0.5': { extentSigma: 2, minContribution: 0, drawScale: 0.5, maxPointPx: 0 },
  'smaller buffer 0.7, tighter 1.7': {
    extentSigma: 1.7,
    minContribution: 0,
    drawScale: 0.7,
    maxPointPx: 0,
  },
} as const satisfies Record<
  string,
  Pick<WebglSkinOptionsInForce, 'extentSigma' | 'minContribution' | 'drawScale' | 'maxPointPx'>
>;

/** A fill preset's name. */
export type WebglFillPreset = keyof typeof FILL_PRESETS;

/** The fill presets' names, in the levers' order. */
export const FILL_PRESET_NAMES = Object.keys(FILL_PRESETS) as readonly WebglFillPreset[];
import { createBundleFaceMapper } from './faceMapper.js';
import { parseAosRig, type AosRigPack } from '../rig/gnm/gnmPack.js';
import { armAngleDeg, blendWeight, fadedCount, newLanes, ownLanes } from './corrective.js';
import {
  parseBindingShade,
  parseBindings,
  parseGaussianPly,
  type AosrigSplatBundle,
} from './format.js';
import {
  compactLipShade,
  lipShadeLayout,
  lipShadeTables,
  mouthOpeningOfHead,
  NO_LIP_SHADE,
  type LipShade,
  type LipShadeLayout,
  type LipShadeOpening,
} from './lipShade.js';
import { hiddenLanes } from './mouthHidden.js';
import { packGaussianChunk } from './packFast.js';
import { restVertices } from './mouth.js';
import {
  bandShapesFor,
  isHeadless,
  noFaceMapper,
  packRecords,
  parseCorrections,
  parseHiddenPoints,
  skinSourceOf,
  type AosrigCorrectiveState,
  type AosrigMouthHiddenState,
  type AosrigSplatRuntime,
} from './runtime.js';
import { jointReach, poseMovedPastGate, RECORD_FLOATS, SKIN_RULES } from './skinRules.js';
import {
  createWebglSkinInputs,
  harmonicsForTexture,
  headForTexture,
  RECORD_TEXELS,
  recordsForTexture,
  refillTexture,
  webglSkinSource,
  type WebglSkinTuning,
} from './webglSkinNodes.js';
import { workerSource, type WebglSkinWorkerInit } from './webglSkinWorker.js';
import { poseScheduler } from './poseSchedule.js';
import { drawCounts, type DrawCounts } from './drawCounts.js';
import {
  boneMaskDefault,
  boneMaskEdgeFor,
  boneMaskName,
  boneMaskWeights,
  compactByBoneMask,
  liveMaskWeights,
  upperArmCuts,
  type BoneMaskChoice,
} from './boneMask.js';

/**
 * The fallback's splat as this path drives it: `gameable/splat`'s `WebglSkinnedSplat`
 * (`createWebglSkinnedSplat`), structurally, so this package never imports the splat renderer
 * (see splatSink.ts). It holds one character alone.
 */
export interface WebglSkinTarget {
  /** Scene node the splats hang under. */
  readonly object3D: Object3D;
  /** Slots the sink holds: the points of the heaviest level it will take (`swapLevel`), never fewer than its own. */
  readonly capacity: number;
  /**
   * The fork's splat underneath, for its bounding sphere (the sort's depth range) and its instance count (the
   * draw stops after the kept points; nothing is drawn while the character is out of view).
   */
  readonly splat: {
    setAntialiased?(on: boolean): void;
    readonly boundingSphere: { center: Vector3; radius: number } | null;
    readonly geometry: { instanceCount: number };
  };
  /** Owner-supplied bounds. */
  setBoundingSphere(center: readonly [number, number, number], radius: number): void;
  /**
   * The records skinned in the vertex stage (fork edit 28, `setGaussianSource`); null draws from the four buffers
   * (`attributes()`). `attributesOnly`: the source reads nothing by index (the sorted stream).
   */
  setGaussianSource(
    builder: ReturnType<typeof webglSkinSource> | null,
    options?: { attributesOnly?: boolean },
  ): void;
  /**
   * The owner's draw order for the view it was sorted for (fork edit 29); `textureOnly` skips the buffer's upload
   * where the vertex stage reads the texture alone (`leanOrderUpload`).
   */
  setSortOrder(order: Uint32Array, camera: Camera, textureOnly?: boolean): void;
  /** Whether the view moved past the sort's threshold since the last order. */
  sortViewMoved(camera: Camera): boolean;
  /** The four buffers the vertex stage reads without a source, for the skin pass to write by transform feedback. */
  attributes(): {
    center: StorageBufferAttribute;
    covarianceA: StorageBufferAttribute;
    covarianceB: StorageBufferAttribute;
    color: StorageBufferAttribute;
  };
  /** The draw order as the vertex stage reads it (the node and the attribute behind it), for the sorted stream. */
  order(): { read: Node; attribute: StorageBufferAttribute };
  /** The fill switches (fork edits 39 to 41): the square's reach, the minimum contribution, the footprint cap. */
  setExtentShare(share: number): void;
  setMinimumContribution(pixels: number): void;
  setFootprintCapPx(px: number): void;
  /** The vertex stage that draws the points (fork edit 41): upstream's, or the cheap disc for a far character. */
  setDrawShape(shape: 'full' | 'disc'): void;
  /** The splat drawn into a smaller buffer and scaled up (`drawScale`), made once by the sink and kept. */
  lowResDraw(): WebglLowResDraw;
}

/** The small-buffer draw as this path drives it (`gameable/splat`'s `LowResDraw`, structurally). */
export interface WebglLowResDraw {
  /** The share of each eye's size the splat is drawn at (0.25 to 1; 1 steps aside). */
  setScale(scale: number): void;
  /** Whether the splat is drawn small this frame. */
  readonly active: boolean;
  /** The small target's size, pixels. */
  readonly size: { width: number; height: number };
  /** Draw the splat small for this frame's eyes; called from the character's update, before the frame's render. */
  renderBefore(camera: Camera): void;
  /** Free the targets and the triangle. */
  dispose(): void;
}

/** What the WebGL runtime measures, for the lab pages. */
export interface WebglSkinStats {
  /** Re-sorts asked of the worker, and how many were skipped because one was running. */
  sorts: number;
  sortsCoalesced: number;
  /** The last sort's time in the worker (posing every centre and binning), milliseconds. */
  lastSortMs: number;
  /** The last order's depth bins used (one = every depth outside the range: the index order, a see-through jumble). */
  lastSortBins: number;
  /** The last order's depth range, measured over the posed points in the view the order was made for. */
  lastSortRange: { near: number; far: number };
  /**
   * What this character costs the chip a frame, counted from the sizes: vertex-shader runs and texel fetches per
   * eye, transform-feedback points per pose, blended fragments per eye (the worker's area sample times the disc's
   * share). The eye's size in pixels is `eyePx` (set by the page; else the drawing buffer, halved across for two
   * eyes). Summed over the characters, these are the numbers a cost model fits.
   */
  counts: DrawCounts;
  /** The eye's size in pixels the fragment estimate uses, `[width, height]`; `[0, 0]` = the drawing buffer's. */
  eyePx: [number, number];
  /**
   * False while the character is wholly behind the eye or outside the view (its sphere, padded for the other eye,
   * against the eyes' frustum): nothing is posed, sorted, passed, uploaded or drawn for it then, and `lastSortBins`
   * and `lastSortRange` are the last order's, not this frame's. The first frame back in view sorts at once.
   */
  inView: boolean;
  /** The vertex stage drawing the points now ('full' or 'disc'; 'auto' resolves here). */
  drawShape: 'full' | 'disc';
  /**
   * Where a new runtime's time went, milliseconds on the main thread: the parse (bindings, ply, head), the pack
   * (records and harmonics, with the corrections), the bone mask (compaction or the live weights), the textures'
   * arrays, the worker's start to its ready, the first frame (the material's compile, the textures' upload, the
   * first order), the first pass, and the total from the call to the first frame drawn; `longestStepMs` is the
   * longest single slice the main thread held (a headset feels a slice over 20 ms).
   */
  /** The last live mask change's main-thread time, milliseconds (the weights, the texture's data, the message). */
  lastMaskSwapMs: number;
  /** The last `warmSkinVariants`: per variant the compile's milliseconds and whether its pass was built and run. */
  lastWarm: { mode: string; compileMs: number; passBuilt: boolean; passMs: number }[] | null;
  /**
   * The last `swapLevel`: its slices' milliseconds (parse, pack, mask, the textures' arrays, the worker's digest
   * off the main thread, the apply frame's own work), the total from the call to the new level drawn, the longest
   * single main-thread slice, and the points taken. Null before any.
   */
  lastSwap: {
    points: number;
    parseMs: number;
    packMs: number;
    maskMs: number;
    texturesMs: number;
    workerReadyMs: number;
    applyMs: number;
    totalMs: number;
    longestStepMs: number;
    /** The banded swap: bands copied and the longest one's milliseconds (0 without bands). */
    bands: number;
    bandMs: number;
  } | null;
  build: {
    parseMs: number;
    packMs: number;
    maskMs: number;
    texturesMs: number;
    workerReadyMs: number;
    firstFrameMs: number;
    firstPassMs: number;
    /**
     * The first draw of the sink, from the fork's before-render hook to its after-render hook: the material's node
     * build and the program's compile land here when the page did not warm them (`renderer.compileAsync`), and
     * the textures' upload always does. On the desk about 450 to 600 ms a material variant.
     */
    firstDrawMs: number;
    totalMs: number;
    longestStepMs: number;
  };
  /** The character's height on screen, pixels, estimated from its sphere each frame (what 'auto' decides by). */
  screenHeightPx: number;
  lastPoseMs: number;
  /** Head blends asked of the worker. */
  heads: number;
  lastHeadMs: number;
  /** Points drawn after the share lever (`setPointShare`): the kept count of the last order. */
  kept: number;
  /**
   * When the order is remade (`setSortMode`): `'pose'` when the pose moves past the gate or the view turns (the
   * rule); `'turn'` only when the view turns; `'slow'` when the view turns or every two seconds.
   */
  sortMode: 'pose' | 'turn' | 'slow' | 'frozen';
  /** Re-sorts asked of the worker in the last second, and the bytes uploaded for them and the head in that second. */
  sortsPerSecond: number;
  uploadBytesPerSecond: number;
  /** The bone mask: what was loaded (`applied`), what is wanted now, and the points kept of the package's. */
  mask: { applied: string; wanted: string; kept: number; of: number };
  /** Poses granted in the last second (the frames this character's pose moved), and frames drawn in it. */
  posesPerSecond: number;
  framesPerSecond: number;
  /** The share of points asked for, 0 to 1. */
  share: number;
  /** The main thread's own time in `render`, milliseconds, last frame. */
  lastMainMs: number;
  /** Sparse basis entries the worker digested. */
  basisEntries: number;
  /** Whether the worker has digested the head and answered. */
  ready: boolean;
  /** The skin options in force (`setSkinOptions`). */
  skinOptions: WebglSkinOptionsInForce;
  /** Skin passes run (the `'pass'` skin), and how long the main thread spent asking for the last one. */
  passes: number;
  lastPassMs: number;
  /** The pass's time on the card, milliseconds, where the renderer keeps a timer (`trackTimestamp`); else null. */
  passGpuMs: number | null;
  /** The small buffer the character is drawn into (`drawScale` under 1), pixels; null while drawn at full size. */
  lowRes: { width: number; height: number } | null;
  /** What asked for the last re-sort: the largest turn entry and place move (metres) since the order before. */
  lastGate: {
    rotation: number;
    placeM: number;
    view: boolean;
    joint: number;
    turnReachM: number;
    reachM: number;
    /** The view test's inputs (the headset log): the camera's inverse z row, its world z column, the splat's x axis, the last order's direction. */
    invZ?: number[];
    camZ?: number[];
    splatX?: number[];
    lastDir?: number[] | null;
  };
}

/** A WebGL character, as a game draws it: the runtime, its stats and the sink it draws through. */
export interface WebglAosrigSplat extends AosrigSplatRuntime {
  readonly stats: WebglSkinStats;
  /** A request for a new order when the view moved past the sort's threshold. */
  sortIfViewMoved(camera: Camera): void;
  /**
   * Change how the skin spends the chip's time, live: the material is rebuilt for the vertex stage or the pass.
   *
   * @param options The fields to change; the rest stay.
   * @returns The options now in force.
   */
  setSkinOptions(options: WebglSkinOptions): WebglSkinOptionsInForce;
  /**
   * Take another level of the same character (its package: another point count, the same rig, the same head) into
   * this runtime: the records and harmonics parsed and packed in slices (`pause` between them), the worker given
   * the new set, and, when its first order is in, the textures refilled and the counts switched in one frame. The
   * material and its programs stay (no node build, no compile: the stall of a fresh runtime); the old points keep
   * drawing with their last order until then. The sink's capacity bounds the levels this runtime can take: make
   * it for the heaviest level a page will show. `stats.lastSwap` says what the swap cost.
   *
   * @param bundle The level's package.
   * @param pause Awaited between slices of the main-thread work.
   * @returns Resolves when the new level is drawn; rejects when the level does not fit the sink or the head differs.
   */
  swapLevel(bundle: AosrigSplatBundle, pause?: () => Promise<void>): Promise<void>;
  /**
   * Warm the skin variants a page will switch between (`skin: 'vertex' | 'pass' | 'stream'`) once, behind its
   * loading screen, so the first switch of a Speed-up lever does not stall: each variant is taken in turn and drawn
   * by the page's own frames (the headset's own cameras: the only compile that counts), two frames each, and kept
   * (one material object a variant on the fork, one pass a variant here); a later `setSkinOptions` to a warmed
   * variant reassigns what was built and compiled. The options in force are restored at the end.
   *
   * @param modes The variants to warm (the current one is skipped).
   * @param nextFrame Resolves after the page's next drawn frame (e.g. an `engine:frame` listener).
   */
  warmSkinVariants(
    modes: readonly ('vertex' | 'pass' | 'stream')[],
    nextFrame: () => Promise<void>,
  ): Promise<void>;
  /**
   * Every point's posed centre through the CPU reference (`skinPoint`), for the last pose
   * rendered, xyz a point: the measurement's side of the parity check against the compute pass.
   *
   * @returns The centres, from the worker.
   */
  referenceCenters(): Promise<Float32Array>;
}

/**
 * The head pack's arrays the worker blends from, copied out of the pack so the transfer takes
 * nothing the main thread keeps.
 *
 * @param pack The parsed pack.
 * @returns The arrays and the numbers.
 */
function headForWorker(pack: AosRigPack): WebglSkinWorkerInit['head'] {
  const V = pack.vertexCount;
  const weightSum = new Float32Array(V);
  for (let v = 0; v < V; v++) {
    let s = 0;
    for (let k = 0; k < pack.maxInfluence; k++) s += pack.skinWeight[v * pack.maxInfluence + k];
    weightSum[v] = s;
  }
  return {
    vertexCount: V,
    coeffCount: pack.coeffCount,
    exprDim: pack.header.headExt.exprDim,
    neutral: new Float32Array(pack.neutral),
    basis: new Uint32Array(pack.basis),
    basisScale: new Float32Array(pack.basisScale),
    eyePositions: new Float32Array(pack.eyePositions),
    eyeWeights: new Float32Array(pack.eyeWeights),
    stitch: pack.stitchLocal ? new Float32Array(pack.stitchLocal) : null,
    bind: new Float32Array(pack.bindTransform),
    weightSum,
  };
}

/**
 * The head the worker blends for a character without one (a creature): one vertex at the origin,
 * no coefficients, no eyes; nothing reads it.
 *
 * @returns The arrays and the numbers.
 */
function noHeadForWorker(): WebglSkinWorkerInit['head'] {
  return {
    vertexCount: 1,
    coeffCount: 0,
    exprDim: 0,
    neutral: new Float32Array(3),
    basis: new Uint32Array(1),
    basisScale: new Float32Array(1),
    eyePositions: new Float32Array(6),
    eyeWeights: new Float32Array(2),
    stitch: null,
    bind: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    weightSum: new Float32Array(1),
  };
}

/**
 * Bind a package to its rig on the WebGL fallback: the records in textures, the skin in the
 * vertex stage, the order from a worker. The same interface as `createAosrigSplat`.
 *
 * @param options The package, its rig, the renderer and the splat to draw through.
 * @returns The runtime; call `render` after the body animator updates.
 * @example
 * ```ts
 * const splat = createWebglSkinnedSplat(renderer, { capacity: d.splatCount, colorSpace: 'srgb' });
 * const character = await createWebglAosrigSplat({ bundle, rig, renderer, splat });
 * character.render(expression, [0, 0, 0, 0], camera);
 * ```
 */
export async function createWebglAosrigSplat(options: {
  bundle: AosrigSplatBundle;
  rig: Object3D;
  renderer: WebGPURenderer;
  splat: WebglSkinTarget;
  /** Awaited between slices of the build's main-thread work. */
  pause?: () => Promise<void>;
  /** How the skin spends the chip's time; the module's defaults (`setWebglSkinDefaults`) when omitted. */
  skin?: WebglSkinOptions;
}): Promise<WebglAosrigSplat> {
  const { bundle, rig, splat, renderer } = options,
    d = bundle.descriptor;
  const requiredFile = (name: string): Uint8Array => {
    const bytes = bundle.files.get(name);
    if (!bytes) throw new Error(`aosrig-splat: missing ${name}`);
    return bytes;
  };
  // the build's clock: each slice of main-thread work timed, the longest noted (a headset feels one over 20 ms)
  const buildStart = performance.now();
  let sliceStart = buildStart;
  let longestStepMs = 0;
  const slice = (): number => {
    const t = performance.now();
    const ms = t - sliceStart;
    sliceStart = t;
    longestStepMs = Math.max(longestStepMs, ms);
    return ms;
  };
  const bindings = parseBindings(requiredFile('bindings.bin'), d);
  // A video-trained character's lip seam and contact shadow (lipShade.ts), after the records: its tables in a
  // texture, the rule in the vertex stage; compacted with the rows when a bone mask compacts them.
  let shade: LipShade | null = parseBindingShade(requiredFile('bindings.bin'), d);
  /** The tables and their layout for the inputs (`createWebglSkinInputs`), or none. */
  const shadeFor = (
    s: LipShade | null,
  ): { floats: Float32Array; words: number; layout: LipShadeLayout } | undefined => {
    if (!s) return undefined;
    const t = lipShadeTables(s, 'floats');
    return { floats: t.floats, words: t.offsets.words, layout: lipShadeLayout(s, t.offsets, 0) };
  };
  const ply = parseGaussianPly(requiredFile('character.ply'), d.splatCount);
  const parseMs = slice();
  await options.pause?.();
  sliceStart = performance.now();
  const corrections = parseCorrections(bundle);
  const extraPoints = corrections.reduce((n, c) => n + c.points, 0);
  const hidden = parseHiddenPoints(bundle);
  const skinSource = skinSourceOf(bundle, rig);
  const jointBones = skinSource.bones;
  if (jointBones.length > SKIN_RULES.maxBones)
    throw new Error(
      `aosrig-splat: ${String(jointBones.length)} joints; the skin carries ${String(SKIN_RULES.maxBones)}`,
    );
  // A package without a registered head (a creature) has no head pack: one empty vertex stands in.
  const pack = isHeadless(d) ? null : parseAosRig(requiredFile('head.aosrig'));
  if (pack && pack.vertexCount !== d.headVertexCount)
    throw new Error(
      `aosrig-splat: head pack has ${String(pack.vertexCount)} vertices, the package says ${String(d.headVertexCount)}`,
    );
  const headVertices = pack ? pack.vertexCount : 1;
  await options.pause?.();
  const mapper = pack ? createBundleFaceMapper(bundle, pack.header.headExt) : noFaceMapper();
  const controls = new Float32Array(mapper.dim);
  const headExt = new Float32Array(pack ? pack.header.headExt.dim : 0);

  // The records: the character's own, then the corrections' new points, as the compute pass has them.
  const total = d.splatCount + extraPoints;
  let count = total;
  let records: Float32Array<ArrayBuffer> = new Float32Array(count * RECORD_FLOATS);
  let shCount = 0;
  let harmonics: Float32Array<ArrayBuffer> = new Float32Array(1);
  // The mask at load: the character's own option, else the skin defaults' when they name one, else the mask every
  // runtime shares (`setBoneMaskDefault`, which the WebGPU path reads too).
  const maskAtLoad: BoneMaskChoice =
    options.skin?.boneMask ??
    (skinDefaults.boneMask !== 'all' ? skinDefaults.boneMask : boneMaskDefault());
  const skinAtLoad = resolveSkinOptions(options.skin, {
    ...skinDefaults,
    boneMask: maskAtLoad,
    // the arms preset keeps a hand's breadth clear of the eyes unless the page says otherwise
    nearCutM:
      options.skin?.nearCutM ??
      (maskAtLoad === 'arms and hands' && skinDefaults.nearCutM === 0
        ? 0.2
        : skinDefaults.nearCutM),
  });
  {
    const own = await packRecords(ply, bindings, d.plyToCharacter, 0, d.splatCount, options.pause);
    ownLanes(own.records, 0, d.splatCount, corrections);
    hiddenLanes(own.records, 0, d.splatCount, hidden);
    records.set(own.records, 0);
    shCount = own.shCount;
    if (shCount > 0) {
      harmonics = new Float32Array(count * shCount);
      harmonics.set(own.sh, 0);
    }
    let extraStart = d.splatCount;
    corrections.forEach((c, index) => {
      if (!c.ply || !c.bindings) return;
      const part = packGaussianChunk(c.ply, c.bindings, d.plyToCharacter, 0, c.points);
      newLanes(part.records, c.points, index, c.pointsSide);
      records.set(part.records, extraStart * RECORD_FLOATS);
      if (shCount > 0 && part.shCount === shCount) harmonics.set(part.sh, extraStart * shCount);
      extraStart += c.points;
    });
  }
  const packMs = slice();
  await options.pause?.();
  sliceStart = performance.now();
  // the joints' rest places (the character's space), for the cut along each upper arm
  const restPlaces = new Float32Array(jointBones.length * 3);
  {
    rig.updateWorldMatrix(true, true);
    const rigInverse = new Matrix4().copy(rig.matrixWorld).invert();
    const at = new Vector3();
    jointBones.forEach((bone, j) => {
      at.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(rigInverse);
      restPlaces[j * 3] = at.x;
      restPlaces[j * 3 + 1] = at.y;
      restPlaces[j * 3 + 2] = at.z;
    });
  }
  /** The live mask's weights for a choice (the whole set, every point). */
  const liveMaskFor = (
    choice: BoneMaskChoice,
    from: Float32Array,
    n: number = count,
  ): ReturnType<typeof liveMaskWeights> =>
    liveMaskWeights(
      from,
      n,
      boneMaskWeights(d.jointNames, choice),
      boneMaskEdgeFor(choice),
      choice === 'arms and hands' ? upperArmCuts(d.jointNames) : [],
      restPlaces,
    );
  const liveMode = skinAtLoad.maskMode === 'live';
  // The live mask keeps the records on this side too (the worker gets the originals), for the next mask's weights.
  let maskRecords: Float32Array | null = null;
  let liveMask: ReturnType<typeof liveMaskWeights> | null = null;
  if (liveMode) {
    maskRecords = new Float32Array(records);
    liveMask = liveMaskFor(skinAtLoad.boneMask, records);
  }
  // The bone mask, compacted: the points bound mainly to the chosen bones kept in a compact set, the rest gone.
  if (!liveMode && skinAtLoad.boneMask !== 'all') {
    const cuts = skinAtLoad.boneMask === 'arms and hands' ? upperArmCuts(d.jointNames) : [];
    const masked = compactByBoneMask(
      records,
      harmonics,
      shCount,
      count,
      boneMaskWeights(d.jointNames, skinAtLoad.boneMask),
      boneMaskEdgeFor(skinAtLoad.boneMask),
      cuts,
      restPlaces,
    );
    records = masked.records as Float32Array<ArrayBuffer>;
    harmonics = shCount > 0 ? (masked.harmonics as Float32Array<ArrayBuffer>) : harmonics;
    count = masked.count;
    if (shade) shade = compactLipShade(shade, masked.kept);
  }
  const maskMs = slice();
  // the banded swap's regions: row-aligned, each the sink's capacity
  const rowTexels = 2048;
  const recordRegionTexels = Math.ceil((splat.capacity * RECORD_TEXELS) / rowTexels) * rowTexels;
  const harmonicRegionTexels =
    shCount > 0 ? Math.ceil((splat.capacity * Math.ceil(shCount / 4)) / rowTexels) * rowTexels : 0;
  /** The region the current level sits in (0 or 1) under the banded swap. */
  let activeRegion = 0;
  const restHead = pack ? new Float32Array(restVertices(pack)) : new Float32Array(3);
  const bandShapes = bandShapesFor(hidden, ply);
  const inputs = createWebglSkinInputs({
    records,
    count,
    harmonics,
    shCount,
    restHead,
    vertexCount: headVertices,
    bandShapes,
    rules: SKIN_RULES,
    maskWeights: liveMask ? liveMask.weights : null,
    recordTexels: skinAtLoad.swapBands ? 2 * recordRegionTexels : 0,
    harmonicTexels: skinAtLoad.swapBands ? 2 * harmonicRegionTexels : 0,
    ...(shade ? { shade: shadeFor(shade) } : {}),
  });
  /** The lips' inner edges for the mouth's opening, read off each head the worker blends. */
  let shadeOpen: LipShadeOpening | null = shade?.open ?? null;
  const openNow = new Float32Array(2);
  const texturesMs = slice();
  await options.pause?.();
  sliceStart = performance.now();
  splat.setBoundingSphere(d.bounds.center, d.bounds.radius);
  // The draw stops after this character's own points from the first frame: a sink made bigger than them (a page
  // sizing it for a heavier level it will swap in) drew its whole capacity until the first order arrived.
  splat.splat.geometry.instanceCount = count;

  // The worker: the head's blend and the draw order. Its source is the rules' own text.
  const stats: WebglSkinStats = {
    kept: count,
    share: 1,
    sortMode: 'pose',
    sorts: 0,
    sortsCoalesced: 0,
    lastSortMs: 0,
    lastSortBins: 0,
    lastSortRange: { near: 0, far: 0 },
    counts: {
      vertexRunsPerEye: 0,
      vertexWorkPerEye: 0,
      texelFetchesPerEye: 0,
      transformFeedbackPoints: 0,
      blendedFragmentsPerEye: 0,
      areaPxPerEye: 0,
    },
    eyePx: [0, 0],
    screenHeightPx: 0,
    inView: true,
    drawShape: 'full',
    lastMaskSwapMs: 0,
    lastWarm: null,
    lastSwap: null,
    build: {
      parseMs: 0,
      packMs: 0,
      maskMs: 0,
      texturesMs: 0,
      workerReadyMs: 0,
      firstFrameMs: 0,
      firstPassMs: 0,
      firstDrawMs: 0,
      totalMs: 0,
      longestStepMs: 0,
    },
    lastPoseMs: 0,
    heads: 0,
    lastHeadMs: 0,
    lastMainMs: 0,
    basisEntries: 0,
    ready: false,
    skinOptions: skinAtLoad,
    sortsPerSecond: 0,
    uploadBytesPerSecond: 0,
    posesPerSecond: 0,
    framesPerSecond: 0,
    mask: {
      applied: boneMaskName(skinAtLoad.boneMask),
      wanted: boneMaskName(skinAtLoad.boneMask),
      ...(liveMask ? { kept: liveMask.kept, of: count } : {}),
      kept: count,
      of: total,
    },
    passes: 0,
    lastPassMs: 0,
    passGpuMs: null,
    lowRes: null,
    lastGate: { rotation: 0, placeM: 0, view: false, joint: -1, turnReachM: 0, reachM: 0 },
  };

  // The skin, where the options put it: the draw's vertex stage (a gaussian source on the sink), or a pass of its
  // own that writes the sink's four buffers once a frame (the same source, read at the point's own index).
  let passNode: ComputeNode | null = null;
  /** The pass may run once this attribute has its texture (the draw's shader build pads the arrays then). */
  let passGate: { pbo?: unknown } | null = null;
  /** The sorted stream's pass, made once the order's texture exists (null until then). */
  let buildPass: (() => ComputeNode | null) | null = null;
  /** The lean stream's own order texture (R32UI, the records' width), written on every order; null otherwise. */
  let ownOrder: DataTexture | null = null;
  const ORDER_WIDTH = 2048;
  /** The sorted stream's four per-instance attributes, made once and kept (count x vec4 each). */
  let stream: {
    center: StorageInstancedBufferAttribute;
    covA: StorageInstancedBufferAttribute;
    covB: StorageInstancedBufferAttribute;
    color: StorageInstancedBufferAttribute;
  } | null = null;
  /** One gaussian source a tuning (the same function object again, so the fork gives back the nodes it built). */
  const sources = new Map<string, ReturnType<typeof webglSkinSource>>();
  const sourceFor = (tuning: WebglSkinTuning): ReturnType<typeof webglSkinSource> => {
    const key = `${String(tuning.lazyFetch)}|${String(tuning.shBands)}`;
    let source = sources.get(key);
    if (source === undefined) {
      source = webglSkinSource(inputs, SKIN_RULES, tuning);
      sources.set(key, source);
    }
    return source;
  };
  /** The passes built, by variant: kept so a switch back runs the pass three already compiled. */
  const passes = new Map<string, ComputeNode>();
  const applySkin = (): void => {
    const o = stats.skinOptions;
    const tuning = { lazyFetch: o.lazyFetch, shBands: o.shBands };
    const variantKey = `${o.skin}|${String(o.lazyFetch)}|${String(o.shBands)}|${String(o.streamLean)}`;
    if (o.skin === 'stream') {
      // The pass in draw order: slot i poses the point the order puts at i, into instanced attributes the draw reads.
      // at the sink's capacity, so a level swap (swapLevel) needs no new attributes and no rebuild
      stream ??= {
        center: new StorageInstancedBufferAttribute(new Float32Array(splat.capacity * 4), 4),
        covA: new StorageInstancedBufferAttribute(new Float32Array(splat.capacity * 4), 4),
        covB: new StorageInstancedBufferAttribute(new Float32Array(splat.capacity * 4), 4),
        color: new StorageInstancedBufferAttribute(new Float32Array(splat.capacity * 4), 4),
      };
      const order = splat.order();
      const lean = o.streamLean;
      if (lean && ownOrder === null) {
        const rows = Math.max(1, Math.ceil(splat.capacity / ORDER_WIDTH));
        ownOrder = new DataTexture(
          new Uint32Array(ORDER_WIDTH * rows),
          ORDER_WIDTH,
          rows,
          RedIntegerFormat,
          UnsignedIntType,
        );
        ownOrder.minFilter = NearestFilter;
        ownOrder.magFilter = NearestFilter;
        ownOrder.generateMipmaps = false;
        ownOrder.flipY = false;
        ownOrder.unpackAlignment = 1;
        ownOrder.needsUpdate = true;
      }
      // the gate: the fork's order texture when the fork draws from it, the skin's own (always there) when lean
      passGate = lean ? { pbo: ownOrder } : (order.attribute as { pbo?: DataTexture });
      const writeCenter = storage(stream.center, 'vec4', splat.capacity);
      const writeCovA = storage(stream.covA, 'vec4', splat.capacity);
      const writeCovB = storage(stream.covB, 'vec4', splat.capacity);
      const writeColor = storage(stream.color, 'vec4', splat.capacity);
      // The pass itself is made on the first frame the order has its texture: on the fallback every storage node a
      // compute touches becomes a transform-feedback output (the chip allows four, the four written here), so the
      // order is read as the texture the fallback serves it through, which exists once the draw's shader is built.
      const tuningNow = tuning;
      buildPass = () => {
        const kept = passes.get(variantKey);
        if (kept !== undefined) return kept;
        const pbo = lean ? ownOrder : (order.attribute as { pbo?: DataTexture }).pbo;
        if (pbo === undefined || pbo === null) return null;
        const source = sourceFor(tuningNow);
        const width = uint(pbo.image.width);
        const pass = Fn(() => {
          const i = instanceIndex;
          const texel = textureLoad(
            pbo,
            ivec2(int(i.mod(width)), int(i.div(width))),
            int(0),
          ) as unknown as Node<'uvec4'>;
          const point = uint(texel.x).toVar('streamPoint');
          const s = source({ index: point, localCameraPosition: inputs.camera as unknown as Node });
          writeCenter.element(instanceIndex).assign(vec4(s.center as Node<'vec3'>, 0));
          writeCovA.element(instanceIndex).assign(s.covA);
          writeCovB.element(instanceIndex).assign(s.covB);
          writeColor.element(instanceIndex).assign(s.color);
        });
        const made = (pass() as unknown as { compute(count: number): ComputeNode }).compute(count);
        passes.set(variantKey, made);
        return made;
      };
      passNode = buildPass();
      const asAttribute = (w: unknown): Node<'vec4'> =>
        (w as { toAttribute(): Node<'vec4'> }).toAttribute();
      splat.setGaussianSource(
        () => ({
          center: asAttribute(writeCenter).xyz,
          covA: asAttribute(writeCovA),
          covB: asAttribute(writeCovB),
          color: asAttribute(writeColor),
        }),
        { attributesOnly: lean },
      );
    } else if (o.skin === 'pass') {
      buildPass = null;
      splat.setGaussianSource(null);
      const attrs = splat.attributes();
      passGate = attrs.center as { pbo?: unknown };
      const kept = passes.get(variantKey);
      if (kept !== undefined) {
        passNode = kept;
        return;
      }
      const source = sourceFor(tuning);
      const writeCenter = storage(attrs.center, 'vec4', count);
      const writeCovA = storage(attrs.covarianceA, 'vec4', count);
      const writeCovB = storage(attrs.covarianceB, 'vec4', count);
      const writeColor = storage(attrs.color, 'uint', count);
      // The point's index is the vertex's: three's WebGL backend runs a compute over plain storage attributes as
      // one point per vertex (`gl_VertexID`); `instanceIndex` is `gl_InstanceID` there, 0 for every point (the first
      // try drew point 0 a hundred and forty-five thousand times: one dot).
      const pass = Fn(() => {
        const s = source({
          index: vertexIndex,
          localCameraPosition: inputs.camera as unknown as Node,
        });
        writeCenter.element(vertexIndex).assign(vec4(s.center as Node<'vec3'>, 0));
        writeCovA.element(vertexIndex).assign(s.covA);
        writeCovB.element(vertexIndex).assign(s.covB);
        writeColor.element(vertexIndex).assign(packUnorm4x8(s.color));
      });
      passNode = (pass() as unknown as { compute(count: number): ComputeNode }).compute(count);
      passes.set(variantKey, passNode);
    } else {
      passNode = null;
      passGate = null;
      buildPass = null;
      splat.setGaussianSource(sourceFor(tuning));
    }
  };
  applySkin();
  // The fill switches: uniforms on the sink and the small-buffer helper; nothing rebuilt.
  let lowRes: WebglLowResDraw | null = null;
  const applyFill = (): void => {
    const o = stats.skinOptions;
    inputs.nearCut.value = Math.max(0, o.nearCutM);
    splat.setExtentShare(Math.max(0.25, Math.min(1, o.extentSigma / 2)));
    splat.setMinimumContribution(Math.max(0, o.minContribution));
    splat.setFootprintCapPx(Math.max(0, o.maxPointPx));
    if (o.drawScale < 1 || lowRes !== null) {
      lowRes ??= splat.lowResDraw();
      // the helper itself, for a test's pixel reads (not part of the stats' numbers)
      (stats as unknown as { lowResDraw?: unknown }).lowResDraw = lowRes;
      lowRes.setScale(o.drawScale);
    }
  };
  applyFill();
  const workerUrl = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  URL.revokeObjectURL(workerUrl);
  const init: WebglSkinWorkerInit = {
    count,
    records,
    rules: SKIN_RULES,
    restHead,
    bandShapes,
    head: pack ? headForWorker(pack) : noHeadForWorker(),
  };
  // a copy of the records stays on this side until the first frame gives the joints' places for the re-sort gate's
  // reach; the worker gets the records themselves
  let recordsForReach: Float32Array | null = new Float32Array(records);
  // the first draw's time, around the fork's own hooks (the build and compile of the material land in it)
  {
    const fork = splat.splat as unknown as {
      onBeforeRender: (...args: unknown[]) => void;
      onAfterRender: (...args: unknown[]) => void;
    };
    const before = fork.onBeforeRender;
    let drawStart = 0;
    let firstDrawDone = false;
    fork.onBeforeRender = function (this: unknown, ...args: unknown[]) {
      drawStart = performance.now();
      before.apply(this, args);
    };
    fork.onAfterRender = () => {
      if (firstDrawDone) return;
      firstDrawDone = true;
      stats.build.firstDrawMs = performance.now() - drawStart;
      stats.build.longestStepMs = Math.max(stats.build.longestStepMs, stats.build.firstDrawMs);
    };
  }
  const workerPostedAt = performance.now();
  worker.postMessage({ init }, [
    records.buffer,
    init.head.basis.buffer,
    init.head.neutral.buffer,
    init.head.eyeWeights.buffer,
  ]);
  if (liveMask) worker.postMessage({ mask: liveMask.keep });
  stats.build.parseMs = parseMs;
  stats.build.packMs = packMs;
  stats.build.maskMs = maskMs;
  stats.build.texturesMs = texturesMs;
  stats.build.longestStepMs = longestStepMs;

  const matrices = new Float32Array(SKIN_RULES.maxBones * 16);
  const sortedFor = new Float32Array(SKIN_RULES.maxBones * 16);
  const places = new Float32Array(SKIN_RULES.maxBones * 3);
  const sortedPlaces = new Float32Array(SKIN_RULES.maxBones * 3);
  const placeAt = new Vector3();
  let reach: Float32Array | null = null;
  const params = new Float32Array(16);
  let sortBusy = false;
  let sortWanted = false;
  let lastSortAt = 0;
  const requestDir = new Vector3(0, 0, 1);
  const checkView = new Matrix4();
  const checkDir = new Vector3();
  /** The view matrix sorting uses: the eyes' in a headset (`userData.xrView`), else the camera's inverse. */
  const viewInverseOf = (c: Camera): Matrix4 =>
    (c.userData.xrView as Matrix4 | undefined) ?? c.matrixWorldInverse;
  // The order is the sink's capacity long (the fork asks it so); the worker fills the first `count` entries.
  let sortOrderBuffer: Uint32Array | null = new Uint32Array(splat.capacity);
  // The second's counters: re-sorts and the bytes they and the head sent up.
  let secondStart = 0;
  let sortsInSecond = 0;
  let bytesInSecond = 0;
  let posesInSecond = 0;
  let framesInSecond = 0;
  const schedule = poseScheduler();
  const poseKey = `skin-${String(Math.random()).slice(2, 10)}`;
  const eyeAt = new Vector3();
  const sphereAt = new Vector3();
  /** The eyes' world matrix this frame: the inverse of the view the order is made with. */
  const eyeWorld = new Matrix4();
  /** The splat-to-eyes view, inverted: where the eyes are in the splat's own space. */
  const viewInverse = new Matrix4();
  const countUpload = (bytes: number): void => {
    bytesInSecond += bytes;
  };
  let headBusy = false;
  let headWanted = false;
  let headBuffer: Float32Array | null = new Float32Array(headVertices * 3);
  let headSentAt = 0;
  let lastCamera: Camera | null = null;
  let disposed = false;
  const view = new Float32Array(16);
  const viewMatrix = new Matrix4();

  const requestHead = (): void => {
    if (disposed || !stats.ready) return;
    if (headBusy || headBuffer === null) {
      headWanted = true;
      return;
    }
    headBusy = true;
    headWanted = false;
    headSentAt = performance.now();
    stats.heads++;
    const buffer = headBuffer;
    headBuffer = null;
    worker.postMessage({ head: true, headExt, buffer }, [buffer.buffer]);
  };

  /** Whether the cap on re-sorts a second holds this one back. */
  const throttledNow = (nowMs: number): boolean => {
    const maxPerSecond = stats.skinOptions.sortMaxPerSecond;
    return maxPerSecond > 0 && nowMs - lastSortAt < 1000 / maxPerSecond;
  };
  /**
   * The view test against the direction the last order was asked for, with the eyes' view where a headset shows
   * the scene (`camera.userData.xrView`, kept by the xr module), else the camera's own.
   */
  const viewTurned = (camera: Camera): boolean => {
    if (stats.sortMode === 'frozen') return false;
    checkView.multiplyMatrices(viewInverseOf(camera), splat.object3D.matrixWorld);
    const ce = checkView.elements;
    checkDir.set(ce[2], ce[6], ce[10]).normalize();
    return checkDir.dot(requestDir) < SORT_DIRECTION_THRESHOLD;
  };

  /** The last area sample from the worker (square pixels per eye at the sort's view). */
  let lastAreaPx = 0;
  /** A level swap in flight: the new set's arrays, applied on the first order the worker makes of it. */
  interface PendingSwap {
    recordsTex: Float32Array;
    harmonicsTex: Uint16Array | Float32Array | null;
    count: number;
    liveMask: ReturnType<typeof liveMaskWeights> | null;
    maskRecords: Float32Array | null;
    recordsForReach: Float32Array;
    headRestTex: Float32Array;
    bounds: { center: readonly [number, number, number]; radius: number };
    parseMs: number;
    packMs: number;
    maskMs: number;
    texturesMs: number;
    longestStepMs: number;
    start: number;
    workerPostedAt: number;
    workerReadyMs: number;
    ready: boolean;
    /** The banded swap: the new level sits in the other region once its bands are copied. */
    banded: boolean;
    bandsDone: boolean;
    /** A new-set order that came before the bands were done, kept for the apply. */
    heldOrder: Uint32Array | null;
    heldKept: number;
    bands: number;
    bandMs: number;
    /** The new set's lip shade tables and layout (`shadeFor`), or none, and its opening's edges. */
    shade: { floats: Float32Array; words: number; layout: LipShadeLayout } | null;
    shadeOpen: LipShadeOpening | null;
    resolve: () => void;
    reject: (error: Error) => void;
  }
  let pendingSwap: PendingSwap | null = null;
  /**
   * Copy a band of rows of a level's texture array into a region of the texture on the GPU, through the backend's
   * texture-to-texture copy from a data texture (its data goes straight to `texSubImage2D`): no whole upload, and
   * the texture object the material reads stays as it is. The texture's CPU image is left stale on purpose: a
   * `needsUpdate` would upload it whole and undo the bands.
   */
  const copyBand = (
    texture: DataTexture,
    data: Float32Array | Uint16Array,
    rowStart: number,
    rows: number,
    dstRow: number,
    half: boolean,
  ): void => {
    const floats = rows * rowTexels * 4;
    const slice = data.subarray(rowStart * rowTexels * 4, rowStart * rowTexels * 4 + floats);
    let padded: Float32Array | Uint16Array = slice;
    if (slice.length < floats) {
      padded = half ? new Uint16Array(floats) : new Float32Array(floats);
      padded.set(slice);
    }
    const band = new DataTexture(
      padded,
      rowTexels,
      rows,
      RGBAFormat,
      half ? HalfFloatType : FloatType,
    );
    band.minFilter = NearestFilter;
    band.magFilter = NearestFilter;
    band.generateMipmaps = false;
    band.flipY = false;
    band.unpackAlignment = 1;
    band.needsUpdate = true;
    bandAt.set(0, dstRow);
    renderer.copyTextureToTexture(band, texture, null, bandAt);
    band.dispose();
  };
  const bandAt = new Vector2();
  /** The apply of a swap whose set is in place: the bases flipped (banded) or the textures refilled, the counts switched. */
  const applySwap = (p: PendingSwap, order: Uint32Array | null, kept: number): void => {
    const a0 = performance.now();
    try {
      if (p.banded) {
        activeRegion = 1 - activeRegion;
        inputs.recordBase.value = activeRegion * recordRegionTexels;
        inputs.harmonicBase.value = activeRegion * harmonicRegionTexels;
      } else {
        refillTexture(inputs.records, p.recordsTex, p.count * RECORD_TEXELS);
        if (inputs.harmonics !== null && p.harmonicsTex !== null)
          refillTexture(inputs.harmonics, p.harmonicsTex, p.count * Math.ceil(shCount / 4));
      }
      // the rest head carries the band shapes too, whose count may differ by level: refilled, not overwritten
      refillTexture(inputs.headRest, p.headRestTex, p.headRestTex.length / 4);
      if (inputs.maskWeight !== null && p.liveMask !== null)
        refillTexture(inputs.maskWeight, p.liveMask.weights, p.count, 1);
      // the lip shade's tables are the set's own (a level carries none): refilled, its layout switched
      refillTexture(
        inputs.shade,
        p.shade?.floats ?? new Float32Array(4),
        Math.max(1, Math.ceil((p.shade?.words ?? 0) / 4)),
      );
      inputs.shadeLayout.value = p.shade?.layout ?? NO_LIP_SHADE;
      shadeOpen = p.shadeOpen;
      inputs.open.set(0, 0, 0, 0);
    } catch (error) {
      p.reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    count = p.count;
    liveMask = p.liveMask;
    maskRecords = p.maskRecords;
    recordsForReach = p.recordsForReach;
    reach = null;
    splat.setBoundingSphere(p.bounds.center, p.bounds.radius);
    for (const keptPass of passes.values()) {
      const node = keptPass as unknown as { count: number; updateDispatchCount?: () => void };
      node.count = count;
      node.updateDispatchCount?.();
    }
    stats.mask = { ...stats.mask, kept: p.liveMask ? p.liveMask.kept : count, of: count };
    if (order !== null) applyOrder(order, kept);
    const applyMs = performance.now() - a0;
    stats.lastSwap = {
      points: count,
      parseMs: p.parseMs,
      packMs: p.packMs,
      maskMs: p.maskMs,
      texturesMs: p.texturesMs,
      workerReadyMs: p.workerReadyMs,
      applyMs,
      totalMs: performance.now() - p.start,
      longestStepMs: Math.max(p.longestStepMs, applyMs),
      bands: p.bands,
      bandMs: p.bandMs,
    };
    p.resolve();
  };
  /**
   * The draw shape in force: the option's, or under 'auto' by the character's height on screen (pixels) with a
   * 15 % band either side of `discBelowPx`; null = the option changed, decide from the option alone.
   */
  const applyDrawShape = (heightPx: number | null): void => {
    const o = stats.skinOptions;
    let shape: 'full' | 'disc';
    if (o.drawShape === 'auto') {
      if (heightPx === null) shape = stats.drawShape;
      else if (heightPx < o.discBelowPx * 0.85) shape = 'disc';
      else if (heightPx > o.discBelowPx * 1.15) shape = 'full';
      else shape = stats.drawShape;
    } else shape = o.drawShape;
    if (shape === stats.drawShape) return;
    stats.drawShape = shape;
    splat.setDrawShape(shape);
  };
  applyDrawShape(null);
  /** The view test for a character out of view: the eyes' frustum and the character's sphere, padded. */
  const frustum = new Frustum();
  const projectionView = new Matrix4();
  const worldSphere = new Sphere();
  const objectScale = new Vector3();
  /** True after frames out of view: the first frame back sorts and poses whatever the gates say. */
  let returning = false;
  const drawingSize = new Vector2();
  /** The eye's size in pixels: the page's, else the drawing buffer (halved across under a headset's two eyes). */
  const eyeSize = (camera: Camera): [number, number] => {
    if (stats.eyePx[0] > 0 && stats.eyePx[1] > 0) return stats.eyePx;
    const size = renderer.getDrawingBufferSize(drawingSize);
    const twoEyes = camera.userData.xrView !== undefined;
    return [twoEyes ? size.x / 2 : size.x, size.y];
  };

  const requestSort = (camera: Camera): void => {
    if (disposed || !stats.ready) return;
    if (sortBusy || sortOrderBuffer === null) {
      sortWanted = true;
      stats.sortsCoalesced++;
      return;
    }
    sortBusy = true;
    sortWanted = false;
    sortedFor.set(matrices);
    sortedPlaces.set(places);
    lastCamera = camera;
    // the fork's own depth range: the sphere in view, near to far
    const object = splat.object3D;
    object.updateWorldMatrix(true, false);
    viewMatrix.multiplyMatrices(viewInverseOf(camera), object.matrixWorld);
    // The direction this order is made for, kept for the order's arrival: the camera may be elsewhere by then (in a
    // headset the head's pose and a game's own camera writes alternate within a frame), and the fork's view test
    // must compare against the direction the order was asked for, or it asks again every frame.
    const ve = viewMatrix.elements;
    requestDir.set(ve[2], ve[6], ve[10]).normalize();
    viewMatrix.toArray(view);
    // The depth range is the worker's: measured over the points AS POSED in this very view (never a sphere around
    // the object at rest, and never the camera's own inverse: both left every depth outside the range on a headset,
    // the bins clamped to one and the order came back as the file's index order, a see-through jumble).
    stats.sorts++;
    sortsInSecond++;
    lastSortAt = performance.now();
    const order = sortOrderBuffer;
    sortOrderBuffer = null;
    // the eye for the area sample: the focal length in pixels from the projection and the eye's height
    const eye = eyeSize(camera);
    const focalPx = 0.5 * eye[1] * camera.projectionMatrix.elements[5];
    worker.postMessage(
      {
        sort: true,
        bones: matrices,
        params,
        view,
        order,
        share: stats.share,
        focalPx,
        eyeW: eye[0],
        eyeH: eye[1],
        extentScale: Math.max(0.25, Math.min(1, stats.skinOptions.extentSigma / 2)),
        capPx: stats.skinOptions.maxPointPx,
      },
      [order.buffer],
    );
  };

  /** An order into the draw: the skin's own texture (the lean stream) or the fork's, then the draw count. */
  const applyOrder = (order: Uint32Array, kept: number): void => {
    if (lastCamera) {
      const leanStream =
        stats.skinOptions.skin === 'stream' && stats.skinOptions.streamLean && ownOrder !== null;
      if (leanStream && ownOrder !== null) {
        // the lean stream: the order goes to the skin's own texture alone; the fork never reads it
        (ownOrder.image.data as Uint32Array).set(order.subarray(0, count));
        ownOrder.needsUpdate = true;
        countUpload(count * 4);
      } else {
        if (order.length === splat.capacity)
          splat.setSortOrder(order, lastCamera, stats.skinOptions.leanOrderUpload);
        else {
          const whole = new Uint32Array(splat.capacity);
          whole.set(order.subarray(0, Math.min(order.length, splat.capacity)));
          splat.setSortOrder(whole, lastCamera, stats.skinOptions.leanOrderUpload);
        }
        countUpload(count * 4 * (stats.skinOptions.leanOrderUpload ? 1 : 2));
      }
      const fork = splat.splat as unknown as { _lastSortDirection?: Vector3 };
      fork._lastSortDirection?.copy(requestDir);
    }
    // The share lever: the kept points lead the order; the draw stops after them.
    stats.kept = kept;
    if (stats.inView) splat.splat.geometry.instanceCount = stats.kept;
  };
  let centersWaiting: ((centers: Float32Array) => void)[] = [];
  worker.onmessage = (
    event: MessageEvent<{
      ready?: boolean;
      entries?: number;
      head?: Float32Array;
      order?: Uint32Array;
      centers?: Float32Array;
      ms?: number;
      poseMs?: number;
      kept?: number;
      bins?: number;
      near?: number;
      far?: number;
      areaPx?: number;
    }>,
  ) => {
    if (disposed) return;
    const m = event.data;
    if (m.centers) {
      const waiting = centersWaiting;
      centersWaiting = [];
      for (const resolve of waiting) resolve(m.centers);
      return;
    }
    if (m.ready) {
      stats.ready = true;
      if (pendingSwap !== null) {
        pendingSwap.ready = true;
        pendingSwap.workerReadyMs = performance.now() - pendingSwap.workerPostedAt;
      } else stats.build.workerReadyMs = performance.now() - workerPostedAt;
      stats.basisEntries = m.entries ?? 0;
      // the first order and the first head, now that the worker can make them
      if (lastCamera) requestSort(lastCamera);
      requestHead();
      return;
    }
    if (m.head) {
      headBusy = false;
      stats.lastHeadMs = performance.now() - headSentAt;
      const data = inputs.headNow.image.data as Float32Array;
      for (let v = 0; v < headVertices; v++) {
        data[v * 4] = m.head[v * 3];
        data[v * 4 + 1] = m.head[v * 3 + 1];
        data[v * 4 + 2] = m.head[v * 3 + 2];
      }
      inputs.headNow.needsUpdate = true;
      countUpload(headVertices * 16);
      headBuffer = m.head;
      // the mouth's opening per half for the lip shade, off this head
      if (shadeOpen) {
        mouthOpeningOfHead(shadeOpen, m.head, openNow);
        inputs.open.set(openNow[0], openNow[1], 0, 0);
      }
      if (headWanted) requestHead();
      return;
    }
    if (m.order) {
      sortBusy = false;
      stats.lastSortMs = m.ms ?? 0;
      stats.lastSortBins = m.bins ?? 0;
      stats.lastSortRange = { near: m.near ?? 0, far: m.far ?? 0 };
      if (m.areaPx !== undefined) lastAreaPx = m.areaPx;
      stats.lastPoseMs = m.poseMs ?? 0;
      sortOrderBuffer = m.order;
      if (pendingSwap !== null && pendingSwap.ready) {
        // the new level's first order: applied with the swap when its set is in place (the bands copied, or the
        // textures to refill now), else held for the moment the bands are done
        const p = pendingSwap;
        if (p.banded && !p.bandsDone) {
          p.heldOrder = new Uint32Array(m.order.subarray(0, p.count));
          p.heldKept = m.kept ?? p.count;
          if (sortWanted && lastCamera) requestSort(lastCamera);
          return;
        }
        pendingSwap = null;
        applySwap(p, m.order, m.kept ?? p.count);
        if (sortWanted && lastCamera) requestSort(lastCamera);
        return;
      }
      applyOrder(m.order, m.kept ?? count);
      if (sortWanted && lastCamera) requestSort(lastCamera);
    }
  };

  // The corrections' drives and states, as the WebGPU runtime keeps them.
  const drives = corrections.flatMap((c, index) =>
    c.drives.map((drive) => ({
      slot: index * 2 + drive.side,
      upper: jointBones[d.jointNames.indexOf(drive.bone[0])],
      lower: jointBones[d.jointNames.indexOf(drive.bone[1])],
      frame: d.jointNames.indexOf(drive.frame),
      drive,
    })),
  );
  const angles = new Float32Array(4),
    weights = new Float32Array(4);
  const corrective: AosrigCorrectiveState | null = corrections.length
    ? {
        corrections: corrections.map((c) => ({
          name: c.name,
          points: c.points,
          faded: fadedCount(c.fade),
        })),
        angles,
        weights,
        enabled: true,
      }
    : null;
  const hiddenPoints: AosrigMouthHiddenState | null = hidden
    ? { count: hidden.count, plugs: hidden.plugs, band: hidden.band, enabled: true, bandCap: true }
    : null;
  if (hidden) {
    inputs.up.set(hidden.up[0], hidden.up[1], hidden.up[2], 1);
    inputs.forward.set(hidden.forward[0], hidden.forward[1], hidden.forward[2], 1);
  }
  const upperAt = new Vector3(),
    lowerAt = new Vector3();
  const inverse = new Matrix4();
  const cameraPosition = new Vector3();
  let firstRender = true;
  corrections.length = 0;

  return {
    mapper,
    setAntialiased(on) {
      if (!disposed) splat.splat.setAntialiased?.(on);
    },
    setUvAttachment() {
      return Promise.reject(new Error('setUvAttachment requires TSL on WebGPU'));
    },
    setFaceDecoderFrame() {},
    setFaceCage() {},
    faceDecoder() {
      return null;
    },
    setEyeShear(frame) {
      if (frame !== null)
        throw new Error('setEyeShear requires the TSL or WGSL compute deformation');
    },
    setJointAffines(_names, affines) {
      if (affines !== null)
        throw new Error('setJointAffines requires the TSL or WGSL compute deformation');
    },
    mouth: null,
    corrective,
    hiddenPoints,
    // The strand hair never rides this path: its bone table holds the rig alone (hair/hairRuntime.ts).
    hair: null,
    cloth: null,
    stats,
    compile() {
      // Nothing to build ahead: the skin runs in the drawing's own program, which the host compiles.
      return Promise.resolve();
    },
    sortIfViewMoved(camera) {
      if (splat.sortViewMoved(camera)) requestSort(camera);
    },
    setSortMode(mode: 'pose' | 'turn' | 'slow' | 'frozen') {
      stats.sortMode = mode;
    },
    setSkinOptions(next) {
      const resolved = resolveSkinOptions(next, stats.skinOptions);
      const before = stats.skinOptions;
      stats.skinOptions = resolved;
      stats.mask.wanted = boneMaskName(resolved.boneMask);
      if (disposed) return resolved;
      if (
        resolved.boneMask !== before.boneMask &&
        maskRecords !== null &&
        inputs.maskWeight !== null
      ) {
        // the live mask: new weights into the texture, the keep array to the worker, one order; no load
        const m0 = performance.now();
        liveMask = liveMaskFor(resolved.boneMask, maskRecords);
        (inputs.maskWeight.image.data as Float32Array).set(liveMask.weights);
        inputs.maskWeight.needsUpdate = true;
        countUpload(count * 4);
        worker.postMessage({ mask: liveMask.keep });
        stats.mask = {
          applied: boneMaskName(resolved.boneMask),
          wanted: boneMaskName(resolved.boneMask),
          kept: liveMask.kept,
          of: count,
        };
        stats.lastMaskSwapMs = performance.now() - m0;
        if (lastCamera !== null && stats.ready) requestSort(lastCamera);
      }
      if (
        resolved.skin !== before.skin ||
        resolved.lazyFetch !== before.lazyFetch ||
        resolved.shBands !== before.shBands ||
        resolved.streamLean !== before.streamLean
      )
        applySkin();
      if (resolved.drawShape !== before.drawShape || resolved.discBelowPx !== before.discBelowPx)
        applyDrawShape(null);
      if (
        (resolved.maxPointPx !== before.maxPointPx ||
          resolved.extentSigma !== before.extentSigma) &&
        lastCamera !== null &&
        stats.ready
      )
        requestSort(lastCamera);
      if (
        resolved.maxPointPx !== before.maxPointPx ||
        resolved.extentSigma !== before.extentSigma ||
        resolved.minContribution !== before.minContribution ||
        resolved.drawScale !== before.drawScale ||
        resolved.nearCutM !== before.nearCutM
      )
        applyFill();
      return resolved;
    },
    setPointShare(share: number) {
      const next = Math.max(0.01, Math.min(1, share));
      if (next === stats.share) return;
      stats.share = next;
      if (lastCamera) requestSort(lastCamera);
    },
    async warmSkinVariants(modes, nextFrame) {
      if (disposed) return;
      const before = stats.skinOptions;
      const take = (mode: 'vertex' | 'pass' | 'stream'): void => {
        stats.skinOptions = resolveSkinOptions({ skin: mode }, stats.skinOptions);
        applySkin();
      };
      const warmed: NonNullable<WebglSkinStats['lastWarm']> = [];
      for (const mode of modes) {
        if (mode === before.skin) continue;
        const w0 = performance.now();
        take(mode);
        // two of the page's frames: the first builds and compiles the draw (and makes the pass's gate), the second
        // runs the pass
        await nextFrame();
        await nextFrame();
        const passBuilt = passNode !== null;
        warmed.push({
          mode,
          compileMs: performance.now() - w0,
          passBuilt,
          passMs: stats.lastPassMs,
        });
      }
      take(before.skin);
      await nextFrame();
      stats.lastWarm = warmed;
    },
    swapLevel(next, pause) {
      return new Promise<void>((resolve, reject) => {
        void (async () => {
          if (disposed) throw new Error('aosrig-splat: the runtime is disposed');
          if (pendingSwap !== null)
            throw new Error('aosrig-splat: a level swap is already in flight');
          const start = performance.now();
          let s0 = start;
          let longest = 0;
          const sl = (): number => {
            const t = performance.now();
            const ms = t - s0;
            s0 = t;
            longest = Math.max(longest, ms);
            return ms;
          };
          const d2 = next.descriptor;
          const file = (name: string): Uint8Array => {
            const bytes = next.files.get(name);
            if (!bytes) throw new Error(`aosrig-splat: missing ${name}`);
            return bytes;
          };
          const bindings2 = parseBindings(file('bindings.bin'), d2);
          let shade2: LipShade | null = parseBindingShade(file('bindings.bin'), d2);
          const ply2 = parseGaussianPly(file('character.ply'), d2.splatCount);
          if (!pack) throw new Error('aosrig-splat: a creature has no lighter level to swap to');
          const pack2 = parseAosRig(file('head.aosrig'));
          if (pack2.vertexCount !== pack.vertexCount)
            throw new RangeError(
              'aosrig-splat: swapLevel needs the same head (its vertex count differs)',
            );
          const corrections2 = parseCorrections(next);
          const hidden2 = parseHiddenPoints(next);
          const total2 = d2.splatCount + corrections2.reduce((n, c) => n + c.points, 0);
          if (total2 > splat.capacity)
            throw new RangeError(
              `aosrig-splat: the level has ${String(total2)} points and the sink's capacity is ${String(splat.capacity)}: make the sink for the heaviest level`,
            );
          const parseMs = sl();
          await pause?.();
          s0 = performance.now();
          let records2: Float32Array = new Float32Array(total2 * RECORD_FLOATS);
          let harmonics2: Float32Array = new Float32Array(1);
          const own = await packRecords(
            ply2,
            bindings2,
            d2.plyToCharacter,
            0,
            d2.splatCount,
            pause,
          );
          if (own.shCount !== shCount)
            throw new RangeError('aosrig-splat: swapLevel needs the same harmonics count a point');
          ownLanes(own.records, 0, d2.splatCount, corrections2);
          hiddenLanes(own.records, 0, d2.splatCount, hidden2);
          records2.set(own.records, 0);
          if (shCount > 0) {
            harmonics2 = new Float32Array(total2 * shCount);
            harmonics2.set(own.sh, 0);
          }
          let extraStart = d2.splatCount;
          corrections2.forEach((c, index) => {
            if (!c.ply || !c.bindings) return;
            const part = packGaussianChunk(c.ply, c.bindings, d2.plyToCharacter, 0, c.points);
            newLanes(part.records, c.points, index, c.pointsSide);
            records2.set(part.records, extraStart * RECORD_FLOATS);
            if (shCount > 0 && part.shCount === shCount)
              harmonics2.set(part.sh, extraStart * shCount);
            extraStart += c.points;
          });
          const packMs = sl();
          await pause?.();
          s0 = performance.now();
          let count2 = total2;
          let liveMask2: ReturnType<typeof liveMaskWeights> | null = null;
          const choice = stats.skinOptions.boneMask;
          if (liveMode) liveMask2 = liveMaskFor(choice, records2, count2);
          else if (choice !== 'all') {
            const masked = compactByBoneMask(
              records2,
              harmonics2,
              shCount,
              count2,
              boneMaskWeights(d.jointNames, choice),
              boneMaskEdgeFor(choice),
              choice === 'arms and hands' ? upperArmCuts(d.jointNames) : [],
              restPlaces,
            );
            records2 = masked.records;
            harmonics2 = shCount > 0 ? masked.harmonics : harmonics2;
            count2 = masked.count;
            if (shade2) shade2 = compactLipShade(shade2, masked.kept);
          }
          const maskMs = sl();
          await pause?.();
          s0 = performance.now();
          // the textures' arrays in slices of points (a whole 512's took 200 to 400 ms in one slice)
          const SLICE = 12_000;
          const recordsTex = new Float32Array(count2 * RECORD_FLOATS);
          const shTexels = Math.ceil(shCount / 4);
          const harmonicsTex = shCount > 0 ? new Uint16Array(count2 * shTexels * 4) : null;
          for (let a = 0; a < count2; a += SLICE) {
            const b = Math.min(count2, a + SLICE);
            recordsTex.set(
              recordsForTexture(records2.subarray(a * RECORD_FLOATS, b * RECORD_FLOATS), b - a),
              a * RECORD_FLOATS,
            );
            if (harmonicsTex !== null)
              harmonicsTex.set(
                harmonicsForTexture(harmonics2.subarray(a * shCount, b * shCount), b - a, shCount),
                a * shTexels * 4,
              );
            sl();
            await pause?.();
            s0 = performance.now();
          }
          const restHead2 = new Float32Array(restVertices(pack2));
          const bandShapes2 = bandShapesFor(hidden2, ply2);
          const headRestTex = headForTexture(restHead2, pack2.vertexCount, bandShapes2);
          const texturesMs = sl();
          await pause?.();
          const banded = stats.skinOptions.swapBands;
          // the worker takes the new set now and digests it off the main thread; the old points keep drawing with
          // their last order until the new set's first order arrives (the apply, in the order handler)
          const swap: PendingSwap = {
            recordsTex,
            harmonicsTex,
            count: count2,
            liveMask: liveMask2,
            maskRecords: liveMode ? new Float32Array(records2) : null,
            recordsForReach: new Float32Array(records2),
            headRestTex,
            bounds: d2.bounds,
            parseMs,
            packMs,
            maskMs,
            texturesMs,
            longestStepMs: longest,
            start,
            workerPostedAt: performance.now(),
            workerReadyMs: 0,
            ready: false,
            banded,
            bandsDone: !banded,
            heldOrder: null,
            heldKept: 0,
            bands: 0,
            bandMs: 0,
            shade: shadeFor(shade2) ?? null,
            shadeOpen: shade2?.open ?? null,
            resolve,
            reject,
          };
          pendingSwap = swap;
          stats.ready = false;
          const init2: WebglSkinWorkerInit = {
            count: count2,
            records: records2,
            rules: SKIN_RULES,
            restHead: restHead2,
            bandShapes: bandShapes2,
            head: headForWorker(pack2),
          };
          // the records and the head's arrays transferred, not cloned (the clone of the head's basis was a 40 ms frame)
          const h2 = init2.head;
          worker.postMessage({ init: init2 }, [
            records2.buffer as ArrayBuffer,
            h2.neutral.buffer as ArrayBuffer,
            h2.basis.buffer as ArrayBuffer,
            h2.basisScale.buffer as ArrayBuffer,
            h2.eyePositions.buffer as ArrayBuffer,
            h2.eyeWeights.buffer as ArrayBuffer,
          ]);
          if (liveMask2) worker.postMessage({ mask: liveMask2.keep });
          else if (liveMode) worker.postMessage({ mask: new Uint8Array(0) });
          if (banded) {
            // the new level into the other region, in bands of rows over frames (about 2 MB a frame), while the
            // worker digests; the draw reads the current region untouched
            const region = 1 - activeRegion;
            const recordRows = Math.ceil((count2 * RECORD_TEXELS) / rowTexels);
            const recordRow0 = (region * recordRegionTexels) / rowTexels;
            const shTexelsEach = Math.ceil(shCount / 4);
            const shRows = shCount > 0 ? Math.ceil((count2 * shTexelsEach) / rowTexels) : 0;
            const shRow0 = (region * harmonicRegionTexels) / rowTexels;
            const BAND_FLOAT_ROWS = 32; // 2048 x 16 B = 32 KB a row: 1 MB
            const BAND_HALF_ROWS = 64; // 16 KB a row
            for (let r = 0; r < recordRows; r += BAND_FLOAT_ROWS) {
              const rows = Math.min(BAND_FLOAT_ROWS, recordRows - r);
              const b0 = performance.now();
              copyBand(inputs.records, recordsTex, r, rows, recordRow0 + r, false);
              swap.bands++;
              swap.bandMs = Math.max(swap.bandMs, performance.now() - b0);
              swap.longestStepMs = Math.max(swap.longestStepMs, performance.now() - b0);
              await pause?.();
            }
            if (inputs.harmonics !== null && harmonicsTex !== null)
              for (let r = 0; r < shRows; r += BAND_HALF_ROWS) {
                const rows = Math.min(BAND_HALF_ROWS, shRows - r);
                const b0 = performance.now();
                copyBand(inputs.harmonics, harmonicsTex, r, rows, shRow0 + r, true);
                swap.bands++;
                swap.bandMs = Math.max(swap.bandMs, performance.now() - b0);
                swap.longestStepMs = Math.max(swap.longestStepMs, performance.now() - b0);
                await pause?.();
              }
            swap.bandsDone = true;
            // the worker's first order may have come meanwhile: apply now
            if (swap.ready && swap.heldOrder !== null && pendingSwap === swap) {
              pendingSwap = null;
              applySwap(swap, swap.heldOrder, swap.heldKept);
            }
          }
        })().catch((error: unknown) => {
          reject(error instanceof Error ? error : new Error(String(error)));
        });
      });
    },
    referenceCenters() {
      return new Promise<Float32Array>((resolve, reject) => {
        if (disposed || !stats.ready) {
          reject(new Error('aosrig-splat: the fallback skin is not ready'));
          return;
        }
        centersWaiting.push(resolve);
        if (centersWaiting.length === 1)
          worker.postMessage({ centers: true, bones: matrices, params });
      });
    },
    render(expression, gaze, camera) {
      if (disposed) return;
      const t0 = performance.now();
      const wasFirst = firstRender;
      framesInSecond++;
      // Out of view (wholly behind the eye or outside the eyes' frustum, the sphere padded by a tenth and 20 cm for
      // the other eye): nothing posed, sorted, passed, uploaded or drawn; free time for the heroes off to the sides.
      {
        const sphere0 = splat.splat.boundingSphere;
        const object = splat.object3D;
        object.updateWorldMatrix(true, false);
        objectScale.setFromMatrixScale(object.matrixWorld);
        const radius =
          (sphere0 ? sphere0.radius : 1) * Math.max(objectScale.x, objectScale.y, objectScale.z);
        worldSphere.center
          .copy(sphere0 ? sphere0.center : eyeAt.set(0, 0, 0))
          .applyMatrix4(object.matrixWorld);
        worldSphere.radius = radius * 1.1 + 0.2;
        projectionView.multiplyMatrices(camera.projectionMatrix, viewInverseOf(camera));
        frustum.setFromProjectionMatrix(projectionView);
        const inView = firstRender || frustum.intersectsSphere(worldSphere);
        if (inView !== stats.inView) {
          stats.inView = inView;
          splat.splat.geometry.instanceCount = inView ? stats.kept : 0;
          if (inView) returning = true;
        }
        if (!inView) {
          stats.counts = {
            vertexRunsPerEye: 0,
            vertexWorkPerEye: 0,
            texelFetchesPerEye: 0,
            transformFeedbackPoints: 0,
            blendedFragmentsPerEye: 0,
            areaPxPerEye: 0,
          };
          if (performance.now() - secondStart >= 1000) {
            stats.sortsPerSecond = sortsInSecond;
            stats.uploadBytesPerSecond = bytesInSecond;
            stats.posesPerSecond = posesInSecond;
            stats.framesPerSecond = framesInSecond;
            sortsInSecond = 0;
            bytesInSecond = 0;
            posesInSecond = 0;
            framesInSecond = 0;
            secondStart = performance.now();
          }
          stats.lastMainMs = performance.now() - t0;
          return;
        }
      }
      stats.counts = drawCounts({
        skin: stats.skinOptions.skin,
        streamLean: stats.skinOptions.streamLean,
        lazyFetch: stats.skinOptions.lazyFetch,
        shBands: stats.skinOptions.shBands,
        shCount,
        kept: stats.kept,
        count,
        areaPxPerEye: lastAreaPx,
        drawScale: stats.skinOptions.drawScale,
        drawShape: stats.drawShape,
      });
      // Time-sliced posing: the scheduler grants this frame's pose by the character's own rate and the scene budget;
      // a frame without one keeps the last pose (bones, head, order and pass as they were) and only counts.
      const sphere = splat.splat.boundingSphere;
      sphereAt
        .copy(sphere ? sphere.center : eyeAt.set(0, 0, 0))
        .applyMatrix4(splat.object3D.matrixWorld);
      // the eyes from the view the order is made with, never the camera's world matrix (a game's own writes)
      eyeWorld.copy(viewInverseOf(camera)).invert();
      eyeAt.setFromMatrixPosition(eyeWorld);
      // the character's height on screen from its sphere, the focal length and the eyes; the draw shape under 'auto'
      {
        const eye = eyeSize(camera);
        const focalPx = 0.5 * eye[1] * camera.projectionMatrix.elements[5];
        const distance = Math.max(0.05, eyeAt.distanceTo(worldSphere.center));
        stats.screenHeightPx = (2 * (worldSphere.radius - 0.2) * focalPx) / (1.1 * distance);
        if (stats.skinOptions.drawShape === 'auto') applyDrawShape(stats.screenHeightPx);
      }
      const granted =
        firstRender ||
        returning ||
        schedule.grant({
          id: poseKey,
          points: count,
          distanceM: eyeAt.distanceTo(sphereAt),
          hz: stats.skinOptions.poseHz,
          nowS: t0 / 1000,
        });
      if (!granted) {
        if (t0 - secondStart >= 1000) {
          stats.sortsPerSecond = sortsInSecond;
          stats.uploadBytesPerSecond = bytesInSecond;
          stats.posesPerSecond = posesInSecond;
          stats.framesPerSecond = framesInSecond;
          sortsInSecond = 0;
          bytesInSecond = 0;
          posesInSecond = 0;
          framesInSecond = 0;
          secondStart = t0;
        }
        // The pose is held, but the eyes may have turned: the order must still follow the view (the worker sorts
        // the held pose, the bones as last granted), else a held character goes see-through as the camera walks
        // round it.
        if (stats.ready && !firstRender && viewTurned(camera) && !throttledNow(performance.now())) {
          lastCamera = camera;
          requestSort(camera);
        }
        if (lowRes !== null) lowRes.renderBefore(camera);
        stats.lastMainMs = performance.now() - t0;
        return;
      }
      posesInSecond++;
      controls.fill(0);
      if (pack) {
        const expressions = pack.header.headExt.exprDim;
        for (let i = 0; i < Math.min(controls.length, expression.length); i++)
          controls[i] = expression[i];
        controls[expressions] += -gaze[0];
        controls[expressions + 1] += gaze[1];
        controls[expressions + 2] += -gaze[2];
        controls[expressions + 3] += gaze[3];
      }
      // the head: blended in the worker when the rig vector changed (compared, as the WebGPU backend does)
      let faceChanged = false;
      for (let i = 0; i < headExt.length; i++) {
        const next = i < controls.length ? controls[i] : 0;
        if (headExt[i] !== next) {
          headExt[i] = next;
          faceChanged = true;
        }
      }
      if (faceChanged) requestHead();
      rig.updateWorldMatrix(true, true);
      inverse.copy(rig.matrixWorld).invert();
      skinSource.write(matrices, inverse);
      for (let j = 0; j < jointBones.length; j++) {
        inputs.bones[j].fromArray(matrices, j * 16);
        placeAt.setFromMatrixPosition(jointBones[j].matrixWorld).applyMatrix4(inverse);
        places[j * 3] = placeAt.x;
        places[j * 3 + 1] = placeAt.y;
        places[j * 3 + 2] = placeAt.z;
      }
      if (corrective) {
        weights.fill(0);
        for (const { slot, upper, lower, frame, drive } of drives) {
          upperAt.setFromMatrixPosition(upper.matrixWorld).applyMatrix4(inverse);
          lowerAt.setFromMatrixPosition(lower.matrixWorld).applyMatrix4(inverse);
          const theta = armAngleDeg(
            lowerAt.x - upperAt.x,
            lowerAt.y - upperAt.y,
            lowerAt.z - upperAt.z,
            matrices.subarray(frame * 16, frame * 16 + 16),
          );
          angles[slot] = theta;
          if (corrective.enabled) weights[slot] = blendWeight(theta, drive);
        }
      }
      inputs.weights.set(weights[0], weights[1], weights[2], weights[3]);
      // The eyes in the splat's own space, from the view the order is made with (the colour's view direction and
      // the near cut): the camera's world matrix carries a game's own camera writes within the frame; the eyes' view
      // kept by the xr module does not.
      splat.object3D.updateWorldMatrix(true, false);
      viewInverse.multiplyMatrices(viewInverseOf(camera), splat.object3D.matrixWorld).invert();
      cameraPosition.setFromMatrixPosition(viewInverse);
      inputs.camera.set(cameraPosition.x, cameraPosition.y, cameraPosition.z, 0);
      inputs.up.w = hiddenPoints?.enabled ? 1 : 0;
      inputs.forward.w = hiddenPoints?.bandCap ? 1 : 0;
      params.set([
        inputs.up.x,
        inputs.up.y,
        inputs.up.z,
        inputs.up.w,
        inputs.forward.x,
        inputs.forward.y,
        inputs.forward.z,
        inputs.forward.w,
      ]);
      params.set(weights, 8);
      // the order: when the pose moved past the gate or the view turned, or for the first frame
      lastCamera = camera;
      if (reach === null) {
        const r = recordsForReach ?? new Float32Array(0);
        reach = jointReach(
          r,
          new Uint32Array(r.buffer, r.byteOffset, r.length),
          r.length / RECORD_FLOATS,
          places,
          jointBones.length,
        );
        recordsForReach = null;
      }
      const poseMoved =
        stats.sortMode === 'pose'
          ? poseMovedPastGate(
              matrices,
              sortedFor,
              places,
              sortedPlaces,
              reach,
              jointBones.length,
              SKIN_RULES.sortGate,
            )
          : stats.sortMode === 'slow' && performance.now() - lastSortAt > 2000;
      // the second's counters
      const nowMs = performance.now();
      if (nowMs - secondStart >= 1000) {
        stats.sortsPerSecond = sortsInSecond;
        stats.uploadBytesPerSecond = bytesInSecond;
        stats.posesPerSecond = posesInSecond;
        stats.framesPerSecond = framesInSecond;
        sortsInSecond = 0;
        bytesInSecond = 0;
        posesInSecond = 0;
        framesInSecond = 0;
        secondStart = nowMs;
      }
      // the throttle: no re-sort sooner than the cap allows (the first order always)
      const throttled = !firstRender && throttledNow(nowMs);
      const viewMoved = viewTurned(camera);
      if (firstRender || returning || (!throttled && (poseMoved || viewMoved))) {
        let rotation = 0;
        let placeM = 0;
        let joint = -1;
        let turnReachM = 0;
        for (let j = 0; j < jointBones.length; j++) {
          let turn = 0;
          for (let k = 0; k < 11; k++)
            if (k !== 3 && k !== 7)
              turn = Math.max(turn, Math.abs(matrices[j * 16 + k] - sortedFor[j * 16 + k]));
          rotation = Math.max(rotation, turn);
          if (turn * reach[j] > turnReachM) {
            turnReachM = turn * reach[j];
            joint = j;
          }
          for (let k = 0; k < 3; k++)
            placeM = Math.max(placeM, Math.abs(places[j * 3 + k] - sortedPlaces[j * 3 + k]));
        }
        const ci = viewInverseOf(camera).elements;
        const cw = eyeWorld.elements;
        const sw = splat.object3D.matrixWorld.elements;
        const last = (
          splat.splat as unknown as { _lastSortDirection?: { x: number; y: number; z: number } }
        )._lastSortDirection;
        stats.lastGate = {
          rotation,
          placeM,
          view: viewMoved,
          joint,
          turnReachM,
          reachM: joint >= 0 ? reach[joint] : 0,
          // the view test's inputs, for the headset log: the eyes' view's z row, their world z column, the splat's x axis, the last order's direction
          invZ: [ci[2], ci[6], ci[10]].map((v) => Math.round(v * 1000) / 1000),
          camZ: [cw[8], cw[9], cw[10]].map((v) => Math.round(v * 1000) / 1000),
          splatX: [sw[0], sw[1], sw[2]].map((v) => Math.round(v * 1000) / 1000),
          lastDir: last ? [last.x, last.y, last.z].map((v) => Math.round(v * 1000) / 1000) : null,
        };
        requestSort(camera);
      }
      firstRender = false;
      returning = false;
      // The skin pass: every point posed once, into the sink's buffers, with this frame's bones and head.
      // Not before the draw has built its material: the fallback pads each buffer's array to its texture's size
      // then (`attribute.pbo`), and a compute made earlier would size the transform buffers to the unpadded array,
      // which the copy into the texture then overflows (nothing drawn, a GL error a frame).
      if (
        passNode === null &&
        buildPass !== null &&
        passGate !== null &&
        passGate.pbo !== undefined
      )
        passNode = buildPass();
      if (passNode !== null && passGate !== null && passGate.pbo !== undefined) {
        const p0 = performance.now();
        void renderer.compute(passNode);
        stats.passes++;
        stats.lastPassMs = performance.now() - p0;
        // The pass's own time on the card where the renderer keeps a timer (the desk; not the Quest browser), read
        // once in sixty passes so the read never waits on the frame.
        if (stats.passes % 60 === 0) {
          const timed = renderer as {
            trackTimestamp?: boolean;
            resolveTimestampsAsync?: (type: string) => Promise<number | undefined>;
          };
          if (timed.trackTimestamp === true && typeof timed.resolveTimestampsAsync === 'function')
            timed
              .resolveTimestampsAsync('compute')
              .then((ms) => {
                if (typeof ms === 'number' && Number.isFinite(ms))
                  stats.passGpuMs = Math.round(ms * 100) / 100;
              })
              .catch(() => undefined);
        }
      }
      // The small-buffer draw, before the frame's own render (the fill switch `drawScale`).
      if (lowRes !== null) lowRes.renderBefore(camera);
      stats.lowRes = lowRes !== null && lowRes.active ? lowRes.size : null;
      stats.lastMainMs = performance.now() - t0;
      if (wasFirst) {
        // the first frame: the material's compile, the textures' upload and the first pass land here
        stats.build.firstFrameMs = stats.lastMainMs;
        stats.build.firstPassMs = stats.lastPassMs;
        stats.build.totalMs = performance.now() - buildStart;
        stats.build.longestStepMs = Math.max(stats.build.longestStepMs, stats.lastMainMs);
      }
    },
    dispose() {
      if (pendingSwap !== null) {
        pendingSwap.reject(new Error('aosrig-splat: the runtime was disposed during a level swap'));
        pendingSwap = null;
      }
      if (disposed) return;
      disposed = true;
      schedule.forget(poseKey);
      ownOrder?.dispose();
      lowRes?.dispose();
      worker.terminate();
      inputs.records.dispose();
      inputs.harmonics?.dispose();
      inputs.headNow.dispose();
      inputs.headRest.dispose();
      inputs.shade.dispose();
    },
  };
}
