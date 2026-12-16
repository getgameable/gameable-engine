/**
 * A crowd: many copies of a few characters on one stage (`createCrowd`).
 *
 * A character loaded on its own keeps its own records on the card, its own cloud, its own sort and draw, and poses
 * and skins itself every frame in a pass per 262,144 points: about 500 MB of the card, a millisecond of the page and
 * two and a half of the card a frame for a Full build (measured on an RTX 4090). Two copies of it cost twice
 * that. A crowd instead:
 * - loads each character ONCE: its records, its head and its rig are shared by every copy of it;
 * - draws every copy of every character into ONE cloud, sorted and drawn once;
 * - skins all the copies of a character in one pass per chunk of its records, each copy with its own place and its
 *   own pose: each clip is posed once, the first time a copy plays it, 60 poses a second of it kept on the card,
 *   and every copy reads its own moment of the clip from them (a frame poses nothing on the page);
 * - draws each copy at the detail its size on screen asks for: every point when it fills the screen, every 2nd,
 *   4th ... 512th as it shrinks, the points kept grown to cover the ones left out, and a copy between two levels
 *   fading the points of the finer one, so the change is gradual and never a step;
 * - leaves out copies out of view, and holds a frame rate: while frames are slower than `targetFps`, every copy is
 *   drawn a little thinner, the small far ones first in effect (their level is highest), until the frames hold.
 *
 * A copy has no face of its own (its character's at rest), no strand hair, no mouth interior and no shadow.
 */
