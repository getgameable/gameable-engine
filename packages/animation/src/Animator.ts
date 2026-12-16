/**
 * Animator — the layered animator.
 *
 * Four layers, evaluated in this order every frame:
 *
 * 1. **body base** — an `AnimationMixer`. Weights come from the body graph when
 *    one is set, from `state.clips` when the guest drives clips explicitly, and
 *    otherwise from the speed-matched locomotion blend.
 * 2. **additive / gesture** — the one-slot {@link GestureChannel}, applied
 *    after the base weights and before `mixer.update`, so the base layer's
 *    per-frame weight reset cannot clobber the gesture envelope.
 * 3. **face** — face clips blended in ARKit-52 and mapped into the bundle's
 *    expression space, or the guest's own expression vector.
 * 4. **procedural** — blink into the ARKit blink channels, head aim into
 *    {@link Animator.jointOverrides}, and the residual aim out as gaze; and, when the
 *    animator has one switched on, the feet's layer ({@link AnimatorOptions.footPlant}): a
 *    foot the walk blend's clips say is down is held where it landed.
 *
 * `update` allocates nothing. Every buffer, map and scratch quaternion is
 * created in {@link createAnimator} and reused, the graph's indices are
 * memoised on the graph's identity, and the head aim parks itself when there is
 * nothing to look at.
 *
 * Time comes from `update(dt)`, not from the wall clock: gestures, face clips
 * and blink all run off the animator's own accumulated `dt` unless
 * {@link AnimatorOptions.clock} says otherwise, so pause, slow motion and
 * fixed-`dt` replay all behave.
 */
