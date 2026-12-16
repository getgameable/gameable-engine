/**
 * The character bridge: the guest's `spawn-character` family, wired to real
 * splat heads.
 *
 * **Why this is its own module.** The optional character package owns this bridge,
 * separately from its low-level rig runtimes. Applications opt in through
 * `gameable/host/characters` or `gameable/character/features`; the core host only
 * knows the structural SDK contract. Heavy character and splat implementations
 * remain dynamic imports in the boot paths below.
 *
 * **Four paths, chosen by the manifest's `rig.backend`.**
 *
 * - `skinned` — a glTF/GLB with `JOINTS_0`/`WEIGHTS_0` and its clips embedded.
 *   One parse per URL, `SkeletonUtils.clone` per character, an
 *   `AnimationMixer` on top. No WebGPU, no decoder, no baked pack: this is the
 *   path a whole body takes, and it draws on the WebGL fallback.
 * - `aosrig-splat` — a character the Gameable studio exported: its package
 *   (`loadAosrigSplatBundle`), its body skeleton and clips on the same animator
 *   as `skinned`, its splats built by `characters/exported.ts` and posed each
 *   frame, and shadows from its body mesh. On WebGPU and the WebGL2 fallback,
 *   its points following the bones by the bridge's `deform` (the TSL passes by
 *   default; the WGSL compute deformation; the vertex-stage fallback skin).
 * - `gnm` — a head. `GnmRigBackend` plus `createRigPreview` puts one gaussian
 *   on every vertex and poses them on the GPU every frame. It is a debug
 *   renderer and it looks like one — a point cloud tinted by skinning joint —
 *   but it is the real rig, driven by the real animator, from the real
 *   commands.
 * - `bundle` — the decoder path, meshes plus geometry and appearance ONNX
 *   branches plus a calibration, through `createCharacter`. Off by default; no
 *   bundle in this repository has branches yet.
 *
 * **Where a frame goes.**
 *
 * ```text
 * set-character-state ─┐
 * set-clip-weights ────┤
 * set-expression ──────┼─► CharacterState ─► Animator.update(dt, { bodyYaw })
 * look-at ─────────────┘                            │
 *                                 skinned ◄─────────┼─────────► gnm
 *                                    │                            │
 *                     .jointOverrides onto           .expression ─┐
 *                        three's live bones          .gaze ───────┤
 *                                    │                            ▼
 *                        AnimationMixer already     GnmRigBackend.setControls()
 *                        posed the skeleton                       │
 *                                    │                 RigPreview.render()
 *                                    ▼                            │
 *                            SkinnedMesh draws        AnimatedSplat gaussians
 * ```
 */
import { gameUrl, isNetworkLoadError } from '@gameable/assets';
import { emitDiagnostic } from './diagnostic.js';
// `gameable/character` and `gameable/splat` are named type-only here: the first pulls in
// `onnxruntime-web` and the second the animated splat fork, and naming either at the top level would
// put both in the eager chunk of every game that imports this module. The dynamic `import()`s in the
// boot paths are the only runtime references.
import {
  buildActions,
  buildGetUps,
  createActionLayer,
  createAnimator,
  createDirectedWalk,
  createWalkFeelLayer,
  createFootPlant,
  createGetUpLayer,
  createLimbHold,
  createMotionLayer,
  decodeMotionSet,
  fightClipsFromSet,
  parseFightPack,
  setFightClips,
  type MotionSetSource,
  createUpperBodyLayer,
  type DirectedWalk,
  EVERYDAY_MOTION_URL,
  RIDING_MOTION_URL,
  FIGHT_MOTION_URL,
  GAIT_RUN,
  GAIT_STAND,
  GETUP_MODULE,
  MOTION_GAIT_NAMES,
  MOTION_MODULE_ORDER,
  motionPaceFor,
  motionRigFromSnapshot,
  parseActionSources,
  parseGetUpSources,
  parsePoseAdjust,
  snapshotMotionRig,
  SOMA_ACTION_RIG,
  SOMA_GETUP_RIG,
  SOMA_MOTION_RIG,
  type ActionAnswer,
  type ActionEvent,
  type ActionLayer,
  type GetUpEventName,
  type GetUpStyle,
  type MotionLayer,
  type MotionStopStyle,
  type MotionTable,
  type MotionTableOptions,
  createLifeLayer,
  createSeatedMoves,
  createSeatedPose,
  parseSeatedMoveSources,
  readAnimationIntent,
  readHolds,
  readLifeSetting,
  SOMA_FOOT_PLANT_LEGS,
  SOMA_HOLD_LIMBS,
  SOMA_LIFE_JOINTS,
  type Animator,
  type AnimatorMotionExtras,
  type AnimatorUpdateContext,
  type FootGround,
  type FootPlant,
  type LifeLayer,
  type LimbHold,
  SEATED_MOVES_MODULE,
  type SeatedMoveEvent,
  type SeatedBody,
  type SeatedKeepOutField,
  type SeatedKeepOutMap,
  type SeatedKeepOutSides,
  type SeatedPose,
  type SeatedSpot,
  type SeatedSpots,
  type SkeletonNames,
  type UpperBodyLayer,
} from '@gameable/animation';
import { createRiderSeat } from './characters/riderSeat.js';
import {
  Group,
  Matrix3,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Skeleton,
  SkinnedMesh as SkinnedMeshObject,
  Vector3,
} from 'three/webgpu';
import type { AnimationClip, Bone, Material, Mesh, Scene, SkinnedMesh } from 'three/webgpu';
import { pageView } from '@gameable/core';
import type { Entity } from '@gameable/sdk';
import type { AosrigSplatBundle, CreatureBody, SomaSkeleton } from '@gameable/character';
import type {
  AnimatedGaussianSplat,
  KeyLightEstimate,
  PlaceLightProbes,
  ShadowPlace,
  ShadowQuality,
  SplatEnvironmentLighting,
  SplatService,
  SplatShadows,
} from '@gameable/splat';
import type { PhysicsWorld } from '@gameable/physics-jolt';

import { createLoadOrder, type LoadOrder, type LoadProgress } from '@gameable/wasm-host';
import { characterMeasures, SOMA_MEASURE_JOINTS } from './measures';
import { createCharacterRagdoll, type RagdollEventName } from './ragdoll/controller';
import {
  ragdollPlan,
  SOMA_RAGDOLL_JOINTS,
  GNM_RAGDOLL_JOINTS,
  type RagdollPlan,
} from './ragdoll/parts';
import { creaturePoints, creatureRagdollPlan } from './ragdoll/creature';
import { bodyOfPoints, pointsStep } from './characters/pointsBody.js';
import {
  buildExportedPoints,
  deformOf,
  packageExtras,
  firstCopyPauseOf,
  releasePackageBytes,
  type CharacterModule,
  type SplatModule,
} from './characters/exported.js';
import {
  type SkeletonProfile,
  SOMA_PROFILE,
  creatureProfile,
  profileFor,
  aosMetaOf,
  locomotionIndexOf,
} from './characters/profiles.js';
import type {
  SkinnedGltf,
  CharacterBridgeOptions,
  CharacterClipEnd,
  CharacterLight,
  CharacterLighting,
  CharacterShadows,
  CharacterBridge,
  SeatedMoveAnswer,
} from './characters/types.js';
import type { MutableJointOverride, AimBone, LiveCharacter } from './characters/live.js';
import { BonePoseWriter } from './characters/bonePose.js';
import { FightLayer, readFightSet, skeletonOfRig, type FightSet } from './characters/fight.js';
import { FightCamera, type FightCameraSubject } from '@gameable/animation';
import { createMotionSets, type MotionSets, type ReadMotionSet } from './characters/motionSets.js';
import { characterSource, characterSourceRefresh } from './characters/sources.js';
import { stepFade, upgradeCharacter } from './characters/upgrade.js';
import {
  defaultLoadGltf,
  loadSkeletonUtils,
  yawOf,
  passThrough,
  resolveSibling,
  fileNameOf,
  getUpCuresOf,
  getUpPaceOf,
} from './characters/util.js';

export { aosMetaOf, locomotionIndexOf } from './characters/profiles.js';
export { DEFAULT_LOOK } from './characters/exported.js';
export {
  createRiderSeat,
  machineShapeOf,
  RIDER_KNEES,
  type MachineShape,
  type RideSpots,
  type RiderSeat,
  type RiderSeatOptions,
} from './characters/riderSeat.js';
export {
  createMotionSets,
  type MotionSetReport,
  type MotionSets,
  type MotionSetsOptions,
  type ReadMotionSet,
} from './characters/motionSets.js';
export type {
  SkinnedGltf,
  CharacterBridgeOptions,
  CharacterClipEnd,
  CharacterDeform,
  CharacterLight,
  CharacterLighting,
  CharacterMeasures,
  CharacterShadows,
  CharacterSpawnRequest,
  CharacterBridgeEntry,
  CharacterPath,
  CharacterBridge,
  CharacterSeat,
  SeatSettle,
  CharacterUpgradeOptions,
  JointOffset,
  JointSample,
  SeatedMoveAnswer,
  SeatedMoveOptions,
} from './characters/types.js';

export {
  createCharacterRagdoll,
  REACT,
  RECOVER_S,
  TONE,
  toneAt,
  type CharacterRagdoll,
  type CharacterRagdollOptions,
  type HitRequest,
  type LaunchMotion,
  type RagdollEvent,
  type RagdollEventName,
  type RagdollPhase,
} from './ragdoll/controller';
export {
  partOfJoints,
  partsInWorld,
  ragdollPlan,
  restJoints,
  SOMA_RAGDOLL_JOINTS,
  GNM_RAGDOLL_JOINTS,
  type PlanPart,
  type RagdollJointNames,
  type RagdollPlan,
  type RagdollRegion,
} from './ragdoll/parts';
export {
  BLOW_NS,
  capsulesNow,
  flinchShare,
  giveBack,
  nearestPart,
  pickPart,
  planHit,
  PUSH_DOWN_NS,
  regionWords,
  type BlowKind,
  type BlowSize,
  type HitCapsule,
  type HitPlan,
} from './ragdoll/hits';

export {
  characterMeasures,
  pointMeasures,
  rigMeasures,
  rigSpacePosition,
  SOMA_MEASURE_JOINTS,
  type MeasureJointNames,
} from './measures';
export {
  FRAMINGS,
  LENS_35MM_VFOV_DEG,
  PLAY_CAMERA_RULE,
  TURN_CURVE,
  framingFor,
  lensVfovDeg,
  playCameraFor,
  turnSpeedDeg,
  wholeTurnSeconds,
  type Framing,
  type FramingName,
  type FramingRule,
  type FramingView,
  type PlayCamera,
  type PlayCameraRule,
  type TurnCurve,
} from './framing';

/** Gaussians reserved per character. One per head vertex, with room to spare. */
const DEFAULT_CAPACITY = 32_768;

/**
 * How far above the entity's own origin the head sits, in metres.
 *
 * An entity's transform is its physics body's centre, and a capsule's centre is
 * roughly its navel. Sixty centimetres up is where a head goes on a 1.8 m
 * humanoid; a game with other proportions passes its own.
 */
const DEFAULT_HEAD_OFFSET: readonly [number, number, number] = [0, 0.6, 0];

/** Object-space height the head is fitted to, in metres. */
const DEFAULT_HEAD_HEIGHT = 0.35;

/**
 * A character spawned further than this over the ground from the object it is said to hang
 * from is said in the console (see `spawn`), metres: it will stand that far from the object.
 */
const SPAWN_OFF_M = 0.05;

/** ARKit-52 is the one expression space a guest may send that is not the bundle's. */
const ARKIT_COUNT = 52;

/**
 * What a character's physics parts are, by default: the SDK's `debris` layer (bit 8).
 * Never a walking capsule's layer (`player`, `enemy`, `character`), which the parts stand
 * inside of.
 */
const RAGDOLL_LAYER_DEFAULT = 1 << 8;

/**
 * What the parts collide with, by default: the default layer (bit 0: props), static
 * geometry (bit 1: the place's floor and walls), pickups (bit 5) and other debris (bit 8).
 */
const RAGDOLL_MASK_DEFAULT = (1 << 0) | (1 << 1) | (1 << 5) | (1 << 8);

/** What a foot stands on by default: the default layer and static geometry. */
const FOOT_GROUND_MASK_DEFAULT = (1 << 0) | (1 << 1);
/** A foot's ground is looked for from this far above the character's floor, to this far under it. */
const FOOT_RAY_ABOVE_M = 0.6;
const FOOT_RAY_BELOW_M = 0.7;
/** Straight down, for the feet's ray. */
const DOWN = Object.freeze([0, -1, 0] as const);

/** Reused for reading a character's facing; nothing here allocates per frame. */
const scratchQuaternion = new Quaternion();

/** Reused for the head-aim override premultiply on the skinned path. */
const scratchDelta = new Quaternion();

/** Scratch for a seat's objects: where each is in the world this frame. */
const scratchScale = new Vector3();
const scratchPosition = new Vector3();
const newSpot = (): SeatedSpot => ({ position: new Vector3(), quaternion: new Quaternion() });
const handSpots: readonly [SeatedSpot, SeatedSpot] = [newSpot(), newSpot()];
const footSpots: readonly [SeatedSpot, SeatedSpot] = [newSpot(), newSpot()];
const floorSpot = newSpot();
const seatHands: [SeatedSpot | null, SeatedSpot | null] = [null, null];
const seatFeet: [SeatedSpot | null, SeatedSpot | null] = [null, null];
const kneeSpots: readonly [SeatedSpot, SeatedSpot] = [newSpot(), newSpot()];
const seatKnees: [SeatedSpot | null, SeatedSpot | null] = [null, null];
const seatSpots: SeatedSpots = { seat: newSpot(), hands: seatHands, feet: seatFeet };
/** The frame of a seat's keep-out shape, world, and the record the seated pose is given. */
const keepSpot = newSpot();
const seatKeep: {
  frame: SeatedSpot;
  map: SeatedKeepOutMap;
  clearance?: number;
  sides?: Readonly<SeatedKeepOutSides> | null;
  field?: Readonly<SeatedKeepOutField> | null;
  body?: Readonly<SeatedBody> | null;
  laid?: boolean;
  laidLimbs?: boolean;
} = {
  frame: keepSpot,
  map: { x0: 0, z0: 0, step: 1, columns: 0, rows: 0, heights: [] },
};
/** What is said of a move a character was playing from its seat when it left the seat. */
const seatedMoveEnd: SeatedMoveEvent = {
  name: 'failed',
  move: '',
  limb: -1,
  reason: 'unseated',
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  amount: 0,
};

/** Reused for the spawn's rotation. */
const scratchSpawnQuaternion = new Quaternion();

/**
 * The one `BodyPose` the decoder path hands over, rewritten per character.
 *
 * `Character.setBodyPose` reads it synchronously and keeps nothing, so one object
 * serves every character and every frame.
 */
const scratchBodyPose: { bones: readonly MutableJointOverride[] } = { bones: [] };

/**
 * The pooled body pose, pointed at `joints`.
 *
 * @param joints This character's override records.
 *
 * @returns The shared pose object. Valid until the next call.
 */
function bodyPoseScratch(joints: readonly MutableJointOverride[]): {
  bones: readonly MutableJointOverride[];
} {
  scratchBodyPose.bones = joints;
  return scratchBodyPose;
}

/**
 * Build a character bridge.
 *
 * Hand the result to `createEngineAdapter` as `{ characters: bridge }` and the
 * six character commands stop being no-ops.
 *
 * @param options Engine, renderer, scene and capacity.
 *
 * @returns The bridge. Nothing loads until the first `spawn-character`.
 *
 * @example
 * ```ts
 * import { createEngineAdapter } from 'gameable/host';
 * import { createCharacterBridge } from 'gameable/host/characters';
 *
 * const characters = createCharacterBridge({
 *   engine,
 *   renderer: engine.renderer,
 *   scene: engine.scene,
 * });
 * const adapter = createEngineAdapter(engine, { modules, characters });
 * ```
 */
