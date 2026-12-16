/** What the character bridge keeps per character while it lives. */
import type { BonePose, BonePoseWriter } from './bonePose.js';
import type { FightLayer } from './fight.js';
import type { FightSkeletonLike } from '@gameable/animation';
import type {
  ActionLayer,
  GetUpLayer,
  ActionSet,
  DirectedWalk,
  FootPlant,
  LimbHold,
  MotionRigSnapshot,
  MotionStopStyle,
  MotionTable,
  PoseAdjustRecord,
  UpperBodyLayer,
  WalkFeelLayer,
  Walker,
} from '@gameable/animation';
import type {
  AnimationIntent,
  Animator,
  CharacterState,
  SeatedMoves,
  SeatedPose,
} from '@gameable/animation';

import type { CharacterMotionLoad } from './types.js';
import { Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import type { AnimationClip, Bone, Material } from 'three/webgpu';
import type { AssetId, Entity } from '@gameable/sdk';
import type {
  AosrigSplatRuntime,
  BoneMaskChoice,
  CharacterLevel,
  JointOverride,
  RigPreview,
  SomaClip,
} from '@gameable/character';
import type { AnimatedSplat, KeyLightEstimate, SplatShadows } from '@gameable/splat';
import type { CharacterRagdoll } from '../ragdoll/controller';
import type { RagdollPlan } from '../ragdoll/parts';
import type { SkeletonProfile } from './profiles.js';
import type { CharacterMeasures, CharacterPath, CharacterSeat } from './types.js';
import type { BundleCharacter } from './util.js';

/**
 * What the bridge needs of a character's splat: the scene object, the fork instance (for the
 * shadows and a game's point hook), a fragment opacity (for an upgrade's dissolve) and disposal.
 * `AnimatedSplat` (the compute-fed one) and `WebglSkinnedSplat` (the fallback skin) both have them.
 */
export type CharacterSplat = Pick<
  AnimatedSplat,
  'object3D' | 'splat' | 'setFragmentAlpha' | 'dispose'
>;

/** A {@link JointOverride} whose quaternion this bridge rewrites every frame. */
export interface MutableJointOverride extends JointOverride {
  /** Parent-relative rotation as `(w, x, y, z)` — the rig's order, not three's. */
  rotation: [number, number, number, number];
}

/**
 * One bone head aim drives on a three skeleton, and the bookkeeping to drive it
 * idempotently.
 *
 * The mixer writes `bone.quaternion` from the clips and the bridge then
 * pre-multiplies the aim onto it. When every action is stopped — a guest that
 * drives clips explicitly and sets them all to zero — the mixer writes nothing
 * and the bone still holds LAST frame's already-aimed value, so a naive
 * pre-multiply would compound the turn until the head spun. Remembering both
 * quaternions makes the difference detectable: if the bone is still exactly
 * what was written, the mixer did not run, and the animated value is restored
 * before the new aim goes on.
 */
export interface AimBone {
  /** The bone name, as the animator's override map keys it. */
  readonly joint: string;
  /** The live bone. */
  readonly bone: Bone;
  /** The mixer's output for this bone last frame, before the aim. */
  readonly base: Quaternion;
  /** What the bridge wrote onto the bone last frame, after the aim. */
  readonly applied: Quaternion;
}

/** {@link CharacterState} with the fields this bridge mutates spelled mutable. */
export interface MutableCharacterState extends CharacterState {
  /** Clip requests from `set-clip-weights`, each at the set's rate. */
  clips: { name: string; weight: number; speed: number }[];
  /** The expression vector, or undefined before the first `set-expression`. */
  expression?: Float32Array;
  /** The look target, or null. */
  lookAt: [number, number, number] | null;
  /** World-space velocity. */
  velocity: [number, number, number];
  /** Whether the controller is grounded. */
  grounded: boolean;
}

/** Everything the bridge keeps per character. */
export interface LiveCharacter {
  /** The entity. */
  readonly entity: Entity;
  /** Manifest id of the bundle. */
  readonly bundleId: string;
  /** The original bundle handle, kept for visual replacements. */
  readonly bundle: AssetId;
  /** Resolved URL captured for this load. */
  readonly source: string | undefined;
  /** Which path this character took. */
  kind: CharacterPath;
  /** The guest's own state name, from the last `set-character-state`. */
  stateName: string;
  /** Where the head hangs, under the entity's own object. */
  readonly holder: Group;
  /**
   * The holder's local position before any path-specific offset, in metres.
   *
   * `spawn` adds the head offset to the holder because that is right for every
   * head-only path; a skinned body wants the ground offset instead, and gets
   * there by rewriting the holder from this rather than by unpicking the sum.
   */
  readonly local: readonly [number, number, number];
  /** Metres from the entity's origin down to the floor; see the spawn request. */
  readonly groundOffset: number;
  /** Whether a query body belongs to this entity; read live as bodies change. */
  ownsBody?: (body: number) => boolean;
  /** The bone mask this character is made with, when the spawn named one (a headset hero's arms and hands). */
  readonly boneMask?: BoneMaskChoice;
  /** The animator's root: a neck chain, positioned so head aim is world-correct. */
  readonly root: Object3D;
  /** The entity's own object, whose world yaw is the character's facing. */
  readonly parent: Object3D;
  /** The state handed to the animator; mutated in place, never reallocated. */
  readonly state: MutableCharacterState;
  /**
   * Pooled clip requests behind `state.clips`.
   *
   * `set-clip-weights` arrives every step from a game that drives its own
   * blend, so the `{ name, weight }` pairs are rewritten rather than rebuilt.
   * `state.clips` is emptied and refilled from this, which keeps its own
   * backing capacity too.
   */
  readonly clipPool: { name: string; weight: number; speed: number }[];
  /**
   * Pooled look target behind `state.lookAt`.
   *
   * `look-at` is per-frame on any character that tracks the player, and the
   * animator reads the tuple synchronously, so one array serves every frame.
   */
  readonly lookScratch: [number, number, number];
  /** The animator, once the bundle's expression space is known. */
  animator: Animator | null;
  /** The motion sets read on this character's rig, by name (the bridge's `motion.sets`). */
  motionTables?: Map<string, MotionTable>;
  /** The motion set asked for by name before the character had loaded. */
  motionSetWanted?: string;
  /**
   * The little of the rig a motion table reads, copied while it stood at rest (with the
   * bridge's `motion.actions`: the joints an action is read by as well).
   */
  motionRig?: MotionRigSnapshot;
  /** The package's own motion set, when it carries one: its address. */
  motionOwnUrl?: string;
  /** The manifest's word on the character's own set (`rig.motion`): a file beside the package. */
  motionOwnSrc?: string;
  /** The package's own pose adjustment (`poseAdjust`), laid on a shared set's takes. */
  poseAdjust?: PoseAdjustRecord;
  /**
   * A clip in the package's own form placed on this character's skeleton as its own clips were
   * (`somaAnimationClip` with the bridge's floor rule): for a clip added while it stands.
   */
  somaClip?: (clip: SomaClip) => AnimationClip;
  /** The skeleton's joint names, in its order (a version 2 package). */
  somaJoints?: readonly string[];
  /** Whether the movement system may move this character (`false`: the game or its manifest said no). */
  motionOn?: boolean;
  /** Whether the take carries this character's walker; absent: the bridge's own setting. */
  motionCarry?: boolean;
  /** The two dials as the game set them for this character (below 0 or absent: the bridge's). */
  motionResponsiveness?: number;
  motionNaturalness?: number;
  /** The kind of stop from a run as the game set it for this character; absent: the layer's own (gradual). */
  motionStop?: MotionStopStyle;
  /** Counts this character's set loads: a load that is no longer the newest gives way. */
  motionTurn?: number;
  /** How its set came (see `CharacterBridgeEntry.motionLoad`). */
  motionLoad?: CharacterMotionLoad;
  /** What was loaded: the package's level (or the build) and its points (see `CharacterBridgeEntry.level`). */
  level?: CharacterLevel;
  /** The feet's layer made for the movement system, switched on when the takes have the body. */
  motionFeet?: FootPlant | null;
  /** The character's walk to a spot, once it has been sent somewhere, and its place while it walks. */
  walk?: DirectedWalk;
  /** The feel pass's part on its body, when the host has switched the feel on. */
  walkFeel?: WalkFeelLayer;
  walker?: Walker;
  /**
   * The actions (the bridge's `motion.actions`), made with the motion layer when the
   * character's table arrives, and each table's own actions.
   */
  actions?: ActionLayer | null;
  actionSets?: WeakMap<MotionTable, ActionSet>;
  /**
   * The upper body's layer, made with the actions; and the limb hold, made while the rig
   * stood at rest (its hinges are read off the rest pose) and left off until the takes have
   * the body.
   */
  upperBody?: UpperBodyLayer | null;
  limbHold?: LimbHold | null;
  /**
   * The performed get-up (the bridge's `motion.getUps`): its layer, made when the
   * character's get-ups have been read, the limb hold of its own (made while the rig stood
   * at rest), and where the entity was when the get-up began (world x, z and facing).
   */
  getUp?: GetUpLayer | null;
  getUpHold?: LimbHold | null;
  getUpFrom?: [number, number, number];
  /**
   * Up and running (`motion.getUps.upAndRunning`): a walk to a spot asked while the get-up
   * still has the whole body, kept until the body is up enough to be moved (with the kind of
   * stop it was asked with, when it stated one, and as of a body under way when the game
   * said so); and whether the game has asked a speed of it since the get-up began (a stick
   * held).
   */
  getUpWalk?: {
    x: number;
    z: number;
    facing: number | undefined;
    pace: number;
    quick: boolean;
    stop: MotionStopStyle | undefined;
    start?: 'moving';
  };
  getUpStick?: boolean;
  /** What the walk under way is for the game: a walk to a spot, or a turn on the spot. */
  walkName?: 'walk' | 'face';
  /** Whether the walk under way has said that its speed, or its stop, is not what was asked. */
  walkLimited?: boolean;
  /** The gait a speed asked was last brought down in, plus one; 0 while the set covers what is asked. */
  motionLimited?: number;
  /** When the character's last footstep landed, on the bridge's clock (seconds); absent before one. */
  lastStepAt?: number;
  /** The rig preview, on the GNM path. */
  preview: RigPreview | null;
  boundSplats?: AosrigSplatRuntime;
  /** The full character, on the decoder path. */
  character: BundleCharacter | null;
  /**
   * The gaussian sink, once it exists: the compute-fed one, or the one skinned in the vertex
   * stage on the fallback skin (`WebglSkinnedSplat`); the bridge uses what both have.
   */
  sink: CharacterSplat | null;
  /** The teeth's own points, when the exported package carries them and the renderer can mask them. */
  teethSink?: AnimatedSplat | null;
  /**
   * The character's points drawn still while its other parts come (`loading.stillFirst`): under the holder, removed
   * the frame the posed character is first shown.
   */
  stillPoints?: { object: Object3D; dispose(): void } | null;
  /** How many still pictures were asked for (the first part, then the whole points): a later one wins. */
  stillAsked?: number;
  /** Control vector handed to the backend each frame, on the GNM path. */
  controls: Float32Array | null;
  /** Index of the first gaze channel in `controls`, or -1 when there is none. */
  gazeOffset: number;
  /**
   * Reused joint-override records handed to the rig each frame, one per joint
   * the animator's head aim drives. Built once; `rotation` is mutated in place.
   */
  joints: MutableJointOverride[] | null;
  /**
   * The rotations last PUSHED to the rig, four floats per entry of `joints`.
   *
   * Head aim converges and then resends the same quaternions every frame. Pushing
   * them re-ran the GNM backend's whole joint walk — a Map rebuild, two `J*16`
   * allocations and a skin-matrix pass — for a head that was not moving.
   */
  jointsPushed: Float32Array | null;
  /**
   * The control vector last pushed to the rig preview, or null before the first push.
   *
   * The FIRST push is unconditional even when the vector is all zeros: an all-zero
   * neutral is a real expression and "never pushed" is not the same as "pushed
   * zeros". After that an identical vector is dropped.
   */
  controlsPushed: Float32Array | null;
  /** The cloned skinned rig, on the skinned path. */
  rig: Object3D | null;
  ownsRig?: boolean;
  /**
   * The skeleton's bone names for the animator, the head aim, the shadows and `jointOf('head')`
   * (skinned path); null on a head-only path.
   */
  profile: SkeletonProfile | null;
  /** Joints found by name, kept: `getObjectByName` walks the whole rig. */
  readonly jointCache: Map<string, Object3D>;
  /** The head and skeleton files kept for an upgrade, by SHA-256 (`extras.keepSharedFiles`). */
  sharedFiles?: Map<string, Uint8Array>;
  /**
   * While an upgrade dissolves in: the old points (still posed each frame, underneath) and the
   * new points' opacity. Absent otherwise.
   */
  fading?: {
    runtime: AosrigSplatRuntime;
    sink: CharacterSplat;
    /** The old points' teeth, when they had their own. */
    teethSink: AnimatedSplat | null;
    alpha: { value: number };
    start: number;
    ms: number;
    done: () => void;
    /** Gives the new points back their own fragment opacity (the mouth's) once the dissolve is over. */
    restore: () => void;
  };
  /**
   * What the shadows were told about this character, but its points and their reach: an upgrade tells them
   * again with the new points and the same bones.
   */
  shadowPart?: Omit<Parameters<SplatShadows['addCharacter']>[1], 'splat' | 'radius'>;
  /**
   * The live bones head aim drives, on the skinned path.
   *
   * The animator folds its overrides into `bodyPose` and into its own map, but
   * never onto three's bones — a rig backend that takes them separately must
   * not have them applied twice. A three skeleton IS the renderer, so on this
   * path the bridge applies them itself, every frame, after `animator.update`.
   */
  aimBones: AimBone[] | null;
  /** A game's own body pose on the cloned rig (`setBonePose`): the writer, once the rig is cloned. */
  boneWriter: BonePoseWriter | null;
  /** The pose the game wants on the bones each frame, or null for the clips' own. */
  boneWanted: BonePose | null;
  /** The fight layer (`setFight`): the engine's fight driver on this body, once the game asks and the set is read. */
  fight: FightLayer | null;
  /** The rig at rest as a skeleton, kept at boot for the fight body. */
  fightSkeleton: FightSkeletonLike | null;
  /** Clip names registered on the animator, in file order. */
  clips: string[];
  /** Materials cloned for this entity by `set-material-param`, to be disposed. */
  ownMaterials: Material[] | null;
  /** ARKit-52 scratch the guest writes into. */
  readonly arkit: Float32Array;
  /** Bundle-space scratch, allocated once the dimension is known. */
  native: Float32Array | null;
  /** True once the rig draws and the placeholder can go. */
  ready: boolean;
  /** The light its colours were captured under (its own space), read at load for the shadows. */
  capturedLight?: KeyLightEstimate | null;
  /** Its own measures, read once at load on the exported path (the drawn ones, at `scale`). */
  measures?: CharacterMeasures | null;
  /** Its real height, metres, when the spawn or the manifest said one (exported path). */
  readonly height?: number;
  /** How much larger it is drawn than exported, for its height: 1 as exported. */
  scale: number;
  /** What the creator meant by its animations, read once at load on the exported path. */
  animation?: AnimationIntent | null;
  /** Its physics body, once it draws with a physics world to stand in. */
  ragdoll: CharacterRagdoll | null;
  /** The physics body's plan, read off the rig at rest: the body is made again from it after a ride. */
  ragdollPlan?: RagdollPlan | null;
  /** The seated pose for this rig, read off it at rest; null for a rig with no body to seat. */
  seatedPose?: SeatedPose | null;
  /**
   * The performed moves it can play from a seat (the bridge's `motion.riding`): made when
   * the set's seated takes have been read on its rig; absent before that and otherwise.
   */
  seatedMoves?: SeatedMoves | null;
  /**
   * What the character sits on, while it sits (`seat`), and where its holder hung under its
   * entity before (put back when it stands).
   */
  seat?: {
    on: CharacterSeat;
    saved: boolean;
    /** How long it has sat on this seat, seconds (`CharacterSeat.settle`). */
    seconds: number;
    readonly position: Vector3;
    readonly quaternion: Quaternion;
  } | null;
  /** True after `despawn`, so an in-flight load throws its work away. */
  dead: boolean;
  /** Called once the head is on screen. */
  readonly onAttached?: () => void;
}