import {
  AdditiveAnimationBlendMode,
  type AnimationAction,
  type AnimationClip,
  AnimationMixer,
  type Bone,
  LoopOnce,
  LoopRepeat,
  type Object3D,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from 'three/webgpu';

import { createWeightFader, DEFAULT_FADE_SECONDS } from './clips/fadeWeights';
import { type Clock } from './clock';
import { ARKIT_COUNT } from './face/arkitNames';
import {
  createFaceClipPlayer,
  type FaceClipData,
  type FaceClipPlayer,
} from './face/faceClipPlayer';
import { createGestureChannel, type GestureChannel } from './gesture/gestureChannel';
import { applyWeights } from './graph/applyWeights';
import {
  createEvalAccumulator,
  createGraphRuntime,
  evaluateBody,
  type EvalAccumulator,
} from './graph/evalBody';
import type { BodyGraph, GraphRuntime } from './graph/types';
import {
  advanceLocomotionPhase,
  blendLocomotion,
  createLocomotionBlend,
  createLocomotionPhase,
  type FootContacts,
  type LocomotionBlend,
  type LocomotionClipMeta,
  type LocomotionIndex,
  type LocomotionPhase,
  readStrides,
  sortLocomotionClips,
  type StrideReading,
  writeLocomotionWeights,
} from './locomotion';
import type { MotionFrame, MotionLayer } from './motion/motionLayer';
import type { FootPlant, FootPlantContext } from './procedural/footPlant';
import {
  approachAngle,
  clampPitch,
  clampYawToBody,
  normalizeAngle,
  pitchTo,
  yawTo,
} from './procedural/headAim';
import { type BlinkConfig, createBlinkRuntime, type BlinkRuntime } from './procedural/blinkRuntime';
import type { LifeLayer, LifeUpdateContext } from './life/lifeLayer';
import { blinkIntervalsOf, type LifeSetting } from './life/lifeSetting';
import { type CharacterState, IDLE_CHARACTER_STATE, planarSpeed } from './state/characterState';

/**
 * Which space the bundle's expression vector is in.
 *
 * Face clips are always authored in ARKit-52. A bundle whose head model is GNM
 * wants 383 (or the reduced 68) coefficients instead, so the mapping is a
 * BUNDLE field, not a code constant — two characters in one scene can be in
 * different spaces.
 */
export interface ExpressionSpace {
  /** The space. */
  kind: 'arkit52' | 'gnm' | 'gnm68';
  /** Number of channels in {@link Animator.expression}. */
  dim: number;
  /**
   * Convert ARKit-52 weights into this space.
   *
   * Required unless `kind` is `arkit52`. Must not allocate: it runs per frame.
   *
   * @param arkit 52 ARKit weights.
   * @param out `dim` channels, written in place.
   */
  map?: (arkit: Float32Array, out: Float32Array) => void;
}

/**
 * Layers an animator runs around its motion layer, each a plain function so the animator
 * knows nothing of what they are: an action directs the motion layer before it runs and
 * fits the pose after it; the upper body plays over it; hands are held to contact points
 * after the feet. Each takes its own writing off the bones again before the next frame's
 * mixer, in the reverse order.
 */
export interface AnimatorMotionExtras {
  /** Before the motion layer: its direction for this frame. */
  before?: (frame: MotionFrame) => void;
  /** After the motion layer, under the life. */
  after?: (dt: number) => void;
  /** After the feet: the last word on the pose. */
  last?: (dt: number) => void;
  /** Take off what `last` wrote: before the feet's own restore. */
  restoreLast?: () => void;
  /** Take off what `after` wrote: after the life's restore, before the motion layer's. */
  restoreAfter?: () => void;
}

/** Head-aim tuning. All angles are radians. */
export interface HeadAimConfig {
  /** Max head yaw away from the torso. */
  maxYaw: number;
  /** Max head pitch. */
  maxPitch: number;
  /** Max additional eye yaw, on top of the head's. */
  maxEyeYaw: number;
  /** Max additional eye pitch. */
  maxEyePitch: number;
  /** Follow rate in 1/seconds. */
  rate: number;
  /** Bone names that share the aim, and the fraction each takes. */
  joints: readonly (readonly [string, number])[];
  /**
   * How far toward the target the aimed joints turn, as a fraction of the look (1, the default:
   * all the way within `maxYaw` / `maxPitch`; 0.55 is the Gameable studio's "head as it is").
   * The eyes take what is left.
   */
  share?: number;
  /** How much of what is left the eyes take (1, the default: all of it within their range). */
  eyeShare?: number;
}

/** The default head-aim tuning: 45 degrees of yaw over neck_01, neck_02 and head. */
export const HEAD_AIM_DEFAULTS: Readonly<HeadAimConfig> = Object.freeze({
  maxYaw: (45 * Math.PI) / 180,
  maxPitch: (25 * Math.PI) / 180,
  maxEyeYaw: (35 * Math.PI) / 180,
  maxEyePitch: (20 * Math.PI) / 180,
  rate: 8,
  joints: Object.freeze([
    Object.freeze(['neck_01', 0.25]),
    Object.freeze(['neck_02', 0.25]),
    Object.freeze(['head', 0.5]),
  ]) as readonly (readonly [string, number])[],
});

/**
 * What this rig calls the two bones the animator addresses by name.
 *
 * The defaults are the bone names a GNM pack uses. A skinned body exported
 * from another authoring tool spells them differently — `aosrig_v0` has `root`
 * and `c_head` — and nothing else in the animator cares, so this is the whole
 * translation table.
 */
export interface SkeletonNames {
  /** The bone {@link BodyPose.rootPos} is read from. Defaults to `pelvis`. */
  root?: string;
  /** The bone head aim measures the look direction from. Defaults to `head`. */
  head?: string;
}

/** How a clip behaves once registered. */
export interface AddClipOptions {
  /**
   * Register the clip on the additive/gesture layer instead of the base layer.
   * Additive actions are never stopped by the base layer's weight pass.
   */
  additive?: boolean;
  /** Whether the clip loops; defaults to true. */
  loop?: boolean;
}

/** The final skeleton pose for this frame. */
export interface BodyPose {
  /** Per-bone local rotations, `xyzw`, in skeleton order. */
  bones: Float32Array;
  /** The root bone's local position. */
  rootPos: Float32Array;
}

/** What `update` needs from the rest of the frame. */
export interface AnimatorUpdateContext {
  /** Camera to look at when the state names no explicit `lookAt`. */
  camera?: Object3D | null;
  /** World point to look at; overrides both the state's `lookAt` and the camera. */
  lookAt?: readonly [number, number, number] | null;
  /**
   * The character's own facing, in radians about `+Y`, for the head-aim clamp.
   *
   * Without it the clamp reads `root.rotation.y`, which is right only when the
   * rig root itself carries the facing. A skinned body parented under the
   * entity's object inherits its yaw instead, and the root stays at zero — so
   * the host passes the entity's world yaw here.
   */
  bodyYaw?: number;
  /**
   * The character's place in the world (its walker's), metres along x and z: what the
   * motion layer keeps the drawn body to. Needed only by an animator with one.
   */
  bodyX?: number;
  bodyZ?: number;
}

/** Options for {@link createAnimator}. */
export interface AnimatorOptions {
  /** The skinned rig root. Its skeleton defines the bone order of {@link BodyPose}. */
  root: Object3D;
  /**
   * Millisecond clock for the gesture, face and blink envelopes.
   *
   * Defaults to the animator's OWN accumulated `dt`: every `update(dt)` adds
   * `dt * 1000` to it, so pausing the engine pauses blinks and gestures,
   * `timeScale` slows them, and a replay at a fixed `dt` reproduces them
   * exactly. Pass `defaultClock` from this package to opt back into wall clock
   * (`performance.now()`) — appropriate only for an animator driven outside the
   * engine loop.
   */
  clock?: Clock;
  /** The bundle's expression space. */
  expressionSpace: ExpressionSpace;
  /** Locomotion clips, for the velocity-driven fallback. */
  locomotion?: LocomotionIndex;
  /** What this rig calls its root and head bones. */
  bones?: SkeletonNames;
  /** Head-aim tuning overrides. */
  headAim?: Partial<HeadAimConfig>;
  /** Blink tuning overrides, or false to disable the blink layer. */
  blink?: Partial<BlinkConfig> | false;
  /** Uniform `[0, 1)` source for blink scheduling and graph randoms. */
  random?: () => number;
  /**
   * The life layer (`createLifeLayer`): breath, weight shifts, glances, the look by the
   * character's Life setting, the package's holds. Laid over the pose after the mixer and
   * before the head aim; while it owns the look (on, with a target) the head aim parks and
   * the eyes come from it, and its blink gate closes the blink channel when the setting says
   * the character does not blink. Omit for an animator without one.
   */
  life?: LifeLayer | null;
  /**
   * The feet's layer (`createFootPlant`): while the walk blend plays, a foot its clips'
   * contacts say is down is held where it landed, on the ground under it. Run after the
   * life, before the pose is read; it does nothing until its `on` is set. Omit for an
   * animator without one.
   */
  footPlant?: FootPlant | null;
  /**
   * The motion layer (`createMotionLayer`): the body moved by matching whole takes to the
   * state's velocity and the body's facing, its starts, stops and turns the takes' own. Run
   * after the mixer and under the life; while a take has the body its contacts feed the
   * feet's layer. It does nothing until its `on` is set. Omit for an animator without one.
   */
  motion?: MotionLayer | null;
  /**
   * Layers run around the motion layer (actions, the upper body, hands held to contact
   * points): see {@link AnimatorMotionExtras}. Only with a motion layer; omit for none.
   */
  motionExtras?: AnimatorMotionExtras | null;
  /**
   * The fade on every change of the explicit clip weights (`state.clips`), in
   * seconds: a change from one set of weights to another takes this long, the
   * old clips fading out as the new fade in. Default 0.4; `false` applies each
   * set at once (the mixer of before). Settable later through
   * {@link Animator.fadeSeconds}.
   */
  fade?: number | false;
}

/**
 * Why a clip's end was reported: the clip played once and finished, or a
 * looping clip came round to its start.
 */
export type ClipEndKind = 'ended' | 'loop';

/**
 * Told when a clip ends or comes round.
 *
 * @param name The clip's runtime name.
 * @param kind `'ended'` (a once-only clip finished) or `'loop'` (a looping clip wrapped).
 * @param time The clip's local time at the report, seconds.
 */
export type ClipEndListener = (name: string, kind: ClipEndKind, time: number) => void;

/** The layered animator. */
export interface Animator {
  /** Bone names, in the order {@link BodyPose.bones} uses. */
  readonly boneNames: readonly string[];
  /** The final skeleton pose, including the procedural overrides. Reused per frame. */
  readonly bodyPose: BodyPose;
  /** The expression vector in the bundle's space. Reused per frame. */
  readonly expression: Float32Array;
  /**
   * Procedural joint rotations, by bone name.
   *
   * Each entry is a PARENT-LOCAL delta rotation (`xyzw`) that PRE-multiplies the
   * bone's animated local rotation. {@link Animator.bodyPose} already has them
   * applied; this map is for rig backends that take joint overrides separately
   * and must not have them applied twice.
   */
  readonly jointOverrides: ReadonlyMap<string, Float32Array>;
  /** Eye gaze as `[pitchL, yawL, pitchR, yawR]` in radians. Reused per frame. */
  readonly gaze: Float32Array;
  /**
   * The head aim's tuning, live: `share`, `eyeShare`, the limits and the rate may be changed
   * between frames. The joint list is fixed at creation.
   */
  readonly headAim: HeadAimConfig;
  /** The additive gesture layer. */
  readonly gesture: GestureChannel;
  /** The blink channel, or null when blink is disabled. */
  readonly blink: BlinkRuntime | null;
  /** The face-clip blender. */
  readonly face: FaceClipPlayer;
  /** The life layer, or null when the animator has none. */
  readonly life: LifeLayer | null;
  /** The feet's layer, or null when the animator has none. */
  readonly footPlant: FootPlant | null;
  /** The motion layer, or null when the animator has none (yet: see {@link Animator.setMotion}). */
  readonly motion: MotionLayer | null;
  /**
   * Give the animator its motion layer after it was made (a character that stood and idled
   * while its motion set was still arriving), or take it away with `null`. The layer comes
   * in under the life and over the mixer, as one given at the start does; the body moves
   * over to it by the layer's own inertial blend, never a pop. A layer taken away has its
   * last writing taken off the bones first, and so have the layers that ran around it.
   *
   * @param layer The layer, or null for none.
   * @param extras The layers run around it (actions, the upper body, hands held to contact
   *   points: see {@link AnimatorMotionExtras}); they come and go with the layer. Omit for none.
   */
  setMotion(layer: MotionLayer | null, extras?: AnimatorMotionExtras | null): void;
  /** Blueprint variables the body graph reads. */
  readonly variables: Map<string, unknown>;
  /**
   * The body clip weights handed to the mixer this frame, by clip name, after
   * the fade and the walk blend's fill: what is really playing. Reused per
   * frame; read, never keep.
   */
  readonly bodyWeights: ReadonlyMap<string, number>;
  /**
   * The fade on every change of the explicit clip weights, seconds; 0 applies
   * a set at once. See {@link AnimatorOptions.fade}.
   */
  fadeSeconds: number;
  /**
   * Hear a clip end (a once-only clip finishing, a looping clip coming round).
   * Reported from inside `update`, once per clip per end.
   *
   * With a motion layer, a clip only the walk blend plays (the standing, walking and
   * running clips it mixes from the speed asked) says `'loop'` only on a frame where the
   * mixer's pose is the one drawn: while a take is written over it, that clip still goes
   * round underneath, unseen, and nothing is said of it. Such a `'loop'` is told once the
   * layer has run that frame; a clip named in `state.clips` is told at once, drawn or not.
   *
   * @param listener What to tell.
   * @returns A function that stops telling it.
   */
  onClipEnd(listener: ClipEndListener): () => void;
  /**
   * Register a body clip.
   *
   * @param name Runtime name; how `state.clips` and the graph address it.
   * @param clip The clip, already bound to this rig's bone names.
   * @param options See {@link AddClipOptions}.
   */
  addClip(name: string, clip: AnimationClip, options?: AddClipOptions): void;
  /**
   * Register a face clip.
   *
   * @param name Runtime name.
   * @param clip ARKit-52 frames; see {@link FaceClipData}.
   */
  addFaceClip(name: string, clip: FaceClipData): void;
  /**
   * Set (or clear) the body graph.
   *
   * The graph is treated as IMMUTABLE from here on. Its node/edge indices, its
   * narrowed inner lists and every transition edge's rule graph are memoised on
   * the identity of the authored objects, so the per-frame path can allocate
   * nothing; editing a node array in place afterwards will not be seen. To
   * change a graph, build a new graph object and call this again — swapping is
   * free, and the caches are `WeakMap`s, so the old graph's entries go with it.
   *
   * @param graph The graph, or null to fall back to `state.clips` / locomotion.
   */
  setGraph(graph: BodyGraph | null): void;
  /**
   * Set the locomotion index used by the velocity fallback.
   *
   * @param index The index, or null to disable the fallback.
   */
  setLocomotion(index: LocomotionIndex | null): void;
  /**
   * Set the character state for the coming frames.
   *
   * @param state The state; validate untrusted input with `validateCharacterState`.
   */
  setState(state: CharacterState): void;
  /**
   * Advance every layer by `dt`.
   *
   * @param dt Seconds since the last update.
   * @param context See {@link AnimatorUpdateContext}.
   */
  update(dt: number, context?: AnimatorUpdateContext): void;
  /** Release the mixer, the actions and the clip caches. */
  dispose(): void;
}

/**
 * Collect the rig's bones.
 *
 * Prefers the first `SkinnedMesh`'s skeleton, because that order is the one the
 * lift shader and the rig backends index by. Falls back to traversal order for
 * a bones-only rig, which is what a synthetic test skeleton is.
 *
 * @param root The rig root.
 *
 * @returns The bones, in skeleton order.
 */
function collectBones(root: Object3D): Bone[] {
  const skinned: SkinnedMesh[] = [];
  root.traverse((n) => {
    if ((n as Partial<SkinnedMesh>).isSkinnedMesh === true) skinned.push(n as SkinnedMesh);
  });
  if (skinned.length > 0) return [...skinned[0].skeleton.bones];
  const bones: Bone[] = [];
  root.traverse((n) => {
    if ((n as Partial<Bone>).isBone === true) bones.push(n as Bone);
  });
  return bones;
}

/** The character's up axis, for the yaw half of the head aim. */
const UP = new Vector3(0, 1, 0);

/**
 * The character's right axis, for the pitch half of the head aim.
 *
 * A POSITIVE rotation about +X tips the +Z forward vector DOWN, so the pitch
 * angle is negated when it is turned into a rotation — the sign mistake that
 * made the first head-aim look at the floor when the camera was above.
 */
const RIGHT = new Vector3(1, 0, 0);

/**
 * How small the summed head and eye aim must be before the aim parks itself.
 *
 * `approachAngle` is exponential, so an aim released from its clamp never
 * reaches exactly zero; this is the point where it is below a ten-thousandth of
 * a degree and is indistinguishable from identity in the pose.
 */
const AIM_PARK_EPSILON = 1e-5;
/**
 * The furthest a held foot is kept from the pose's place while whole takes move the body,
 * metres: at a jump of the search the new take has the planted foot somewhere else, and the
 * foot stays down through the blend until it lifts.
 */
const MOTION_FOOT_LEASH = 0.22;
/**
 * The same while the body stands: when it moves from one standing pose to another (a take's
 * closing stand to the stand it idles on) its feet stay where they stand, however the new
 * pose would place them; they find the pose's place again at their next step.
 */
const MOTION_FOOT_LEASH_STANDING = 0.45;

/**
 * Create a layered animator.
 *
 * @param options See {@link AnimatorOptions}.
 *
 * @returns The {@link Animator}.
 */
export function createAnimator(options: AnimatorOptions): Animator {
  /**
   * Simulated milliseconds, advanced by `update(dt)`.
   *
   * The gesture, face and blink runtimes all used to read `performance.now()`
   * directly, so a paused engine still blinked, slow motion did not slow a
   * gesture down, and a fixed-`dt` replay was not reproducible. They read this
   * instead unless the caller injects its own clock.
   */
  let elapsedMs = 0;
  const now: Clock = options.clock ?? ((): number => elapsedMs);
  const root = options.root;
  const space = options.expressionSpace;
  if (space.kind !== 'arkit52' && space.map === undefined) {
    throw new Error(
      `createAnimator: expressionSpace.kind "${space.kind}" needs a map(arkit, out) function`,
    );
  }

  const aim: HeadAimConfig = { ...HEAD_AIM_DEFAULTS, ...options.headAim };

  const rootBoneName = options.bones?.root ?? 'pelvis';
  const headBoneName = options.bones?.head ?? 'head';

  const bones = collectBones(root);
  const boneNames = bones.map((b) => b.name);
  // NOT clamped to 0: a rig whose root bone is spelled differently used to have
  // bone 0's position silently reported as the root translation, which reads as
  // a character standing in the wrong place with nothing in the log to explain
  // it. -1 means "this rig has no such bone" and `rootPos` is simply not written.
  const rootBoneIndex = boneNames.indexOf(rootBoneName);
  if (rootBoneIndex < 0 && bones.length > 0) {
    console.warn(
      `[animation] createAnimator: no bone named "${rootBoneName}" in this rig; ` +
        "bodyPose.rootPos stays at zero. Pass bones.root to name the rig's own root bone.",
    );
  }

  const mixer = new AnimationMixer(root);
  /** Every registered action, base and additive. */
  const actions = new Map<string, AnimationAction>();
  /** Base-layer actions only; the weight pass may stop these. */
  const baseActions = new Map<string, AnimationAction>();
  /** The runtime name of each action, for the mixer's own end events. */
  const actionNames = new Map<AnimationAction, string>();
  const registeredLoops = new Map<string, boolean>();
  const faceClipNames = new Set<string>();

  // The mixer's manners: the explicit weights fade, the walk blend fills what
  // they leave, and a clip's end is reported.
  const fader = createWeightFader(
    options.fade === false ? 0 : (options.fade ?? DEFAULT_FADE_SECONDS),
  );
  const clipEndListeners: ClipEndListener[] = [];
  /**
   * Under a motion layer: this frame's `loop`s of the clips only the walk blend plays (their
   * names and their times at the report), held until the layer has run: see
   * {@link tellHeldLoops}. Grown on first use, then rewritten.
   */
  const heldLoopNames: string[] = [];
  const heldLoopTimes: number[] = [];
  let heldLoops = 0;
  /**
   * Tell the listeners about a mixer event.
   *
   * Under a motion layer the walk blend's own clips go round whether they are drawn or not
   * (a take is written over the mixer's pose), so a `loop` of a clip only the blend plays is
   * held until the layer has said whether a take has the body this frame. A clip the game
   * named itself (`state.clips`, while it plays and while it fades out) is told at once, as
   * ever, and so is everything on an animator without a motion layer.
   *
   * @param kind Which end.
   * @param action The action the mixer reported.
   */
  const reportEnd = (kind: ClipEndKind, action: AnimationAction): void => {
    const name = actionNames.get(action);
    if (name === undefined) return;
    if (
      motion !== null &&
      kind === 'loop' &&
      graph === null &&
      bodyWeights.has(name) &&
      !fader.applied.has(name)
    ) {
      heldLoopNames[heldLoops] = name;
      heldLoopTimes[heldLoops] = action.time;
      heldLoops += 1;
      return;
    }
    for (let i = 0; i < clipEndListeners.length; i += 1)
      clipEndListeners[i](name, kind, action.time);
  };
  /**
   * The held `loop`s of the walk blend's own clips, once the motion layer has run: told when
   * the mixer's pose is the one drawn, dropped when a take's is (the clip that came round is
   * then not what is seen: what the body does is said by the takes' own events).
   *
   * @param unseen Whether a take's pose was written over the mixer's this frame.
   */
  const tellHeldLoops = (unseen: boolean): void => {
    if (!unseen)
      for (let h = 0; h < heldLoops; h += 1)
        for (let i = 0; i < clipEndListeners.length; i += 1)
          clipEndListeners[i](heldLoopNames[h], 'loop', heldLoopTimes[h]);
    heldLoops = 0;
  };
  mixer.addEventListener('finished', (event) => {
    reportEnd('ended', event.action);
  });
  mixer.addEventListener('loop', (event) => {
    reportEnd('loop', event.action);
  });

  const face = createFaceClipPlayer({ now });
  const gesture = createGestureChannel({ now });
  const blink =
    options.blink === false
      ? null
      : createBlinkRuntime({ now, random: options.random, config: options.blink });

  const life: LifeLayer | null = options.life ?? null;
  /** The life's setting last applied to the blink channel's timing. */
  let lifeSettingSeen: LifeSetting | null = null;
  /** The life's frame context, a field: `update` runs sixty times a second. */
  const lifeContext: LifeUpdateContext = {
    dt: 0,
    lookAt: null,
    camera: null,
    baseWeights: new Map<string, number>(),
    gaze: new Float32Array(4),
    walking: false,
  };

  const footPlant: FootPlant | null = options.footPlant ?? null;
  let motion: MotionLayer | null = options.motion ?? null;
  let motionExtras: AnimatorMotionExtras | null =
    motion !== null ? (options.motionExtras ?? null) : null;
  /** The motion layer's frame, a field: `update` runs sixty times a second. */
  const motionFrame: MotionFrame = { dt: 0, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  /** Per leg (left, right), how much the walk blend's clips say its foot is down. */
  const footContacts = new Float32Array(2);
  /** The leash the feet's layer has under the motion layer, eased. */
  let footLeash = MOTION_FOOT_LEASH;
  /** Where the motion layer has the head and eyes lead, a field. */
  const leadPoint: [number, number, number] = [0, 0, 0];
  /** The feet's frame context, a field: `update` runs sixty times a second. */
  const footContext: FootPlantContext = {
    dt: 0,
    contacts: null,
    speed: 0,
    holdAtRest: false,
    maxPull: 0,
  };
  /** Whether the walk blend had the body this frame and its clips said where the feet are. */
  let footKnownAt = -1;
  /** Updates so far: what `footKnownAt` is held against. */
  let frameCount = 0;

  const graphRuntime: GraphRuntime = createGraphRuntime({ now, rand: options.random });
  let graph: BodyGraph | null = null;
  const evalAcc: EvalAccumulator = createEvalAccumulator();

  let locomotionClips: LocomotionClipMeta[] = [];
  if (options.locomotion !== undefined) locomotionClips = sortLocomotionClips(options.locomotion);
  const locoBlend: LocomotionBlend = createLocomotionBlend();

  let state: CharacterState = IDLE_CHARACTER_STATE;
  let locomotionSign = 1;

  // ── Preallocated per-frame storage ────────────────────────────────────────
  const bodyWeights = new Map<string, number>();
  const bodyLoop = new Map<string, boolean>();
  const bodySpeed = new Map<string, number>();
  const faceWeights = new Map<string, number>();
  /** The explicit body weights the guest wants this frame, before the fade. */
  const wantedBody = new Map<string, number>();
  /** The walk blend's own weights and rates, merged under the explicit clips. */
  const locoWeights = new Map<string, number>();
  const locoSpeeds = new Map<string, number>();
  /** The walk blend's shared phase: the clips that travel are set to it every frame. */
  const locoPhase: LocomotionPhase = createLocomotionPhase();
  const locoTimes = new Map<string, number>();
  const locoDurations = new Map<string, number>();
  const locoClipSpeeds = new Map<string, number>();
  /** Each locomotion clip's feet on the ground, when it says. */
  const locoContacts = new Map<string, FootContacts>();
  /** How the steps of a clip that states its contacts sit in its cycle. */
  const locoStrides = new Map<string, StrideReading>();
  const arkit = new Float32Array(ARKIT_COUNT);
  const expression = new Float32Array(space.dim);
  // Scratch for the native guest's blink delta; maps may include a nonzero rest pose.
  const blinkArkit = new Float32Array(ARKIT_COUNT);
  const blinkMapped = new Float32Array(space.dim);
  const blinkRest = new Float32Array(space.dim);
  const bodyPose: BodyPose = {
    bones: new Float32Array(bones.length * 4),
    rootPos: new Float32Array(3),
  };
  const gaze = new Float32Array(4);
  const jointOverrides = new Map<string, Float32Array>();
  for (const [jointName] of aim.joints)
    jointOverrides.set(jointName, new Float32Array([0, 0, 0, 1]));
  /**
   * The override buffer for each bone, in skeleton order, or null.
   *
   * `jointOverrides` is complete at construction and never gains a key, so the
   * per-bone `Map.get(bone.name)` in {@link readBodyPose} — 114 string-keyed
   * hash lookups per frame on a full body — is resolved into a parallel array
   * once, here.
   */
  const overrideByBone: (Float32Array | null)[] = bones.map(
    (b) => jointOverrides.get(b.name) ?? null,
  );
  /** The aimed overrides in `aim.joints` order, for the settle-to-identity pass. */
  const aimedOverrides: Float32Array[] = [];
  for (const [jointName] of aim.joints) {
    const out = jointOverrides.get(jointName);
    if (out !== undefined) aimedOverrides.push(out);
  }

  const scratchTarget = new Vector3();
  const scratchHead = new Vector3();
  const rootWorldQ = new Quaternion();
  const parentWorldQ = new Quaternion();
  const relFrameQ = new Quaternion();
  const aimQ = new Quaternion();
  const deltaQ = new Quaternion();
  const boneQ = new Quaternion();

  let aimYaw = 0;
  let aimPitch = 0;
  let residualYaw = 0;
  let residualPitch = 0;
  /**
   * Whether the aim is parked: no target, converged, overrides already identity.
   *
   * While this is set, {@link updateHeadAim} returns immediately. It is cleared
   * the moment a look target or a camera fallback appears, so the very next
   * frame runs the full transport again.
   */
  let aimParked = false;

  /**
   * Memoised `getObjectByName` results for the bones head aim addresses.
   *
   * `getObjectByName` is a full depth-first walk of the subtree. Head aim wants
   * the head bone plus one bone per aimed joint, every frame — on a 114-bone
   * body that was the only graph traversal left in `update`, four times over.
   * Only hits are remembered, so a name that is not in the rig yet is looked up
   * again next frame rather than being cached as permanently absent.
   */
  const boneCache = new Map<string, Object3D>();

  /**
   * The bone with this name under the root, remembered once found.
   *
   * @param name The bone name.
   *
   * @returns The bone, or undefined when the rig has no such bone.
   */
  function findBone(name: string): Object3D | undefined {
    const cached = boneCache.get(name);
    if (cached !== undefined) return cached;
    const found = root.getObjectByName(name);
    if (found !== undefined) boneCache.set(name, found);
    return found;
  }

  /**
   * Fill the base-layer weight maps from the guest's explicit clip drives, and
   * split face-clip names off into the face layer.
   */
  function weightsFromStateClips(): void {
    const clips = state.clips;
    if (clips === undefined) return;
    for (const c of clips) {
      if (faceClipNames.has(c.name)) {
        faceWeights.set(c.name, c.weight);
        continue;
      }
      wantedBody.set(c.name, c.weight);
      if (c.speed !== undefined && c.speed !== 1) bodySpeed.set(c.name, c.speed);
      if (c.time !== undefined) {
        const action = baseActions.get(c.name);
        if (action !== undefined) action.time = c.time;
      }
    }
  }

  /**
   * The body's base weights when no graph drives it: the explicit clips,
   * faded, with the walk blend filling whatever weight they leave, so a wave
   * sent while walking fades over the walk and the walk returns when the wave
   * is taken back (or fades out) — the blend is usable after explicit clips
   * were sent, not only before.
   *
   * @param dt Seconds since the last update, for the fade.
   */
  function weightsFromClipsAndLocomotion(dt: number): void {
    wantedBody.clear();
    weightsFromStateClips();
    const applied = fader.step(wantedBody, dt);
    let explicit = 0;
    for (const [name, weight] of applied) {
      bodyWeights.set(name, weight);
      bodyLoop.set(name, registeredLoops.get(name) ?? true);
      explicit += weight;
    }
    if (explicit >= 1 || locomotionClips.length === 0) return;
    const ground = planarSpeed(state);
    blendLocomotion(locomotionClips, ground, locoBlend);
    writeLocomotionWeights(locoBlend, locoWeights, locoSpeeds);
    // The clips that travel share one phase (their feet on one beat): their time is set
    // from it each frame and the mixer is told not to advance them itself.
    advanceLocomotionPhase(
      locoBlend,
      ground,
      locoClipSpeeds,
      locoDurations,
      dt,
      locoPhase,
      locoTimes,
      locoStrides,
      locomotionSign,
    );
    if (footPlant !== null) readFootContacts(explicit);
    const room = 1 - explicit;
    for (const [name, weight] of locoWeights) {
      // A clip the guest also drives keeps the guest's weight and rate.
      if (bodyWeights.has(name)) continue;
      bodyWeights.set(name, weight * room);
      const time = locoTimes.get(name);
      if (time !== undefined) {
        bodySpeed.set(name, 0);
        const action = baseActions.get(name);
        if (action !== undefined) action.time = time;
        continue;
      }
      const speed = locoSpeeds.get(name);
      if (speed !== undefined) bodySpeed.set(name, speed);
    }
    // The phase came round: a 'loop' for the listeners, as the mixer would have said.
    if (locoPhase.looped > 0) {
      for (const name of locoTimes.keys()) {
        if (bodyWeights.has(name) && (locoWeights.get(name) ?? 0) > 0) {
          const action = baseActions.get(name);
          if (action !== undefined) reportEnd('loop', action);
        }
      }
    }
  }

  /**
   * Remember each locomotion clip's duration and speed, for the shared phase, and its
   * feet's contacts: all of them for the feet's layer, and, when any clip's own file states
   * its contacts, every clip's stride reading (the clips of one set, cut at different
   * moments of the step, then put the same foot down together). An index whose files state
   * none plays every clip from its own start, as before.
   */
  function indexLocomotion(): void {
    locoDurations.clear();
    locoClipSpeeds.clear();
    locoContacts.clear();
    locoStrides.clear();
    for (const meta of locomotionClips) {
      const action = baseActions.get(meta.name);
      if (action !== undefined) locoDurations.set(meta.name, action.getClip().duration);
      locoClipSpeeds.set(meta.name, meta.speed);
      if (meta.contacts === undefined || meta.speed <= 1e-6) continue;
      locoContacts.set(meta.name, meta.contacts);
    }
    let stated = false;
    for (const contacts of locoContacts.values()) if (contacts.authored) stated = true;
    if (stated)
      for (const [name, contacts] of locoContacts) locoStrides.set(name, readStrides(contacts));
  }

  /**
   * How much each foot is down this frame: the walk blend's travelling clips' contacts at
   * their own times, mixed by their weights.
   *
   * @param explicit The weight the guest's explicit clips have of the body.
   */
  function readFootContacts(explicit: number): void {
    footContacts[0] = 0;
    footContacts[1] = 0;
    let total = 0;
    for (const [name, weight] of locoWeights) {
      const contacts = locoContacts.get(name);
      if (contacts === undefined || weight <= 0) continue;
      const frames = contacts.left.length;
      if (frames === 0) continue;
      const time = locoTimes.get(name) ?? baseActions.get(name)?.time ?? 0;
      const frame = Math.min(frames - 1, Math.max(0, Math.floor(time * contacts.fps)));
      footContacts[0] += weight * contacts.left[frame];
      footContacts[1] += weight * contacts.right[frame];
      total += weight;
    }
    // Explicit clips over most of the body, or no clip that says: nothing is known.
    footKnownAt = total > 1e-6 && explicit < 0.5 ? frameCount : -1;
    if (total > 1e-6) {
      footContacts[0] /= total;
      footContacts[1] /= total;
    }
  }

  /**
   * Refresh `graphRuntime.clipTimings` from the running base actions.
   *
   * The `ruleAnimTimeRemaining` / `ruleAnimTimeRatio` transition rules read
   * this. It used to come from a global `debugState` the render loop happened
   * to populate; if that loop was not running, every such rule silently read
   * its "999 seconds remaining" default and no state machine ever advanced.
   * Entries are mutated in place so the refresh allocates nothing.
   */
  function updateClipTimings(): void {
    for (const [name, action] of baseActions) {
      const duration = action.getClip().duration;
      if (duration <= 0) continue;
      const time = action.time;
      let entry = graphRuntime.clipTimings.get(name);
      if (entry === undefined) {
        entry = { time: 0, duration: 0, remaining: 0, ratio: 0 };
        graphRuntime.clipTimings.set(name, entry);
      }
      entry.time = time;
      entry.duration = duration;
      entry.remaining = duration - time;
      entry.ratio = time / duration;
    }
  }

  /**
   * Fill the base-layer weight maps from the body graph.
   */
  function weightsFromGraph(): void {
    if (graph === null) return;
    updateClipTimings();
    evaluateBody(graph, graphRuntime, evalAcc);
    for (const [name, w] of evalAcc.weights) bodyWeights.set(name, w);
    for (const [name, l] of evalAcc.loop) bodyLoop.set(name, l);
    for (const [name, s] of evalAcc.speed) bodySpeed.set(name, s);
  }

  /**
   * Compose the ARKit-52 vector and map it into the bundle's expression space.
   */
  function updateFace(): void {
    const driven = face.getBlendedWeights(faceWeights.size > 0 ? faceWeights : null);
    if (driven !== null) arkit.set(driven);
    else arkit.fill(0);

    const guest = state.expression;
    // A 52-long vector is ARKit and joins the composition; a dim-long one is
    // already in the bundle's space and supplies the base directly.
    const guestIsArkit = guest !== undefined && guest.length === ARKIT_COUNT;
    if (guestIsArkit) arkit.set(guest.subarray(0, ARKIT_COUNT));
    // A guest frame that carries the eyes (a take, a held face) blinks and looks
    // itself: the random blink is not laid over it.
    const eyesCarried = guest !== undefined && state.expressionEyes === true;

    // Advance the scheduler exactly once on every path: switching between native
    // and ARKit guests, or a frame that carries the eyes, must not change the blink phase.
    if (guest !== undefined && !guestIsArkit) {
      for (let i = 0; i < Math.min(guest.length, expression.length); i++) expression[i] = guest[i];
      blinkArkit.fill(0);
      const weight = blink?.applyToArkit(blinkArkit, life === null ? 1 : life.blinkGate()) ?? 0;
      if (weight > 0 && !eyesCarried) {
        if (space.map === undefined) {
          for (let i = 0; i < Math.min(expression.length, ARKIT_COUNT); i++)
            if (blinkArkit[i] !== 0) expression[i] += blinkArkit[i];
        } else {
          space.map(blinkArkit, blinkMapped);
          blinkArkit.fill(0);
          space.map(blinkArkit, blinkRest);
          for (let i = 0; i < expression.length; i++) {
            const delta = blinkMapped[i] - blinkRest[i];
            if (delta !== 0) expression[i] += delta;
          }
        }
      }
      return;
    }

    // The life's gate: 0 when the character's setting says it does not blink. Under a
    // frame that carries the eyes the scheduler runs on a scratch row, not the face.
    if (eyesCarried) {
      blinkArkit.fill(0);
      blink?.applyToArkit(blinkArkit, life === null ? 1 : life.blinkGate());
    } else blink?.applyToArkit(arkit, life === null ? 1 : life.blinkGate());

    if (space.map === undefined) expression.set(arkit.subarray(0, expression.length));
    else space.map(arkit, expression);
  }

  /**
   * Lay the life over the mixer's pose, and say whether it took the look.
   *
   * @param dt Seconds since the last update.
   * @param context The update context.
   *
   * @returns True when the life owns the look this frame: the head aim then parks.
   */
  function updateLife(dt: number, context: AnimatorUpdateContext | undefined): boolean {
    if (life === null) return false;
    // A new Life setting: the blinks' timing follows it (their gate is read every frame).
    if (life.setting !== lifeSettingSeen) {
      lifeSettingSeen = life.setting;
      const intervals = blinkIntervalsOf(life.setting);
      if (intervals !== null) blink?.setConfig(intervals);
    }
    lifeContext.dt = dt;
    // (Under the motion system the head and the eyes lead where the body is about to go,
    // unless the game has named something to look at.)
    lifeContext.lookAt = context?.lookAt ?? state.lookAt ?? leadLook();
    lifeContext.camera = context?.camera ?? null;
    lifeContext.baseWeights = bodyWeights;
    lifeContext.gaze = gaze;
    lifeContext.walking = planarSpeed(state) > 0.25;
    life.update(lifeContext);
    return life.ownsAim();
  }

  /**
   * Where the motion layer says the body is about to go, while the head and eyes should lead.
   *
   * @returns The point, or null.
   */
  function leadLook(): readonly [number, number, number] | null {
    if (motion === null || !motion.engaged || motion.look[3] < 0.5) return null;
    leadPoint[0] = motion.look[0];
    leadPoint[1] = motion.look[1];
    leadPoint[2] = motion.look[2];
    return leadPoint;
  }

  /**
   * Resolve the look target for this frame.
   *
   * @param context The update context.
   *
   * @returns Whether a target was found; the point is left in `scratchTarget`.
   */
  function resolveLookTarget(context: AnimatorUpdateContext | undefined): boolean {
    const explicit = context?.lookAt ?? state.lookAt ?? leadLook();
    if (explicit !== null) {
      scratchTarget.set(explicit[0], explicit[1], explicit[2]);
      return true;
    }
    const camera = context?.camera;
    if (camera !== undefined && camera !== null) {
      camera.getWorldPosition(scratchTarget);
      return true;
    }
    return false;
  }

  /**
   * Settle the head aim to identity exactly once on the way into its park, so the parked
   * frames read a pose that is identity rather than "nearly identity".
   *
   * @param clearGaze Whether the gaze is cleared too (not when the life layer has just written it).
   */
  function settleHeadAim(clearGaze: boolean): void {
    if (aimParked) return;
    aimYaw = 0;
    aimPitch = 0;
    residualYaw = 0;
    residualPitch = 0;
    if (clearGaze) gaze.fill(0);
    for (const out of aimedOverrides) {
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      out[3] = 1;
    }
    aimParked = true;
  }

  /**
   * Park the head aim while the life layer owns the look: its overrides go to identity and
   * stay there, the gaze being the life's.
   */
  function parkHeadAim(): void {
    settleHeadAim(false);
  }

  /**
   * Advance the head aim and write the joint overrides and the gaze vector.
   *
   * @param dt Seconds since the last update.
   * @param context The update context.
   */
  function updateHeadAim(dt: number, context: AnimatorUpdateContext | undefined): void {
    // Early-out: an idle character with nothing to look at ran the whole
    // quaternion transport — a world-quaternion read per aimed joint plus four
    // multiplies — every frame to write the identity it already held. Only
    // skipped once the aim has actually decayed to nothing, so releasing a look
    // target still plays the decay out (Animator.test.ts covers exactly that).
    const wantsAim =
      (context?.lookAt ?? state.lookAt ?? null) !== null ||
      (context?.camera !== undefined && context.camera !== null);
    if (!wantsAim) {
      const residual =
        Math.abs(aimYaw) + Math.abs(aimPitch) + Math.abs(residualYaw) + Math.abs(residualPitch);
      if (residual < AIM_PARK_EPSILON) {
        settleHeadAim(true);
        return;
      }
    }
    aimParked = false;

    const headBone = findBone(headBoneName) ?? root;
    let targetYaw = 0;
    let targetPitch = 0;
    let rawRelYaw = 0;
    let rawPitch = 0;

    if (resolveLookTarget(context)) {
      headBone.getWorldPosition(scratchHead);
      const dx = scratchTarget.x - scratchHead.x;
      const dy = scratchTarget.y - scratchHead.y;
      const dz = scratchTarget.z - scratchHead.z;
      const bodyYaw = context?.bodyYaw ?? root.rotation.y;
      rawRelYaw = normalizeAngle(yawTo(dx, dz) - bodyYaw);
      rawPitch = pitchTo(dx, dy, dz);
      const share = aim.share ?? 1;
      targetYaw =
        share === 1
          ? clampYawToBody(yawTo(dx, dz), bodyYaw, aim.maxYaw)
          : Math.max(-aim.maxYaw, Math.min(aim.maxYaw, share * rawRelYaw));
      targetPitch = clampPitch(share * rawPitch, aim.maxPitch);
    }

    aimYaw = approachAngle(aimYaw, targetYaw, aim.rate, dt);
    aimPitch = approachAngle(aimPitch, targetPitch, aim.rate, dt);

    // The eyes take whatever the neck could not, clamped to their own range.
    const eyeShare = aim.eyeShare ?? 1;
    residualYaw = approachAngle(
      residualYaw,
      Math.max(-aim.maxEyeYaw, Math.min(aim.maxEyeYaw, eyeShare * (rawRelYaw - targetYaw))),
      aim.rate,
      dt,
    );
    residualPitch = approachAngle(
      residualPitch,
      Math.max(-aim.maxEyePitch, Math.min(aim.maxEyePitch, eyeShare * (rawPitch - targetPitch))),
      aim.rate,
      dt,
    );
    gaze[0] = residualPitch;
    gaze[1] = residualYaw;
    gaze[2] = residualPitch;
    gaze[3] = residualYaw;

    root.getWorldQuaternion(rootWorldQ);
    rootWorldQ.invert();

    for (const [jointName, share] of aim.joints) {
      const out = jointOverrides.get(jointName);
      if (out === undefined) continue;
      const bone = findBone(jointName);
      if (bone === undefined) {
        out[0] = 0;
        out[1] = 0;
        out[2] = 0;
        out[3] = 1;
        continue;
      }
      // The aim is authored in the character's own frame; transport it into the
      // bone's PARENT frame so it pre-multiplies the animated local rotation.
      // `relFrame` is the parent's orientation relative to the character root.
      const parent = bone.parent;
      if (parent === null) parentWorldQ.identity();
      else parent.getWorldQuaternion(parentWorldQ);
      relFrameQ.copy(rootWorldQ).multiply(parentWorldQ);

      aimQ.setFromAxisAngle(UP, aimYaw * share);
      deltaQ.setFromAxisAngle(RIGHT, -aimPitch * share);
      aimQ.multiply(deltaQ);

      deltaQ.copy(relFrameQ).invert().multiply(aimQ).multiply(relFrameQ);
      out[0] = deltaQ.x;
      out[1] = deltaQ.y;
      out[2] = deltaQ.z;
      out[3] = deltaQ.w;
    }
  }

  /**
   * Read the posed skeleton into {@link BodyPose}, folding in the overrides.
   */
  function readBodyPose(): void {
    const out = bodyPose.bones;
    for (let i = 0; i < bones.length; i += 1) {
      const bone = bones[i];
      const override = overrideByBone[i];
      const o = i * 4;
      if (override === null) {
        out[o] = bone.quaternion.x;
        out[o + 1] = bone.quaternion.y;
        out[o + 2] = bone.quaternion.z;
        out[o + 3] = bone.quaternion.w;
      } else {
        deltaQ.set(override[0], override[1], override[2], override[3]);
        boneQ.copy(deltaQ).multiply(bone.quaternion);
        out[o] = boneQ.x;
        out[o + 1] = boneQ.y;
        out[o + 2] = boneQ.z;
        out[o + 3] = boneQ.w;
      }
    }
    if (rootBoneIndex >= 0) {
      const rootBone = bones[rootBoneIndex];
      bodyPose.rootPos[0] = rootBone.position.x;
      bodyPose.rootPos[1] = rootBone.position.y;
      bodyPose.rootPos[2] = rootBone.position.z;
    }
  }

  return {
    boneNames,
    bodyPose,
    expression,
    jointOverrides,
    gaze,
    headAim: aim,
    gesture,
    blink,
    face,
    life,
    footPlant,
    get motion() {
      return motion;
    },
    setMotion(layer: MotionLayer | null, extras: AnimatorMotionExtras | null = null): void {
      const around = layer !== null ? extras : null;
      if (layer === motion && around === motionExtras) return;
      if (motion !== null) {
        // What the old layer wrote comes off with it (the writing over it first: the
        // layers around it and the life's, in the order `update` takes them off).
        motionExtras?.restoreLast?.();
        life?.restore();
        motionExtras?.restoreAfter?.();
        motion.restore();
        if (layer !== motion) motion.reset();
      }
      motion = layer;
      motionExtras = around;
    },
    variables: graphRuntime.variables,
    bodyWeights,

    get fadeSeconds(): number {
      return fader.seconds;
    },
    set fadeSeconds(seconds: number) {
      fader.seconds = seconds > 0 ? seconds : 0;
    },

    onClipEnd(listener: ClipEndListener): () => void {
      clipEndListeners.push(listener);
      return () => {
        const at = clipEndListeners.indexOf(listener);
        if (at >= 0) clipEndListeners.splice(at, 1);
      };
    },

    addClip(name: string, clip: AnimationClip, clipOptions: AddClipOptions = {}): void {
      const action = mixer.clipAction(clip);
      action.setLoop(clipOptions.loop === false ? LoopOnce : LoopRepeat, Infinity);
      action.setEffectiveWeight(0);
      if (clipOptions.additive === true) action.blendMode = AdditiveAnimationBlendMode;
      actions.set(name, action);
      actionNames.set(action, name);
      registeredLoops.set(name, clipOptions.loop !== false);
      if (clipOptions.additive !== true) {
        baseActions.set(name, action);
        if (locomotionClips.some((m) => m.name === name)) indexLocomotion();
      }
    },

    addFaceClip(name: string, clip: FaceClipData): void {
      face.addFaceClip(name, clip);
      faceClipNames.add(name);
    },

    setGraph(next: BodyGraph | null): void {
      graph = next;
    },

    setLocomotion(index: LocomotionIndex | null): void {
      locomotionClips = index === null ? [] : sortLocomotionClips(index);
      indexLocomotion();
    },

    setState(next: CharacterState): void {
      state = next;
    },

    update(dt: number, context?: AnimatorUpdateContext): void {
      // The envelope clock advances first, so everything this frame — graph
      // transitions, gesture fades, face-clip cursors, blink — reads one
      // consistent time, and it is the caller's `dt`, not wall clock.
      elapsedMs += dt * 1000;

      locomotionSign =
        state.facing !== undefined &&
        state.velocity[0] * Math.sin(state.facing) + state.velocity[2] * Math.cos(state.facing) < 0
          ? -1
          : 1;
      bodyWeights.clear();
      bodyLoop.clear();
      bodySpeed.clear();
      faceWeights.clear();
      // Last frame's held feet come off the bones the mixer will not write again.
      motionExtras?.restoreLast?.();
      footPlant?.restore();
      if (motion !== null) {
        // The layers come off in the order they went on: the feet, the life, the takes.
        life?.restore();
        motionExtras?.restoreAfter?.();
        motion.restore();
      }
      frameCount += 1;

      // 1. body base
      if (graph !== null) weightsFromGraph();
      else weightsFromClipsAndLocomotion(dt);
      applyWeights(bodyWeights, bodyLoop, bodySpeed, baseActions, {
        loopRepeat: LoopRepeat,
        loopOnce: LoopOnce,
      });

      // 2. additive / gesture — before mixer.update, after the base weights.
      gesture.apply(actions);

      mixer.update(dt);

      // 2a. the matched takes: over the mixer's pose, under the life
      if (motion !== null) {
        motionFrame.dt = dt;
        motionFrame.x = context?.bodyX ?? 0;
        motionFrame.z = context?.bodyZ ?? 0;
        motionFrame.yaw = context?.bodyYaw ?? 0;
        motionFrame.vx = state.velocity[0];
        motionFrame.vz = state.velocity[2];
        motionFrame.facing = state.facing;
        motionExtras?.before?.(motionFrame);
        motion.update(motionFrame);
        // (the walk blend's clips that came round this frame: said only when the mixer's
        // pose is the one drawn, which the layer has just decided)
        if (heldLoops > 0) tellHeldLoops(motion.engaged && motion.cursor >= 0);
        motionExtras?.after?.(dt);
      }

      // 2b. the life: over the mixer's pose, under the head aim
      const lifeOwnsAim = updateLife(dt, context);

      // 2c. the feet: a foot that is down held where it landed, over the life's pose
      if (footPlant !== null) {
        footContext.dt = dt;
        if (motion !== null && motion.engaged) {
          // A take has the body: its own contacts, held while it stands too, and the speed
          // the body is drawn moving at (not the speed asked for, which changes at once,
          // nor the take's own at its frame, which changes at every jump).
          footContext.contacts = motion.contacts;
          footContext.speed = Math.hypot(motion.velocity[0], motion.velocity[1]);
          footContext.holdAtRest = true;
          // (eased from one leash to the other: a leash shortened at once drags the foot)
          const leash = motion.speed < 0.25 ? MOTION_FOOT_LEASH_STANDING : MOTION_FOOT_LEASH;
          footLeash += (leash - footLeash) * (dt > 0 ? 1 - Math.exp(-dt / 0.25) : 0);
          footContext.maxPull = footLeash;
        } else {
          footContext.contacts = footKnownAt === frameCount ? footContacts : null;
          footContext.speed = planarSpeed(state);
          footContext.holdAtRest = false;
          footContext.maxPull = 0;
        }
        footPlant.update(footContext);
      }
      motionExtras?.last?.(dt);

      // 3. face and 4. procedural
      updateFace();
      if (lifeOwnsAim) parkHeadAim();
      else updateHeadAim(dt, context);
      readBodyPose();
    },

    dispose(): void {
      mixer.stopAllAction();
      for (const action of actions.values()) {
        mixer.uncacheAction(action.getClip(), action.getRoot());
        mixer.uncacheClip(action.getClip());
      }
      mixer.uncacheRoot(root);
      actions.clear();
      baseActions.clear();
      actionNames.clear();
      clipEndListeners.length = 0;
      fader.reset();
      registeredLoops.clear();
      faceClipNames.clear();
      boneCache.clear();
      face.reset();
      gesture.stop();
    },
  };
}