import {
  AnimationMixer,
  Frustum,
  Matrix4,
  PerspectiveCamera,
  Sphere,
  StorageInstancedBufferAttribute,
  Vector3,
  type AnimationAction,
  type Camera,
  type ComputeNode,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import { Fn, instanceIndex, storage, uniform } from 'three/tsl';
import {
  CROWD_LEVELS,
  CROWD_ROW_VEC4S,
  createCrowdLevelPool,
  crowdBoundProgram,
  crowdLevelPoints,
  crowdLevelWords,
  type CrowdBinding,
  type CrowdSource,
} from '@gameable/character/aosrig';
import {
  acquireStorageGPUBuffer,
  createAnimatedSplat,
  getGPUDevice,
  releaseStorageAttribute,
  releaseStorageCopies,
  type AnimatedSplat,
} from '@gameable/splat';
import { attachSrgbPass, type SrgbPass } from '@gameable/core/render';
import { CROWD_HOOK, type CrowdHook } from './crowdHook.js';
import {
  loadGameableCharacter,
  type GameableCharacter,
  type LoadGameableCharacterOptions,
} from './index.js';

/**
 * The crowd's depth of field ({@link Crowd.setFocus}): copies `distance` metres from the camera sharp, the far background
 * blurred by `blurPx` pixels (a Gaussian's spread), nearer and farther copies between as a lens draws them (a copy's blur
 * in metres at distance z: aperture |z - distance| / distance).
 */
export interface CrowdFocus {
  readonly distance: number;
  readonly blurPx: number;
}

/**
 * A copy's blur, as its spread's square (metres^2), at `distance` metres from the camera: a lens of the aperture whose
 * blur reaches `focus.blurPx` pixels far away (a point at distance z is blurred by aperture |z - d| / d metres, which is
 * blurPx pixels as z grows without end).
 *
 * @param focus The focus, or null.
 * @param distance The copy's distance, metres.
 * @param tanHalf The tangent of half the camera's vertical field.
 * @param heightPx The picture's height, pixels.
 * @returns The square, 0 for none.
 */
export function crowdBlurSquare(
  focus: CrowdFocus | null,
  distance: number,
  tanHalf: number,
  heightPx: number,
): number {
  if (!focus || focus.blurPx <= 0 || !Number.isFinite(distance)) return 0;
  const aperture = (focus.blurPx * focus.distance * 2 * tanHalf) / heightPx;
  const b = (aperture * Math.abs(distance - focus.distance)) / Math.max(1e-3, focus.distance);
  return b * b;
}

/** The frame-rate holder's state ({@link holdFrameRate}), changed in place each frame. */
export interface FrameRateHold {
  /** the frames' interval, smoothed, ms */
  interval: number;
  /** how long frames have been slow, and quick, ms */
  slowFor: number;
  fastFor: number;
  /** levels every copy is drawn thinner by */
  bias: number;
}

/** Frame intervals above this threshold are treated as hitches unless sustained, in ms. */
export const HITCH_MS = 250;

/** After characters are added, their loads' frames are not counted for this long either, ms. */
export const SETTLE_MS = 2000;

/**
 * One frame of the crowd's frame-rate holder: every copy a quarter level thinner after 300 ms of frames slower than the
 * target, a quarter level finer after a second of frames well under it. The crowd filters load frames and isolated
 * hitches before sampling. Sustained long intervals are capped at {@link HITCH_MS}, or two target intervals for very
 * low frame-rate targets. The state is changed in place.
 *
 * @param state The holder's state, changed in place.
 * @param ms This frame's length, ms.
 * @param targetFps The frame rate held (0: none).
 * @param maxLevel The thinnest level.
 * @param sustained Whether this long interval is part of sustained slowdown.
 * @returns The same state.
 * @example
 * ```ts
 * const held: FrameRateHold = { interval: 1000 / 60, slowFor: 0, fastFor: 0, bias: 0 };
 * holdFrameRate(held, 16.7, 30, 9);
 * ```
 */
export function holdFrameRate(
  state: FrameRateHold,
  ms: number,
  targetFps: number,
  maxLevel: number,
  sustained = false,
): FrameRateHold {
  if (!(ms > 0) || (ms > HITCH_MS && !sustained)) return state;
  if (sustained) ms = Math.min(ms, Math.max(HITCH_MS, 2000 / targetFps));
  state.interval = state.interval * 0.9 + ms * 0.1;
  if (!(targetFps > 0)) return state;
  const target = 1000 / targetFps;
  if (state.interval > target * 1.04) {
    state.slowFor += ms;
    state.fastFor = 0;
    if (state.slowFor > 300) {
      state.bias = Math.min(maxLevel, state.bias + 0.25);
      state.slowFor = 0;
    }
  } else if (state.interval < target * 0.85) {
    state.fastFor += ms;
    state.slowFor = 0;
    if (state.fastFor > 1000) {
      state.bias = Math.max(0, state.bias - 0.25);
      state.fastFor = 0;
    }
  } else {
    state.slowFor = 0;
    state.fastFor = 0;
  }
  return state;
}

/** How a thinned copy covers the points it leaves out ({@link CreateCrowdOptions.cover}). */
export type CrowdCover = 'global' | 'own' | 'merged';

/** A cover's number in a member's row (the deformation's `cover`). */
const COVER_NUMBER: Record<CrowdCover, number> = { global: 0, own: 1, merged: 2 };

/**
 * The options of {@link createCrowd}.
 *
 * @example
 * ```ts
 * const crowd = await createCrowd(renderer, { capacity: 4_000_000, targetFps: 30 });
 * ```
 */
export interface CreateCrowdOptions {
  /**
   * Points the crowd's cloud holds, all copies together at their levels. Default and most: what one buffer of 16 bytes
   * a point may bind on the device (8,388,608 on a device that asks for no limits).
   */
  readonly capacity?: number;
  /** Where the copies stay (the sort spreads its depth steps across it). Default 40 m round the origin. */
  readonly bounds?: { readonly center: [number, number, number]; readonly radius: number };
  /**
   * Poses a second each clip is worked out at, once, the first time a copy plays it (then kept on the card: a frame
   * poses nothing). Default 60.
   */
  readonly poseRate?: number;
  /** Room on the card for those poses, MB. Default 64; at most what one bound buffer leaves (about 117 MB). */
  readonly poseMB?: number;
  /** Copies at most. Default 4096. */
  readonly maxMembers?: number;
  /** A copy this tall on screen, pixels, draws every point; half as tall, a quarter of them. Default 900. */
  readonly fullDetailPx?: number;
  /** The frames a second to hold by drawing thinner (0: never). Default 30. */
  readonly targetFps?: number;
  /** The thinnest level: every 2^maxLevel-th point. Default 9 (1 in 512). */
  readonly maxLevel?: number;
  /**
   * How a thinned copy covers the points left out, per level: its kept points' covariance times 2^growth and their
   * opacity times 2^opacity (until opaque). Defaults 0.75 and 1. Measured against every point on three public characters
   * seen from 20 degrees above, front, side and back: with 0.5 and 0.5 the white ground showed through
   * 14 % of a 60 px figure and 10 % of a 100 px one; with 0.75 and 1, 1.8 % and 2.1 %, and the outline
   * grew by at most 0.4 % of the figure. Growth 1 with opacity 0 had swelled arms and legs at 1 in 32.
   */
  readonly growth?: number;
  readonly opacity?: number;
  /**
   * How a thinned copy covers the points it leaves out. `'global'`: every 2^L-th point, each grown by `growth` and
   * `opacity`. `'own'` and `'merged'`: the first points of an even order worked out once per character as it joins
   * (`crowdLevels.ts`, in a worker), each grown to its own patch of the points left out (`'own'`) or drawn as that patch
   * (`'merged'`). Default `'global'`.
   */
  readonly cover?: CrowdCover;
  /**
   * For `'own'` and `'merged'`: how far a kept point reaches towards its level's nearest seen neighbours, as a share of
   * the mean of their offsets' squares (its spread grows by `reach` times that). Default 0.5.
   */
  readonly reach?: number;
  /**
   * How the cloud is sorted. `'stable'` (the default): as a character is, every point in a fixed order (no flicker
   * between points at one depth), every slot sorted and drawn. `'culled'`: as a place is, its free slots and the
   * points out of view put last and not drawn, its depth steps spent near the camera; but every free slot is counted
   * into one depth step, and a cloud mostly free jams on that count (measured: 1 copy at 31 frames a second, the
   * tab lost at 16), so it is for a cloud filled near its size.
   */
  readonly sort?: 'culled' | 'stable';
  /**
   * Slots at the cloud's end kept for points the page writes itself (`extraPoints`), sorted and drawn with every copy's:
   * a place's points, an effect's particles. The copies get the rest. Default 0.
   */
  readonly extra?: number;
  /**
   * The sort's depth steps spent near the camera, its order kept stable (`setStableSortDepthCurve`): metres below which
   * the steps stay nearly even. For a cloud that reaches far (a place in `extra`): over 330 m even steps are 5 mm, and a
   * close character's layers a few millimetres apart draw in the wrong order. Default none (even steps).
   */
  readonly sortNear?: number;
}

/**
 * A character loaded once for a crowd ({@link Crowd.addCharacter}).
 *
 * @example
 * ```ts
 * const jax = await crowd.addCharacter(url);
 * console.log(jax.points, jax.clips);
 * ```
 */
export interface CrowdCharacter {
  /** Its points (the package's, with its pose corrections'). */
  readonly points: number;
  /** Its clips. */
  readonly clips: readonly string[];
}

/**
 * One copy in a crowd ({@link Crowd.spawn}).
 *
 * @example
 * ```ts
 * const m = crowd.spawn(jax, { position: [2, 0, -3], yaw: Math.PI });
 * m.position.x += 0.5;
 * m.play('wave');
 * ```
 */
export interface CrowdMember {
  /** Where it stands (its feet), in the crowd's frame. */
  readonly position: Vector3;
  /** Its turn about the up axis, radians (0 faces +z). */
  yaw: number;
  /** Its size (1: as exported). */
  scale: number;
  /** The level it is drawn at now (0 every point; NaN out of view). */
  readonly level: number;
  /** A level to draw at whatever its size (for a look at the levels); null for its size's. */
  forceLevel: number | null;
  /** Its clip. */
  readonly clip: string;
  /**
   * Play a clip of its character, from its own offset into it.
   *
   * @param clip The clip.
   * @returns Nothing.
   */
  play(clip: string): void;
  /**
   * How far its arrival has come (the studio's materialise for a character: drawn only whole, all its points fading in
   * together, 1 - (1 - a)^appear each): 0 not there, 1 there (the default).
   */
  appear: number;
  /** Its first slot in the crowd's cloud and its points there, last frame (-1 and 0 when it was not drawn). */
  readonly slotNow: number;
  readonly pointsNow: number;
  /**
   * Move as a character drawn on its own does, frame by frame (its pose read from that character's skin after the
   * character's own update; a character of the same rig: the same joints), or null to play its clip again. For a hand
   * over between a character drawn whole up close and its copy in the crowd: in the same pose, only the points change.
   * With `face`, its face too, frame by frame (its blinks, its eyes, what it says): the copy's character's face on the
   * card is that character's, so EVERY copy of the same character shows it. For a hero up close in a crowd (its own
   * glances and blinks, as its published page), give it a character of its own: the same build, one copy.
   * Face following throws if the character has a UV attachment installed. If one is installed later, face following
   * pauses while it is installed. If loading replaces the character runtime, call this method again after `faceReady`.
   *
   * @param character The character, or null.
   * @param options `face`: its face as well as its pose (a character of the same build).
   * @returns Nothing.
   */
  follow(character: GameableCharacter | null, options?: { readonly face?: boolean }): void;
  /**
   * Take it out of the crowd.
   *
   * @returns Nothing.
   */
  remove(): void;
}

/**
 * Many copies of a few characters, drawn as one ({@link createCrowd}).
 *
 * @example
 * ```ts
 * scene.add(crowd.object3D);
 * renderer.setAnimationLoop(() => {
 *   crowd.update(timer.getDelta(), camera);
 *   renderer.render(scene, camera);
 * });
 * ```
 */
export interface Crowd {
  /** Add it to the scene once. */
  readonly object3D: Object3D;
  /**
   * Load a character once, for any number of copies.
   *
   * @param url Its `character.json`.
   * @param options The loader's options (its fetch, progress, signal, and its `life`, as its published page plays it:
   *   the lookup's life setting or `true`); the crowd sets the rest. With `life` its idle is taken once with its life
   *   over it (`lifeSeconds`), and every copy plays that stretch; without, the package's idle.
   * @returns The character.
   */
  addCharacter(
    url: string,
    options?: Pick<LoadGameableCharacterOptions, 'fetch' | 'onProgress' | 'signal' | 'life'> & {
      /**
       * With `life`: how long a stretch of its idle with its life (breathing, weight shifts, glances) is taken, seconds,
       * played as a seamless loop by its copies, each from its own moment. Default 12.
       */
      readonly lifeSeconds?: number;
    },
  ): Promise<CrowdCharacter>;
  /**
   * Add a copy.
   *
   * @param character A character from `addCharacter`.
   * @param at Where it stands, its turn and size, its clip (default `idle`, else the first) and its offset into
   *   the clip (0 to 1; default its own).
   * @returns The copy.
   */
  spawn(
    character: CrowdCharacter,
    at?: {
      position?: [number, number, number];
      yaw?: number;
      scale?: number;
      clip?: string;
      phase?: number;
    },
  ): CrowdMember;
  /**
   * Every copy plays this clip (copies whose character has none keep theirs).
   *
   * @param clip The clip.
   * @returns Nothing.
   */
  playAll(clip: string): void;
  /**
   * Stop the clips' clocks (the copies hold their poses) or start them again.
   *
   * @param frozen True to stop.
   * @returns Nothing.
   */
  setFrozen(frozen: boolean): void;
  /**
   * Pose and place every copy for this frame. Call once a frame before rendering.
   *
   * @param dt Seconds since the last frame.
   * @param camera The camera the frame is drawn with.
   * @returns Nothing.
   */
  update(dt: number, camera: Camera): void;
  /**
   * What the last frame drew.
   *
   * @returns Its copies drawn and out of view, points drawn, the levels' counts, the thinning held for the frame
   *   rate, and the frame's time on the page.
   */
  stats(): CrowdStats;
  /**
   * Set the depth of field ({@link CrowdFocus}), or null for none (every copy sharp), from the next frame.
   *
   * @param focus The focus.
   * @returns Nothing.
   */
  setFocus(focus: CrowdFocus | null): void;
  /**
   * A test lever: draw every copy with this cover from the next frame (`'own'` and `'merged'` only in a crowd made with
   * one of them, which works out the even levels).
   *
   * @param cover The cover.
   * @param tune For `'global'`: its growth and opacity; for `'own'` and `'merged'`: the reach (as the options'); and
   *   the size drawn whole (`fullDetailPx`, for a look at a picture drawn at another pixel ratio).
   * @returns Nothing.
   */
  setCover(
    cover: CrowdCover,
    tune?: { growth?: number; opacity?: number; reach?: number; fullDetailPx?: number },
  ): void;
  /**
   * A test lever: draw the points with another of the splat's point shapes (`'studio'`, the crowd's first choice, for a
   * look at the difference). Rebuilds the material.
   *
   * @param shape The shape.
   * @returns Nothing.
   */
  setPointShape(shape: 'studio' | 'size-aware'): void;
  /**
   * A test lever: the cloud's points as drawn last (centres, 4 floats a slot; colours, rgba8 a slot), read back from the
   * card, with each copy's `slotNow` / `pointsNow` saying which are whose (for a page that makes particles land on a
   * copy's own points).
   *
   * @returns The centres and colours.
   */
  readPoints(): Promise<{ center: Float32Array; color: Uint32Array }>;
  /**
   * The slots kept for the page's own points (`CreateCrowdOptions.extra`): where they start, how many, the cloud's four
   * output attributes to write them into (centre vec4; covariance xx xy xz yy; yz zz 0 0; colour rgba8), and a way to
   * empty a range of them.
   *
   * @returns The slots.
   */
  extraPoints(): {
    offset: number;
    count: number;
    outputs: CrowdBinding['outputs'];
    clear(offset: number, count: number): void;
    /** say the page wrote some of them this frame (the sort runs again) */
    changed(): void;
    splat: AnimatedSplat['splat'];
  };
  /**
   * Free the crowd and its characters.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * What a crowd's last frame drew ({@link Crowd.stats}).
 *
 * @example
 * ```ts
 * const { drawn, points } = crowd.stats();
 * ```
 */
export interface CrowdStats {
  readonly members: number;
  readonly drawn: number;
  readonly culled: number;
  readonly points: number;
  readonly levels: readonly number[];
  readonly bias: number;
  readonly poses: number;
  readonly dispatches: number;
  readonly updateMs: number;
  readonly poseMs: number;
}

/** A copy of a character's face (its head pass's points) into the crowd's buffer, as one compute pass. */
type HeadCopy = ComputeNode;

interface Template extends CrowdCharacter {
  readonly character: GameableCharacter;
  readonly hook: CrowdHook;
  readonly source: CrowdSource & { writeSkin(into: Float32Array): void };
  readonly program: ReturnType<typeof crowdBoundProgram>;
  readonly mixer: AnimationMixer;
  readonly actions: Map<string, AnimationAction>;
  readonly durations: Map<string, number>;
  readonly headBase: number;
  readonly restHead: HeadCopy;
  face: FollowedFace | null;
  readonly standingPose: number;
  /** Points at each level (every chunk's share). */
  readonly pointsAt: readonly number[];
  /** Each clip's first pose and frame count, or null when the cache has no room. */
  readonly baked: Map<string, { base: number; frames: number } | null>;
  /** Its chunks as the crowd binds them: with their even levels in their `aux` when the crowd works them out. */
  readonly chunks: CrowdSource['chunks'];
  /** The even levels: milliseconds to work them out (worker or page), and bytes they add on the card. */
  readonly levelsMs: number;
  readonly levelsBytes: number;
  playing: string | null;
  members: Member[];
}

interface FollowedFace {
  readonly copy: HeadCopy;
  readonly source: CrowdSource;
  isAvailable(): boolean;
}

interface Member extends CrowdMember {
  readonly template: Template;
  phase: number;
  clipName: string;
  levelNow: number;
  removed: boolean;
  /** The character it moves as ({@link CrowdMember.follow}): its skin's source, and its own pose's place on the card. */
  followed: {
    readonly write: (into: Float32Array) => void;
    readonly base: number;
    readonly face: FollowedFace | null;
  } | null;
  /** Its distance from the camera this frame, metres (for the depth of field). */
  distanceNow: number;
  slotNow: number;
  pointsNow: number;
}

/** The number of vec4s a pose of `joints` joints takes. */
const poseVec4s = (joints: number): number => joints * 4;

/**
 * Make a crowd: many copies of a few characters on one stage, each character loaded once, every copy drawn in one
 * cloud, thinned by its size on screen and the frame rate (see {@link Crowd}). WebGPU only.
 *
 * @param renderer Your `WebGPURenderer`, after `await renderer.init()`.
 * @param options Its cloud's size and bounds, poses per clip, detail and frame rate.
 * @returns The crowd. Add `object3D` to your scene and call `update` every frame.
 * @example
 * ```ts
 * import { createCrowd } from 'gameable/three';
 *
 * const crowd = await createCrowd(renderer);
 * scene.add(crowd.object3D);
 * const jax = await crowd.addCharacter('https://studio.example/.../character.json');
 * for (let i = 0; i < 100; i++) crowd.spawn(jax, { position: [(i % 10) * 1.2, 0, -Math.floor(i / 10) * 1.2] });
 * crowd.playAll('walk');
 * renderer.setAnimationLoop(() => {
 *   crowd.update(timer.getDelta(), camera);
 *   renderer.render(scene, camera);
 * });
 * ```
 */
export async function createCrowd(
  renderer: WebGPURenderer,
  options: CreateCrowdOptions = {},
): Promise<Crowd> {
  // One cloud's buffers are each bound whole: 16 bytes a point under the device's binding limit (128 MiB, 8,388,608
  // points, on a device that asks for no limits).
  const device = getGPUDevice(renderer);
  const bindingLimit = device.limits.maxStorageBufferBindingSize;
  const fullCapacity = Math.min(options.capacity ?? Infinity, Math.floor(bindingLimit / 16));
  // the slots at the end kept for the page's own points; the copies have the rest
  const extra = Math.max(0, Math.min(fullCapacity - 1, Math.floor(options.extra ?? 0)));
  const capacity = fullCapacity - extra;
  const bounds = options.bounds ?? { center: [0, 1, 0] as [number, number, number], radius: 40 };
  const poseRate = Math.max(1, options.poseRate ?? 60);
  const maxMembers = options.maxMembers ?? 4096;
  let fullDetailPx = options.fullDetailPx ?? 900;
  const targetFps = options.targetFps ?? 30;
  const maxLevel = Math.min(CROWD_LEVELS - 1, Math.max(0, Math.round(options.maxLevel ?? 9)));
  let growth = options.growth ?? 0.75;
  let opacity = options.opacity ?? 1;
  let cover = COVER_NUMBER[options.cover ?? 'global'];
  let reach = options.reach ?? 0.5;
  let focus: CrowdFocus | null = null;
  // the even levels' workers (none for a crowd that thins by every 2^L-th point)
  const levelPool = (options.cover ?? 'global') === 'global' ? null : createCrowdLevelPool();
  // the chunks' aux copies the crowd made (their copies on the page let go once on the card)
  const levelAttributes: StorageInstancedBufferAttribute[] = [];

  // Each point drawn as a character drawn alone draws it (its look's default, 'size-aware'): the engine's soft point,
  // its opacity lowered as the dilation widens it, while it is small on screen, the studio's once it is large. The
  // studio's point for every size (the crowd's first choice) kept a far copy's tiny points whole-opaque with almost no
  // blur: hard stair-stepped outlines and sparkle on every far copy, as if
  // it had no anti-aliasing.
  const cloud: AnimatedSplat = await createAnimatedSplat(renderer, {
    capacity: fullCapacity,
    boundingSphere: { center: bounds.center, radius: bounds.radius },
    colorSpace: 'srgb',
    kernel: 'studio',
    pointShape: 'size-aware',
  });
  cloud.object3D.name = 'GameableCrowd';
  if (options.sort === 'culled') cloud.splat.setSortDepthCurve(1, 2);
  else if (options.sortNear) cloud.splat.setStableSortDepthCurve(options.sortNear);
  // the page's own slots start empty
  if (extra > 0) cloud.clearSlots({ offset: capacity, count: extra });
  const nodes = cloud.nodes as unknown as Record<
    'center' | 'covarianceA' | 'covarianceB' | 'color',
    { value: object }
  >;
  const outputs: CrowdBinding['outputs'] = {
    center: nodes.center.value,
    covarianceA: nodes.covarianceA.value,
    covarianceB: nodes.covarianceB.value,
    color: nodes.color.value,
  };

  // The crowd's buffer (vec4s): member rows, animated poses, then each character's head and standing pose.
  const rowsVec4 = maxMembers * CROWD_ROW_VEC4S;
  // (the whole buffer is bound at once, so it stays under the binding limit: the poses get what the rows and heads leave)
  const headsVec4Room = 1 << 20;
  const posesVec4 = Math.max(
    0,
    Math.min(
      Math.floor(((options.poseMB ?? 64) * 1e6) / 16),
      Math.floor(bindingLimit / 16) - rowsVec4 - headsVec4Room,
    ),
  );
  const headsVec4 = headsVec4Room;
  const posesAt = rowsVec4;
  const headsAt = posesAt + posesVec4;
  const dataVec4 = headsAt + headsVec4;
  const dataArray = new Float32Array(dataVec4 * 4);
  const dataBits = new Uint32Array(dataArray.buffer);
  const data = new StorageInstancedBufferAttribute(dataArray, 4);
  const dataWrite = storage(data, 'vec4', dataVec4);
  let posesUsed = 0;
  let headsUsed = 0;

  const templates: Template[] = [];
  const scratch = new Float32Array(1024 * 16);
  let frozen = false;
  let clock = 0;
  let disposed = false;
  let pendingAdds = 0;
  /** Reject additions after the crowd has been disposed. */
  function requireLiveCrowd(): void {
    if (disposed) throw new Error('createCrowd: the crowd has been disposed');
  }
  /** Give back the buffers once in-flight preparation has stopped using them. */
  function releaseCrowdStorage(): void {
    cloud.dispose();
    releaseStorageAttribute(renderer, data);
  }
  let pass: SrgbPass | null = null;
  let passScene: Scene | null = null;
  let lastUsed = 0;
  let bias = 0;
  const held: FrameRateHold = { interval: 1000 / 60, slowFor: 0, fastFor: 0, bias: 0 };
  let lastAt = 0;
  let consecutiveHitches = 0;
  // End of the latest load's settling window. Sample only intervals that start at or after it.
  let settledAfter = 0;
  // characters are added one after another: two at once shared the crowd's buffers on the card (on the studio's stage,
  // 600 copies of two characters asked for together: the second one's binding found no buffer)
  let addChain = Promise.resolve();
  let last: CrowdStats = {
    members: 0,
    drawn: 0,
    culled: 0,
    points: 0,
    levels: [],
    bias: 0,
    poses: 0,
    dispatches: 0,
    updateMs: 0,
    poseMs: 0,
  };
  const frustum = new Frustum();
  const viewProjection = new Matrix4();
  const sphere = new Sphere();
  const cameraAt = new Vector3();
  const cameraWorld = new Vector3();
  const dummyCamera = new PerspectiveCamera();
  // the camera a character's life looks at while its idle is taken: in front of it at a standing person's eyes
  const lifeCamera = new PerspectiveCamera(35, 1, 0.1, 100);
  lifeCamera.position.set(0, 1.6, 3);
  lifeCamera.lookAt(0, 1.5, 0);
  lifeCamera.updateMatrixWorld();
  const levelOf = new Float32Array(maxMembers);
  // the followed copies' poses' places, let go by a copy that stopped following, for the next (one pose of the most
  // joints each)
  const followRoom: number[] = [];

  let gpuData: GPUBuffer | undefined;
  /**
   * Upload a CPU-written span, independently of deformation dispatches. The same buffer holds GPU-written heads.
   *
   * @param start The first float.
   * @param count The number of floats.
   */
  function upload(start: number, count: number): void {
    if (count === 0) return;
    gpuData ??= acquireStorageGPUBuffer(renderer, data);
    const bytes = Float32Array.BYTES_PER_ELEMENT;
    device.queue.writeBuffer(
      gpuData,
      start * bytes,
      dataArray.buffer,
      start * bytes,
      count * bytes,
    );
  }
  /** A clip's poses, worked out once: `poseRate` a second of it, each its skin matrices. */
  const bake = (t: Template, clip: string): void => {
    if (t.baked.has(clip)) return;
    const action = t.actions.get(clip);
    if (!action) return;
    const duration = t.durations.get(clip) ?? 1;
    const size = poseVec4s(t.source.joints);
    // as many poses a second as there is room for, `poseRate` at most (a long clip on a full crowd gets fewer)
    const room = Math.floor((posesVec4 - posesUsed) / size);
    const frames = Math.max(1, Math.min(room, Math.ceil(duration * poseRate)));
    if (room < 1) {
      console.warn(
        `createCrowd: no room on the card for the poses of ${clip} (poseMB); its copies stand still`,
      );
      t.baked.set(clip, null);
      return;
    }
    const base = posesAt + posesUsed;
    posesUsed += frames * size;
    t.mixer.stopAllAction();
    action.play();
    t.playing = clip;
    for (let f = 0; f < frames; f++) {
      action.time = Math.min(duration, (f / frames) * duration);
      t.mixer.update(0);
      t.source.writeSkin(scratch);
      dataArray.set(scratch.subarray(0, t.source.joints * 16), (base + f * size) * 4);
    }
    upload(base * 4, frames * size * 4);
    posesBaked += frames;
    t.baked.set(clip, { base, frames });
  };
  let posesBaked = 0;
  let framesDrawn = 0;
  let releasing = true;

  // a character's face (its head pass's points) copied into its place in the crowd's buffer
  const headCopy = (
    head: StorageInstancedBufferAttribute,
    capacity: number,
    at: number,
  ): HeadCopy => {
    const headIn = storage(head, 'vec4', capacity).toReadOnly();
    const base = uniform(at, 'uint');
    return Fn(() => {
      dataWrite.element(base.add(instanceIndex)).assign(headIn.element(instanceIndex));
    })().compute(capacity);
  };

  /**
   * Prepare and register a loaded character, releasing it if registration fails.
   *
   * @param character The loaded character.
   * @param url The character package URL.
   * @param loaderOptions How the character was loaded.
   * @param lifeSeconds How much of its idle to sample.
   * @returns The registered template.
   */
  async function prepareCharacter(
    character: GameableCharacter,
    url: string,
    loaderOptions: LoadGameableCharacterOptions,
    lifeSeconds: number | undefined,
  ): Promise<CrowdCharacter> {
    const ownedLevels: StorageInstancedBufferAttribute[] = [];
    const chunks: CrowdSource['chunks'][number][] = [];
    let program: Template['program'] | undefined;
    let restHead: HeadCopy | undefined;
    let registered = false;
    try {
      requireLiveCrowd();
      const hook = (character as unknown as Record<symbol, CrowdHook | undefined>)[CROWD_HOOK];
      // its face in (a character that stands first takes its face in on its own updates), then its head pass and
      // first pose once, into its own cloud, which the crowd never draws
      const face = { in: false };
      void character.faceReady.then(() => {
        face.in = true;
      });
      const until = performance.now() + 60_000;
      while (!face.in && performance.now() < until) {
        character.update(1 / 60, dummyCamera);
        await new Promise((resolve) => setTimeout(resolve, 16));
        requireLiveCrowd();
      }
      character.update(1 / 60, dummyCamera);
      character.update(1 / 60, dummyCamera);
      const source = hook?.runtime?.crowdSource?.() ?? null;
      if (!hook || !source) {
        throw new Error(
          `createCrowd: ${url} cannot be drawn in a crowd here (WebGPU's TSL path only)`,
        );
      }
      if (source.joints > 160) {
        throw new Error(
          `createCrowd: ${url} has ${String(source.joints)} joints, a crowd's poses hold 160`,
        );
      }
      const standing = new Float32Array(source.joints * 16);
      source.writeSkin(standing);
      // With its life (as its published page plays it at rest): its idle taken once, `lifeSeconds` of it at 30 poses a
      // second, its own clock and its life layer looking at a camera in front of it; the first two seconds blended from
      // the two after the stretch's end, so the stretch loops with no jump. Its copies play it, each from its own moment.
      let lifeIdle: { poses: Float32Array; frames: number; seconds: number } | null = null;
      if (
        loaderOptions.life !== undefined &&
        loaderOptions.life !== false &&
        character.clips.includes('idle')
      ) {
        const rate = 30;
        const loop = Math.max(2, lifeSeconds ?? 12);
        const loopFrames = Math.round(loop * rate);
        const blendFrames = 2 * rate;
        const per = source.joints * 16;
        const taken = new Float32Array((loopFrames + blendFrames) * per);
        character.play('idle', { fade: 0 });
        for (let f = 0; f < loopFrames + blendFrames; f++) {
          character.update(1 / rate, lifeCamera);
          source.writeSkin(scratch);
          taken.set(scratch.subarray(0, per), f * per);
          if (f % 60 === 59) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            requireLiveCrowd();
          }
        }
        for (let i = 0; i < blendFrames; i++) {
          const w = i / blendFrames;
          for (let k = 0; k < per; k++)
            taken[i * per + k] =
              taken[(loopFrames + i) * per + k] * (1 - w) + taken[i * per + k] * w;
        }
        lifeIdle = {
          poses: taken.subarray(0, loopFrames * per),
          frames: loopFrames,
          seconds: loopFrames / rate,
        };
      }
      const headSpace = source.head.capacity + poseVec4s(source.joints);
      if (headsUsed + headSpace > headsVec4)
        throw new Error('createCrowd: no room for another head in the crowd');
      hook.releaseOwnCloud();
      // Its even levels (`crowdLevels.ts`): each chunk's points read from its records, the order and the patches worked
      // out in a worker, appended to a copy of the chunk's aux, which the crowd binds; the chunk's own aux is let go
      // (nothing draws the character itself from here).
      const levelsStart = performance.now();
      let levelsBytes = 0;
      const arrayOf = async <T extends Float32Array | Uint32Array>(
        attribute: StorageInstancedBufferAttribute,
        make: new (b: ArrayBuffer) => T,
      ): Promise<T> => {
        const held = attribute.array as unknown as T;
        if (held.length > 0) return held;
        return new make(await renderer.getArrayBufferAsync(attribute));
      };
      for (const chunk of source.chunks) {
        if (!levelPool && (options.cover ?? 'global') === 'global') {
          chunks.push(chunk);
          continue;
        }
        const [floatsAttribute, uintsAttribute, auxAttribute] = chunk.attributes;
        const floats = await arrayOf(floatsAttribute, Float32Array);
        const own = await arrayOf(auxAttribute, Uint32Array);
        requireLiveCrowd();
        const at = own.length;
        const points = crowdLevelPoints(floats, chunk.count, chunk.compact === true);
        const { words } = await crowdLevelWords(points, at, levelPool);
        requireLiveCrowd();
        const aux = new Uint32Array(at + words.length);
        aux.set(own);
        aux.set(words, at);
        const attribute = new StorageInstancedBufferAttribute(aux, 1);
        ownedLevels.push(attribute);
        levelsBytes += words.byteLength;
        chunks.push({
          ...chunk,
          attributes: [floatsAttribute, uintsAttribute, attribute],
          crowdLevelsAt: at,
        });
        releaseStorageAttribute(renderer, auxAttribute);
      }
      const levelsMs = performance.now() - levelsStart;
      const mixer = new AnimationMixer(hook.rig);
      const actions = new Map<string, AnimationAction>();
      const durations = new Map<string, number>();
      for (const clip of hook.animations) {
        actions.set(clip.name, mixer.clipAction(clip));
        durations.set(clip.name, Math.max(1e-3, clip.duration));
      }
      const pointsAt = Array.from({ length: CROWD_LEVELS }, (_, L) =>
        source.chunks.reduce((n, chunk) => n + Math.ceil(chunk.count / 2 ** L), 0),
      );
      program = crowdBoundProgram(renderer, source.joints, source.shCount, source.mouthSize);
      // Build the program ahead of its first frame, pointed at a chunk for its layout.
      if (!program.compiled && chunks.length > 0) {
        program.bind(source.target, chunks[0], {
          data,
          outputs,
          rowBase: 0,
          headBase: headsAt,
          levelFirst: new Array<number>(CROWD_LEVELS).fill(0),
          levelCount: new Array<number>(CROWD_LEVELS).fill(0),
        });
        const compiling = program;
        program.compiled = Promise.resolve(renderer.compileComputeAsync([program.compute])).then(
          () => undefined,
          (error: unknown) => {
            compiling.compute.dispose();
            compiling.compiled = null;
            throw error;
          },
        );
      }
      await program.compiled;
      requireLiveCrowd();

      // Reserve storage only after the asynchronous preparation succeeded. The initialized renderer
      // submits the head copy synchronously, so a failed addition cannot reserve a hole.
      if (headsUsed + headSpace > headsVec4)
        throw new Error('createCrowd: no room for another head in the crowd');
      const headBase = headsAt + headsUsed;
      const standingPose = headBase + source.head.capacity;
      restHead = headCopy(source.head.outputAttribute, source.head.capacity, headBase);
      void renderer.compute(restHead);
      dataArray.set(standing, standingPose * 4);
      upload(standingPose * 4, standing.length);
      const template: Template = {
        character,
        hook,
        source,
        program,
        mixer,
        actions,
        durations,
        headBase,
        restHead,
        face: null,
        standingPose,
        pointsAt,
        baked: new Map(),
        chunks,
        levelsMs,
        levelsBytes,
        playing: null,
        members: [],
        points: source.points,
        clips: [...actions.keys()],
      };
      if (lifeIdle) {
        const size = poseVec4s(source.joints);
        if (posesUsed + lifeIdle.frames * size > posesVec4)
          console.warn(
            `createCrowd: no room on the card for ${url}'s idle with its life (poseMB); its copies play the package's idle`,
          );
        else {
          const at = posesAt + posesUsed;
          dataArray.set(lifeIdle.poses, at * 4);
          upload(at * 4, lifeIdle.poses.length);
          posesUsed += lifeIdle.frames * size;
          posesBaked += lifeIdle.frames;
          template.baked.set('idle', { base: at, frames: lifeIdle.frames });
          durations.set('idle', lifeIdle.seconds);
        }
      }
      headsUsed += headSpace;
      for (const attribute of ownedLevels) levelAttributes.push(attribute);
      templates.push(template);
      // its aux copies' copies on the page let go after its first frames
      releasing = true;
      registered = true;
      return template;
    } finally {
      if (!registered) {
        restHead?.dispose();
        for (const chunk of chunks) program?.release(chunk);
        for (const attribute of ownedLevels) releaseStorageAttribute(renderer, attribute);
        character.dispose();
      }
    }
  }

  const crowd: Crowd = {
    object3D: cloud.object3D,
    async addCharacter(url, loadOptions = {}) {
      requireLiveCrowd();
      const { lifeSeconds, ...loaderOptions } = loadOptions;
      const { signal } = loaderOptions;
      signal?.throwIfAborted();
      pendingAdds++;
      const before = addChain;
      let finished!: () => void;
      const done = new Promise<void>((resolve) => (finished = resolve));
      // A cancelled waiter can finish early. The following add still waits for its predecessor.
      addChain = before.then(() => done);
      try {
        if (signal) {
          let onAbort!: () => void;
          const cancelled = new Promise<void>((resolve) => {
            onAbort = () => {
              resolve();
            };
            signal.addEventListener('abort', onAbort, { once: true });
          });
          try {
            await Promise.race([before, cancelled]);
            signal.throwIfAborted();
          } finally {
            signal.removeEventListener('abort', onAbort);
          }
        } else {
          await before;
        }
        requireLiveCrowd();
        const character = await loadGameableCharacter(renderer, url, {
          ...loaderOptions,
          hair: false,
          attachPass: false,
        });
        return await prepareCharacter(character, url, loaderOptions, lifeSeconds);
      } finally {
        pendingAdds--;
        settledAfter = performance.now() + SETTLE_MS;
        finished();
        if (disposed && pendingAdds === 0) releaseCrowdStorage();
      }
    },
    spawn(character, at = {}) {
      const template = character as Template;
      if (!templates.includes(template))
        throw new Error('createCrowd: spawn a character added to this crowd');
      if (templates.reduce((n, t) => n + t.members.length, 0) >= maxMembers)
        throw new Error(`createCrowd: the crowd holds ${String(maxMembers)} copies`);
      const position = new Vector3(...(at.position ?? [0, 0, 0]));
      const clipName =
        at.clip !== undefined && template.actions.has(at.clip)
          ? at.clip
          : template.actions.has('idle')
            ? 'idle'
            : (template.clips[0] ?? '');
      const member: Member = {
        template,
        position,
        yaw: at.yaw ?? 0,
        scale: at.scale ?? 1,
        forceLevel: null,
        phase: at.phase ?? Math.random(),
        clipName,
        levelNow: Number.NaN,
        removed: false,
        followed: null,
        distanceNow: Number.NaN,
        appear: 1,
        slotNow: -1,
        pointsNow: 0,
        get level() {
          return member.levelNow;
        },
        get clip() {
          return member.clipName;
        },
        play(clip) {
          if (template.actions.has(clip)) member.clipName = clip;
        },
        follow(character, options) {
          if (!character) {
            member.followed?.face?.copy.dispose();
            if (member.followed) followRoom.push(member.followed.base);
            member.followed = null;
            return;
          }
          const followedHook = (character as unknown as Record<symbol, CrowdHook | undefined>)[
            CROWD_HOOK
          ];
          const runtime = followedHook?.runtime;
          const skin = runtime?.crowdSource?.() ?? null;
          if (!skin)
            throw new Error(
              "createCrowd: that character's pose cannot be read here (WebGPU's TSL path only)",
            );
          if (skin.joints !== template.source.joints)
            throw new Error(
              `createCrowd: that character has ${String(skin.joints)} joints, this copy's ${String(template.source.joints)}`,
            );
          if (options?.face && skin.hasUvAttachment())
            throw new Error('createCrowd: face following does not support UV attachments');
          if (
            options?.face &&
            (skin.head.capacity !== template.source.head.capacity ||
              skin.mouthSize !== template.source.mouthSize)
          )
            throw new Error(
              "createCrowd: that character's face is not this copy's (another build)",
            );
          let base = member.followed?.base ?? followRoom.pop();
          if (base === undefined) {
            const room = poseVec4s(160);
            if (posesUsed + room > posesVec4)
              throw new Error(
                'createCrowd: no room on the card for another followed pose (poseMB)',
              );
            base = posesAt + posesUsed;
            posesUsed += room;
          }
          const face = options?.face
            ? {
                copy: headCopy(skin.head.outputAttribute, skin.head.capacity, template.headBase),
                source: skin,
                isAvailable: () => followedHook?.runtime === runtime && !skin.hasUvAttachment(),
              }
            : null;
          member.followed?.face?.copy.dispose();
          member.followed = {
            write: (into) => {
              skin.writeSkin(into);
            },
            base,
            face,
          };
        },
        remove() {
          if (member.removed) return;
          member.removed = true;
          member.followed?.face?.copy.dispose();
          if (member.followed) followRoom.push(member.followed.base);
          member.followed = null;
          template.members = template.members.filter((m) => m !== member);
        },
      };
      template.members.push(member);
      return member;
    },
    playAll(clip) {
      for (const t of templates) for (const m of t.members) m.play(clip);
    },
    setFrozen(value) {
      frozen = value;
    },
    update(dt, camera) {
      if (disposed) return;
      const t0 = performance.now();
      if (!frozen) clock += dt;
      // the frame rate held: every copy thinner while frames are slow, thicker again once they are quick
      // (none counted while characters are being added, or just after: their loads' long frames are not the crowd's)
      if (lastAt > 0 && pendingAdds === 0 && lastAt >= settledAfter) {
        const ms = t0 - lastAt;
        consecutiveHitches = ms > HITCH_MS ? consecutiveHitches + 1 : 0;
        // Ignore the first two long intervals before treating the run as sustained slowdown.
        holdFrameRate(held, ms, targetFps, maxLevel, consecutiveHitches >= 3);
      } else {
        consecutiveHitches = 0;
      }
      bias = held.bias;
      lastAt = t0;
      // the scene's sRGB pass, on the scene the crowd is in
      let root: Object3D = cloud.object3D;
      while (root.parent) root = root.parent;
      const scene = (root as Partial<Scene>).isScene === true ? (root as Scene) : null;
      if (scene !== passScene) {
        pass?.dispose();
        pass = scene ? attachSrgbPass(renderer, scene) : null;
        passScene = scene;
      }
      cloud.object3D.updateWorldMatrix(true, false);
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
      camera.getWorldPosition(cameraWorld);
      cameraAt.copy(cameraWorld);
      cloud.object3D.worldToLocal(cameraAt);
      const perspective = camera as Partial<PerspectiveCamera>;
      const tanHalf = Math.tan(((perspective.fov ?? 50) * Math.PI) / 360);
      const heightPx = renderer.domElement.height || 900;

      // each copy's level by its size on screen (NaN out of view), then thinner until it all fits the cloud
      let all = 0;
      let k = 0;
      for (const t of templates)
        for (const m of t.members) {
          sphere.center.set(m.position.x, m.position.y + 0.9 * m.scale, m.position.z);
          sphere.center.applyMatrix4(cloud.object3D.matrixWorld);
          sphere.radius = 1.1 * m.scale;
          if (!frustum.intersectsSphere(sphere)) levelOf[k] = Number.NaN;
          else {
            const distance = Math.max(0.05, sphere.center.distanceTo(cameraWorld));
            m.distanceNow = distance;
            const px = ((1.8 * m.scale) / (2 * distance * tanHalf)) * heightPx;
            levelOf[k] = m.forceLevel ?? 2 * Math.log2(fullDetailPx / Math.max(1, px));
          }
          k++;
          all++;
        }
      let fit = 0;
      let points = 0;
      for (let tries = 0; tries < 16; tries++) {
        points = 0;
        k = 0;
        for (const t of templates)
          for (const m of t.members) {
            const at = levelOf[k++];
            if (Number.isNaN(at)) continue;
            const level = Math.min(maxLevel, Math.max(0, m.forceLevel ?? at + bias + fit));
            points += t.pointsAt[Math.floor(level)];
          }
        if (points <= capacity) break;
        fit += 0.5;
      }
      // still more than the cloud holds at the thinnest: the farthest copies (highest level) are left out of this frame
      if (points > capacity) {
        const order: { k: number; level: number; points: number }[] = [];
        k = 0;
        for (const t of templates)
          for (const m of t.members) {
            const at = levelOf[k];
            if (!Number.isNaN(at)) {
              const level = Math.min(maxLevel, Math.max(0, m.forceLevel ?? at + bias + fit));
              order.push({ k, level: at, points: t.pointsAt[Math.floor(level)] });
            }
            k++;
          }
        order.sort((a, b) => b.level - a.level);
        for (const o of order) {
          if (points <= capacity) break;
          levelOf[o.k] = Number.NaN;
          points -= o.points;
        }
      }

      // poses: each clip a copy plays, worked out the first time (a frame poses nothing after)
      const p0 = performance.now();
      for (const t of templates) for (const m of t.members) bake(t, m.clipName);
      // A following copy reads its pose after the character's own update. The last active face
      // follow supplies both the head and the facial values for every copy of its template.
      for (const t of templates) {
        let face: FollowedFace | null = null;
        for (const m of t.members) {
          if (!m.followed) continue;
          const per = t.source.joints * 16;
          m.followed.write(scratch);
          dataArray.set(scratch.subarray(0, per), m.followed.base * 4);
          upload(m.followed.base * 4, per);
          if (m.followed.face?.isAvailable()) face = m.followed.face;
        }
        if (face) void renderer.compute(face.copy);
        else if (t.face) void renderer.compute(t.restHead);
        t.face = face;
      }
      const poseMs = performance.now() - p0;
      // the depth of field: a copy's blur's square, metres^2, at its distance (CrowdFocus)
      const blurSquare = (distance: number): number =>
        crowdBlurSquare(focus, distance, tanHalf, heightPx);

      // rows: each character's copies in level order, each its place, level, pose and first slot
      let row = 0;
      let slot = 0;
      let drawn = 0;
      const levels = new Array<number>(CROWD_LEVELS).fill(0);
      const plan: { t: Template; rowBase: number; first: number[]; count: number[] }[] = [];
      k = 0;
      for (const t of templates) {
        const levelsHere: { m: Member; level: number }[][] = Array.from(
          { length: CROWD_LEVELS },
          () => [],
        );
        for (const m of t.members) {
          const at = levelOf[k++];
          if (Number.isNaN(at)) {
            m.levelNow = Number.NaN;
            m.slotNow = -1;
            m.pointsNow = 0;
            continue;
          }
          const level = Math.min(maxLevel, Math.max(0, m.forceLevel ?? at + bias + fit));
          m.levelNow = level;
          levelsHere[Math.floor(level)].push({ m, level });
        }
        const rowBase = row;
        const first: number[] = [];
        const count: number[] = [];
        for (let L = 0; L < CROWD_LEVELS; L++) {
          first.push(row - rowBase);
          count.push(levelsHere[L].length);
          levels[L] += levelsHere[L].length;
          for (const { m, level } of levelsHere[L]) {
            const at = row * CROWD_ROW_VEC4S * 4;
            const c = Math.cos(m.yaw) * m.scale,
              s = Math.sin(m.yaw) * m.scale;
            // [A | t]: a turn about y times the size, then the place
            dataArray[at] = c;
            dataArray[at + 1] = 0;
            dataArray[at + 2] = s;
            dataArray[at + 3] = m.position.x;
            dataArray[at + 4] = 0;
            dataArray[at + 5] = m.scale;
            dataArray[at + 6] = 0;
            dataArray[at + 7] = m.position.y;
            dataArray[at + 8] = -s;
            dataArray[at + 9] = 0;
            dataArray[at + 10] = c;
            dataArray[at + 11] = m.position.z;
            // the level: its fade, and the growth of the points the next level keeps and of the others
            const fade = L >= maxLevel ? 0 : level - L;
            dataArray[at + 12] = fade;
            // (the even levels' copies: the reach towards their neighbours)
            dataArray[at + 13] = cover > 0 ? reach : 2 ** ((L + fade) * growth);
            dataArray[at + 14] = 2 ** (L * growth);
            dataArray[at + 15] = growth > 0 ? opacity / growth : 0;
            // its moment of its clip: the clock plus its own offset, the nearest pose worked out
            const clip = t.baked.get(m.clipName);
            const duration = t.durations.get(m.clipName) ?? 1;
            const time = (((clock + m.phase * duration) % duration) + duration) % duration;
            const frame = clip ? Math.round((time / duration) * clip.frames) % clip.frames : 0;
            dataBits[at + 16] = m.followed
              ? m.followed.base
              : (clip?.base ?? t.standingPose) + frame * poseVec4s(t.source.joints);
            dataBits[at + 17] = slot;
            // the depth of field's blur's square (metres^2) at its distance
            dataArray[at + 18] = blurSquare(m.distanceNow);
            dataBits[at + 19] = cover;
            // its arrival (the studio's materialise: drawn only whole)
            dataArray[at + 20] = Math.max(0, Math.min(1, m.appear));
            dataArray[at + 21] = 0;
            dataArray[at + 22] = 0;
            dataArray[at + 23] = 0;
            m.slotNow = slot;
            m.pointsNow = t.pointsAt[L];
            slot += t.pointsAt[L];
            row++;
            drawn++;
          }
        }
        if (row > rowBase) plan.push({ t, rowBase, first, count });
      }
      // slots used last frame and not this one: blanked
      if (slot < lastUsed) cloud.clearSlots({ offset: slot, count: lastUsed - slot });
      lastUsed = slot;
      upload(0, row * CROWD_ROW_VEC4S * 4);

      // one dispatch per chunk of each character, every copy of it at once
      let dispatches = 0;
      for (const { t, rowBase, first, count } of plan) {
        t.source.target.camera.set(cameraAt.x, cameraAt.y, cameraAt.z, 0);
        const binding: CrowdBinding = {
          data,
          outputs,
          rowBase,
          headBase: t.headBase,
          levelFirst: first,
          levelCount: count,
        };
        for (const chunk of t.chunks) {
          t.program.bind(t.source.target, chunk, binding, t.face?.source.target);
          void renderer.compute(t.program.compute);
          dispatches++;
        }
      }
      if (dispatches > 0 || slot !== points) cloud.markGaussiansChanged();
      cloud.object3D.visible = slot > 0 || extra > 0;
      // the cloud's copies on the page of what the card holds (its empty slots, the sort's): let go once drawn
      framesDrawn++;
      if (
        releasing &&
        framesDrawn > 2 &&
        cloud.releaseCpuCopies().waiting === 0 &&
        releaseStorageCopies(renderer, levelAttributes).waiting === 0
      )
        releasing = false;
      last = {
        members: all,
        drawn,
        culled: all - drawn,
        points: slot,
        levels,
        bias: bias + fit,
        poses: posesBaked,
        dispatches,
        updateMs: performance.now() - t0,
        poseMs,
      };
    },
    setFocus(next) {
      focus = next;
    },
    setCover(next, tune) {
      cover = levelPool || next === 'global' ? COVER_NUMBER[next] : cover;
      growth = tune?.growth ?? growth;
      opacity = tune?.opacity ?? opacity;
      reach = tune?.reach ?? reach;
      fullDetailPx = tune?.fullDetailPx ?? fullDetailPx;
    },
    setPointShape(shape) {
      cloud.splat.setPointShape(shape);
    },
    extraPoints() {
      return {
        offset: capacity,
        count: extra,
        outputs,
        clear(offset, count) {
          cloud.clearSlots({ offset, count });
          cloud.markGaussiansChanged();
        },
        changed() {
          cloud.markGaussiansChanged();
        },
        splat: cloud.splat,
      };
    },
    async readPoints() {
      const read = renderer as unknown as { getArrayBufferAsync(a: unknown): Promise<ArrayBuffer> };
      const center = new Float32Array(await read.getArrayBufferAsync(outputs.center));
      const color = new Uint32Array(await read.getArrayBufferAsync(outputs.color));
      return { center, color };
    },
    stats() {
      return last;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pass?.dispose();
      pass = null;
      levelPool?.dispose();
      for (const attribute of levelAttributes) releaseStorageAttribute(renderer, attribute);
      for (const t of templates) {
        t.restHead.dispose();
        for (const member of t.members) member.followed?.face?.copy.dispose();
        for (const chunk of t.chunks) t.program.release(chunk);
        t.mixer.stopAllAction();
        t.character.dispose();
      }
      templates.length = 0;
      cloud.object3D.removeFromParent();
      if (pendingAdds === 0) releaseCrowdStorage();
    },
  };
  cloud.object3D.visible = false;
  return crowd;
}