export function createCharacterBridge(options: CharacterBridgeOptions): CharacterBridge {
  const { engine } = options;
  const renderer = options.renderer ?? engine.renderer;
  const fallbackParent = options.scene ?? engine.scene;
  const capacity = options.capacityPerCharacter ?? DEFAULT_CAPACITY;
  const headOffset = options.headOffset ?? DEFAULT_HEAD_OFFSET;
  const headHeight = options.headHeight ?? DEFAULT_HEAD_HEIGHT;
  const useDecoders = options.decoders ?? false;
  const loadGltf = options.loadGltf ?? defaultLoadGltf;
  const lifeWanted = options.life ?? true;
  const ownIdleWanted = options.ownIdle ?? true;
  const feetOnFloor = options.locomotion?.feetOnFloor ?? true;
  const locomotionSet = options.locomotion?.set ?? 'package';
  // The feet's layer: off unless the host asks (new, and off until judged).
  const footPlantAsked = options.locomotion?.footPlant ?? false;
  const footPlantWanted = footPlantAsked !== false;
  const footPlantOptions = typeof footPlantAsked === 'object' ? footPlantAsked : {};
  const footGroundMask = footPlantOptions.mask ?? FOOT_GROUND_MASK_DEFAULT;
  /** The bridge's own clock, seconds: what a footstep's `time` is measured on. */
  let elapsed = 0;
  // The movement system: on unless the host (or the game, through its features) says no.
  const motionOptions = options.motion === false ? null : (options.motion ?? {});
  /** Whether the take carries a character's walker, unless the game says otherwise for it. */
  const motionCarry = motionOptions?.carry ?? true;
  /**
   * The table builder's own words a game states (`motion.stand`: how a walk is stood on the
   * floor; `motion.feet`: how a take's feet are laid on the character's own). Undefined when
   * it states none: a table is then asked for exactly as it always was.
   */
  const motionTableWords: MotionTableOptions | undefined =
    motionOptions?.stand !== undefined || motionOptions?.feet !== undefined
      ? {
          ...(motionOptions.stand !== undefined ? { stand: motionOptions.stand } : {}),
          ...(motionOptions.feet !== undefined ? { feet: motionOptions.feet } : {}),
        }
      : undefined;
  /** The feet are held with the system unless the host says no. */
  const motionFeetWanted = motionOptions !== null && (motionOptions.footPlant ?? true);
  /** Where the character whose animator is updating stands, for its motion layer. */
  const motionPlace = new Vector3();
  /**
   * The characters' searches, spread over the frames: on any one frame at most
   * `looksAllowed` searches that could wait are made (one for every six characters the
   * takes move, so each still searches about ten times a second); one that cannot wait is
   * always made, and counted.
   */
  let looksThisFrame = 0;
  let looksAllowed = 1;
  const mayLook = (must: boolean): boolean => {
    if (!must && looksThisFrame >= looksAllowed) return false;
    looksThisFrame += 1;
    return true;
  };
  /** The page's motion sets: made when the first character needs one. */
  let motionSets: MotionSets | null = null;
  /** What was said once about a set that could not be had, by address. */
  const motionSaid = new Set<string>();
  /** Actions (`motion.actions`): off unless the host asks. */
  const actionsOn = motionOptions?.actions === true;
  /** The performed get-up (`motion.getUps`): off unless the host asks; the style it is asked in. */
  const getUpsAsked = motionOptions?.getUps ?? false;
  /** The fight kit's script door: the fight pack (`fight.set`), read once when the first fighter asks. */
  const fightOptions = options.fight === false ? null : (options.fight ?? { set: FIGHT_MOTION_URL });
  let fightSet: FightSet | null = null;
  let fightSetLoad: Promise<void> | null = null;
  let fightSaid = false;
  /** The fight camera, made when the game first asks; the ring it works in, as the last shot said. */
  let fightCam: FightCamera | null = null;
  const fightRing: {
    space: '2d' | '3d';
    half: number;
    ropeLine: number;
    sides: number;
    sideNormal(k: number): readonly [number, number];
  } = {
    space: '3d',
    half: 5,
    ropeLine: 4.25,
    sides: 8,
    sideNormal(k: number): readonly [number, number] {
      const a = (2 * Math.PI * k) / this.sides;
      return [Math.cos(a), Math.sin(a)];
    },
  };
  const fightEye = new PerspectiveCamera(80, 16 / 9, 0.1, 80);
  const fightSubjects: [FightCameraSubject, FightCameraSubject, FightCameraSubject] = [
    { x: 0, depth: 0, y: 0, facing: 1, ko: false, scale: 1, headY: 1.6, lift: 0 },
    { x: 0, depth: 0, y: 0, facing: 1, ko: false, scale: 1, headY: 1.6, lift: 0 },
    { x: 0, depth: 0, y: 0, facing: 1, ko: false, scale: 1, headY: 1.6, lift: 0 },
  ];
  let fightCamFresh = true;
  /**
   * A fighter's state into a camera subject.
   *
   * @param entity The fighter.
   * @param out The subject to fill.
   *
   * @returns False when the fighter has no fight layer.
   */
  function fightSubject(entity: Entity, out: FightCameraSubject): boolean {
    const character = live.get(entity);
    const fight = character?.fight ?? null;
    if (character === undefined || fight === null) return false;
    const s = fight.state(fight.request?.facing ?? fight.driver.facing);
    const o = out as { -readonly [K in keyof FightCameraSubject]: FightCameraSubject[K] };
    o.x = s.x;
    o.depth = s.depth;
    o.y = s.y;
    o.facing = s.facing;
    o.ko = false;
    o.scale = s.scale;
    o.headY = s.headY;
    o.lift = s.lift;
    return true;
  }
  function loadFightSet(): void {
    if (fightOptions === null || fightSetLoad !== null) return;
    const url = gameUrl(fightOptions.set);
    const fetcher = options.fetch ?? fetch;
    fightSetLoad = (async () => {
      try {
        const res = await fetcher(url);
        if (!res.ok) throw new Error(`${url}: ${String(res.status)}`);
        const source: unknown = url.endsWith('.json')
          ? JSON.parse(await res.text())
          : decodeMotionSet(new Uint8Array(await res.arrayBuffer()));
        const set = readFightSet(source, parseFightPack);
        setFightClips(fightClipsFromSet(source as MotionSetSource));
        fightSet = set;
      } catch (error) {
        warnSink(`gameable: the fight set ${url} could not be read: ${String(error)}`);
      }
    })();
  }
  const getUpsOn = getUpsAsked !== false;
  const getUpsStyle: GetUpStyle =
    typeof getUpsAsked === 'object' ? (getUpsAsked.style ?? 'ordinary') : 'ordinary';
  /** The get-up's cures, each on unless the host switches it off with `false` (see the option's own words). */
  const getUpsCures = getUpCuresOf(getUpsAsked);
  /** Up and running: on unless the host switches it off; the shake-off and the rise's rate. */
  const getUpsPace = getUpPaceOf(getUpsAsked);
  /** Performed moves from the seat (`motion.riding`): the set's address, or null when none is named. */
  const ridingUrl =
    motionOptions?.riding === true
      ? RIDING_MOTION_URL
      : typeof motionOptions?.riding === 'string' && motionOptions.riding !== ''
        ? motionOptions.riding
        : null;
  /** The characters getting up: their entities are brought to where they will stand. */
  const rising: LiveCharacter[] = [];
  /** The characters a get-up has brought this frame: `stepWalks` gives each entity one point. */
  const brought: LiveCharacter[] = [];

  /**
   * The layers an animator runs around its motion layer for a character with actions.
   *
   * @param actions The character's actions.
   * @param upperBody Its upper body's layer.
   * @param limbHold Its limb hold.
   * @returns The hooks.
   */
  function motionExtrasOf(
    actions: ActionLayer,
    upperBody: UpperBodyLayer,
    limbHold: LimbHold,
  ): AnimatorMotionExtras {
    return {
      before: (frame) => {
        actions.direct(frame);
      },
      after: (dt) => {
        actions.apply(dt);
        upperBody.update(dt);
      },
      last: (dt) => {
        limbHold.update(dt);
      },
      restoreLast: () => {
        limbHold.restore();
      },
      restoreAfter: () => {
        upperBody.restore();
        actions.restore();
      },
    };
  }

  /**
   * The page's motion sets (one fetch and one reading per file, on a thread of their own).
   *
   * @returns The sets.
   */
  function setsOf(): MotionSets {
    motionSets ??= createMotionSets({
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(motionOptions?.worker !== undefined ? { worker: motionOptions.worker } : {}),
    });
    return motionSets;
  }

  /**
   * Which set a character moves by: the one asked for by name, else its own laid over the
   * shared one, else the shared one alone.
   *
   * @param character The character.
   * @param wanted The name asked for (`'own'`, `'shared'`, a name in `motion.sets`, an address), or none.
   * @returns The set's name and files, or null when there is none to be had.
   */
  function motionSpecOf(
    character: LiveCharacter,
    wanted: string | undefined,
  ): { name: string; url: string; over?: string } | null {
    if (motionOptions === null) return null;
    const shared =
      motionOptions.shared === false ? null : (motionOptions.shared ?? EVERYDAY_MOTION_URL);
    if (wanted !== undefined && wanted !== 'own' && wanted !== 'shared')
      return { name: wanted, url: motionOptions.sets?.[wanted] ?? wanted };
    const own = character.motionOwnUrl;
    if (wanted === 'shared' || own === undefined)
      return shared === null ? null : { name: 'shared', url: shared };
    return {
      name: 'own',
      url: own,
      ...(shared !== null && wanted !== 'own' ? { over: shared } : {}),
    };
  }

  /** The movement system's own records for the adapter, taken in turn (never a clip's reused one). */
  const motionRecords: CharacterClipEnd[] = Array.from({ length: actionsOn ? 64 : 32 }, () => ({
    entity: 0,
    clip: 'motion',
    name: 'ended',
    time: 0,
    motion: {
      kind: 'ready' as const,
      name: '',
      reason: '',
      limb: -1,
      object: -1,
      point: [0, 0, 0] as [number, number, number],
      velocity: [0, 0, 0] as [number, number, number],
      facing: 0,
      amount: 0,
    },
  }));
  let motionRecordNext = 0;
  /** The characters with a walk to a spot under way. */
  const walking: LiveCharacter[] = [];
  /** Where an entity's object must stand: what {@link entityFor} fills (world x, z). */
  const entityAt: [number, number] = [0, 0];

  /**
   * Where the object a character hangs from must stand, into `entityAt`, for the character
   * itself to stand at a place with the object facing a way: the place, less the offset the
   * character keeps inside its object (none for one spawned at its object's place, as the
   * adapter's are), turned by that facing. What a get-up brings the entity to: the take
   * says where the BODY stands, and a caller is given the point for its object.
   *
   * @param character The character.
   * @param x Where the character itself stands, world x.
   * @param z The same, world z.
   * @param yaw The facing the object is given, radians about +Y.
   */
  function entityFor(character: LiveCharacter, x: number, z: number, yaw: number): void {
    const lx = character.local[0];
    const lz = character.local[2];
    entityAt[0] = x;
    entityAt[1] = z;
    if (lx === 0 && lz === 0) return;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    entityAt[0] -= lx * cos + lz * sin;
    entityAt[1] -= -lx * sin + lz * cos;
  }

  /**
   * Something the movement system says of a character, queued for the adapter (a
   * `motion-event` for the game).
   *
   * @param character The character.
   * @param kind What happened.
   * @param name The set's name, the action's, `'walk'`, `'face'`, `'stop'` (a walk's stop
   *   begins), or the gait for `'limited'`.
   * @param reason Why, for a failure.
   * @param amount How far off it arrived, the speed given, or the metres still to the spot
   *   (see `CharacterMotionSaid.amount`).
   */
  function queueMotion(
    character: LiveCharacter,
    kind: 'ready' | 'arrived' | 'failed' | 'limited' | 'started' | 'done',
    name: string,
    reason: string,
    amount = 0,
  ): void {
    if (character.dead) return;
    const record = motionRecords[motionRecordNext];
    motionRecordNext = (motionRecordNext + 1) % motionRecords.length;
    const said = record.motion;
    if (said === undefined) return;
    record.entity = character.entity;
    record.time = elapsed;
    said.kind = kind;
    said.name = name;
    said.reason = reason;
    said.limb = -1;
    said.object = -1;
    said.amount = amount;
    character.parent.getWorldPosition(motionPlace);
    said.point[0] = motionPlace.x;
    said.point[1] = motionPlace.y;
    said.point[2] = motionPlace.z;
    said.velocity[0] = said.velocity[1] = said.velocity[2] = 0;
    // (a character that walked somewhere stands where its walk left it, whatever the
    // entity's own object says this instant)
    const walker = character.walker;
    const getUp = character.getUp;
    const walks = name === 'walk' || name === 'face' || name === 'stop';
    if ((walks || (kind === 'limited' && character.walk?.active)) && walker !== undefined) {
      said.point[0] = walker.x;
      said.point[2] = walker.z;
      // (between minus and plus a half turn, however many times the walk turned it)
      said.facing = Math.atan2(Math.sin(walker.yaw), Math.cos(walker.yaw));
    } else if (name === 'get-up' && kind === 'arrived' && getUp) {
      // (where its ENTITY stands now it is up: it is brought there as this is said; the
      // body's own place for a character spawned at its object's, as the adapter's are)
      entityFor(character, getUp.place[0], getUp.place[1], getUp.place[2]);
      said.point[0] = entityAt[0];
      said.point[2] = entityAt[1];
      said.facing = getUp.place[2];
    } else {
      character.parent.getWorldQuaternion(scratchQuaternion);
      said.facing = yawOf(scratchQuaternion);
    }
    clipEnds.push(record);
  }

  /**
   * A character's walk to a spot (made the first time it is sent somewhere), with the place
   * the game has it at now: the walk moves that place, and the host moves the entity by it.
   *
   * @param character The character.
   * @returns The walk, or null when no takes have the character, or an action has them.
   */
  function walkOf(character: LiveCharacter): DirectedWalk | null {
    const layer = character.animator?.motion;
    if (!layer || !layer.on) return null;
    // (nor while an action is asked or playing: the action has the takes)
    if (character.actions && character.actions.state !== 'idle') return null;
    let walk = character.walk;
    if (walk === undefined) {
      walk = createDirectedWalk({
        motion: layer,
        ...(motionOptions?.feel !== undefined ? { feel: motionOptions.feel } : {}),
      });
      character.walk = walk;
      if (character.walkFeel) character.walkFeel.from = walk.body;
      walk.onArrive = (arrival) => {
        const at = walking.indexOf(character);
        if (at >= 0) walking.splice(at, 1);
        // It stands: what it was asked while it walked is asked no more.
        character.state.velocity[0] = 0;
        character.state.velocity[2] = 0;
        const turned = character.walkName === 'face';
        queueMotion(
          character,
          'arrived',
          turned ? 'face' : 'walk',
          '',
          turned ? Math.abs(arrival.facingError) : arrival.error,
        );
      };
      // Its stop begins (the stop of the set it has chosen, or the slow-down of the one take
      // it plays): said once per walk, with the metres still to the spot.
      walk.onStop = (left) => {
        if (character.walkName !== 'face') queueMotion(character, 'started', 'stop', '', left);
      };
      // It no longer travels (its stop's last settling step and the body over its feet come
      // after): said once, before `arrived`, with the metres it is from the spot.
      walk.onStopped = (off) => {
        if (character.walkName !== 'face') queueMotion(character, 'done', 'stop', '', off);
      };
    }
    const walker = (character.walker ??= { x: 0, z: 0, yaw: 0 });
    character.parent.getWorldPosition(motionPlace);
    character.parent.getWorldQuaternion(scratchQuaternion);
    walker.x = motionPlace.x;
    walker.z = motionPlace.z;
    walker.yaw = yawOf(scratchQuaternion);
    return walk;
  }

  /**
   * Give a character a table to move by: its motion layer is made on the first (the takes
   * take the body over from the mixer's pose by the layer's own inertial blend, and the
   * feet's hold comes on with them), and moved over to each later one the same way.
   *
   * @param character The character.
   * @param table The set, read on its rig.
   * @returns The layer, or null when the character has no animator to put it on.
   */
  function giveMotionTable(character: LiveCharacter, table: MotionTable): MotionLayer | null {
    const animator = character.animator;
    const rig = character.rig;
    if (animator === null || rig === null || motionOptions === null) return null;
    let layer = animator.motion;
    if (layer !== null) {
      layer.setTable(table);
      moveActionsTo(character, table);
      return layer;
    }
    const holder = character.holder;
    const baseX = character.local[0];
    const baseY = character.local[1] + character.groundOffset;
    const baseZ = character.local[2];
    const responsiveness = character.motionResponsiveness ?? motionOptions.responsiveness;
    const naturalness = character.motionNaturalness ?? motionOptions.naturalness;
    layer = createMotionLayer({
      root: rig,
      table,
      ...(character.poseAdjust !== undefined ? { poseAdjust: character.poseAdjust } : {}),
      ...(responsiveness !== undefined ? { responsiveness } : {}),
      ...(naturalness !== undefined ? { naturalness } : {}),
      // (the kind of stop from a run a game asked for before the character had loaded; a
      // game that asked for none says nothing here, and the layer starts on its own)
      ...(character.motionStop !== undefined ? { stopStyle: character.motionStop } : {}),
      // At rest a character stands in its own captured stance (its own idle, with its idle
      // adjustment): nothing changes a character's rest pose by itself. The set's own
      // standing is a game's choice (`standing: 'set'`).
      standing: motionOptions.standing ?? 'own',
      ...(motionOptions.turn !== undefined ? { turn: motionOptions.turn } : {}),
      ...(motionOptions.turnStarts !== undefined ? { turnStarts: motionOptions.turnStarts } : {}),
      mayLook,
      // The drawn character against the entity's place: the holder moves by it, in the
      // entity's own frame (its facing is the one the animator was just told).
      onOffset: (x, z, turn) => {
        // With carry off the caller owns the body's place and facing. The takes
        // still animate the bones, but their root offset must not trail the entity.
        if (!(character.motionCarry ?? motionCarry)) {
          holder.position.set(baseX, baseY, baseZ);
          holder.rotation.y = 0;
          return;
        }
        const yaw = aimContext.bodyYaw ?? 0;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        holder.position.set(baseX + x * cos - z * sin, baseY, baseZ + x * sin + z * cos);
        holder.rotation.y = turn;
      },
    });
    layer.on = character.motionOn !== false;
    // (with actions: the layers that run around the motion layer come with it)
    const around = actionsOn ? makeActions(character, layer, table, rig) : null;
    // (the feel pass on a walk to a spot, when the host has switched it on: its part on the
    // body is laid over the takes and under the life, last of the layers that run there)
    const feel = motionOptions.feel ? createWalkFeelLayer({ root: rig }) : null;
    if (feel !== null) {
      character.walkFeel = feel;
      if (character.walk) feel.from = character.walk.body;
    }
    animator.setMotion(
      layer,
      feel === null
        ? around
        : {
            ...around,
            after: (dt) => {
              around?.after?.(dt);
              feel.update(dt);
            },
            restoreAfter: () => {
              feel.restore();
              around?.restoreAfter?.();
            },
          },
    );
    // The feet are held with the takes: the hold made for the system comes on now.
    if (character.motionFeet) character.motionFeet.on = layer.on;
    return layer;
  }

  /**
   * With actions: read the actions a set's file states on a character's table. The rig at
   * rest is made from the character's copy (the table arrives long after it stood). Every
   * take of the set's `actions` part is taken out of the general search, whether an action
   * was read on it or not: such a take is entered only when asked for.
   *
   * @param character The character.
   * @param table Its table.
   * @param read The set the table was built from (its file's own words hold the actions).
   * @param whole Whether the table is the whole set asked for (not its first parts): only
   *   then is an action whose take the table lacks said as refused.
   */
  function readActions(
    character: LiveCharacter,
    table: MotionTable,
    read: ReadMotionSet,
    whole: boolean,
  ): void {
    const snapshot = character.motionRig;
    if (!actionsOn || snapshot === undefined) return;
    const takes = table.data.takes;
    let sources = parseActionSources(read.source).actions;
    if (!whole) sources = sources.filter((source) => takes.some((t) => t.name === source.take));
    const set = buildActions(sources, table, motionRigFromSnapshot(snapshot));
    for (const take of takes)
      if (take.module === 'actions') table.matchable.fill(0, take.first, take.last + 1);
    (character.actionSets ??= new WeakMap()).set(table, set);
  }

  /**
   * With actions: the layers a character's animator runs around its motion layer, made when
   * the layer is (the limb hold was made at spawn, while the rig stood at rest, and comes
   * on here).
   *
   * @param character The character.
   * @param layer Its motion layer, just made.
   * @param table The table the layer plays.
   * @param rig Its rig.
   * @returns The hooks, or null when the character has no actions to run.
   */
  function makeActions(
    character: LiveCharacter,
    layer: MotionLayer,
    table: MotionTable,
    rig: Object3D,
  ): AnimatorMotionExtras | null {
    const limbHold = character.limbHold;
    const set = character.actionSets?.get(table);
    if (limbHold === null || limbHold === undefined || set === undefined) return null;
    // Hands and feet held to points in the world (an action's contacts, the feet tucked up
    // over a bar), and the upper body played over the movement.
    limbHold.on = true;
    const upperBody = createUpperBodyLayer({
      root: rig,
      table,
      ...(character.poseAdjust !== undefined ? { poseAdjust: character.poseAdjust } : {}),
    });
    upperBody.on = true;
    const actions = createActionLayer({
      root: rig,
      motion: layer,
      actions: set,
      holds: limbHold,
      // The ground a landing is checked against: the host's own reading, else the physics'.
      // A page with neither has no ground to read (a ray that finds nothing there would
      // say every landing has no floor): the floor is then the one the character stands on.
      ground: footPlantOptions.ground ?? (physicsWorld() !== null ? groundOf(character) : null),
      onEvent: (event) => {
        queueActionEvent(character, event);
      },
    });
    actions.on = true;
    character.upperBody = upperBody;
    character.actions = actions;
    return motionExtrasOf(actions, upperBody, limbHold);
  }

  /**
   * With actions: a character's motion layer moved to another table; its actions and its
   * upper body's layer move with it.
   *
   * @param character The character.
   * @param table The table its motion layer was just given.
   */
  function moveActionsTo(character: LiveCharacter, table: MotionTable): void {
    const set = character.actionSets?.get(table);
    if (set !== undefined) character.actions?.setActions(set);
    character.upperBody?.setTable(table);
  }

  /**
   * Where the get-ups are read from: the file the host named, else the shared set.
   *
   * @returns The address, or null when there is none.
   */
  function getUpsUrl(): string | null {
    if (typeof getUpsAsked === 'string') return getUpsAsked;
    if (typeof getUpsAsked === 'object' && getUpsAsked.set !== undefined) return getUpsAsked.set;
    if (motionOptions === null || motionOptions.shared === false) return null;
    return motionOptions.shared ?? EVERYDAY_MOTION_URL;
  }

  /**
   * With get-ups: bring a character the get-ups of the set (its `getups` part alone, read
   * once per page), read on its rig as it stood at rest, and make its get-up layer. A set
   * with none leaves the character rising by the blend, as before, said once in the console.
   *
   * @param character The character, standing.
   */
  async function bringGetUps(character: LiveCharacter): Promise<void> {
    const snapshot = character.motionRig;
    const rig = character.rig;
    const hold = character.getUpHold;
    const url = getUpsUrl();
    if (!getUpsOn || snapshot === undefined || rig === null || !hold || url === null) return;
    try {
      const read = await setsOf().read(url, [GETUP_MODULE]);
      if (cancelled(character)) return;
      const set = buildGetUps(
        read.data,
        parseGetUpSources(read.source).getups,
        motionRigFromSnapshot(snapshot),
      );
      if (set.clips.length === 0) throw new Error('it holds no get-up that can be read');
      hold.on = true;
      character.getUp = createGetUpLayer({
        root: rig,
        set,
        ...(character.poseAdjust !== undefined ? { poseAdjust: character.poseAdjust } : {}),
        holds: hold,
        style: getUpsStyle,
        // (the three cures, each said in full: the layer is told what the host chose)
        handsOverFloor: getUpsCures.handsOverFloor,
        standOverFeet: getUpsCures.standOverFeet,
        feetStay: getUpsCures.feetStay,
        contactFirst: getUpsCures.contactFirst,
        upAndRunning: getUpsPace.upAndRunning,
        shakeOff: getUpsPace.shakeOff,
        riseRate: getUpsPace.riseRate,
        // (`feetStay`: whether the takes that move the body now have a foot on the floor;
        // -1 while nothing moves it: it stands in its own stance, or on a standing take)
        ...(getUpsCures.feetStay
          ? {
              footDown: (foot: number): number => {
                const motion = character.animator?.motion ?? null;
                if (motion === null || !motion.engaged) return -1;
                if (character.walk?.active !== true && motion.pace.gait === GAIT_STAND) return -1;
                return motion.contacts[foot] >= 0.5 ? 1 : 0;
              },
            }
          : {}),
        // The floor under the body: the host's own reading, else the physics'.
        ground: footPlantOptions.ground ?? (physicsWorld() !== null ? groundOf(character) : null),
        onEvent: (name) => {
          getUpSaid(character, name);
        },
      });
    } catch (cause) {
      const key = `getups:${url}`;
      if (motionSaid.has(key)) return;
      motionSaid.add(key);
      logSink(
        `gameable: characters get up by the blend, as before: the get-ups of ${url} ` +
          `could not be had (${String(cause)}).`,
      );
    }
  }

  /** Reused by `runOutOf`. */
  const runPace = { gait: 0, asked: 0, given: 0, limited: false };

  /**
   * Up and running: a move at a RUN waits for a body that is still on the ground. Its get-up
   * changes to the set's take that goes from the ground straight up into a run, when the set
   * has one that lies as the body is drawn now, runs off near enough the way asked and has
   * the room; else nothing changes (the get-up it has, hurried).
   *
   * @param character The character, getting up.
   * @param toward The way it is to go, radians about +Y in the world.
   * @param room Metres to the spot it is sent to, that way (Infinity for a stick).
   * @param speed The speed asked, metres a second (0: the set's own walk).
   * @param spot The spot it is sent to, world x and z, when there is one: the get-up then
   *   reckons the way and the room itself from where the body LIES. The character's own
   *   object is not under the body while it is down (it stands where the character stood
   *   before it fell, and is brought to where it will stand only as it rises), so a way and
   *   a room measured from the object would be wrong by as far as the body was thrown.
   */
  function runOutOf(
    character: LiveCharacter,
    toward: number,
    room: number,
    speed: number,
    spot?: readonly [number, number],
  ): void {
    const getUp = character.getUp;
    const layer = character.animator?.motion;
    if (!getUp || getUp.runs || !layer || !layer.on) return;
    if (motionPaceFor(layer.table.gaits, speed, GAIT_STAND, runPace).gait < GAIT_RUN) return;
    // (to a spot: what the set's run still travels when it is stopped at the pace asked)
    const stop = Number.isFinite(room) ? (walkOf(character)?.stopRoom(speed) ?? 0) : 0;
    getUp.switchTo(
      'run',
      spot !== undefined ? { spot, stop, pace: speed } : { toward, room, stop, pace: speed },
    );
  }

  /**
   * Up and running: a move at ANY pace waits for a body that is still on the ground, and no
   * take that ends in a run has it (the spot is near, or to a side, or behind; or only a walk
   * is asked). Its get-up changes to the set's quick stand-up, when the set has one that lies
   * as the body is drawn now and has the body up sooner than the take it has: of several, the
   * one that ends facing nearest the way asked. Else nothing changes (the get-up it has,
   * hurried).
   *
   * @param character The character, getting up.
   * @param toward The way it is to go, radians about +Y in the world.
   * @param spot The spot it is sent to, world x and z, when there is one: the way is then
   *   reckoned from where the body lies (as for {@link runOutOf}).
   */
  function quickOutOf(
    character: LiveCharacter,
    toward: number,
    spot?: readonly [number, number],
  ): void {
    const getUp = character.getUp;
    if (!getUp || getUp.runs) return;
    getUp.switchTo('quick', spot !== undefined ? { spot } : { toward });
  }

  /**
   * With get-ups: a fallen character asked to recover gets up as its set's take does, when
   * one lies as it lies; the physics body's parts are led by the pose from here.
   *
   * @param character The character, down.
   * @returns Whether a get-up took the body (false: the blend, as before).
   */
  function beginGetUp(character: LiveCharacter): boolean {
    const getUp = character.getUp;
    const ragdoll = character.ragdoll;
    if (!getUp || ragdoll === null || character.motionOn === false) return false;
    // The body is read as it lies NOW. Its bones were written by the last `update`, for where
    // the entity's object stood then; a caller that has since put that object under the body
    // (as the guide says to, and within one drawn frame when it steps its game several
    // times a frame) would have the body read as far from where it lies as the object was
    // moved, and the get-up would stand it there.
    ragdoll.lay();
    if (!getUp.begin()) {
      const key = `getups:lie:${getUp.measures.lie ?? 'none'}`;
      if (!motionSaid.has(key)) {
        motionSaid.add(key);
        logSink(
          `gameable: character "${character.bundleId}" gets up by the blend, as before: its ` +
            (getUp.measures.lie === null
              ? 'body does not lie on the floor.'
              : `set has no get-up for a body lying on its ${getUp.measures.lie} as it lies.`),
        );
      }
      return false;
    }
    // A style asked that no take fits for how the body lies gets the ordinary get-up: said
    // once per way of lying, so a game asking for a quick one knows why it is not.
    if (getUpsStyle !== 'ordinary' && getUp.measures.style !== getUpsStyle) {
      const key = `getups:style:${getUpsStyle}:${getUp.measures.lie ?? 'none'}`;
      if (!motionSaid.has(key)) {
        motionSaid.add(key);
        logSink(
          `gameable: character "${character.bundleId}" asked for a ${getUpsStyle} get-up and ` +
            `gets the ordinary one: the set has no ${getUpsStyle} get-up that fits a body ` +
            `lying on its ${getUp.measures.lie ?? 'side'} as it lies.`,
        );
      }
    }
    ragdoll.lead();
    // One entity, one master: a walk to a spot still under way from before the fall is
    // given up (as `stopWalk` gives one up), and brings the entity nowhere while it rises.
    if (character.walk?.active) character.walk.cancel();
    // (nothing is asked of this get-up yet: a walk kept from another, a stick held before)
    delete character.getUpWalk;
    character.getUpStick = false;
    character.parent.getWorldPosition(motionPlace);
    character.parent.getWorldQuaternion(scratchQuaternion);
    character.getUpFrom = [motionPlace.x, motionPlace.z, yawOf(scratchQuaternion)];
    if (!rising.includes(character)) rising.push(character);
    return true;
  }

  /**
   * A get-up's moment, queued for the adapter: `started` and, when it stands, `arrived`
   * (both `motion-event`s named `get-up`) and the physics body's own `recovered`.
   *
   * @param character The character.
   * @param name What happened.
   */
  function getUpSaid(character: LiveCharacter, name: GetUpEventName): void {
    if (name === 'started') queueMotion(character, 'started', 'get-up', '');
    else if (name === 'stood') {
      queueMotion(character, 'arrived', 'get-up', '', character.getUp?.measures.distance ?? 0);
      // (up and running: `recovered` is said when the body is up, below)
      if (!getUpsPace.upAndRunning) queueRagdollEvent(character, 'recovered');
      const getUp = character.getUp;
      if (getUp?.runs) {
        // A take that ends in a run hands the body over RUNNING: its takes start in the
        // set's own run, in step with the take's last footfall and at its speed (never from
        // a stand), and a walk to a spot kept since it was asked begins as one of a body
        // under way.
        const off = getUp.runOff;
        character.animator?.motion?.enterRun(off[0], off[1], off[2]);
        const kept = character.getUpWalk;
        delete character.getUpWalk;
        if (
          kept !== undefined &&
          !startWalk(character, kept.x, kept.z, kept.facing, kept.pace, kept.quick, kept.stop, true)
        )
          queueMotion(character, 'failed', 'walk', 'not-available');
        character.getUpStick = false;
      }
    } else if (name === 'up') {
      // Up enough to be moved: the game may move it again. A move that waits takes the
      // body out of the rise here: a walk to a spot kept since it was asked, a stick held.
      queueRagdollEvent(character, 'recovered');
      // (a take that ends in a run carries the body to its own hand-over: the move waits)
      if (character.getUp?.runs) return;
      const kept = character.getUpWalk;
      delete character.getUpWalk;
      if (kept !== undefined) {
        character.getUp?.release();
        if (
          !startWalk(
            character,
            kept.x,
            kept.z,
            kept.facing,
            kept.pace,
            kept.quick,
            kept.stop,
            kept.start === 'moving',
          )
        )
          queueMotion(character, 'failed', 'walk', 'not-available');
      } else if (character.getUpStick === true) character.getUp?.release();
      character.getUpStick = false;
    } else if (name === 'cancelled') {
      // (floored again: a walk kept for when it was up is given up, and said)
      if (character.getUpWalk !== undefined) {
        delete character.getUpWalk;
        queueMotion(character, 'failed', 'walk', 'busy');
      }
      character.getUpStick = false;
    }
  }

  /**
   * Begin a walk to a spot (what `walkTo` does once nothing stands in its way).
   *
   * @param character The character.
   * @param x The spot, world x.
   * @param z The spot, world z.
   * @param facing The way to face there, or undefined.
   * @param pace The pace asked (0: the set's own walk).
   * @param quick The shortest stops and turns.
   * @param stop The kind of stop for this one walk, or undefined: the character's own.
   * @param moving The body comes running out of a get-up's take: planned as of a body under way.
   * @returns False when no takes have this character.
   */
  function startWalk(
    character: LiveCharacter,
    x: number,
    z: number,
    facing: number | undefined,
    pace: number,
    quick: boolean,
    stop: MotionStopStyle | undefined,
    moving = false,
  ): boolean {
    const walk = walkOf(character);
    const walker = character.walker;
    // (no takes have this character: there is no walk to a spot for it)
    if (walk === null || walker === undefined) return false;
    // Up and running: a body a move has just taken out of its get-up: its entity is brought
    // to where it stands by the next `stepWalks`; the walk is planned from there, not from
    // where the entity was on its way. (Switched off, the walk is planned from where the
    // entity is, as before: a hair from where it stands, at the take's last frame.)
    const getUp = character.getUp;
    if (
      getUpsPace.upAndRunning &&
      getUp &&
      getUp.state === 'handing' &&
      rising.includes(character)
    ) {
      entityFor(character, getUp.place[0], getUp.place[1], getUp.place[2]);
      walker.x = entityAt[0];
      walker.z = entityAt[1];
      walker.yaw = getUp.place[2];
    }
    character.walkName = 'walk';
    const plan = walk.go(
      {
        x,
        z,
        ...(facing !== undefined ? { facing } : {}),
        ...(pace > 0 ? { pace } : {}),
        ...(quick ? { arrive: 'quick' as const } : {}),
        // (the kind of stop for this one walk; with none the walk takes the character's own)
        ...(stop === 'gradual' || stop === 'hard' ? { stop } : {}),
        ...(moving ? { start: 'moving' as const } : {}),
      },
      walker,
    );
    // (already there: the walk has said so itself)
    if (plan.kind !== 'none' && !walking.includes(character)) walking.push(character);
    // The speed it is given is not the speed asked: said once per walk, by the walk's own
    // plan, with the speed given.
    character.walkLimited = plan.limited;
    if (plan.limited && plan.kind !== 'none')
      queueMotion(character, 'limited', plan.gait, '', plan.speed);
    return true;
  }

  /**
   * With `motion.riding`: bring a character the seated takes of that set (its `riding`
   * part alone, read once per page, beside the set it moves by and never laid into it), and
   * make the layer that plays one over its seated pose. A set that cannot be had, or that
   * holds no seated take this body can play, leaves the character seated as before, said
   * once in the console.
   *
   * @param character The character, standing.
   */
  async function bringSeatedMoves(character: LiveCharacter): Promise<void> {
    const rig = character.rig;
    if (ridingUrl === null || rig === null || !character.seatedPose) return;
    try {
      const read = await setsOf().read(ridingUrl, [SEATED_MOVES_MODULE]);
      if (cancelled(character)) return;
      const layer = createSeatedMoves({
        root: rig,
        data: read.data,
        moves: parseSeatedMoveSources(read.source).moves,
        joints: character.seatedPose.joints,
        ...(character.poseAdjust !== undefined ? { poseAdjust: character.poseAdjust } : {}),
        onEvent: (event) => {
          queueSeatedMove(character, event);
        },
      });
      if (layer === null || layer.moves.length === 0)
        throw new Error('it holds no seated take this body can play');
      character.seatedMoves = layer;
    } catch (cause) {
      const key = `riding:${ridingUrl}`;
      if (motionSaid.has(key)) return;
      motionSaid.add(key);
      logSink(
        `gameable: characters have no moves from the seat: the seated takes of ${ridingUrl} ` +
          `could not be had (${String(cause)}).`,
      );
    }
  }

  /**
   * A moment of a move played from the seat, queued for the adapter as a `motion` record
   * named by the move.
   *
   * @param character The character.
   * @param event The moment (the layer's own record, reused).
   */
  function queueSeatedMove(character: LiveCharacter, event: Readonly<SeatedMoveEvent>): void {
    if (character.dead) return;
    const record = motionRecords[motionRecordNext];
    motionRecordNext = (motionRecordNext + 1) % motionRecords.length;
    const said = record.motion;
    if (said === undefined) return;
    record.entity = character.entity;
    record.time = elapsed;
    said.kind = event.name;
    said.name = event.move;
    said.reason = event.reason;
    said.limb = event.limb;
    said.object = -1;
    said.amount = event.amount;
    said.point[0] = event.x;
    said.point[1] = event.y;
    said.point[2] = event.z;
    said.velocity[0] = event.vx;
    said.velocity[1] = event.vy;
    said.velocity[2] = event.vz;
    // (the way its seat faces: its own frame is the seat's while it sits)
    character.holder.getWorldQuaternion(scratchQuaternion);
    said.facing = yawOf(scratchQuaternion);
    clipEnds.push(record);
  }

  /**
   * A character leaves its seat: a move it was playing from it is over, and said so.
   *
   * @param character The character.
   */
  function unseatMove(character: LiveCharacter): void {
    const moves = character.seatedMoves;
    if (!moves?.playing) return;
    seatedMoveEnd.move = moves.move;
    seatedMoveEnd.limb = moves.acting;
    character.holder.getWorldPosition(motionPlace);
    seatedMoveEnd.x = motionPlace.x;
    seatedMoveEnd.y = motionPlace.y;
    seatedMoveEnd.z = motionPlace.z;
    queueSeatedMove(character, seatedMoveEnd);
  }

  /**
   * Bring a character its motion set, after it stands: the files fetched, read and the
   * table built off the page's thread, the standing and walking parts first and the rest
   * behind them. A set that cannot be had leaves the character moving exactly as before,
   * said once in the console (never a warning: nothing is wrong with the game).
   *
   * @param character The character.
   * @param wanted The set asked for by name, or none for its own.
   * @returns Whether a table took the body.
   */
  async function bringMotion(character: LiveCharacter, wanted?: string): Promise<boolean> {
    const snapshot = character.motionRig;
    if (motionOptions === null || snapshot === undefined || character.motionOn === false)
      return false;
    const spec = motionSpecOf(character, wanted ?? character.motionSetWanted ?? motionOptions.set);
    if (spec === null) return false;
    const turn = (character.motionTurn ?? 0) + 1;
    character.motionTurn = turn;
    const stale = (): boolean => cancelled(character) || character.motionTurn !== turn;
    // The standing and walking parts first (a small table, soon ready), then every part
    // the host asked for (every part but the actions when it did not say).
    // With actions, the set is read with its `actions` part (left out of a set unless it
    // is asked for by name): the parts the host named and that one, or, when it named none,
    // every part the engine knows a set by.
    const asked = motionOptions.modules;
    const whole: readonly string[] | undefined = !actionsOn
      ? asked
      : asked === undefined
        ? MOTION_MODULE_ORDER
        : asked.includes('actions')
          ? asked
          : [...asked, 'actions'];
    const stages: (readonly string[] | undefined)[] =
      whole === undefined || (whole.includes('walk') && whole.length > 2)
        ? [['idle', 'walk'], whole]
        : [whole];
    const sets = setsOf();
    let took = false;
    let takes = -1;
    for (const [stage, modules] of stages.entries()) {
      let read: ReadMotionSet;
      let built: { table: MotionTable; ms: number };
      try {
        read = await sets.read(spec.url, modules, spec.over);
        if (stale()) return took;
        // (the whole set holds no more than the first parts did: nothing to change)
        if (stage > 0 && read.data.takes.length === takes) break;
        built =
          motionTableWords === undefined
            ? await sets.table(read, snapshot)
            : await sets.table(read, snapshot, motionTableWords);
        if (stale()) return took;
      } catch (cause) {
        // The first parts alone may be missing from a set (it only runs): the whole is tried.
        if (stage < stages.length - 1) continue;
        if (!took && !motionSaid.has(spec.url)) {
          motionSaid.add(spec.url);
          logSink(
            `gameable: character "${character.bundleId}" moves by the walk blend, as before: ` +
              `its motion set (${spec.url}) could not be had (${String(cause)}).`,
          );
        }
        return took;
      }
      // (the actions the set states, read on this table before the layer is given it)
      readActions(character, built.table, read, stage === stages.length - 1);
      const layer = giveMotionTable(character, built.table);
      if (layer === null) return took;
      takes = read.data.takes.length;
      const stamp = performance.now();
      const before = character.motionLoad;
      character.motionLoad = {
        set: spec.name,
        url: spec.url,
        over: read.report.over,
        modules: read.data.modules,
        takes,
        frames: built.table.matchableCount,
        bytes: read.report.bytes,
        binary: read.report.binary,
        fetchMs: read.report.fetchMs,
        readMs: read.report.readMs,
        tableMs: built.ms,
        threaded: read.report.threaded,
        readyAt: took && before ? before.readyAt : stamp,
        changedAt: stamp,
        stages: stage + 1,
      };
      (character.motionTables ??= new Map()).set(spec.name, built.table);
      if (!took) queueMotion(character, 'ready', spec.name, '');
      took = true;
    }
    return took;
  }

  /**
   * One parse per URL, however many characters share the file.
   *
   * The PROMISE is cached, not the result: three spawns in one frame all find
   * the same in-flight load rather than starting three of them.
   */
  const parsed = new Map<string, Promise<SkinnedGltf>>();

  const warned = new Set<string>();
  const warnSink =
    options.warn ??
    ((message: string): void => {
      console.warn(message);
    });
  const logSink =
    options.log ??
    ((message: string): void => {
      console.log(message);
    });

  /**
   * A character's own load failed for good: warn, and tell the host on its own channel.
   *
   * @param character The character that stays a placeholder.
   * @param message What happened.
   * @param cause The original loader failure, including structured network causes.
   * @returns Nothing.
   */
  function loadFailed(character: LiveCharacter, message: string, cause: unknown): void {
    if (character.dead) return;
    if (isNetworkLoadError(cause)) {
      emitDiagnostic({
        code: 'GAMEABLE_ASSET_NETWORK',
        severity: 'fatal',
        phase: 'asset',
        source: '@gameable/character',
        assetId: character.bundleId,
        entity: character.entity,
        message,
      });
    }
    warn(message);
    options.onLoadFailed?.({ entity: character.entity, bundleId: character.bundleId, message });
  }

  /**
   * Warn once per distinct message.
   *
   * @param message What went wrong.
   *
   * @returns Nothing.
   */
  function warn(message: string): void {
    if (warned.has(message)) return;
    warned.add(message);
    warnSink(message);
  }

  // The loading order: one fetch every package file goes through, the first character first.
  const loadingOptions = options.loading === false ? null : (options.loading ?? {});
  const loading: LoadOrder | null =
    loadingOptions === null
      ? null
      : createLoadOrder({
          ...loadingOptions,
          ...(options.fetch ? { fetch: options.fetch } : {}),
        });
  // The same progress, where something outside the game can read it: a tool that drives the
  // page (a screenshot, a test, an agent) waits for no character to be `waiting` or `loading`
  // instead of guessing, since a big package is still a placeholder long after its bytes are in.
  if (loading !== null) {
    (globalThis as { __gameableLoading?: LoadProgress }).__gameableLoading = loading.progress;
  }
  const fullCopies = loadingOptions?.fullCopies ?? true;
  // The studio's order for an exported character: its points drawn still the moment they are in, the posed character
  // in their place once the rest is built (types.ts `loading.stillFirst`).
  const stillFirst = loadingOptions?.stillFirst ?? false;
  /** The fetch a package goes through: the order's, else the host's, else the browser's. */
  const packageFetch = loading?.fetch ?? options.fetch;

  const live = new Map<Entity, LiveCharacter>();
  /** Whether any character is drawn now (a first copy then pauses so frames keep moving). */
  const someoneStands = (): boolean => {
    for (const character of live.values()) if (character.ready) return true;
    return false;
  };
  const restOrientations = new Map<Entity, Map<string, Quaternion>>();
  const attachments = new Map<Entity, { body: Entity; hidden: Object3D[] }>();
  /** The same records as an array, so `update` iterates without an iterator. */
  const order: LiveCharacter[] = [];
  const source = characterSource(engine, options.srcOf);
  const refreshSources = characterSourceRefresh(order, live, source, () => bridge);

  /** Clip ends waiting for the adapter, and the records they are made of. */
  const clipEnds: CharacterClipEnd[] = [];
  const clipEndPool: CharacterClipEnd[] = [];

  // The physics bodies: on unless the host says no; what the parts are and what they
  // collide with, as the SDK's layer bits (`debris` is bit 8; the default layer bit 0,
  // static geometry bit 1, pickups bit 5).
  const ragdollWanted = options.ragdoll !== false;
  const ragdollLayer =
    typeof options.ragdoll === 'object' && options.ragdoll.layer !== undefined
      ? options.ragdoll.layer
      : RAGDOLL_LAYER_DEFAULT;
  const ragdollMask =
    typeof options.ragdoll === 'object' && options.ragdoll.mask !== undefined
      ? options.ragdoll.mask
      : RAGDOLL_MASK_DEFAULT;
  /** The physics world, found once; null when the engine has no physics module. */
  let physicsFound: PhysicsWorld | null | undefined;

  /**
   * The physics world the ragdolls stand in, or null without one.
   *
   * @returns The world.
   */
  function physicsWorld(): PhysicsWorld | null {
    if (physicsFound === undefined) {
      try {
        physicsFound = engine.get('physics');
      } catch {
        physicsFound = null;
      }
      if (
        physicsFound !== null &&
        typeof (physicsFound as Partial<PhysicsWorld>).createRagdoll !== 'function'
      ) {
        physicsFound = null;
      }
    }
    return physicsFound;
  }

  /**
   * A ragdoll's event, queued for the adapter as an `anim-event` on the clip `ragdoll`.
   *
   * @param character The character.
   * @param name What happened.
   */
  /**
   * A fight layer's word to the game, a `motion-event` named `down` (a thrown body came to rest, `kind` `landed`)
   * or `risen` (the get-up finished, `kind` `done`): `point` where the body lies or stands, `facing` the yaw it
   * faces (`facing * pi / 2 + turn`).
   *
   * @param character The fighter.
   * @param name What happened.
   *
   * @returns Nothing.
   */
  function queueFightSaid(character: LiveCharacter, name: 'down' | 'risen' | 'fight' | 'rise'): void {
    const fight = character.fight;
    if (character.dead || fight === null) return;
    const record = motionRecords[motionRecordNext];
    motionRecordNext = (motionRecordNext + 1) % motionRecords.length;
    const said = record.motion;
    if (said === undefined) return;
    record.entity = character.entity;
    record.time = elapsed;
    said.kind = name === 'down' ? 'landed' : name === 'risen' ? 'done' : name === 'rise' ? 'started' : 'ready';
    said.name = name;
    said.reason = '';
    said.limb = -1;
    said.object = -1;
    // `fight` (the layer is made): the body's scale, its drawn height over the takes' own, for the game's distances;
    // `down`: 1 when it lies face up (a kip-up can take it), 0 face down
    said.amount = name === 'fight' ? fight.body.scale : name === 'down' && fight.driver.faceUp ? 1 : 0;
    said.point[0] = fight.driver.x;
    said.point[1] = 0;
    said.point[2] = fight.driver.depth;
    said.velocity[0] = said.velocity[1] = said.velocity[2] = 0;
    said.facing = (fight.driver.facing * Math.PI) / 2 + fight.turn;
    clipEnds.push(record);
  }

  function queueRagdollEvent(character: LiveCharacter, name: RagdollEventName): void {
    if (character.dead) return;
    let record = clipEndPool[clipEnds.length] as CharacterClipEnd | undefined;
    if (record === undefined) {
      record = { entity: character.entity, clip: 'ragdoll', name, time: 0 };
      clipEndPool[clipEnds.length] = record;
    }
    record.entity = character.entity;
    record.clip = 'ragdoll';
    record.name = name;
    record.time = character.ragdoll?.t ?? 0;
    clipEnds.push(record);
  }

  /**
   * An action's moment, queued for the adapter as the movement system's own record (a
   * `motion-event` for the game: its kind the moment's name, its name the action's), and
   * answered by the physics where it is the physics' to answer: a limb that clips the object
   * is a small hit there (the body flinches and stays in its action), a landing with no
   * floor under it is a fall.
   *
   * @param character The character.
   * @param event The event (reused by the layer: copied here).
   */
  function queueActionEvent(character: LiveCharacter, event: Readonly<ActionEvent>): void {
    if (character.dead) return;
    const record = motionRecords[motionRecordNext];
    motionRecordNext = (motionRecordNext + 1) % motionRecords.length;
    const said = record.motion;
    if (said === undefined) return;
    record.entity = character.entity;
    record.time = elapsed;
    said.kind = event.name;
    said.name = event.action;
    said.reason = event.reason;
    said.limb = event.limb;
    said.object = event.target;
    said.amount = 0;
    said.point[0] = event.x;
    said.point[1] = event.y;
    said.point[2] = event.z;
    said.velocity[0] = event.vx;
    said.velocity[1] = event.vy;
    said.velocity[2] = event.vz;
    // (the way the drawn body faces: an action steers it across its object)
    const layer = character.animator?.motion;
    if (layer) said.facing = layer.debug.root[2];
    else {
      character.parent.getWorldQuaternion(scratchQuaternion);
      said.facing = yawOf(scratchQuaternion);
    }
    clipEnds.push(record);
    if (event.name !== 'failed' || character.ragdoll === null) return;
    if (event.reason === 'clipped')
      character.ragdoll.hit({ at: said.point, direction: said.velocity, strength: 'small' });
    else if (event.reason === 'no-floor') character.ragdoll.fall();
  }

  /** The feet's ray's origin, reused. */
  const footRayOrigin: [number, number, number] = [0, 0, 0];

  /**
   * The ground's height under a world point, for the feet: a ray down on the engine's
   * physics, from above the character's floor to under it.
   *
   * @param filter The character's preallocated body exclusion filter.
   * @param x World x.
   * @param y The height of the floor the character stands on.
   * @param z World z.
   * @returns The ground's world y, or NaN when the ray finds none (or there is no physics).
   */
  function physicsGround(
    filter: NonNullable<Parameters<PhysicsWorld['raycast']>[4]>,
    x: number,
    y: number,
    z: number,
  ): number {
    const world = physicsWorld();
    if (world === null) return NaN;
    footRayOrigin[0] = x;
    footRayOrigin[1] = y + FOOT_RAY_ABOVE_M;
    footRayOrigin[2] = z;
    const hit = world.raycast(
      footRayOrigin,
      DOWN,
      FOOT_RAY_ABOVE_M + FOOT_RAY_BELOW_M,
      footGroundMask,
      filter,
    );
    return hit === null ? NaN : hit.py;
  }
  /**
   * Build a character's ground reader once, keeping its filter out of the frame loop.
   *
   * @param character The character whose capsule and ragdoll parts are excluded.
   * @returns The host's ground reader, or a filtered physics ray.
   */
  function groundOf(character: LiveCharacter): FootGround {
    if (footPlantOptions.ground) return footPlantOptions.ground;
    const filter = {
      acceptBody: (body: number): boolean =>
        character.ownsBody?.(body) !== true &&
        (physicsWorld() as Partial<PhysicsWorld> | null)?.ragdollPartOf?.(body)?.ragdoll
          .ownerEntity !== character.entity,
    };
    return (x, y, z) => physicsGround(filter, x, y, z);
  }

  /**
   * A footstep, queued for the adapter as an `anim-event` named `step` on the clip
   * `left-foot` or `right-foot`, its time the seconds since the character's last one.
   *
   * @param character The character.
   * @param leg 0 for the left foot, 1 for the right.
   */
  function queueStep(character: LiveCharacter, leg: number): void {
    if (character.dead) return;
    const clip = leg === 0 ? 'left-foot' : 'right-foot';
    let record = clipEndPool[clipEnds.length] as CharacterClipEnd | undefined;
    if (record === undefined) {
      record = { entity: character.entity, clip, name: 'step', time: 0 };
      clipEndPool[clipEnds.length] = record;
    }
    record.entity = character.entity;
    record.clip = clip;
    record.name = 'step';
    record.time = character.lastStepAt === undefined ? 0 : elapsed - character.lastStepAt;
    character.lastStepAt = elapsed;
    clipEnds.push(record);
  }

  /**
   * Hear a character's animator report its clips' ends, into `clipEnds`.
   *
   * @param character The character whose animator was just made.
   */
  function hearClipEnds(character: LiveCharacter): void {
    const animator = character.animator;
    if (animator === null) return;
    animator.onClipEnd((clip, name, time) => {
      if (character.dead) return;
      let record = clipEndPool[clipEnds.length] as CharacterClipEnd | undefined;
      if (record === undefined) {
        record = { entity: character.entity, clip, name, time };
        clipEndPool[clipEnds.length] = record;
      }
      record.entity = character.entity;
      record.clip = clip;
      record.name = name;
      record.time = time;
      clipEnds.push(record);
    });
  }

  // `caps.characters` is false on the WebGL fallback, where the compute pass the GNM rig
  // runs on does not exist. Degrade, never throw: a game opened on a machine without
  // WebGPU should still be playable with capsules. An EXPORTED character (`aosrig-splat`)
  // still moves there: by default its TSL passes run as transform feedback, or with
  // `deform: 'webgl-skin'` its skin runs in the vertex stage and its draw order comes from a
  // worker (`createWebglAosrigSplat`), unless the host says `webglFallback: false`.
  const available = engine.ctx.caps.characters;
  const webgl = !engine.ctx.caps.webgpu;
  const deform = deformOf(options, webgl, warn);
  const exportedOnWebgl = webgl && options.webglFallback !== false;
  // Whether an exported character was loaded: its shared clip pack is let go on dispose.
  let exportedLoaded = false;
  if (!available) {
    warn(
      'gameable: splat characters (rig backend "gnm" or "orl") need WebGPU and this renderer ' +
        'is on the WebGL fallback, so they keep their placeholders. Skinned glTF characters ' +
        '(backend "skinned") still draw' +
        (exportedOnWebgl
          ? ', and exported characters (backend "aosrig-splat") draw through ' +
            (deform === 'webgl-skin' ? 'the fallback skin.' : 'the TSL passes.')
          : '.'),
    );
  }

  // Shadows start with the first exported character (the splat package is imported then);
  // until then the facade keeps what the host asked for.
  // (Not on the WebGL fallback: when tried, the receiver's depth read tears a character's edge into spikes
  // there and the ground shadow does not show; exported characters draw without shadows there until that is understood.)
  const shadowsWanted = options.shadows !== false && available;
  let shadowSystem: SplatShadows | null = null;
  let shadowQuality: ShadowQuality | 'auto' =
    options.shadows === false ? 'off' : (options.shadows ?? 'auto');
  const shadowPlaces = new Map<AnimatedGaussianSplat, ShadowPlace>();
  const shadowCasters = new Set<Object3D>();
  /** The splat package, once the shadows started with it: it reads a place's shadow sources. */
  let loadedSplatModule: SplatModule | null = null;
  let shadowLight: KeyLightEstimate | null = null;
  let serviceSeen = 0;
  let splatService: SplatService | null | undefined;
  const shadows: CharacterShadows = {
    get quality() {
      if (!shadowsWanted) return 'off';
      return shadowSystem?.quality ?? (shadowQuality === 'auto' ? 'off' : shadowQuality);
    },
    get info() {
      return shadowSystem?.info ?? null;
    },
    setQuality(quality) {
      if (!shadowsWanted) return;
      shadowQuality = quality;
      shadowSystem?.setQuality(quality);
    },
    addPlace(splat, place = {}) {
      if (!shadowsWanted) return;
      shadowPlaces.set(splat, place);
      shadowSystem?.addPlace(splat, place);
    },
    removePlace(splat) {
      shadowPlaces.delete(splat);
      shadowSystem?.removePlace(splat);
    },
    setKeyLight(light) {
      shadowLight = light;
      shadowSystem?.setKeyLight(light);
    },
    addCaster(object) {
      if (!shadowsWanted) return;
      shadowCasters.add(object);
      shadowSystem?.addCaster(object);
    },
    removeCaster(object) {
      shadowCasters.delete(object);
      shadowSystem?.removeCaster(object);
    },
  };

  // The light exported characters are drawn under, once the host sets one; until then they draw
  // in their stored colours.
  let sceneLight: CharacterLight | null = null;
  let sceneLightOptions: SplatEnvironmentLighting | null = null;
  let warnedDirections = false;
  // The shadows' key follows the first sun: where it stood when the shadows were last told.
  const sunNow = new Vector3();
  const sunTarget = new Vector3();
  const sunTold = new Vector3();
  let sunFollowed = false;
  // The places' light probe grids (an assets.json entry's `lightProbes`): a lit character takes
  // its surrounding light from the grid it stands in, easing to it.
  const probePlaces: { object: Object3D; reader: PlaceLightProbes }[] = [];
  let probeSeen = 0;
  let probeModule: SplatModule | null = null;
  const probeStates = new WeakMap<
    LiveCharacter,
    { now: Float32Array; triples: [number, number, number][] }
  >();
  const probeRefused = new WeakSet<LiveCharacter>();
  const probeTarget = new Float32Array(27);
  const ambientFlat = new Float32Array(27);
  const probePoint = new Vector3();
  /** Seconds the surrounding light takes to come most of the way (a third of its ease). */
  const PROBE_EASE = 0.1;

  /**
   * Places the splat service put in the scene since the last look that came with a light probe
   * grid.
   *
   * @returns Nothing.
   */
  function findProbePlaces(): void {
    const read = probeModule?.lightProbesOf;
    const reader = probeModule?.createPlaceLightProbes;
    // An older splat package has neither: the characters keep the light's own surrounding light.
    if (typeof read !== 'function' || typeof reader !== 'function') return;
    if (splatService === undefined) {
      try {
        splatService = engine.get('splat');
      } catch {
        splatService = null;
      }
    }
    const added = splatService?.added;
    if (!added || added.length === probeSeen) return;
    for (let i = probeSeen; i < added.length; i += 1) {
      const grid = read(added[i]);
      if (grid === null) continue;
      try {
        probePlaces.push({ object: added[i], reader: reader(grid) });
      } catch (cause) {
        warn(`gameable: a place's light probes were refused (${String(cause)}).`);
      }
    }
    probeSeen = added.length;
  }

  /**
   * Whether an object is in a scene: it, or a group holding it, may have been taken out.
   *
   * @param object The object.
   * @returns True when its topmost parent is a scene.
   */
  function inScene(object: Object3D): boolean {
    let node = object;
    while (node.parent !== null) node = node.parent;
    return (node as Partial<Scene>).isScene === true;
  }

  /**
   * Light each exported character from the probe grid it stands in, or the light's own
   * surrounding light outside every grid, easing between them so an edge never pops.
   *
   * @param dt Seconds since the last frame.
   * @returns Nothing.
   */
  function lightFromProbes(dt: number): void {
    if (sceneLightOptions === null || sceneLight?.probes === false) return;
    findProbePlaces();
    if (probePlaces.length === 0) return;
    const t = 1 - Math.exp(-Math.max(0, dt) / PROBE_EASE);
    for (const character of order) {
      if (character.kind !== 'aosrig-splat' || !character.sink || !character.ready) continue;
      const splat = character.sink.splat as Partial<AnimatedGaussianSplat>;
      if (typeof splat.setEnvironmentProbe !== 'function' || probeRefused.has(character)) continue;
      character.holder.getWorldPosition(probePoint);
      // Chest height: where the shadows read a place's light too.
      probePoint.y += 1.2;
      let target = ambientFlat;
      for (const place of probePlaces) {
        // A place the game took out of the scene stays listed: it lights nobody until put back.
        if (!inScene(place.object)) continue;
        place.object.updateWorldMatrix(true, false);
        if (
          place.reader.at(
            place.object.matrixWorld.elements,
            probePoint.x,
            probePoint.y,
            probePoint.z,
            probeTarget,
          )
        ) {
          target = probeTarget;
          break;
        }
      }
      let state = probeStates.get(character);
      // The first look takes the light at once.
      const first = state === undefined;
      if (state === undefined) {
        state = {
          now: Float32Array.from(target),
          triples: Array.from({ length: 9 }, (): [number, number, number] => [0, 0, 0]),
        };
        probeStates.set(character, state);
      }
      let moved = first;
      for (let i = 0; i < 27; i += 1) {
        const next = first ? target[i] : state.now[i] + (target[i] - state.now[i]) * t;
        if (Math.abs(next - state.now[i]) > 1e-6) moved = true;
        state.now[i] = next;
      }
      if (!moved) continue;
      for (let i = 0; i < 9; i += 1) {
        state.triples[i][0] = state.now[i * 3];
        state.triples[i][1] = state.now[i * 3 + 1];
        state.triples[i][2] = state.now[i * 3 + 2];
      }
      try {
        splat.setEnvironmentProbe(state.triples);
      } catch (cause) {
        // Its lighting was refused (relight said so): told once, and the probes leave it be.
        if (!probeRefused.has(character)) {
          probeRefused.add(character);
          warn(`gameable: character "${character.bundleId}" keeps its light (${String(cause)}).`);
        }
      }
    }
  }

  /**
   * Put the bridge's light on an exported character's points (or take it off).
   *
   * @param character The character.
   */
  function relight(character: LiveCharacter): void {
    if (character.kind !== 'aosrig-splat' || !character.sink) return;
    // Its surrounding light starts over from the light's own: the place's probes are taken again.
    probeStates.delete(character);
    const splat = character.sink.splat as Partial<AnimatedGaussianSplat>;
    // A splat build without lighting (an older package, a test double) simply draws as stored.
    if (typeof splat.setEnvironmentLighting !== 'function') return;
    try {
      splat.setEnvironmentLighting(sceneLightOptions);
    } catch (cause) {
      warn(
        `gameable: character "${character.bundleId}" draws as stored; its lighting was refused (${String(cause)}).`,
      );
    }
  }

  const lighting: CharacterLighting = {
    get light() {
      return sceneLight;
    },
    set(light) {
      sceneLight = light;
      if (light === null) sceneLightOptions = null;
      else {
        const ambient = light.ambient ?? [0.3, 0.3, 0.3];
        const stored = Math.min(1, Math.max(0, light.stored ?? 0));
        // An even colour is band 0 alone: a constant radiance a projects as a * sqrt(4 pi).
        const radianceSH: [number, number, number][] =
          typeof ambient[0] === 'number'
            ? Array.from({ length: 9 }, (_, band): [number, number, number] =>
                band === 0
                  ? [
                      (ambient[0] as number) * 3.5449077,
                      (ambient[1] as number) * 3.5449077,
                      (ambient[2] as number) * 3.5449077,
                    ]
                  : [0, 0, 0],
              )
            : (ambient as readonly (readonly [number, number, number])[]).map(
                (c): [number, number, number] => [c[0], c[1], c[2]],
              );
        // Outside every probe grid, a character eases back to this.
        for (let band = 0; band < 9; band += 1)
          for (let c = 0; c < 3; c += 1) ambientFlat[band * 3 + c] = radianceSH[band][c];
        sceneLightOptions = {
          radianceSH,
          emissionWeight: stored,
          diffuseWeight: 1 - stored,
          directionalLights: [...(light.suns ?? [])],
          pointLights: [...(light.lamps ?? [])],
          wrap: light.wrap ?? 0.3,
        };
        if (options.extras?.lighting !== true && !warnedDirections) {
          warnedDirections = true;
          warn(
            'gameable: characters are lit without their surface directions, so skin lights ' +
              'unevenly; create the bridge with `extras: { lighting: true }`.',
          );
        }
      }
      for (let i = 0; i < order.length; i += 1) relight(order[i]);
      // No sun to follow: the shadows read their light from the scene again.
      if ((light?.suns?.length ?? 0) === 0 && sunFollowed) {
        sunFollowed = false;
        shadows.setKeyLight(null);
      }
    },
  };

  /**
   * Keep the shadows' key on the first sun: told again when it has turned about half a degree.
   */
  function followSun(): void {
    const sun = sceneLight?.suns?.[0];
    if (!sun || !shadowsWanted) return;
    sun.getWorldPosition(sunNow);
    sun.target.getWorldPosition(sunTarget);
    sunNow.sub(sunTarget);
    if (sunNow.lengthSq() < 1e-12) return;
    sunNow.normalize();
    if (sunFollowed && sunNow.dot(sunTold) > 0.99996) return;
    sunTold.copy(sunNow);
    sunFollowed = true;
    shadows.setKeyLight({
      direction: [sunNow.x, sunNow.y, sunNow.z],
      elevation: (Math.asin(Math.min(1, Math.max(-1, sunNow.y))) * 180) / Math.PI,
      azimuth: (Math.atan2(sunNow.x, sunNow.z) * 180) / Math.PI,
      // The key's shadow takes nine tenths of the key's own share (the surrounding light and the
      // lamps are not the key's, and stay).
      keyToFill: 10,
      shadowStrength: 0.9,
      confidence: 1,
    });
  }

  /** What the exported character's builder and an upgrade need of this bridge. */
  const exportedContext = {
    engine,
    renderer,
    options,
    webgl,
    deform,
    warn,
    loading,
    packageFetch,
    cancelled,
    shadows: (): SplatShadows | null => shadowSystem,
    relight,
    // characters whose first copy is loading or building: a fuller copy gives way to them
    firstCopies: { count: 0 },
  };

  /**
   * The shadow system, started the first time an exported character is ready.
   *
   * @param splatModule The splat package, already imported by the caller.
   * @returns The system, or null when shadows are off.
   */
  function startShadows(splatModule: SplatModule): SplatShadows | null {
    if (!shadowsWanted) return null;
    if (shadowSystem) return shadowSystem;
    // A splat build without shadows (an older package, a test double) simply has none.
    if (typeof splatModule.createSplatShadows !== 'function') return null;
    shadowSystem = splatModule.createSplatShadows(renderer, fallbackParent, {
      quality: shadowQuality,
      // A scene drawn the studio's way takes the studio's shadow too: as dark on screen as on its stage.
      ...(engine.ctx.config.splatBlend === 'studio' ? { strengthOf: 'file' as const } : {}),
    });
    loadedSplatModule = splatModule;
    for (const [splat, place] of shadowPlaces) shadowSystem.addPlace(splat, place);
    for (const object of shadowCasters) shadowSystem.addCaster(object);
    if (shadowLight) shadowSystem.setKeyLight(shadowLight);
    return shadowSystem;
  }

  /**
   * Places the splat service put in the scene since the last look: each receives.
   *
   * @returns Nothing.
   */
  function findServicePlaces(): void {
    if (!shadowSystem) return;
    if (splatService === undefined) {
      try {
        splatService = engine.get('splat');
      } catch {
        splatService = null;
      }
    }
    const added = splatService?.added;
    if (!added || added.length === serviceSeen) return;
    for (let i = serviceSeen; i < added.length; i += 1) {
      const object = added[i] as Partial<AnimatedGaussianSplat>;
      if (
        typeof object.setShadowReceiver !== 'function' ||
        shadowPlaces.has(added[i] as AnimatedGaussianSplat)
      )
        continue;
      // Its shadow sources, when its assets.json entry named a .shadows.json (an older splat
      // package has no reader: the place then takes the key light).
      const read = loadedSplatModule?.shadowSourcesOf;
      const sources = typeof read === 'function' ? read(added[i]) : [];
      // And its light probe grid, when it named one: the key light is read from it first.
      const readProbes = loadedSplatModule?.lightProbesOf;
      const lightProbes = typeof readProbes === 'function' ? readProbes(added[i]) : null;
      shadows.addPlace(added[i] as AnimatedGaussianSplat, {
        ...(sources.length > 0 ? { sources } : {}),
        ...(lightProbes !== null ? { lightProbes } : {}),
      });
    }
    serviceSeen = added.length;
  }

  /**
   * The rig mesh at rest, in the character's space (where the package's gaussians rest).
   *
   * @param rig The cloned rig.
   * @returns Positions and normals of every skinned mesh.
   */
  function rigSurfaceOf(rig: Object3D): { positions: Float32Array; normals: Float32Array } {
    const positions: number[] = [];
    const normals: number[] = [];
    const point = new Vector3();
    const normal = new Vector3();
    const normalMatrix = new Matrix3();
    rig.traverse((node) => {
      const mesh = node as Partial<SkinnedMesh>;
      if (mesh.isSkinnedMesh !== true || !mesh.geometry || !mesh.bindMatrix) return;
      if (!mesh.geometry.hasAttribute('normal')) return;
      const p = mesh.geometry.getAttribute('position');
      const n = mesh.geometry.getAttribute('normal');
      normalMatrix.getNormalMatrix(mesh.bindMatrix);
      for (let v = 0; v < p.count; v += 1) {
        point.fromBufferAttribute(p, v).applyMatrix4(mesh.bindMatrix);
        normal.fromBufferAttribute(n, v).applyMatrix3(normalMatrix).normalize();
        positions.push(point.x, point.y, point.z);
        normals.push(normal.x, normal.y, normal.z);
      }
    });
    return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
  }

  /**
   * The light the character was captured under, read once while its bytes are here (tens of milliseconds): the
   * shadows' direction when no place says otherwise. A finish, never a condition.
   *
   * @param character The character.
   * @param bundle Its package, its files still loaded.
   * @param rig Its rig.
   * @param characterModule The character package, already imported.
   * @param splatModule The splat package, already imported.
   */
  function readCapturedLight(
    character: LiveCharacter,
    bundle: AosrigSplatBundle,
    rig: Object3D,
    characterModule: CharacterModule,
    splatModule: SplatModule,
  ): void {
    if (
      !shadowsWanted ||
      typeof splatModule.estimateKeyLightFromSurfels !== 'function' ||
      typeof characterModule.capturedLightSamples !== 'function'
    )
      return;
    try {
      const samples = characterModule.capturedLightSamples(bundle, rigSurfaceOf(rig));
      character.capturedLight = splatModule.estimateKeyLightFromSurfels(samples);
    } catch (cause) {
      warn(
        `gameable: character "${character.bundleId}" could not read the light it was ` +
          `captured under (${String(cause)}); its shadows use the default light.`,
      );
    }
  }

  /**
   * Give a HEAD-only character its animator, now that the expression space is
   * known.
   *
   * The skinned path does not use this: it has a real skeleton to hand the
   * animator, so it needs neither the synthetic neck chain built below nor an
   * expression space that is anything but ARKit-52.
   *
   * @param character The record.
   * @param dim Channels in the bundle's expression vector.
   * @param map ARKit-52 into that space, or null for an ARKit-52 bundle.
   *
   * @returns Nothing.
   */
  function makeHeadAnimator(
    character: LiveCharacter,
    dim: number,
    map: ((arkit: Float32Array, out: Float32Array) => void) | null,
  ): void {
    character.native = new Float32Array(dim);
    const animator = createAnimator({
      root: character.root,
      expressionSpace:
        map === null ? { kind: 'arkit52', dim: ARKIT_COUNT } : { kind: 'gnm', dim, map },
    });
    character.animator = animator;
    hearClipEnds(character);

    // Head aim looks its joints up by name under the root every frame, and a
    // rig-only character has no skeleton for it to find — so give it one. The
    // chain carries no offsets: the aim wants orientations, and the head's
    // world POSITION is the root's, which is already where the head is.
    let chain: Object3D = character.root;
    for (const joint of animator.jointOverrides.keys()) {
      const bone = new Object3D();
      bone.name = joint;
      chain.add(bone);
      chain = bone;
    }

    // Everything the guest has already said applies from the very first frame.
    animator.setState(character.state);
  }

  /**
   * The rig path: an `.aosrig` pack, a backend, a sink and a debug lift.
   *
   * @param character The record being filled in.
   * @param pack The manifest's `rig.pack`, relative to the entry's directory.
   * @param src The manifest `src`, used when the registry resolves no URL.
   *
   * @returns Resolves once the head draws, or falls back.
   */
  async function bootGnm(character: LiveCharacter, pack: string, src: string): Promise<void> {
    if (pack === '') {
      warn(
        `gameable: character "${character.bundleId}" says backend "gnm" but names no ` +
          '`rig.pack`; the placeholder stays.',
      );
      return;
    }
    const packUrl = gameUrl(resolveSibling(gameUrl(character.source ?? src), pack));
    const packFile = fileNameOf(packUrl);

    try {
      // Both halves of the heavy stack, loaded only now. Same rationale as
      // `bootBundle`: creating the bridge should cost an `AnimationMixer`, not
      // 646 KB of splat fork plus the ONNX runtime, for a game whose characters
      // are all skinned bodies.
      const [
        { createArkitToGnmMap, createRigPreview, GnmRigBackend, jointTint, prepareLiftDevice },
        { createAnimatedSplat },
      ] = await Promise.all([import('@gameable/character'), import('@gameable/splat')]);
      if (cancelled(character)) return;

      // The renderer owns the device; this borrows it and checks the one limit
      // the lift needs. It throws `CharacterUnsupportedError` on WebGL.
      const device = prepareLiftDevice(renderer);
      const response = await fetch(packUrl);
      if (!response.ok) throw new Error(`${packUrl}: HTTP ${String(response.status)}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (cancelled(character)) return;

      const backend = new GnmRigBackend({ packFile });
      await backend.init({
        device,
        // The pack is the only file this path needs, and it is already here.
        getBytes: (wanted) => (wanted === packFile ? bytes : undefined),
        controlNames: [],
      });
      if (cancelled(character)) {
        backend.dispose();
        return;
      }

      const sink = await createAnimatedSplat(renderer, { capacity });
      if (cancelled(character)) {
        backend.dispose();
        sink.dispose();
        return;
      }
      character.sink = sink;
      character.holder.add(sink.object3D);

      const assets = backend.assets;
      const preview = await createRigPreview({
        device,
        sink,
        backend,
        // Region colour, not appearance: this is the debug renderer and it
        // should never be mistaken for a finished character.
        tint: jointTint(assets),
        height: headHeight,
      });
      if (cancelled(character)) {
        preview.dispose();
        return;
      }
      character.preview = preview;
      character.kind = 'gnm-rig';

      const layout = assets.header.headExt;
      const mapper = createArkitToGnmMap(layout);
      character.controls = new Float32Array(layout.dim);
      character.gazeOffset = layout.gazeDim >= 4 ? layout.exprDim : -1;
      makeHeadAnimator(character, mapper.dim, mapper.map);
      character.joints = jointOverridesFor(character);

      character.ready = true;
      character.onAttached?.();
    } catch (cause) {
      loadFailed(
        character,
        `gameable: the GNM rig for "${character.bundleId}" (${packUrl}) did not load ` +
          `(${String(cause)}); the placeholder stays.`,
        cause,
      );
    }
  }

  /**
   * Parse a glTF once, however many characters spawn from it.
   *
   * @param url The resolved URL.
   *
   * @returns The shared parse promise.
   */
  function loadGltfCached(url: string): Promise<SkinnedGltf> {
    let pending = parsed.get(url);
    if (pending === undefined) {
      pending = loadGltf(url);
      parsed.set(url, pending);
    }
    return pending;
  }

  /** Release geometry owned by a verified, per-instance export GLB. */
  function disposeOwnedRig(character: LiveCharacter): void {
    if (!character.ownsRig || !character.rig) return;
    const geometries = new Set<SkinnedMesh['geometry']>();
    const materials = new Set<Material>();
    const skeletons = new Set<SkinnedMesh['skeleton']>();
    character.rig.traverse((node) => {
      const mesh = node as Partial<SkinnedMesh>;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (mesh.material)
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
          materials.add(material);
      if (mesh.skeleton) skeletons.add(mesh.skeleton);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
    character.rig.removeFromParent();
    character.ownsRig = false;
  }

  /**
   * The skinned path: a glTF body with its clips inside it.
   *
   * This is the path that needs no WebGPU, no decoder and no baked pack — one
   * `SkeletonUtils.clone` per character over a single parse, an
   * `AnimationMixer` per character, and the animator on top.
   *
   * @param character The record being filled in.
   * @param src The manifest `src`, used when the registry resolves no URL.
   * @param exported An exported package, drawn as its splats over this body.
   * @param body A body already built (an exported package's version 2 skeleton and clips):
   *   no glTF is loaded, and the rig has no mesh of its own.
   * @param body.rig The rig the animator drives.
   * @param body.animations Its clips.
   * @param body.profile Its bone names for the animator and the head aim.
   * @param body.skeleton The package's skeleton, whose floor the physics body stands on.
   *
   * @returns Resolves once the body draws, or falls back.
   */
  async function bootSkinned(
    character: LiveCharacter,
    src: string,
    exported?: AosrigSplatBundle,
    body?: {
      rig: Object3D;
      animations: readonly AnimationClip[];
      profile: SkeletonProfile;
      skeleton: SomaSkeleton;
      /** A creature's body by role; absent for a person. */
      creature?: CreatureBody;
    },
  ): Promise<void> {
    const url = exported ? src : (character.source ?? src);
    try {
      let rig: Object3D;
      let animations: readonly AnimationClip[];
      if (body) {
        rig = body.rig;
        animations = body.animations;
      } else {
        const gltf = await loadGltfCached(url);
        if (cancelled(character)) return;
        // `Object3D.clone` would give every copy of the body the FIRST one's
        // skeleton; `SkeletonUtils.clone` rebinds each clone to its own bones and
        // shares the geometry and the materials by reference, which is the whole
        // reason three spawns cost one parse and one buffer upload.
        const skeletonUtils = await loadSkeletonUtils();
        if (cancelled(character)) return;
        rig = skeletonUtils.clone(gltf.scene);
        animations = gltf.animations;
      }

      let skinned = 0;
      rig.traverse((node) => {
        if ((node as Partial<SkinnedMesh>).isSkinnedMesh !== true) return;
        skinned += 1;
        // Bind-pose bounds, not posed bounds: a raised arm or a lean reaches
        // outside the box three culls against and the whole body blinks out.
        node.frustumCulled = false;
        if (exported) node.visible = false;
      });
      if (skinned === 0 && !body) {
        warn(
          `gameable: the character glTF for "${character.bundleId}" (${url}) has no skinned ` +
            'mesh, so there is nothing for an animator to drive; the placeholder stays. A ' +
            '`rig: { backend: "skinned" }` entry must point at a GLB with JOINTS_0/WEIGHTS_0.',
        );
        return;
      }

      // Feet on the floor. The holder carries the head offset for every other
      // path; a body's own origin is between its feet, so it wants the ground
      // offset instead of it, not on top of it.
      const holderBefore = character.holder.position.clone();
      // A creature's package may keep its floor off its origin (skeleton.json's floor_y): the
      // whole creature is lowered by it, so its feet stand on the ground either way.
      const creature = body?.skeleton.kind === 'creature';
      const floorDrop = creature ? body.skeleton.floorY : 0;
      character.holder.position.set(
        character.local[0],
        character.local[1] + character.groundOffset - floorDrop,
        character.local[2],
      );
      // The still points (the first part of the points, drawn before the body is built: drawStill) hang from the
      // holder and were placed where the posed character will stand; the holder's move from its head offset to its
      // ground offset must not carry them with it (a test character on a phone dropped 0.6 m for the
      // second between this move and the posed body's first frame, then popped back up). They keep their place.
      if (character.stillPoints)
        character.stillPoints.object.position.add(holderBefore.sub(character.holder.position));
      character.holder.add(rig);
      character.rig = rig;
      // (at rest, as cloned: the fight body is built from it when the game asks)
      character.fightSkeleton = skeletonOfRig(rig);
      character.ownsRig = exported !== undefined;
      // The character's own measures, off the rig at rest and its points while the bytes
      // are here (a framing is built from these, never from a constant).
      if (exported) {
        const ply = exported.files.get('character.ply');
        const m = exported.descriptor.plyToCharacter;
        character.measures = characterMeasures(
          rig,
          creature
            ? {
                hips: body.profile.root,
                head: body.profile.head,
                feet: [
                  body.profile.feet?.[0] ?? body.profile.root,
                  body.profile.feet?.[1] ?? body.profile.root,
                ],
              }
            : SOMA_MEASURE_JOINTS,
          ply ? { ply, translate: [m[3], m[7], m[11]] } : undefined,
        );
        // At its real height (the manifest's `rig.height`, or the spawn's): the holder scaled by
        // the height over the exported stature, from the floor between the feet, so the points,
        // the joints, the physics body (its plan is read at this scale below), the shadow and
        // the measures are one size. A still copy already placed keeps its place on the floor.
        const unscaled = character.measures;
        if (character.height !== undefined) {
          if (!unscaled || !(unscaled.stature > 0)) {
            warn(
              `gameable: character "${character.bundleId}" has no stature to read (no head joint), so its height ${String(character.height)} m cannot be set; drawn as exported.`,
            );
          } else {
            const k = character.height / unscaled.stature;
            character.scale = k;
            character.holder.scale.setScalar(k);
            if (character.stillPoints) character.stillPoints.object.position.divideScalar(k);
            character.measures = {
              eyeY: unscaled.eyeY * k,
              headY: unscaled.headY * k,
              headTopY: unscaled.headTopY * k,
              crownY: unscaled.crownY * k,
              hipsY: unscaled.hipsY * k,
              hipsX: unscaled.hipsX * k,
              hipsZ: unscaled.hipsZ * k,
              feetY: unscaled.feetY * k,
              stature: unscaled.stature * k,
              width: unscaled.width * k,
            };
          }
        }
      }
      // The seated pose, read off the bones at rest (the lengths, the palms, the soles); a
      // rig the engine cannot seat gets none.
      // (a creature does not sit as a person sits)
      character.seatedPose = creature ? null : createSeatedPose({ root: rig });
      // The life layer, made while the bones stand at rest (its holds go back to this).
      let life: LifeLayer | null = null;
      // A creature's own idle is its life: the person's life layer (breath in a person's spine,
      // the shoulders, the feet's hold) is not laid over it.
      if (lifeWanted && body && !creature) {
        life = createLifeLayer({
          root: rig,
          joints: SOMA_LIFE_JOINTS,
          // The page's setting (a published page's lookup) over the package's own.
          setting: readLifeSetting(options.lifeSetting ?? exported?.descriptor.life),
          holds: readHolds(exported?.descriptor.holds)?.joints,
          seed: character.entity * 7919 + 17,
        });
      }
      // The movement system, when it is on: what a motion table reads of this rig is copied
      // now, while it stands at rest; the set itself comes after the character stands. With
      // actions the copy holds the joints an action is read by too (the hands, the head, the
      // toes and what is between them and the hips), and the limb hold is made now, because
      // its hinges are read off the rest pose: it reads a dozen bones, is switched off, and
      // is run by nothing until the takes have the body.
      const moved = motionOptions !== null && body !== undefined && character.motionOn !== false;
      if (moved) {
        try {
          character.motionRig = snapshotMotionRig(rig, SOMA_MOTION_RIG, [
            ...(actionsOn ? SOMA_ACTION_RIG.points : []),
            ...(getUpsOn ? SOMA_GETUP_RIG.points : []),
          ]);
          // (the performed get-up's own hold: made now for the same reason, and its own so
          // it runs after the get-up has posed the body, outside the animator)
          if (getUpsOn)
            character.getUpHold = createLimbHold({
              root: rig,
              limbs: SOMA_HOLD_LIMBS,
              easeIn: 0.14,
              easeOut: 0.25,
            });
          if (actionsOn)
            character.limbHold = createLimbHold({
              root: rig,
              limbs: SOMA_HOLD_LIMBS,
              easeIn: 0.06,
              easeOut: 0.12,
            });
        } catch (cause) {
          // (a body without the shared skeleton's legs: it moves as before)
          const key = `motionRig:${url}`;
          if (!motionSaid.has(key)) {
            motionSaid.add(key);
            logSink(
              `gameable: ${url} moves by the walk blend, as before: its body is not on ` +
                `the shared skeleton (${String(cause)}).`,
            );
          }
        }
        const stated = (exported?.descriptor as { motion?: { src?: unknown } } | undefined)?.motion;
        const ownSrc =
          character.motionOwnSrc ?? (typeof stated?.src === 'string' ? stated.src : '');
        if (ownSrc !== '') character.motionOwnUrl = resolveSibling(url, ownSrc);
        // The character's own pose adjustment: its package's skeleton and clips carry it
        // already; the shared set's takes get it laid on. One it cannot read, or a joint of
        // it the body lacks, is said once and the character moves as it would without.
        try {
          const record = parsePoseAdjust(
            (exported?.descriptor as { poseAdjust?: unknown } | undefined)?.poseAdjust,
          );
          if (record !== null) {
            character.poseAdjust = record;
            const lacking = Object.keys(record.adjust).filter(
              (joint) => rig.getObjectByName(joint) === undefined,
            );
            const key = `poseAdjust:joints:${url}`;
            if (lacking.length > 0 && !motionSaid.has(key)) {
              motionSaid.add(key);
              logSink(
                `gameable: the pose adjustment of ${url} names joints the body lacks ` +
                  `(${lacking.join(', ')}); the others are laid.`,
              );
            }
          }
        } catch (cause) {
          const key = `poseAdjust:${url}`;
          if (!motionSaid.has(key)) {
            motionSaid.add(key);
            logSink(
              `gameable: the pose adjustment of ${url} is not laid on its takes: it could ` +
                `not be read (${String(cause)}).`,
            );
          }
        }
      }
      // The feet's layer: a built body's feet held where they land. On from the start when
      // the host asked for it by itself; made and left off until the takes have the body
      // when it comes with the movement system.
      let footPlant: FootPlant | null = null;
      const feetWithMotion = moved && motionFeetWanted && character.motionRig !== undefined;
      if ((footPlantWanted || feetWithMotion) && body) {
        footPlant = createFootPlant({
          root: rig,
          hips: SOMA_LIFE_JOINTS.hips,
          legs: SOMA_FOOT_PLANT_LEGS,
          ground: groundOf(character),
          onStep: (leg) => {
            queueStep(character, leg);
          },
        });
        footPlant.on = footPlantWanted;
        // How straight a leg the foot hold solves may be, only when the game states it
        // (`motion.legs`); unstated, the layer's own default stands.
        if (motionOptions?.legs !== undefined) footPlant.legs = motionOptions.legs;
        if (feetWithMotion && !footPlantWanted) character.motionFeet = footPlant;
      }
      // Capture MODEL-space rest orientation before the animator changes it.
      const rest = new Map<string, Quaternion>();
      const visit = (node: Object3D, parent: Quaternion): void => {
        const rotation = parent.clone().multiply(node.quaternion);
        rest.set(node.name, rotation);
        for (const child of node.children) visit(child, rotation);
      };
      visit(rig, new Quaternion());
      restOrientations.set(character.entity, rest);
      // The physics body's plan, off the same rest pose: the parts' sizes from the joints,
      // the floor at the package's floor (the rig's origin for a version 2 package).
      let ragdollPlanAtRest: RagdollPlan | null = null;
      if (ragdollWanted && creature) {
        // A creature's ragdoll from its own bone tree, or said in words why there is none.
        const made = creatureRagdollPlan(
          rig,
          {
            names: body.skeleton.names,
            parents: body.skeleton.joints.map((j) => j.parent),
            root: body.skeleton.hips,
          },
          body.creature ?? { legs: [], necks: [], head: null, jaw: null, tails: [], wings: [] },
          body.skeleton.floorY,
          // its points, for each part's thickness
          exported
            ? creaturePoints(
                exported.files.get('character.ply'),
                exported.files.get('bindings.bin'),
                [
                  exported.descriptor.plyToCharacter[3],
                  exported.descriptor.plyToCharacter[7],
                  exported.descriptor.plyToCharacter[11],
                ],
              )
            : null,
        );
        if ('why' in made)
          warn(
            `gameable: character "${character.bundleId}" has no physics body: ${made.why}. It plays and walks as made.`,
          );
        else ragdollPlanAtRest = made;
      } else if (ragdollWanted) {
        try {
          ragdollPlanAtRest = ragdollPlan(
            rig,
            body ? SOMA_RAGDOLL_JOINTS : GNM_RAGDOLL_JOINTS,
            body ? body.skeleton.floorY : undefined,
            character.scale,
          );
        } catch (cause) {
          warn(
            `gameable: character "${character.bundleId}": its physics body could not be read off the rig (${String(cause)}).`,
          );
        }
      }

      const profile = body?.profile ?? profileFor(rig);
      character.profile = profile;
      character.jointCache.clear();
      let locomotion = locomotionIndexOf(animations, url);
      // A walk blend with no standing clip walks in place when the character stands still (the
      // blend's slowest clip plays at its slowest), so a built body's blend needs a clip tagged
      // as locomotion at speed 0. Version 1's rig always carried one (`idle`).
      if (body && locomotion !== null && !locomotion.clips.some((clip) => clip.speed === 0))
        locomotion = null;
      // Said, never warned, for a built body: its package carries no walk blend yet, as its
      // format says, and a host that treats a warning as a failure must not refuse it for that.
      if (locomotion === null && body)
        logSink(
          `gameable: the character "${character.bundleId}" has no standing clip tagged as ` +
            'locomotion (speed 0), so `set-character-state` cannot blend walk and run. The ' +
            'clips still play through `set-clip-weights`.',
        );
      else if (locomotion === null) {
        warn(
          `gameable: the character glTF for "${character.bundleId}" (${url}) has no animation ` +
            'tagged `extras.aos.locomotion`, so `set-character-state` cannot blend walk and ' +
            'run. The clips still play through `set-clip-weights`.',
        );
      }

      if (exported) {
        const [characterModule, splatModule] = await Promise.all([
          import('@gameable/character'),
          import('@gameable/splat'),
        ]);
        if (cancelled(character)) return;
        // The character's points by the bridge's `deform`, with the look (the host's extras, the
        // manifest, the package, else the studio's), the inside of the mouth as the host asked
        // and the rest points when it wants point hooks; the engine keeps drawing while they are
        // built (the pause).
        const built = await buildExportedPoints(
          exportedContext,
          character,
          exported,
          rig,
          characterModule,
          splatModule,
          { pause: firstCopyPauseOf(characterModule, someoneStands) },
        );
        character.sink = built.sink;
        character.teethSink = built.teethSink;
        character.holder.add(built.sink.object3D);
        readCapturedLight(character, exported, rig, characterModule, splatModule);
        // The GPU has everything now: the package's bytes (the PLY, the bindings, the head
        // pack, the mouth's and the corrections' files) are not kept, nor the parsed clips
        // (the animator holds them as tracks), except the head and the skeleton when a fuller
        // copy of the same character may follow.
        if (options.extras?.keepSharedFiles && exported.shared)
          character.sharedFiles = exported.shared;
        releasePackageBytes(exported);
        if (cancelled(character)) {
          built.runtime.dispose();
          return;
        }
        character.boundSplats = built.runtime;
        rig.traverse((node) => {
          if ((node as Partial<Mesh>).isMesh) node.visible = false;
        });
      }
      const faceMapper = character.boundSplats?.mapper;
      const bones: SkeletonNames = { root: profile.root, head: profile.head };
      const animator = createAnimator({
        root: rig,
        expressionSpace: faceMapper
          ? { kind: 'gnm', dim: faceMapper.dim, map: faceMapper.map }
          : { kind: 'arkit52', dim: ARKIT_COUNT },
        locomotion: locomotion ?? undefined,
        bones,
        headAim: { joints: profile.headAim },
        life,
        footPlant,
      });
      // (Blinks by the package's setting, never when it says not to and at its rate when
      // it does, are the animator's own doing from the life layer's setting.)
      character.animator = animator;
      hearClipEnds(character);
      character.native = new Float32Array(faceMapper?.dim ?? ARKIT_COUNT);

      for (const clip of animations) {
        animator.addClip(clip.name, clip, { loop: aosMetaOf(clip).loop });
        character.clips.push(clip.name);
      }

      // Resolved once. `update` runs this list every frame and a
      // `getObjectByName` per aimed joint per character per frame is the one
      // graph walk a 114-bone body cannot afford.
      const aimBones: AimBone[] = [];
      for (const [joint] of profile.headAim) {
        const bone = rig.getObjectByName(joint);
        if (bone === undefined) continue;
        aimBones.push({
          joint,
          bone: bone as Bone,
          base: new Quaternion(),
          applied: new Quaternion(),
        });
      }
      character.aimBones = aimBones;
      character.boneWriter = new BonePoseWriter(rig, (message) => {
        warnSink(`character ${String(character.entity)}: ${message}`);
      });

      // Everything the guest has already said applies from the very first frame.
      animator.setState(character.state);
      character.kind = exported ? 'aosrig-splat' : 'skinned';
      // The character's physics body: its parts on the engine's physics, from the skeleton
      // at rest (the plan was read before the animator moved a bone), led by the animation
      // until a hit lets them go. A finish, never a condition: without a physics world, or
      // with a rig the plan cannot read, the character draws as before.
      character.ragdollPlan = ragdollPlanAtRest;
      // (A character that already sits on something gets its body when it stands up.)
      if (!character.seat) standRagdoll(character);
      // The drawing built now, behind the loading screen, not on the first sight: the card
      // compiles the programs off the frame (three compiles what is visible, so the sink shows
      // for the call, which draws nothing), the same for a body's own meshes.
      if (options.buildAhead !== false) {
        const drawn = exported && character.sink ? character.sink.object3D : rig;
        try {
          drawn.visible = true;
          const building = renderer.compileAsync(drawn, engine.camera, engine.scene);
          if (exported) drawn.visible = false;
          await building;
        } catch {
          if (exported) drawn.visible = false;
        }
        if (cancelled(character)) return;
      }
      character.ready = true;
      // The character stands: its motion set comes now, behind everything it needed to stand.
      if (character.motionRig !== undefined) void bringMotion(character);
      if (getUpsOn && character.motionRig !== undefined) void bringGetUps(character);
      if (ridingUrl !== null) void bringSeatedMoves(character);
      if (sceneLightOptions !== null) relight(character);
      if (exported && character.sink) {
        const splatModule = await import('@gameable/splat');
        if (cancelled(character)) return;
        // The places' light probes are read with it.
        probeModule ??= splatModule;
        const bounds = exported.descriptor.bounds;
        // Shadows are a finish, never a condition: a failure here leaves the character drawn.
        character.shadowPart = {
          rig,
          holder: character.holder,
          headBone: profile.head,
          ...(profile.feet ? { footBones: profile.feet } : {}),
          captured: character.capturedLight ?? null,
        };
        try {
          startShadows(splatModule)?.addCharacter(character, {
            ...character.shadowPart,
            splat: character.sink.splat,
            radius: bounds.radius + Math.hypot(bounds.center[0], bounds.center[2]) + 0.1,
          });
        } catch (cause) {
          warn(
            `gameable: character "${character.bundleId}" draws without shadows (${String(cause)}).`,
          );
        }
      }
      character.onAttached?.();
    } catch (cause) {
      if (exported) {
        character.boundSplats?.dispose();
        character.boundSplats = undefined;
        character.teethSink?.dispose();
        character.teethSink = null;
        character.sink?.dispose();
        character.sink = null;
        disposeOwnedRig(character);
        character.ready = false;
      }
      loadFailed(
        character,
        `gameable: the character ${body ? 'package' : 'glTF'} for "${character.bundleId}" ` +
          `(${url}) did not load (${String(cause)}); the placeholder stays.`,
        cause,
      );
    }
  }

  /**
   * The decoder path: a full bundle through `createCharacter`.
   *
   * Off by default — see {@link CharacterBridgeOptions.decoders}. No bundle in
   * this repository has branches yet, so this path has never run against real
   * bytes; it is here so that the day one does, the wiring is already right.
   *
   * @param character The record being filled in.
   * @param src The manifest `src`, whose directory is the bundle.
   *
   * @returns Resolves once the character draws, or falls back.
   */
  async function bootBundle(character: LiveCharacter, src: string): Promise<void> {
    const url = character.source ?? src;
    const directory = url.slice(0, url.lastIndexOf('/') + 1);
    try {
      // Dynamic, and the only place the decoder half of `gameable/character`
      // is named. Nothing in this module imports either package statically any
      // more, so rolldown really does get to put `Character.ts`, its ONNX
      // runtime and the splat fork in chunks a game that never opens a bundle
      // never downloads.
      const [{ createCharacter, loadCharacterBundle }, { createAnimatedSplat }] = await Promise.all(
        [import('@gameable/character'), import('@gameable/splat')],
      );
      const bundle = await loadCharacterBundle(directory);
      if (cancelled(character)) return;
      const sink = await createAnimatedSplat(renderer, { capacity });
      character.sink = sink;
      const built = await createCharacter(bundle, {
        renderer,
        // `createCharacter` reparents the sink under its own root, so the root
        // goes under the holder and the whole character moves with the entity.
        scene: character.holder,
        sink,
      });
      if (cancelled(character)) {
        built.dispose();
        return;
      }
      character.character = built;
      character.kind = 'bundle';
      makeHeadAnimator(
        character,
        built.expressionSpace.dim,
        built.expressionSpace.kind === 'arkit52' ? null : passThrough,
      );
      // The decoder path drives the same addressable skeleton the GNM preview does,
      // so it gets the same override records — `update` forwards them through
      // `setBodyPose`, which is how a bundle character's neck turns at all.
      character.joints = jointOverridesFor(character);
      character.ready = true;
      character.onAttached?.();
    } catch (cause) {
      loadFailed(
        character,
        `gameable: character bundle "${character.bundleId}" at ${directory} did not load ` +
          `(${String(cause)}); the placeholder stays.`,
        cause,
      );
    }
  }

  /**
   * Put a version 2 package's body mesh (`body.glb`, at the bind, skinned on the skeleton's
   * joints by name) on its rig, bound to the rig's own bones with the skeleton's inverse binds,
   * hidden: the shadows draw every skinned mesh under a character's rig into their depth maps.
   *
   * @param bytes The GLB.
   * @param root The rig's root.
   * @param bones The rig's bones, in the skeleton's order.
   * @param skeleton The skeleton.
   * @returns Resolves once the mesh is on the rig.
   */
  async function attachSomaBody(
    bytes: Uint8Array,
    root: Object3D,
    bones: readonly Bone[],
    skeleton: SomaSkeleton,
  ): Promise<void> {
    const url = URL.createObjectURL(
      new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'model/gltf-binary' }),
    );
    try {
      const gltf = await loadGltf(url);
      const index = new Map(skeleton.names.map((name, i) => [name, i]));
      const meshes: SkinnedMesh[] = [];
      gltf.scene.traverse((node) => {
        if ((node as Partial<SkinnedMesh>).isSkinnedMesh === true) meshes.push(node as SkinnedMesh);
      });
      if (meshes.length === 0) throw new Error('body.glb has no skinned mesh');
      for (const source of meshes) {
        const joints = source.skeleton.bones.map((bone) => {
          const i = index.get(bone.name);
          if (i === undefined)
            throw new Error(`body.glb skins a joint the skeleton lacks: ${bone.name}`);
          return i;
        });
        const mesh = new SkinnedMeshObject(source.geometry, source.material);
        mesh.name = 'body';
        mesh.bind(
          new Skeleton(
            joints.map((i) => bones[i]),
            joints.map((i) => skeleton.joints[i].inverseBind.clone()),
          ),
          source.bindMatrix,
        );
        mesh.frustumCulled = false;
        mesh.visible = false;
        root.add(mesh);
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /**
   * The same for a creature whose package has no body mesh: one made of its own points
   * (`characters/pointsBody.ts`), hidden as the other is, so its shadow has its shape.
   *
   * @param bundle The creature's package, its points and their skin still in memory.
   * @param root The rig's root.
   * @param bones The rig's bones, in the skeleton's order.
   * @param skeleton The skeleton.
   */
  function attachPointsBody(
    bundle: AosrigSplatBundle,
    root: Object3D,
    bones: readonly Bone[],
    skeleton: SomaSkeleton,
  ): void {
    const { plyToCharacter: m, splatCount } = bundle.descriptor;
    const points = creaturePoints(
      bundle.files.get('character.ply'),
      bundle.files.get('bindings.bin'),
      [m[3], m[7], m[11]],
      pointsStep(splatCount),
    );
    const geometry = points && bodyOfPoints(points);
    if (!geometry) throw new Error('they fill nothing, or the package does not say what moves them');
    const mesh = new SkinnedMeshObject(geometry, new MeshBasicMaterial());
    mesh.name = 'body';
    mesh.bind(
      new Skeleton(
        [...bones],
        skeleton.joints.map((joint) => joint.inverseBind.clone()),
      ),
      new Matrix4(),
    );
    mesh.frustumCulled = false;
    mesh.visible = false;
    root.add(mesh);
  }

  /**
   * Choose a path for a character and follow it.
   *
   * @param character The record being filled in.
   *
   * @returns Resolves once the character draws, or falls back.
   */
  /**
   * The character's points drawn still, before its head, bindings and clips are in (`loading.stillFirst`): the splat
   * package's plain drawing of the points as they were captured, placed by the package's own `plyToCharacter` under
   * the character's holder, where the posed character will stand. Nothing when the character is already up or gone.
   *
   * @param character The character.
   * @param ply The points, a plain PLY.
   * @param plyToCharacter The package's points-to-character transform (its translation is used, as the runtime does).
   * @returns Whether the still points are on screen.
   */
  async function drawStill(
    character: LiveCharacter,
    ply: Uint8Array,
    plyToCharacter: number[],
  ): Promise<boolean> {
    // Up or gone already: read through a call, as it changes while this waits. A fuller still picture asked for
    // since (the whole points after the first part) wins over this one.
    const asked = (character.stillAsked = (character.stillAsked ?? 0) + 1);
    const late = (): boolean =>
      cancelled(character) ||
      character.ready ||
      character.sink !== null ||
      character.stillAsked !== asked;
    try {
      const splat = await import('@gameable/splat');
      if (late()) return false;
      const asset = await splat.parseSplat(ply.slice().buffer, 'character.ply', 'ply');
      if (late()) {
        asset.geometry.dispose();
        return false;
      }
      const still = splat.createSplatObject(asset, { colorSpace: 'srgb' });
      still.name = 'still-points';
      // The first part's picture, when it stands, gives way to this fuller one in the same frame.
      dropStill(character);
      // Where the posed character will stand: the holder carries the head offset until the body is built, and then
      // sits at the entity's place with the ground offset (bootSkinned); the still points take that place now, so
      // nothing moves when the posed character replaces them (a test character stood 0.3 m higher, its head cut).
      const holder = character.holder.position;
      still.position.set(
        plyToCharacter[3] + character.local[0] - holder.x,
        plyToCharacter[7] + character.local[1] + character.groundOffset - holder.y,
        plyToCharacter[11] + character.local[2] - holder.z,
      );
      character.holder.add(still);
      character.stillPoints = {
        object: still,
        dispose: () => {
          asset.geometry.dispose();
        },
      };
      return true;
    } catch (cause) {
      warn(
        `gameable: character "${character.bundleId}" has no still picture first: ${String(cause)}`,
      );
      return false;
    }
  }

  /**
   * The still points taken down: the posed character is shown (or the character goes).
   *
   * @param character The character.
   */
  function dropStill(character: LiveCharacter): void {
    const still = character.stillPoints;
    if (!still) return;
    character.stillPoints = null;
    still.object.removeFromParent();
    still.dispose();
  }

  async function boot(character: LiveCharacter): Promise<void> {
    const entry = engine.assets.entry(character.bundleId);
    if (entry === undefined) {
      warn(`gameable: character bundle "${character.bundleId}" is not in the manifest`);
      return;
    }
    const rig = entry.rig;
    // First, because it is the only path with no WebGPU gate in front of it: a
    // skinned body is an `AnimationMixer` and a draw call, so it renders on the
    // WebGL fallback exactly as it does on WebGPU.
    if (rig?.backend === 'aosrig-splat') {
      if (webgl && !exportedOnWebgl) {
        warn('aosrig-splat characters require WebGPU');
        return;
      }
      // The full package, and the lighter copy drawn first when the manifest names one: the
      // light copy's files come first in the order, the full copy's right after (a computer),
      // or never (`fullCopies: false`, a phone).
      const fullUrl = character.source ?? entry.src;
      const lightUrl = rig.light === undefined ? null : resolveSibling(fullUrl, rig.light);
      // The manifest's word on how this character moves: off for it, or its own set's file.
      if (rig.motion === false) character.motionOn ??= false;
      else if (typeof rig.motion === 'string') character.motionOwnSrc = rig.motion;
      const descriptorUrl = lightUrl ?? fullUrl;
      const ticket = loading?.begin(
        character.entity,
        character.bundleId,
        descriptorUrl,
        lightUrl === null ? 'full' : 'light',
      );
      // The full copy's place in the line is taken now, right behind the light copy's, so no
      // other character's files come between the two.
      const fullTicket =
        lightUrl !== null && fullCopies
          ? loading?.begin(character.entity, character.bundleId, fullUrl, 'full')
          : undefined;
      // This character's first copy is under way: fuller copies behind characters already on
      // screen give way to it (upgradePauseOf) until it stands or fails.
      exportedContext.firstCopies.count++;
      try {
        try {
          const characterModule = await import('@gameable/character');
          const { loadAosrigSplatBundle, createSomaRig, somaAnimationClip, ownIdleClip } =
            characterModule;
          exportedLoaded = true;
          // A locomotion set, as one more clip file every exported character plays; its walk
          // and run take the place of the package's copies of the same names unless the
          // package says its own clips are the ones meant (`included`).
          const setUrl = locomotionSet === 'package' || locomotionSet === '' ? null : locomotionSet;
          const clipFiles = [...(setUrl ? [setUrl] : []), ...(rig.clips ?? [])];
          const bundle = await loadAosrigSplatBundle(descriptorUrl, undefined, {
            // the loader's lines name the character as the game does
            name: character.bundleId,
            // the engine keeps drawing while the character is unpacked (once anyone stands)
            pause: firstCopyPauseOf(characterModule, someoneStands),
            ...(stillFirst
              ? {
                  onPoints: (ply: Uint8Array, descriptor: { plyToCharacter: number[] }) => {
                    void drawStill(character, ply, descriptor.plyToCharacter).then((drawn) => {
                      if (drawn) ticket?.still();
                    });
                  },
                  // The first part of the points first, where the host names one (a published page's lookup does).
                  firstPoints: options.firstPoints?.(descriptorUrl) ?? null,
                  onFirstPoints: (ply: Uint8Array, descriptor: { plyToCharacter: number[] }) => {
                    void drawStill(character, ply, descriptor.plyToCharacter).then((drawn) => {
                      if (drawn) ticket?.still();
                    });
                  },
                }
              : {}),
            ...packageExtras(exportedContext),
            ...(options.blinkRows ? { blinkRows: options.blinkRows } : {}),
            sharedClips: options.extras?.sharedClips ?? true,
            ...(options.extras?.keepSharedFiles || fullTicket ? { keepShared: true } : {}),
            ...(clipFiles.length ? { clipFiles } : {}),
            ...(setUrl ? { clipFilesWin: true } : {}),
            ...(packageFetch ? { fetch: packageFetch } : {}),
          });
          if (cancelled(character)) {
            ticket?.failed();
            fullTicket?.failed();
            return;
          }
          // What was loaded: the level (or the build) and its points, for the page and its notes.
          character.level = bundle.level;
          // Version 2: the body is the package's skeleton, built here, with its clips (and the
          // shared ones the manifest names) as the animator's tracks.
          const soma = bundle.soma;
          if (soma) {
            const body = createSomaRig(soma.skeleton);
            // A creature (its own skeleton, its own moves): its idle plays as made.
            const creature = soma.skeleton.kind === 'creature';
            // What the creator meant by the package's animations, when the package says.
            character.animation = readAnimationIntent(
              bundle.descriptor.animation,
              bundle.descriptor.clips ?? [],
            );
            // The package's idle (the clip its intention names for it, `idle` otherwise)
            // becomes the character's own (its stance, alive) unless the host says otherwise;
            // every other clip plays as made, its planted feet on the character's own floor.
            const idleName = character.animation?.life.idle ?? 'idle';
            // A clip added later (a reply's, carried onto this rig) is placed as the package's own are.
            character.somaClip = (clip) =>
              somaAnimationClip(clip, soma.skeleton, { floor: feetOnFloor });
            character.somaJoints = soma.skeleton.names;
            const animations = soma.clips.map((clip) =>
              ownIdleWanted && !creature && clip.name === idleName && clip.speed === 0
                ? ownIdleClip(clip, soma.skeleton)
                : somaAnimationClip(clip, soma.skeleton, {
                    // The idle has its own road (above, or as made when the host says so).
                    floor: feetOnFloor && clip.name !== idleName,
                  }),
            );
            // The body's mesh, when the package carries it: never drawn, it casts the shadows.
            const mesh = bundle.files.get('body.glb');
            if (mesh) {
              try {
                await attachSomaBody(mesh, body.root, body.bones, soma.skeleton);
              } catch (cause) {
                warn(
                  `gameable: character "${character.bundleId}" casts no shadow: its body mesh ` +
                    `did not load (${String(cause)}).`,
                );
              }
              if (cancelled(character)) {
                ticket?.failed();
                fullTicket?.failed();
                return;
              }
            } else if (
              creature &&
              shadowsWanted &&
              !webgl &&
              options.extras?.pointsBodyShadows !== false
            ) {
              // A creature without one casts from its own points (the WebGL fallback casts nothing).
              try {
                attachPointsBody(bundle, body.root, body.bones, soma.skeleton);
              } catch (cause) {
                warn(
                  `gameable: character "${character.bundleId}" casts no shadow: no body could be ` +
                    `made of its points (${String(cause)}).`,
                );
              }
            }
            await bootSkinned(character, descriptorUrl, bundle, {
              rig: body.root,
              animations,
              profile: creature ? creatureProfile(soma.skeleton, bundle.creature) : SOMA_PROFILE,
              skeleton: soma.skeleton,
              ...(bundle.creature ? { creature: bundle.creature } : {}),
            });
          } else {
            const bytes = bundle.files.get('rig.glb');
            if (!bytes) throw new Error('aosrig-splat: missing rig.glb');
            const url = URL.createObjectURL(
              new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'model/gltf-binary' }),
            );
            try {
              await bootSkinned(character, url, bundle);
            } finally {
              parsed.delete(url);
              URL.revokeObjectURL(url);
            }
          }
          if (character.ready) ticket?.ready();
          else {
            dropStill(character);
            ticket?.failed();
          }
        } catch (cause) {
          dropStill(character);
          ticket?.failed();
          fullTicket?.failed();
          loadFailed(
            character,
            `gameable: exported character "${character.bundleId}" failed: ${String(cause)}`,
            cause,
          );
          return;
        }
      } finally {
        exportedContext.firstCopies.count--;
      }
      // The light copy stands: the full one loads behind it and takes over in one frame. It
      // cannot: the light copy stays, which is still the character.
      if (fullTicket && character.ready && !cancelled(character)) {
        try {
          await bridge.upgrade?.(character.entity, fullUrl, { ticket: fullTicket });
          fullTicket.ready();
        } catch (cause) {
          fullTicket.failed();
          warn(
            `gameable: the full copy of "${character.bundleId}" did not take over; the lighter ` +
              `one stays (${String(cause)})`,
          );
        }
      } else fullTicket?.failed();
      return;
    }
    if (rig?.backend === 'skinned') {
      await bootSkinned(character, entry.src);
      return;
    }
    // Either declaration is enough: `backend: 'gnm'` says which rig drives the
    // head, and `pack` says which file in the bundle directory holds it. The
    // manifest requires the second whenever it says the first, so in practice
    // they arrive together.
    if (rig !== undefined && (rig.backend === 'gnm' || (rig.pack ?? '') !== '')) {
      // The constructor already said why, once, for the whole bridge.
      if (!available) return;
      await bootGnm(character, rig.pack ?? '', entry.src);
      return;
    }
    if (useDecoders) {
      if (!available) return;
      await bootBundle(character, entry.src);
      return;
    }
    warn(
      `gameable: character "${character.bundleId}" names no GNM rig pack, so it keeps its ` +
        'placeholder. Add `rig: { backend: "gnm", pack: "..." }` to the manifest entry, or ' +
        'pass `decoders: true` once the bundle has its ONNX branches.',
    );
  }

  /**
   * Give a character its physics body, from the plan read off its rig at rest, where the
   * rig stands now. A finish, never a condition: without a plan or a physics world the
   * character draws as before.
   *
   * @param character The record, its rig drawn.
   */
  function standRagdoll(character: LiveCharacter): void {
    const plan = character.ragdollPlan;
    const rig = character.rig;
    if (!plan || rig === null || character.ragdoll !== null) return;
    const world = physicsWorld();
    if (world === null) return;
    try {
      character.ragdoll = createCharacterRagdoll({
        ownerEntity: character.entity,
        rig,
        plan,
        physics: world,
        layer: ragdollLayer,
        mask: ragdollMask,
        onEvent: (event) => {
          queueRagdollEvent(character, event.name);
        },
      });
    } catch (cause) {
      warn(`gameable: character "${character.bundleId}" has no physics body (${String(cause)}).`);
    }
  }

  /**
   * Where an object of a seat is in the world now.
   *
   * @param object The object, or nothing.
   * @param out The spot to fill.
   * @returns `out`, or null with no object.
   */
  function spotOf(object: Object3D | null | undefined, out: SeatedSpot): SeatedSpot | null {
    if (!object) return null;
    object.updateWorldMatrix(true, false);
    object.matrixWorld.decompose(out.position, out.quaternion, scratchScale);
    return out;
  }

  /** What a seat's `settle` is told, reused each frame. */
  const settleScratch: {
    seconds: number;
    jointAt: (name: string, out: Vector3) => Vector3 | null;
  } = {
    seconds: 0,
    jointAt: () => null,
  };

  /**
   * One frame of a seated character, after its animation: its own frame goes to the seat
   * and the seated pose is written over the bones.
   *
   * @param character The record.
   * @param pose Its seated pose.
   * @param dt Seconds since the last frame.
   * @param alpha The frame's interpolation factor.
   */
  function sit(character: LiveCharacter, pose: SeatedPose, dt: number, alpha: number): void {
    const state = character.seat;
    if (!state) return;
    // The physics body would shove what the character sits on: out while it sits.
    if (character.ragdoll !== null) {
      character.ragdoll.restore();
      character.ragdoll.dispose();
      character.ragdoll = null;
    }
    const { on } = state;
    on.refresh?.(alpha);
    const seat = spotOf(on.seat, seatSpots.seat);
    if (seat === null) return;
    seatHands[0] = spotOf(on.hands?.[0], handSpots[0]);
    seatHands[1] = spotOf(on.hands?.[1], handSpots[1]);
    seatFeet[0] = spotOf(on.feet?.[0], footSpots[0]);
    seatFeet[1] = spotOf(on.feet?.[1], footSpots[1]);
    // What the seat may also say (each left out: the pose as it always was): where the
    // knees rest, the reference pose this rider follows, the feel.
    if (on.knees) {
      seatKnees[0] = spotOf(on.knees[0], kneeSpots[0]);
      seatKnees[1] = spotOf(on.knees[1], kneeSpots[1]);
      seatSpots.knees = seatKnees;
    } else seatSpots.knees = null;
    seatSpots.pose = on.pose ?? null;
    seatSpots.poses = on.poses ?? null;
    seatSpots.feel = on.feel ?? null;
    // (the shape of the thing sat on that the body may not enter, where the thing is now)
    const keep = on.keepOut ?? null;
    if (keep !== null && spotOf(keep.frame, keepSpot) !== null) {
      seatKeep.map = keep.map;
      if (keep.clearance === undefined) delete seatKeep.clearance;
      else seatKeep.clearance = keep.clearance;
      seatKeep.sides = keep.sides ?? null;
      seatKeep.field = keep.field ?? null;
      seatKeep.body = keep.body ?? null;
      if (keep.laid === undefined) delete seatKeep.laid;
      else seatKeep.laid = keep.laid;
      if (keep.laidLimbs === undefined) delete seatKeep.laidLimbs;
      else seatKeep.laidLimbs = keep.laidLimbs;
      seatSpots.keepOut = seatKeep;
    } else seatSpots.keepOut = null;
    // The character's own frame travels with the seat (its points and its rig hang from it),
    // standing on the floor under it when the seat says where that is: its shadow falls there.
    const floor = spotOf(on.floor, floorSpot);
    // How far the seat leans back as it is built: its own forward against the up of the thing
    // it is part of (the floor's turn is the thing's), so a slope under the thing is not counted.
    if (floor !== null) {
      scratchPosition.set(0, 0, 1).applyQuaternion(seat.quaternion);
      scratchScale.set(0, 1, 0).applyQuaternion(floor.quaternion);
      seatSpots.recline = Math.asin(Math.min(1, Math.max(-1, scratchPosition.dot(scratchScale))));
    } else seatSpots.recline = 0;
    const holder = character.holder;
    if (!state.saved) {
      state.position.copy(holder.position);
      state.quaternion.copy(holder.quaternion);
      state.saved = true;
    }
    const parent = holder.parent;
    if (parent !== null) {
      parent.updateWorldMatrix(true, false);
      holder.position.copy(parent.worldToLocal(scratchPosition.copy((floor ?? seat).position)));
      parent.getWorldQuaternion(scratchQuaternion);
      holder.quaternion.copy(scratchQuaternion.invert()).multiply(seat.quaternion);
    }
    // (with `motion.riding`: a move played from the seat is laid over the pose, between its steps)
    pose.apply(seatSpots, dt, character.seatedMoves ?? null);
    // What the seat may do once the rider has sat a moment (the knees fitted to the machine): told
    // after the pose has written the bones, so the joints it reads are the seated ones.
    if (on.settle !== undefined) {
      state.seconds += dt;
      settleScratch.seconds = state.seconds;
      settleScratch.jointAt = (name, out) => {
        const bone = jointNamed(character.entity, name);
        if (bone === null) return null;
        return bone.getWorldPosition(out);
      };
      on.settle(settleScratch);
    }
  }

  /**
   * Has this character been despawned while an asynchronous boot was in flight?
   *
   * Written as a call rather than `character.dead` so the type checker does not
   * narrow the flag away after the first check: every `await` below is a point
   * at which the entity can be destroyed.
   *
   * @param character The record.
   *
   * @returns True when the boot should throw its work away.
   */
  function cancelled(character: LiveCharacter): boolean {
    return character.dead;
  }

  /**
   * The joint-override records an animator will fill in, built once.
   *
   * The animator names the joints it aims — `neck_01`, `neck_02`, `head` by
   * default — and a GNM pack addresses its skeleton by the same names, so the
   * two line up with no translation table.
   *
   * @param character The record, whose animator already exists.
   *
   * @returns One record per aimed joint, or null when there is no animator.
   */
  function jointOverridesFor(character: LiveCharacter): MutableJointOverride[] | null {
    const animator = character.animator;
    if (animator === null) return null;
    const out: MutableJointOverride[] = [];
    for (const joint of animator.jointOverrides.keys()) {
      out.push({ joint, rotation: [1, 0, 0, 0] });
    }
    character.jointsPushed = null;
    return out;
  }

  /**
   * Refresh a character's joint-override records from the animator's own map.
   *
   * The rig takes `(w, x, y, z)` and the animator writes three's `(x, y, z, w)`, so
   * the swizzle here is load-bearing.
   *
   * @param character The record, whose `joints` were built by
   *   {@link jointOverridesFor}.
   * @param animator The animator whose `jointOverrides` hold this frame's rotations.
   *
   * @returns True when at least one rotation differs from what was last pushed, and
   *   on the very first call. A converged head aim resends the same quaternions every
   *   frame, and pushing them costs a full joint walk in the backend.
   */
  function syncJointOverrides(character: LiveCharacter, animator: Animator): boolean {
    const joints = character.joints;
    if (joints === null) return false;
    let pushed = character.jointsPushed;
    let moved = pushed === null;
    if (pushed === null) {
      pushed = new Float32Array(joints.length * 4);
      character.jointsPushed = pushed;
    }
    for (let j = 0; j < joints.length; j += 1) {
      const override = joints[j];
      const q = animator.jointOverrides.get(override.joint);
      if (q === undefined) continue;
      override.rotation[0] = q[3];
      override.rotation[1] = q[0];
      override.rotation[2] = q[1];
      override.rotation[3] = q[2];
      for (let k = 0; k < 4; k += 1) {
        const previous = pushed[j * 4 + k];
        pushed[j * 4 + k] = override.rotation[k];
        if (pushed[j * 4 + k] !== previous) moved = true;
      }
    }
    return moved;
  }

  /**
   * The record for an entity, or null with no fuss.
   *
   * @param entity The entity.
   *
   * @returns The record, or null.
   */
  function find(entity: Entity): LiveCharacter | null {
    return live.get(entity) ?? null;
  }

  /**
   * A character's joint by name, `'head'` and `'root'` resolved through the
   * rig's own profile, found once and kept.
   *
   * @param entity The character's entity.
   * @param joint The joint's name, or `'head'` / `'root'`.
   *
   * @returns The joint, or null before the rig draws or when there is no such joint.
   */
  function jointNamed(entity: Entity, joint: string): Object3D | null {
    const character = find(entity);
    if (character === null || !character.ready) return null;
    const cached = character.jointCache.get(joint);
    if (cached !== undefined) return cached;
    const profile = character.profile;
    // A head-only character has the aim chain under its root, named as the
    // animator names it (`head` at the end), so 'head' finds that.
    const name =
      joint === 'head'
        ? (profile?.head ?? 'head')
        : joint === 'root'
          ? (profile?.root ?? joint)
          : joint;
    const under = character.rig ?? character.root;
    const found = under.getObjectByName(name);
    if (found === undefined) return null;
    character.jointCache.set(joint, found);
    return found;
  }

  /**
   * The one update context the skinned path passes, rewritten per character.
   *
   * `update` runs 60 times a second over every character in the level, so the
   * context is a field and not an object literal.
   */
  const aimContext: AnimatorUpdateContext = { bodyYaw: 0, camera: null };

  /**
   * Put the animator's head aim onto the live bones.
   *
   * The animator folds its overrides into `bodyPose` and leaves three's bones
   * alone, because a rig backend that consumes `jointOverrides` separately
   * would otherwise apply them twice. On this path there IS no separate
   * backend — the skeleton is what the GPU skins against — so without this
   * step `look-at` computes a perfect aim and nothing on screen moves.
   *
   * @param character The record.
   * @param animator Its animator, already updated this frame.
   *
   * @returns Nothing.
   */
  function applyAim(character: LiveCharacter, animator: Animator): void {
    const aimBones = character.aimBones;
    if (aimBones === null) return;
    for (let i = 0; i < aimBones.length; i += 1) {
      const aim = aimBones[i];
      const q = animator.jointOverrides.get(aim.joint);
      if (q === undefined) continue;
      const bone = aim.bone;
      // Untouched since last frame means the mixer wrote nothing — every action
      // is stopped — so what is on the bone is last frame's aim, not a pose.
      if (bone.quaternion.equals(aim.applied)) bone.quaternion.copy(aim.base);
      aim.base.copy(bone.quaternion);
      // The override is a PARENT-LOCAL delta that pre-multiplies the animated
      // local rotation. Three's order, three's bone: no `(w, x, y, z)` swizzle
      // here — that one belongs to the GNM rig and nowhere else.
      scratchDelta.set(q[0], q[1], q[2], q[3]);
      bone.quaternion.premultiply(scratchDelta);
      aim.applied.copy(bone.quaternion);
    }
  }

  const bridge: CharacterBridge = {
    lighting,
    available,
    shadows,
    loading,
    clipEnds,

    spawn(request) {
      bridge.despawn(request.entity);

      const parent = request.parent ?? fallbackParent;
      const holder = new Group();
      holder.name = `character:${String(request.entity)}`;
      // `spawn-character` states a WORLD position and the entity's own object is
      // already there, so the difference is the character's local offset — zero
      // for everything the prefab helper emits. The head offset is added on top,
      // because an entity's origin is its physics centre and not its neck.
      // `bootSkinned` rewrites this from `local` with the ground offset instead.
      const local: readonly [number, number, number] = [
        request.position.x - parent.position.x,
        request.position.y - parent.position.y,
        request.position.z - parent.position.z,
      ];
      // A caller that names the object the character hangs from and states a place away
      // from it gets a character that STANDS that far from the object for good, turned with
      // it: a rider on a platform. A host that moves and turns the object as the character's
      // own place then sees the body that far off, swinging round it. Said once, never
      // guessed at: `position` is a place in the world.
      if (request.parent !== undefined) {
        const off = Math.hypot(local[0], local[2]);
        if (off > SPAWN_OFF_M)
          warn(
            `gameable: character "${engine.assets.idOf(request.bundle) ?? ''}" (entity ` +
              `${String(request.entity)}) is spawned ${off.toFixed(2)} m from its parent's place, ` +
              'and keeps that distance from it, turned with it. `position` is a place in the ' +
              "world, not inside the parent: pass the parent's own place for none.",
          );
      }
      holder.position.set(
        local[0] + headOffset[0],
        local[1] + headOffset[1],
        local[2] + headOffset[2],
      );
      // The facing at spawn: `spawn-character` states a WORLD rotation, as it
      // states a world position, so the holder turns by whatever the parent
      // does not already (nothing at all when the entity's own object carries
      // the same rotation, as the adapter's does). A host that spawns under an
      // object of its own with the rotation it means faces the character at
      // once, instead of turning the object afterwards.
      const { rotation } = request;
      parent.getWorldQuaternion(scratchQuaternion);
      holder.quaternion
        .copy(scratchQuaternion)
        .invert()
        .multiply(scratchSpawnQuaternion.set(rotation.x, rotation.y, rotation.z, rotation.w));
      parent.add(holder);

      // The animator's root. It has no bones — a GNM head has no body skeleton —
      // but head aim resolves the look direction from its WORLD position, so it
      // has to hang where the character does.
      const root = new Object3D();
      root.name = `character-root:${String(request.entity)}`;
      holder.add(root);

      const character: LiveCharacter = {
        entity: request.entity,
        bundleId: engine.assets.idOf(request.bundle) ?? '',
        bundle: request.bundle,
        source: source(engine.assets.idOf(request.bundle) ?? ''),
        kind: 'placeholder',
        stateName: 'idle',
        holder,
        local,
        groundOffset: request.groundOffset ?? 0,
        ...(request.ownsBody === undefined ? {} : { ownsBody: request.ownsBody }),
        ...(request.boneMask !== undefined ? { boneMask: request.boneMask } : {}),
        // Its real height: the spawn's, else the manifest's `rig.height`; drawn at it once its stature is read.
        ...(() => {
          const height =
            request.height ??
            engine.assets.entry(engine.assets.idOf(request.bundle) ?? '')?.rig?.height;
          return height !== undefined ? { height } : {};
        })(),
        scale: 1,
        root,
        parent,
        state: { clips: [], lookAt: null, velocity: [0, 0, 0], grounded: true },
        clipPool: [],
        lookScratch: [0, 0, 0],
        animator: null,
        preview: null,
        character: null,
        sink: null,
        controls: null,
        gazeOffset: -1,
        joints: null,
        jointsPushed: null,
        controlsPushed: null,
        rig: null,
        profile: null,
        jointCache: new Map(),
        aimBones: null,
        boneWriter: null,
        boneWanted: null,
        fight: null,
        fightSkeleton: null,
        clips: [],
        ownMaterials: null,
        arkit: new Float32Array(ARKIT_COUNT),
        native: null,
        ready: false,
        ragdoll: null,
        dead: false,
        onAttached: request.onAttached,
      };
      live.set(request.entity, character);
      order.push(character);

      if (character.bundleId === '') {
        warn(`gameable: character bundle handle ${String(request.bundle)} is not in the manifest`);
        return;
      }
      // The proxy view (a page with no GPU) draws stand-ins only: the placeholder stays and nothing is downloaded.
      if (pageView() === 'proxy') {
        warn(
          'gameable: the page asked for the proxy view (globalThis.__gameableView), so characters keep ' +
            'their placeholders and their packages are not loaded.',
        );
        return;
      }

      void boot(character).catch((cause: unknown) => {
        warn(`gameable: character "${character.bundleId}" failed to spawn: ${String(cause)}`);
      });
    },

    setState(entity, state, velocity, grounded, facing) {
      const character = find(entity);
      if (character === null) return;
      character.stateName = state;
      character.state.velocity[0] = velocity.x;
      character.state.velocity[1] = velocity.y;
      character.state.velocity[2] = velocity.z;
      character.state.grounded = grounded;
      character.state.facing = facing;
      // Up and running: a speed asked of a body that is getting up waits for it (the part
      // on the ground is kept short), and takes it out of the rise once it is up.
      const getUp = character.getUp;
      if (getUpsPace.upAndRunning && getUp?.active) {
        const asked = velocity.x * velocity.x + velocity.z * velocity.z > 1e-6;
        character.getUpStick = asked;
        if (asked) {
          if (getUp.movable) getUp.release();
          else {
            // (a run asked of a body still on the ground: the take that ends in a run; where
            // none is chosen, and at any pace: the quick stand-up, when it is the sooner up)
            runOutOf(
              character,
              Math.atan2(velocity.x, velocity.z),
              Infinity,
              Math.hypot(velocity.x, velocity.z),
            );
            quickOutOf(character, Math.atan2(velocity.x, velocity.z));
            getUp.hurry();
          }
        }
      }
      // The animator blends locomotion from the velocity, not from the name:
      // the name is the guest's own vocabulary and only a clip library could
      // give it meaning. `planarSpeed` is what picks walk over run.
      character.animator?.setState(character.state);
    },

    setFight(entity, request) {
      const character = live.get(entity);
      if (character === undefined) return false;
      if (request === null) {
        // the fight is over for this body: the clips have it again; the next request starts afresh
        if (character.fight !== null) {
          character.fight = null;
          character.boneWanted = null;
        }
        return true;
      }
      if (fightOptions === null) {
        if (!fightSaid) {
          fightSaid = true;
          warnSink(
            'gameable: setFight: this bridge has no fight set (createCharacterBridge({ fight: { set } }))',
          );
        }
        return false;
      }
      loadFightSet();
      let fight = character.fight;
      if (fight === null) {
        const skeleton = character.fightSkeleton;
        const measures = character.measures ?? null;
        if (
          fightSet === null ||
          skeleton === null ||
          measures === null ||
          !(measures.stature > 0) ||
          !character.ready
        )
          return false;
        fight = new FightLayer(
          skeleton,
          fightSet,
          measures.stature / character.scale,
          measures.stature,
          {
            ...(fightOptions.random ? { random: fightOptions.random } : {}),
            ...(fightOptions.bounds ? { bounds: fightOptions.bounds } : {}),
          },
          character.bundleId,
        );
        character.fight = fight;
        queueFightSaid(character, 'fight');
      }
      fight.request = request;
      // the other fighter, once it has its own layer: the strike is aimed at its body and met against it
      fight.target = request.target !== 0 ? (live.get(request.target)?.fight ?? null) : null;
      // one fixed step of the pose maths (the game asks once a step; the drawing reads the pose at its own rate)
      fight.step();
      if (fight.driver.fell) queueFightSaid(character, 'down');
      if (fight.driver.risen) queueFightSaid(character, 'risen');
      return true;
    },

    fightContact(attacker, target, out) {
      const a = live.get(attacker)?.fight ?? null;
      const d = live.get(target)?.fight ?? null;
      if (a === null || d === null) return false;
      return a.contact(d, out);
    },

    fightSet() {
      if (fightOptions === null) return null;
      // A page that names its own pack reads it at once, as it always has; the engine's
      // default pack waits for a fighter, so a game that never fights never fetches it.
      if (options.fight !== undefined) loadFightSet();
      return fightSet === null ? null : { name: fightSet.name, json: fightSet.json };
    },

    fightHit(entity, hit) {
      const fight = live.get(entity)?.fight ?? null;
      if (fight === null) return false;
      fight.hit(hit);
      return true;
    },

    fightFall(entity, v, spin, turn, kick) {
      const fight = live.get(entity)?.fight ?? null;
      if (fight === null) return false;
      fight.fall(v, spin, turn, kick);
      return true;
    },

    fightGetUp(entity, quick) {
      const character = live.get(entity);
      const fight = character?.fight ?? null;
      if (character === undefined || fight === null) return null;
      const rise = fight.getUp(quick);
      // the way it rises, said at once (the game's rules face it so while it gets up)
      if (rise !== null) queueFightSaid(character, 'rise');
      return rise;
    },

    fightOf(entity) {
      const character = live.get(entity);
      if (character === undefined || character.fight === null) return null;
      const fight = character.fight;
      return fight.state(
        fight.leads ? fight.driver.facing : (fight.request?.facing ?? fight.driver.facing),
      );
    },

    fightCamera(shot, dt, aspect, out) {
      if (!fightSubject(shot.a, fightSubjects[0]) || !fightSubject(shot.b, fightSubjects[1]))
        return false;
      fightRing.space = shot.openFloor ? '3d' : '2d';
      fightRing.half = shot.half;
      fightRing.ropeLine = shot.ropeLine;
      fightRing.sides = Math.max(3, Math.round(shot.sides));
      if (fightCam === null) {
        // (the camera's own random: drawing from the fight's would move its physics with the drawing rate)
        fightCam = new FightCamera(fightRing, fightOptions?.cameraRandom);
        fightCamFresh = true;
      }
      fightEye.aspect = aspect > 0 ? aspect : 16 / 9;
      fightCam.closeUp = shot.closeUp;
      fightCam.hero =
        shot.hero !== 0 && fightSubject(shot.hero, fightSubjects[2]) ? fightSubjects[2] : null;
      if (shot.wideFor > 0) fightCam.wideFor(shot.wideFor);
      if (shot.shake > 0) fightCam.shake(shot.shake);
      fightCam.update(fightEye, fightSubjects[0], fightSubjects[1], dt, fightCamFresh);
      fightCamFresh = false;
      out.position[0] = fightEye.position.x;
      out.position[1] = fightEye.position.y;
      out.position[2] = fightEye.position.z;
      out.rotation[0] = fightEye.quaternion.x;
      out.rotation[1] = fightEye.quaternion.y;
      out.rotation[2] = fightEye.quaternion.z;
      out.rotation[3] = fightEye.quaternion.w;
      out.fov = fightEye.fov;
      return true;
    },

    setBonePose(entity, pose) {
      const character = live.get(entity);
      if (character === undefined) return false;
      character.boneWanted = pose;
      return character.boneWriter !== null;
    },

    setClipWeights(entity, clips, weights, timeScale) {
      const character = find(entity);
      if (character === null) return;
      const requests = character.state.clips;
      const pool = character.clipPool;
      requests.length = 0;
      // The rate is the set's: every clip named plays at it (1 is the clip's own).
      const speed = Number.isFinite(timeScale) && timeScale > 0 ? timeScale : 1;
      for (let i = 0; i < clips.length; i += 1) {
        let slot = pool[i] as { name: string; weight: number; speed: number } | undefined;
        if (slot === undefined) {
          slot = { name: '', weight: 0, speed: 1 };
          pool[i] = slot;
        }
        slot.name = clips[i];
        slot.weight = weights[i];
        slot.speed = speed;
        requests.push(slot);
      }
      character.animator?.setState(character.state);
    },

    setExpression(entity, space, weights) {
      const character = find(entity);
      if (character === null) return;
      if (character.kind === 'skinned') {
        warn(
          'gameable: set-expression needs a face, and a skinned glTF body has none — its head ' +
            'is geometry, not blendshapes. The weights are recorded and nothing moves.',
        );
      }
      let target: Float32Array;
      if (space === 'arkit52') {
        target = character.arkit;
      } else {
        const native = character.native;
        if (native === null || native.length !== weights.length) {
          warn(
            `gameable: set-expression space "${space}" does not match the expression space of ` +
              `character "${character.bundleId}"; send ARKit-52 instead.`,
          );
          return;
        }
        target = native;
      }
      for (let i = 0; i < target.length; i += 1) target[i] = weights[i];
      character.state.expression = target;
      character.animator?.setState(character.state);
    },

    lookAt(entity, target, weight) {
      const character = find(entity);
      if (character === null) return;
      if (target === undefined || weight <= 0) {
        character.state.lookAt = null;
      } else {
        const look = character.lookScratch;
        look[0] = target.x;
        look[1] = target.y;
        look[2] = target.z;
        character.state.lookAt = look;
      }
      character.animator?.setState(character.state);
    },

    attachFace(bodyEntity, faceEntity, boneName, hiddenMaterial, offset) {
      const body = find(bodyEntity);
      const face = find(faceEntity);
      if (
        body === null ||
        face === null ||
        !body.ready ||
        !face.ready ||
        body.rig === null ||
        face.kind !== 'gnm-rig'
      )
        return false;
      const bone = body.rig.getObjectByName(boneName);
      if (bone === undefined) return false;
      if (face.holder.parent === bone) return true;
      const hidden: Object3D[] = [];
      body.rig.traverse((node) => {
        const mesh = node as Partial<Mesh>;
        const material = mesh.material;
        if (
          material !== undefined &&
          !Array.isArray(material) &&
          material.name === hiddenMaterial &&
          node.visible
        ) {
          hidden.push(node);
          node.visible = false;
        }
      });
      bone.add(face.holder);
      face.holder.position.set(offset[0], offset[1], offset[2]);
      face.holder.quaternion
        .copy(restOrientations.get(bodyEntity)?.get(boneName) ?? new Quaternion())
        .invert();
      attachments.set(faceEntity, { body: bodyEntity, hidden });
      return true;
    },

    say(entity, text, audio, visemes) {
      if (options.speech !== undefined) {
        options.speech.say(entity, text, audio, visemes);
        return;
      }
      if (audio !== undefined || visemes !== undefined)
        warn('gameable: say() audio requires a host speech player');
      const voice = audio === undefined || audio === 0 ? '' : ` (voice ${String(audio)})`;
      logSink(`[character ${String(entity)}] ${text}${voice}`);
    },

    setMaterialParam(entity, name, value) {
      const character = find(entity);
      const rig = character?.rig;
      if (character === null || rig === undefined || rig === null) return false;
      if (name !== 'color' || value.tag !== 'color') {
        warn(
          `gameable: set-material-param("${name}") on a skinned character only understands ` +
            '`color` today; the request is ignored.',
        );
        return false;
      }

      if (character.ownMaterials === null) {
        // `SkeletonUtils.clone` shares materials by reference, which is the
        // point — but it means tinting one enemy red would repaint every other
        // body cloned from the same GLB. One clone per entity, once.
        const owned: Material[] = [];
        rig.traverse((node) => {
          const mesh = node as Partial<Mesh>;
          const material = mesh.material;
          if (material === undefined) return;
          if (Array.isArray(material)) {
            const clones = material.map((m) => m.clone());
            mesh.material = clones;
            owned.push(...clones);
          } else {
            const clone = material.clone();
            mesh.material = clone;
            owned.push(clone);
          }
        });
        character.ownMaterials = owned;
      }

      let painted = false;
      for (const material of character.ownMaterials) {
        const tinted = material as Partial<{
          color: { setRGB(r: number, g: number, b: number): void };
        }>;
        if (tinted.color === undefined) continue;
        tinted.color.setRGB(value.val.r, value.val.g, value.val.b);
        painted = true;
      }
      return painted;
    },

    // The game has taken its first step: a place waiting to hear whether a character is coming may go (loading.ts).
    stepped() {
      loading?.firstStep();
    },

    update(dt, alpha = 1) {
      refreshSources();
      elapsed += dt;
      // This frame's share of searches: one for every six characters the takes move.
      let moved = 0;
      for (let i = 0; i < order.length; i += 1) if (order[i].animator?.motion?.on) moved += 1;
      looksAllowed = Math.max(1, Math.ceil(moved / 6));
      looksThisFrame = 0;
      for (let i = 0; i < order.length; i += 1) {
        const character = order[i];
        const animator = character.animator;
        if (animator === null) continue;

        if (character.kind === 'skinned' || character.kind === 'aosrig-splat') {
          // The rig DRAWS, so it must not be rotated: it already inherits the
          // entity's facing from the holder's parent. Tell the aim what that
          // facing is instead of making it read a rotation off the root.
          character.parent.getWorldQuaternion(scratchQuaternion);
          aimContext.bodyYaw = yawOf(scratchQuaternion);
          // With its life on, a character looks at the person (the camera) as the studio
          // shows it, by its own Life setting, unless `look-at` names something else. Off,
          // no camera on purpose: every idle NPC tracking the player reads as a bug.
          aimContext.camera = animator.life?.on ? engine.camera : null;
          // The physics body's writing from last frame comes off the bones first, so the
          // animator finds its own pose; after the animator, the parts are led by the pose
          // it wrote, or, after a hit, the pose is written from the parts, before the skin
          // reads the bones.
          character.ragdoll?.restore();
          // A character that sits on something (`seat`) is its seat's: the movement system
          // leaves it alone. Its takes write nothing (the layer forgets, and the drawn body
          // goes back to the entity's own place before the seat takes its frame), its feet
          // are not held, nor a limb of an action. When it gets off, the gates open and the
          // takes take the body back as after a hit: by the layer's own inertial blend,
          // from the pose it stands in.
          const sits = character.seat != null;
          // (a performed get-up's writing comes off next: its hold's, then its own)
          const getUp = character.getUp ?? null;
          if (getUp !== null && getUp.state !== 'idle') {
            character.getUpHold?.restore();
            getUp.restore();
          }
          // While a get-up has the whole body, the takes and the feet's hold stay off it.
          const gettingUp = getUp !== null && getUp.active;
          // The feet's hold never fights a body reacting to a hit: shut while it does.
          if (animator.footPlant !== null)
            animator.footPlant.gate =
              !sits &&
              (character.ragdoll === null || character.ragdoll.phase === 'stand') &&
              !gettingUp
                ? 1
                : 0;
          if (animator.motion !== null) {
            character.parent.getWorldPosition(motionPlace);
            aimContext.bodyX = motionPlace.x;
            aimContext.bodyZ = motionPlace.z;
            // (With actions, a body that flinches from a small hit stays in what it was
            // doing: its legs go on following the take; only a fall takes the body away.)
            animator.motion.gate =
              !sits &&
              (character.ragdoll === null ||
                character.ragdoll.phase === 'stand' ||
                (actionsOn && character.ragdoll.phase === 'react')) &&
              !gettingUp
                ? 1
                : 0;
            if (character.limbHold) character.limbHold.gate = animator.motion.gate;
            if (character.upperBody) character.upperBody.gate = animator.motion.gate;
          }
          // The same for a seated character's pose: off the bones before the animator runs,
          // written again over what it posed.
          const seated = character.seatedPose ?? null;
          // (a move played from the seat wrote after the pose: its writing comes off first;
          // off its seat nothing of it stays, nor of a pose it held)
          const seatedMoves = character.seatedMoves ?? null;
          if (seatedMoves !== null) {
            seatedMoves.restore();
            if (
              !sits &&
              (seatedMoves.playing || seatedMoves.acting >= 0 || seatedMoves.held !== '')
            )
              seatedMoves.reset();
          }
          seated?.restore();
          animator.update(dt, aimContext);
          // A speed asked that the set does not cover is said once, when it becomes so.
          const pace = animator.motion?.pace;
          if (pace !== undefined) {
            const limited = pace.limited ? pace.gait + 1 : 0;
            // (a walk to a spot says it of its own plan, once: see `walkTo`)
            if (limited !== 0 && limited !== character.motionLimited && !character.walk?.active)
              queueMotion(
                character,
                'limited',
                MOTION_GAIT_NAMES[pace.gait] ?? 'stand',
                '',
                pace.given,
              );
            character.motionLimited = limited;
          }
          applyAim(character, animator);
          // A performed get-up poses the whole body last, its hands and feet held after it;
          // floored again while it rises, it lets go at once.
          if (getUp !== null && getUp.state !== 'idle') {
            if (character.ragdoll !== null && character.ragdoll.phase === 'down') getUp.cancel();
            else {
              getUp.update(dt);
              character.getUpHold?.update(dt);
              getUp.measure();
            }
            if ((getUp.state as string) === 'idle') character.getUpHold?.reset();
          }
          if (character.seat && seated !== null) sit(character, seated, dt, alpha);
          else character.ragdoll?.update(dt);
          // The fight layer: the engine's fight driver on this body, where its entity stands, its pose the
          // game's own pose below.
          const fight = character.fight;
          if (fight !== null && fight.request !== null) character.boneWanted = fight.handed;
          // The game's own body pose, the last word on the bones before the points are posed.
          const boneWriter = character.boneWriter;
          if (boneWriter !== null) {
            if (character.boneWanted !== null)
              boneWriter.write(character.boneWanted, character.scale);
            else if (boneWriter.driven) boneWriter.release();
          }
          character.boundSplats?.render(animator.expression, animator.gaze, engine.camera, dt);
          if (character.boundSplats && character.sink) {
            character.sink.object3D.visible = true;
            dropStill(character);
          }
          if (character.fading) stepFade(character, animator, engine.camera);
          continue;
        }

        // Head aim clamps the turn against the character's facing, which it
        // reads as `root.rotation.y`. The facing lives on the entity's object,
        // so copy it across; the root draws nothing, so the double rotation it
        // ends up with in world space is invisible and cancels in the transport.
        character.parent.getWorldQuaternion(scratchQuaternion);
        character.root.rotation.y = yawOf(scratchQuaternion);
        // No `camera` in the update context on purpose: falling back to "stare
        // at the player" would make every idle NPC track the camera, which
        // reads as a bug. A character looks where `look-at` said, or ahead.
        animator.update(dt);

        const built = character.character;
        if (built !== null) {
          built.setExpression(animator.expression);
          built.setLookAt(character.state.lookAt);
          // The decoder path gets the head aim too. It used to be dropped on the
          // floor here, so a bundle character's neck never turned — the GNM backend
          // behind it takes exactly the same overrides the preview path sends. Only
          // pushed when it moved: `setBodyPose` raises the character's rig dirty
          // flag, and a full pass is a trunk, a geom, an appr and a lift.
          const joints = character.joints;
          if (joints !== null && syncJointOverrides(character, animator)) {
            built.setBodyPose(bodyPoseScratch(joints));
          }
          built.update(dt, engine.camera);
          continue;
        }

        const preview = character.preview;
        const controls = character.controls;
        if (preview === null || controls === null) continue;
        const expression = animator.expression;
        const shared = Math.min(controls.length, expression.length);
        for (let c = 0; c < shared; c += 1) controls[c] = expression[c];
        // Head aim turns the neck as far as it will go and leaves the rest to
        // the eyes. GNM spells gaze pitch positive-down and the animator spells
        // it positive-up, hence the sign; yaw agrees on character-left.
        const gaze = character.gazeOffset;
        if (gaze >= 0 && gaze + 4 <= controls.length) {
          controls[gaze] += -animator.gaze[0];
          controls[gaze + 1] += animator.gaze[1];
          controls[gaze + 2] += -animator.gaze[2];
          controls[gaze + 3] += animator.gaze[3];
        }
        // The FIRST push always lands, even at an all-zero neutral — "never pushed"
        // and "pushed zeros" are different states, and a rig that has never been
        // told anything renders its bind pose. Every push after that is compared,
        // because an idle face resends one vector sixty times a second.
        let pushed = character.controlsPushed;
        let moved = pushed === null;
        if (pushed === null || pushed.length !== controls.length) {
          pushed = new Float32Array(controls.length);
          character.controlsPushed = pushed;
          moved = true;
        }
        for (let c = 0; c < controls.length; c += 1) {
          if (pushed[c] !== controls[c]) moved = true;
          pushed[c] = controls[c];
        }
        if (moved) preview.setControls(controls);
        // Where the neck actually went.
        const joints = character.joints;
        if (
          joints !== null &&
          preview.backend.setJointOverrides !== undefined &&
          syncJointOverrides(character, animator)
        ) {
          preview.backend.setJointOverrides(joints);
        }
        preview.render();
      }
      lightFromProbes(dt);
      if (shadowSystem) {
        followSun();
        findServicePlaces();
        shadowSystem.update(dt);
      }
    },

    despawn(entity) {
      const character = live.get(entity);
      if (character === undefined) return;
      character.dead = true;
      options.speech?.stop(entity);
      for (const [face, attachment] of attachments) {
        if (attachment.body === entity) bridge.despawn(face);
      }
      const attachment = attachments.get(entity);
      if (attachment !== undefined) {
        for (const node of attachment.hidden) node.visible = true;
        attachments.delete(entity);
      }
      restOrientations.delete(entity);
      live.delete(entity);
      const index = order.indexOf(character);
      if (index >= 0) order.splice(index, 1);
      shadowSystem?.removeCharacter(character);

      character.character?.dispose();
      character.animator?.dispose();
      character.ragdoll?.dispose();
      character.ragdoll = null;
      // The preview owns the backend and disposes it; the sink is ours.
      character.boundSplats?.dispose();
      // An upgrade still dissolving in: its old points go too, and its promise settles.
      const fade = character.fading;
      if (fade) {
        character.fading = undefined;
        fade.runtime.dispose();
        fade.sink.object3D.removeFromParent();
        fade.sink.dispose();
        fade.teethSink?.dispose();
        fade.done();
      }
      character.preview?.dispose();
      dropStill(character);
      character.teethSink?.dispose();
      character.sink?.dispose();
      // The rig's geometry and materials came from the shared parse and other
      // characters are still drawing them, so the clone is unparented and
      // nothing is disposed. The per-entity tint clones ARE this entity's.
      disposeOwnedRig(character);
      character.rig?.removeFromParent();
      for (const material of character.ownMaterials ?? []) material.dispose();
      character.rig = null;
      character.aimBones = null;
      character.boneWriter = null;
      character.fight = null;
      character.fightSkeleton = null;
      character.ownMaterials = null;
      character.clips.length = 0;
      character.root.removeFromParent();
      character.holder.removeFromParent();
    },

    upgrade(entity, src, upgradeOptions = {}) {
      return upgradeCharacter(exportedContext, live.get(entity), src, upgradeOptions);
    },

    addClip(entity, name, clip) {
      const character = live.get(entity);
      const animator = character?.animator;
      const make = character?.somaClip;
      if (character === undefined || !character.ready || !animator || make === undefined)
        return false;
      const frames = Math.floor(clip.frames);
      const fps = clip.fps;
      if (!(frames >= 2) || !(fps > 0)) return false;
      const bones = new Map<string, Float32Array>();
      for (const [joint, values] of Object.entries(clip.bones)) {
        if (values.length < frames * 4) continue;
        const track = new Float32Array(frames * 4);
        for (let i = 0; i < track.length; i++) track[i] = values[i];
        bones.set(joint, track);
      }
      if (bones.size === 0) return false;
      const root = new Float32Array(frames * 3);
      if (clip.root && clip.root.length >= frames * 3)
        for (let i = 0; i < root.length; i++) root[i] = clip.root[i];
      let made: AnimationClip;
      try {
        made = make({
          name,
          loop: false,
          fps,
          frames,
          bones,
          root,
          speed: 0,
          locomotion: false,
          gait: null,
          floor: true,
          contacts: null,
        });
      } catch {
        return false;
      }
      if (made.tracks.length === 0) return false;
      animator.addClip(name, made, { loop: false });
      if (!character.clips.includes(name)) character.clips.push(name);
      return true;
    },

    entryOf(entity) {
      const character = live.get(entity);
      if (character === undefined) return null;
      return {
        entity,
        bundleId: character.bundleId,
        kind: character.kind,
        ready: character.ready,
        state: character.stateName,
        animator: character.animator,
        controls: character.controls,
        clips: character.clips,
        joints: character.somaJoints ?? null,
        mouth: character.boundSplats?.mouth ?? null,
        corrective: character.boundSplats?.corrective ?? null,
        hiddenPoints: character.boundSplats?.hiddenPoints ?? null,
        hair: character.boundSplats?.hair ?? null,
        cloth: character.boundSplats?.cloth ?? null,
        runtime: character.boundSplats ?? null,
        splat: character.kind === 'aosrig-splat' ? (character.sink?.splat ?? null) : null,
        level: character.level ?? null,
        measures: character.measures ?? null,
        scale: character.scale,
        life: character.animator?.life ?? null,
        footPlant: character.animator?.footPlant ?? null,
        // (read when asked, not when the entry was made: the takes take the body after the
        // character stands, and a page may hold on to the entry it was first given)
        get motion() {
          return character.animator?.motion ?? null;
        },
        get motionLoad() {
          return character.motionLoad ?? null;
        },
        /** the fight layer (with actions, once the game's first fight request made it), for a lab page's checks */
        get fight() {
          return character.fight;
        },
        get actions() {
          return character.actions ?? null;
        },
        get upperBody() {
          return character.upperBody ?? null;
        },
        get limbHold() {
          return character.limbHold ?? null;
        },
        seated: character.seat ? (character.seatedPose ?? null) : null,
        get seatedMoves() {
          return character.seatedMoves ?? null;
        },
        get getUp() {
          return character.getUp ?? null;
        },
        animation: character.animation ?? null,
        ragdoll: character.ragdoll,
      };
    },

    hit(entity, request) {
      const character = find(entity);
      if (character === null || character.ragdoll === null) return null;
      return character.ragdoll.hit(request);
    },

    fall(entity) {
      find(entity)?.ragdoll?.fall();
    },

    recover(entity) {
      const character = find(entity);
      if (character === null) return;
      // With get-ups: a body that is down gets up as its set's take does, when one fits.
      if (character.ragdoll?.phase === 'down' && beginGetUp(character)) return;
      character.ragdoll?.recover();
    },

    setMotionSet(entity, name) {
      if (motionOptions === null) return false;
      if (name !== 'own' && name !== 'shared' && motionOptions.sets?.[name] === undefined)
        return false;
      const character = find(entity);
      if (character === null) return false;
      character.motionSetWanted = name;
      // A table already read on this rig is moved to at once; else the set is brought (when
      // the character has not loaded yet, it is the set it starts on).
      const table = character.motionTables?.get(name);
      const motion = character.animator?.motion;
      if (table !== undefined && motion) {
        character.motionTurn = (character.motionTurn ?? 0) + 1;
        motion.setTable(table);
        moveActionsTo(character, table);
        if (character.motionLoad) character.motionLoad = { ...character.motionLoad, set: name };
      } else if (character.ready && character.motionRig !== undefined)
        void bringMotion(character, name);
      return true;
    },

    setMotion(entity, how) {
      const character = find(entity);
      if (character === null) return false;
      if (how.carry !== undefined) character.motionCarry = how.carry;
      if (how.responsiveness !== undefined && how.responsiveness >= 0)
        character.motionResponsiveness = Math.min(1, how.responsiveness);
      if (how.naturalness !== undefined && how.naturalness >= 0)
        character.motionNaturalness = Math.min(1, how.naturalness);
      const layer = character.animator?.motion ?? null;
      if (layer !== null) {
        if (character.motionResponsiveness !== undefined)
          layer.responsiveness = character.motionResponsiveness;
        if (character.motionNaturalness !== undefined)
          layer.naturalness = character.motionNaturalness;
      }
      // The kind of stop from a run: only when this request says one (a game's two words;
      // anything else, and nothing, leaves the layer as it is). Kept for a character that
      // has not loaded yet: its layer starts on it.
      if (how.stop === 'gradual' || how.stop === 'hard') {
        character.motionStop = how.stop;
        if (layer !== null) layer.stopStyle = how.stop;
      }
      if (how.on !== undefined && how.on !== (character.motionOn !== false)) {
        character.motionOn = how.on;
        if (layer !== null) {
          layer.on = how.on;
          if (character.motionFeet) character.motionFeet.on = how.on;
        } else if (how.on && character.ready && character.motionRig !== undefined)
          void bringMotion(character);
      }
      if (how.set !== undefined && how.set !== '' && how.set !== character.motionSetWanted)
        bridge.setMotionSet?.(entity, how.set);
      return true;
    },

    carriedVelocity(entity, out) {
      const character = live.get(entity);
      const layer = character?.animator?.motion;
      if (!character || !layer || !layer.on || layer.gate <= 0) return false;
      // (a character that sits is carried by its seat, never by a take: said here too, so it
      // is so from the moment it sits, before the next frame shuts the layer's gate)
      if (character.seat) return false;
      if (!(character.motionCarry ?? motionCarry)) return false;
      // (a walk to a spot moves the entity itself: the game's own request for it waits)
      if (character.walk?.active) return false;
      // The take's OWN travel (`carried`), not the layer's whole `velocity`: that one holds
      // the pull that draws the body back to the game's place as well, and a place moved by
      // it moves away from the body as fast as the body is drawn to it. Whatever distance
      // had come between the two (a capsule on a slope or against a step travels less than
      // it is carried) then never closed, and went on carrying the place: a character
      // standing on its set's own standing was carried back the way it came at 0.2 to
      // 0.3 m/s for as long as it stood, and every carried walker went 1.25 % slower than
      // its take.
      // (a character drawn at a real height travels that much further with each stride of its take)
      out[0] = layer.carried[0] * character.scale;
      out[1] = layer.carried[1] * character.scale;
      return true;
    },

    motionFailed(entity, name, reason) {
      const character = find(entity);
      if (character !== null) queueMotion(character, 'failed', name, reason);
    },

    motionRefusal(entity) {
      const character = find(entity);
      if (character?.seat) return 'seated';
      // (a performed get-up has the body until it stands: `recovered` says when)
      return character?.getUp?.active && !character.getUp.movable ? 'busy' : null;
    },

    walkTo(entity, target, facing, pace, quick, stop, start) {
      const character = find(entity);
      // (a character that sits on something goes where its seat goes: `motionRefusal` says so)
      if (character?.seat) return false;
      // (nor while a performed get-up has the body: its entity is brought where it will
      // stand, and one entity has one master. Asked again after `recovered`, it walks.)
      const getUp = character?.getUp;
      if (character !== null && getUp?.active) {
        if (!getUpsPace.upAndRunning) return false;
        // Up and running: up enough to be moved, the walk takes the body out of the rise;
        // before that it is kept for the moment it is up, and the get-up is told a move
        // waits (a character no takes move has no walk to a spot, as ever).
        if (getUp.movable) getUp.release();
        else {
          const layer = character.animator?.motion;
          if (!layer || !layer.on) return false;
          // (kept with its own kind of stop: it begins with it the frame the body is up)
          character.getUpWalk = {
            x: target.x,
            z: target.z,
            facing,
            pace,
            quick: quick === true,
            stop,
            // (as of a body under way, when the game says so: kept with it)
            ...(start === 'moving' ? { start } : {}),
          };
          // (a run asked of a body still on the ground: the take that ends in a run, when
          // it runs off toward the spot and the spot is far enough. How far, and which way,
          // is reckoned by the get-up from where the body LIES: the spot is handed over, not
          // a way and a room from the character's object, which is not under the body.)
          character.parent.getWorldPosition(motionPlace);
          const toward = Math.atan2(target.x - motionPlace.x, target.z - motionPlace.z);
          const spot = [target.x, target.z] as const;
          runOutOf(
            character,
            toward,
            Math.hypot(target.x - motionPlace.x, target.z - motionPlace.z),
            pace,
            spot,
          );
          // (no such take chosen: the spot is near, to a side or behind, or only a walk is
          // asked: the quick stand-up that ends facing nearest the spot, when it is the
          // sooner up)
          quickOutOf(character, toward, spot);
          getUp.hurry();
          return true;
        }
      }
      if (character === null) return false;
      // (`start` 'moving': the game says the body is under way already; planned so)
      return startWalk(
        character,
        target.x,
        target.z,
        facing,
        pace,
        quick === true,
        stop,
        start === 'moving',
      );
    },

    faceTo(entity, facing) {
      const character = find(entity);
      if (character?.seat) return false;
      // (a body getting up turns on the spot only once it is up enough to be moved)
      if (character?.getUp?.active) {
        if (!character.getUp.movable) return false;
        character.getUp.release();
      }
      const walk = character === null ? null : walkOf(character);
      const walker = character?.walker;
      if (character === null || walk === null || walker === undefined) return false;
      character.walkName = 'face';
      const plan = walk.face(facing, walker);
      if (plan.kind !== 'none' && !walking.includes(character)) walking.push(character);
      return true;
    },

    stopWalk(entity) {
      const character = find(entity);
      const walk = character?.walk;
      // (a walk kept for when its get-up is up is given up: nothing was begun)
      if (character?.getUpWalk !== undefined) {
        delete character.getUpWalk;
        return true;
      }
      if (!walk?.active) return false;
      // (it stops by its takes' own stop; the walk says `arrived` where that leaves it)
      walk.cancel();
      return true;
    },

    stepWalks(dt, moved) {
      // One entity is given ONE point a frame. A character getting up first: its entity is
      // brought, eased, to where it will stand, and is there when it stands.
      brought.length = 0;
      // A fighter thrown, lying or getting up: its entity follows the fight driver's body.
      for (const character of live.values()) {
        const fight = character.fight;
        if (fight === null || character.dead || !fight.leads) continue;
        moved(
          character.entity,
          fight.driver.x,
          fight.driver.depth,
          (fight.driver.facing * Math.PI) / 2 + fight.turn,
        );
      }
      for (let i = rising.length - 1; i >= 0; i -= 1) {
        const character = rising[i];
        const getUp = character.getUp;
        const from = character.getUpFrom;
        if (character.dead || !getUp || from === undefined || getUp.state === 'idle') {
          rising.splice(i, 1);
          continue;
        }
        const u = getUp.progress;
        const s = u * u * (3 - 2 * u);
        let turn = (getUp.place[2] - from[2]) % (2 * Math.PI);
        if (turn > Math.PI) turn -= 2 * Math.PI;
        else if (turn <= -Math.PI) turn += 2 * Math.PI;
        // (to where its OBJECT must stand for the character to stand where the take ends)
        entityFor(character, getUp.place[0], getUp.place[1], getUp.place[2]);
        let x = from[0] + (entityAt[0] - from[0]) * s;
        let z = from[1] + (entityAt[1] - from[1]) * s;
        let yaw = from[2] + turn * s;
        if (getUp.runs) {
          // A take that ends in a run TRAVELS: the entity is carried with the body frame by
          // frame (where the take has the body's own place now), eased onto that path from
          // where it lay while the body is still on the ground.
          const on = getUp.settle;
          const now = getUp.placeNow;
          let round = (now[2] - from[2]) % (2 * Math.PI);
          if (round > Math.PI) round -= 2 * Math.PI;
          else if (round <= -Math.PI) round += 2 * Math.PI;
          entityFor(character, now[0], now[1], now[2]);
          x = from[0] + (entityAt[0] - from[0]) * on;
          z = from[1] + (entityAt[1] - from[1]) * on;
          yaw = from[2] + round * on;
        }
        // (a walk of its own, given up when it fell or asked the moment it stood, goes on
        // from where the get-up has the entity: never back to where the walk last had it)
        const walker = character.walker;
        if (walker !== undefined && character.walk?.active) {
          walker.x = x;
          walker.z = z;
          walker.yaw = yaw;
        }
        brought.push(character);
        moved(character.entity, x, z, yaw);
        if (getUp.state === 'handing') rising.splice(i, 1);
      }
      for (let i = walking.length - 1; i >= 0; i -= 1) {
        const character = walking[i];
        const walk = character.walk;
        const walker = character.walker;
        if (character.dead || walk === undefined || walker === undefined) {
          walking.splice(i, 1);
          continue;
        }
        // (an arrival takes the character off the list from inside this call)
        walk.update(dt, walker);
        // (no stop of its set ended on the spot from where it was: the one that passes it
        // least was taken, and the game is told, once)
        if (walk.plan.limited && character.walkLimited !== true && character.walkName !== 'face') {
          character.walkLimited = true;
          queueMotion(character, 'limited', walk.plan.gait, '', walk.plan.speed);
        }
        character.state.velocity[0] = walk.ask[0];
        character.state.velocity[2] = walk.ask[1];
        character.animator?.setState(character.state);
        // (its get-up has said where its entity is this frame)
        if (!brought.includes(character)) moved(character.entity, walker.x, walker.z, walker.yaw);
      }
    },

    seat(entity, seat, options) {
      const character = find(entity);
      if (character === null) return false;
      // A rider's seat of the thing's spots, when the game adds to them.
      if (
        seat !== null &&
        options !== undefined &&
        seat.hands !== undefined &&
        seat.feet !== undefined
      ) {
        seat = createRiderSeat(
          {
            seat: seat.seat,
            hands: seat.hands,
            feet: seat.feet,
            floor: seat.floor ?? null,
            refresh: seat.refresh?.bind(seat),
          },
          options,
        );
      }
      if (seat === null) {
        const state = character.seat;
        if (!state) return true;
        character.seat = null;
        // (a move it was playing from the seat is over: said, its writing off before the pose's)
        unseatMove(character);
        character.seatedMoves?.restore();
        character.seatedMoves?.reset();
        character.seatedPose?.restore();
        if (state.saved) {
          character.holder.position.copy(state.position);
          character.holder.quaternion.copy(state.quaternion);
        }
        // Back on its feet where its entity stands: its physics body with it.
        if (character.ready) standRagdoll(character);
        return true;
      }
      // A body that draws and cannot be seated (a head by itself, a rig with other names).
      if (character.ready && !character.seatedPose) return false;
      if (character.seat) {
        if (character.seat.on !== seat) character.seat.seconds = 0;
        character.seat.on = seat;
      } else {
        character.seat = {
          on: seat,
          saved: false,
          seconds: 0,
          position: new Vector3(),
          quaternion: new Quaternion(),
        };
        // The movement system lets go of it: a walk to a spot under way is given up as
        // `stopWalk` gives one up (it says `arrived` where that leaves it), and an action
        // asked or playing is taken back (`failed`: `cancelled`, or `hit` for one already
        // past its gathering, when the takes' gate shuts on the next frame).
        if (character.walk?.active) character.walk.cancel();
        character.actions?.cancel();
        // A performed get-up under way lets go at once, its hold's writing off the bones
        // first: the seat has the body, and its entity is no longer brought anywhere.
        const getUp = character.getUp;
        if (getUp && getUp.state !== 'idle') {
          character.getUpHold?.restore();
          getUp.cancel();
          character.getUpHold?.reset();
        }
      }
      return true;
    },

    eject(entity, motion) {
      const character = find(entity);
      if (character === null || !character.ready) return false;
      const state = character.seat;
      if (state) {
        // The pose the seat put on the bones stays for the body to start from; the seat goes.
        // (a move it was playing from the seat is over: said now; its writing comes off with
        // the pose's at the next update)
        unseatMove(character);
        character.seat = null;
        if (character.ragdoll === null) standRagdoll(character);
        const body = character.ragdoll;
        if (body !== null) body.launch(motion);
        // The character's own frame goes back to its entity: the parts are in the world now,
        // and the bones follow them wherever the frame is.
        if (state.saved) {
          character.holder.position.copy(state.position);
          character.holder.quaternion.copy(state.quaternion);
        }
        if (body === null) character.seatedPose?.restore();
        return body !== null;
      }
      if (character.ragdoll === null) return false;
      character.ragdoll.launch(motion);
      return true;
    },

    jointOf(entity, joint, out) {
      const bone = jointNamed(entity, joint);
      if (bone === null) return null;
      const sample = out ?? { position: new Vector3(), quaternion: new Quaternion(), name: '' };
      bone.getWorldPosition(sample.position);
      bone.getWorldQuaternion(sample.quaternion);
      sample.name = bone.name;
      return sample;
    },

    attach(entity, joint, object, offset) {
      const bone = jointNamed(entity, joint);
      if (bone === null) return null;
      const position = offset?.position;
      const rotation = offset?.rotation;
      if (position) object.position.set(position[0], position[1], position[2]);
      else object.position.set(0, 0, 0);
      if (rotation) object.quaternion.set(rotation[0], rotation[1], rotation[2], rotation[3]);
      else object.quaternion.identity();
      if (offset?.scale !== undefined) object.scale.setScalar(offset.scale);
      bone.add(object);
      return () => {
        if (object.parent === bone) bone.remove(object);
      };
    },

    dispose() {
      for (const character of [...order]) bridge.despawn(character.entity);
      order.length = 0;
      live.clear();
      shadowSystem?.dispose();
      shadowSystem = null;
      motionSets?.dispose();
      motionSets = null;
      loading?.dispose();
      // Last owner out drops the parses. A `despawn` must NOT: the whole point
      // of the cache is that a level can respawn a character without refetching
      // three megabytes.
      parsed.clear();
      // And the page's shared clip pack, which every exported character read once.
      if (exportedLoaded)
        void import('@gameable/character').then((m) => {
          if (typeof m.releaseSharedClips === 'function') m.releaseSharedClips();
        });
    },
  };

  // Moves from the seat, when the host named their set: without, the bridge has neither call.
  if (ridingUrl !== null) {
    /** The answer, reused. */
    const answer: SeatedMoveAnswer = { ok: true, reason: '', words: '' };
    const answered = (reason: SeatedMoveAnswer['reason'], words: string): SeatedMoveAnswer => {
      answer.ok = reason === '';
      answer.reason = reason;
      answer.words = words;
      return answer;
    };
    bridge.seatedMove = (entity, name, how) => {
      const character = find(entity);
      if (character === null) return answered('not-available', 'there is no such character');
      if (!character.seat || !character.seatedPose)
        return answered(
          'not-seated',
          'the character does not sit on anything: a move from the seat is played on a seat',
        );
      const moves = character.seatedMoves;
      if (!moves)
        return answered(
          'not-available',
          `the character's seated takes (${ridingUrl}) have not been read (yet)`,
        );
      const taken = moves.play({
        move: name,
        ...(how?.side !== undefined ? { side: how.side } : {}),
        ...(how?.rate !== undefined ? { rate: how.rate } : {}),
        ...(how?.hands !== undefined ? { hands: how.hands } : {}),
        ...(how?.hold !== undefined ? { hold: how.hold } : {}),
        ...(how?.skipLead !== undefined ? { skipLead: how.skipLead } : {}),
        target: how?.target ?? null,
      });
      if (taken === null && moves.refusal === 'not-in-pose') {
        // (the take exists: it starts from a pose the rider does not hold)
        const held = moves.held;
        return answered(
          'not-in-pose',
          `the move "${name}" starts from a held pose the rider is not in ` +
            `(${held !== '' ? `the pose held is "${held}"` : 'no pose is held'}): ` +
            'play the move that ends in that pose first, and ask this one after its `done`',
        );
      }
      if (taken === null) {
        const have = [
          ...new Set(
            moves.moves.map(
              (each) =>
                `${each.move} (${each.limb}${each.toward ? `, to the ${each.toward === 'ahead' ? 'front' : each.toward}` : ''})`,
            ),
          ),
        ];
        return answered(
          'unknown-move',
          `the set has no move "${name}"${how?.side !== undefined ? ` on the ${how.side}` : ''} ` +
            `for this body; it has: ${have.join(', ')}`,
        );
      }
      return answered('', '');
    };
    bridge.seatedTarget = (entity, target) => {
      find(entity)?.seatedMoves?.setTarget(target);
    };
    bridge.stopSeatedMove = (entity) => find(entity)?.seatedMoves?.stop() ?? false;
  }

  // Actions, when the host asked for them: without, the bridge has neither call (a game's
  // request is then answered `not-available` by the host loop).
  if (actionsOn) {
    /** The answer to a request made while a walk to a spot is under way. */
    const onTheWay: ActionAnswer = {
      ok: false,
      reason: 'busy',
      words: 'a walk to a spot is under way: stop it before asking for an action',
    };
    /** The answer to a request made of a character that sits on something. */
    const sitting: ActionAnswer = {
      ok: false,
      reason: 'seated',
      words: 'the character sits on something: take it off its seat before asking for an action',
    };
    bridge.doAction = (entity, name, target, how) => {
      const character = find(entity);
      const actions = character?.actions;
      if (!character || !actions) return null;
      // (a seated character is its seat's)
      if (character.seat) return sitting;
      // (a walk to a spot plays its takes through, whatever is asked meanwhile)
      if (character.walk?.active) return onTheWay;
      return actions.request(name, target ?? null, how);
    };
    bridge.cancelAction = (entity) => find(entity)?.actions?.cancel() ?? false;
  }
  return bridge;
}
