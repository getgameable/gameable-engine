/**
 * Plain-JavaScript mirrors of the `gameable:engine@0.2.0` WIT vocabulary, in the
 * exact shapes jco lifts and lowers.
 *
 * Two rules drive every declaration here:
 *
 * 1. Lists the guest *receives* are typed `ArrayLike<number>`, never
 *    `Float32Array`. In wasm mode jco hands the guest a plain `Array`; in
 *    direct mode the host hands it a `Float32Array`. `ArrayLike` is the only
 *    type both satisfy, and it makes `.subarray()` a compile error.
 * 2. Flags the guest *receives* have every key present; flags the guest
 *    emits* may omit keys, which lower as `false`.
 *
 * The net and data records (0.2.0) live in `netTypes.ts` and are re-exported here.
 */
import type { SpotLightCmd } from './lightTypes';
import type { AddVehicleCmd, SetVehicleInputCmd, ResetVehicleCmd } from './vehicleTypes';
export type * from './vehicleTypes';
import type { UiEvent } from './ui/model';
import type { NetCommand, NetEvent, PlayerInput } from './netTypes';

export type * from './netTypes';
// The `lighting` block of settings.json: read by the page, typed here for game code.
export type * from './lightingSettings';

/** ECS entity handle. `0` is reserved and means "none". */
export type Entity = number;
/** Rigid body / character controller handle. */
export type BodyId = number;
/**
 * JointId in the physics boundary.
 *
 * @example
 * ```ts
 * import type { JointId } from 'gameable';
 * const value: JointId = 1;
 * ```
 */
export type JointId = number;
/**
 * JointKind in the physics boundary.
 *
 * @example
 * ```ts
 * import type { JointKind } from 'gameable';
 * const value: JointKind = 'hinge';
 * ```
 */
export type JointKind = 'fixed' | 'point' | 'hinge' | 'slider' | 'distance' | 'six-dof';
/**
 * JointAxisMode in the physics boundary.
 *
 * @example
 * ```ts
 * import type { JointAxisMode } from 'gameable';
 * const value: JointAxisMode = 'limited';
 * ```
 */
export type JointAxisMode = 'free' | 'locked' | 'limited';
/**
 * MotorMode in the physics boundary.
 *
 * @example
 * ```ts
 * import type { MotorMode } from 'gameable';
 * const value: MotorMode = 'position';
 * ```
 */
export type MotorMode = 'off' | 'velocity' | 'position';
/**
 * JointSpring: radians and metres at the host boundary.
 *
 * @example
 * ```ts
 * import type { JointSpring } from 'gameable';
 * const value: JointSpring = { frequency: 2, damping: 1 };
 * ```
 */
export interface JointSpring {
  frequency: number;
  damping: number;
}
/**
 * JointAxis: radians and metres at the host boundary.
 *
 * @example
 * ```ts
 * import type { JointAxis } from 'gameable';
 * const value: JointAxis = { mode: 'locked', min: 0, max: 0 };
 * ```
 */
export interface JointAxis {
  mode: JointAxisMode;
  min: number;
  max: number;
}
/**
 * QueryShape: radians and metres at the host boundary.
 *
 * @example
 * ```ts
 * import type { QueryShape } from 'gameable';
 * const value: QueryShape = { kind: 'sphere', halfExtents: { x: 1, y: 1, z: 1 } };
 * ```
 */
export interface QueryShape {
  kind: 'box' | 'sphere' | 'capsule' | 'cylinder';
  /** Box uses xyz; sphere radius is x; capsule/cylinder radius is x and half-height is y. */
  halfExtents: Vec3;
}
/**
 * AddJointCmd: radians and metres at the host boundary.
 *
 * @example
 * ```ts
 * import type { AddJointCmd } from 'gameable';
 * const value: AddJointCmd = { joint: 1, kind: 'fixed', bodyA: 1, anchor: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 1, z: 0 }, limitMin: 1, limitMax: 0, maxFriction: 0, axes: [] };
 * ```
 */
export interface AddJointCmd {
  joint: JointId;
  kind: JointKind;
  bodyA: BodyId;
  bodyB?: BodyId;
  anchor: Vec3;
  anchorB?: Vec3;
  axis: Vec3;
  limitMin: number;
  limitMax: number;
  spring?: JointSpring;
  maxFriction: number;
  axes: readonly JointAxis[];
}
/**
 * SetJointMotorCmd: radians and metres at the host boundary.
 *
 * @example
 * ```ts
 * import type { SetJointMotorCmd } from 'gameable';
 * const value: SetJointMotorCmd = { joint: 1, axis: 0, mode: 'position', target: 1, maxForce: 10 };
 * ```
 */
export interface SetJointMotorCmd {
  joint: JointId;
  axis: number;
  mode: MotorMode;
  target: number;
  maxForce: number;
}

/** Manifest asset handle, resolved from a string id. */
export type AssetId = number;
/** Playing-sound handle. */
export type SoundId = number;

/** A 3-component vector. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A unit quaternion in xyzw order (three.js / Jolt order). */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Linear RGBA, components in 0..1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Log severity accepted by `env.log`. */
export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error';

/** Physics body class. `fixed` is what other engines call `static`. */
export type BodyKind = 'fixed' | 'kinematic' | 'dynamic' | 'character';

/** Collision shape family. */
export type ShapeKind =
  'box' | 'sphere' | 'capsule' | 'cylinder' | 'plane' | 'convex-hull' | 'mesh' | 'height-field';

/** Manifest asset family. */
export type AssetKind = 'splat' | 'gltf' | 'character' | 'audio' | 'collider' | 'data' | 'video';

/** Camera rig family. */
export type CameraMode = 'first-person' | 'third-person' | 'free' | 'fixed';

/** Camera projection family. */
export type ProjectionKind = 'perspective' | 'orthographic';

/** Audio mixer bus. */
export type AudioBus = 'master' | 'music' | 'sfx' | 'voice' | 'ui';

/** Coordinate space for `setExpression` weights. */
export type ExpressionSpace = 'arkit52' | 'gnm' | 'gnm68';

/** Lifecycle phase of a contact. */
export type ContactPhase = 'begin' | 'stay' | 'end';

/** Machine-readable half of a `GameError`. */
export type ErrorCode =
  | 'init-failed'
  | 'tick-failed'
  | 'invalid-state'
  | 'unsupported'
  | 'asset-missing'
  | 'snapshot-version-mismatch'
  | 'internal';

/** Keyboard modifier state. Every key is present on input. */
export interface InputMods {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  capsLock: boolean;
  numLock: boolean;
}

/** Broad-phase layer set. Omitted keys lower as `false`. */
export interface CollisionLayers {
  defaultLayer?: boolean;
  staticGeometry?: boolean;
  player?: boolean;
  enemy?: boolean;
  projectile?: boolean;
  pickup?: boolean;
  trigger?: boolean;
  character?: boolean;
  debris?: boolean;
  water?: boolean;
  user0?: boolean;
  user1?: boolean;
  user2?: boolean;
  user3?: boolean;
  user4?: boolean;
  user5?: boolean;
}

/** Per-body behaviour switches. Omitted keys lower as `false`. */
export interface BodyFlags {
  /** Found by queries without simulation response. */
  queryOnly?: boolean;
  /** Simulates but is excluded from queries. */
  physicsOnly?: boolean;
  reportContacts?: boolean;
  sensor?: boolean;
  noSleep?: boolean;
  lockRotation?: boolean;
  ccd?: boolean;
  debugDraw?: boolean;
}

/** 256 key codes packed into 8 `u32` words, one list per edge. */
export interface KeyState {
  down: ArrayLike<number>;
  pressed: ArrayLike<number>;
  released: ArrayLike<number>;
}

/** Pointer position, deltas, wheel and button edges for one frame. */
export interface MouseState {
  x: number;
  y: number;
  dx: number;
  dy: number;
  wheel: number;
  buttons: number;
  pressed: number;
  released: number;
  locked: boolean;
}

/** One gamepad in the standard mapping. */
export interface GamepadState {
  index: number;
  connected: boolean;
  buttons: number;
  pressed: number;
  released: number;
  axes: ArrayLike<number>;
}

/** Everything the host knows about input for one fixed step. */
export interface InputState {
  /** Page-decided absolute direction, final movement axes and last observed spawn. Missing keeps local key/stick and pointer integration. */
  control?: { yaw: number; pitch: number; moveX: number; moveY: number; spawn: number };
  keys: KeyState;
  mods: InputMods;
  mouse: MouseState;
  gamepads: readonly GamepadState[];
  focused: boolean;
}

/** Which bodies a physics query considers. */
export interface QueryFilter {
  layers: CollisionLayers;
  excludeBody?: BodyId;
  excludeEntity?: Entity;
  solidOnly: boolean;
}

/** One ray in a `raycastBatch` call. */
export interface RayQuery {
  origin: Vec3;
  direction: Vec3;
  maxDistance: number;
  filter: QueryFilter;
}

/** Closest hit along a ray. */
export interface RayHit {
  body: BodyId;
  entity: Entity;
  point: Vec3;
  normal: Vec3;
  distance: number;
}

/** One body overlapping a query volume. */
export interface OverlapHit {
  body: BodyId;
  entity: Entity;
  /** Deepest contact point on the other body for shape overlaps; bounds centre if unavailable. */
  point: Vec3;
  depth: number;
}

/** Manifest metadata for one asset handle. */
export interface AssetDesc {
  id: AssetId;
  name: string;
  kind: AssetKind;
  tags: readonly string[];
  ready: boolean;
  hasCollider: boolean;
  rig?: string;
}

/** One reported contact between two bodies. */
export interface Contact {
  /** True for a mixed-profile companion overlap. */
  overlap?: boolean;
  a: BodyId;
  b: BodyId;
  entityA: Entity;
  entityB: Entity;
  phase: ContactPhase;
  point: Vec3;
  normal: Vec3;
  impulse: number;
}

/** An asset finished loading. */
export interface AssetLoadedEvent {
  asset: AssetId;
  name: string;
}

/** A character bundle finished loading and reported its expression space. */
export interface CharacterReadyEvent {
  entity: Entity;
  bundle: AssetId;
  space: ExpressionSpace;
  expressionDim: number;
}

/** A playing sound stopped. */
export interface SoundEndedEvent {
  sound: SoundId;
  completed: boolean;
}

/**
 * An animation clip passed a named marker: `'ended'` when a once-only clip
 * finished, `'loop'` when a looping clip came round (both from the host's
 * mixer), or a marker embedded in the clip.
 */
export interface AnimEventData {
  entity: Entity;
  clip: string;
  name: string;
  /** Clip-local time of the marker, seconds. */
  time: number;
}

/** The viewport changed size. */
export interface ResizedEvent {
  width: number;
  height: number;
  devicePixelRatio: number;
}

/** A host-side occurrence since the previous tick. */
export type GameEvent =
  | { tag: 'pause-reasons'; val: string[] }
  | { tag: 'start'; val: { reason: 'player' | 'capture' | 'playtest' } }
  | { tag: 'conversation-event'; val: ConversationEvent }
  | { tag: 'asset-loaded'; val: AssetLoadedEvent }
  | { tag: 'character-ready'; val: CharacterReadyEvent }
  | { tag: 'sound-ended'; val: SoundEndedEvent }
  | { tag: 'beat'; val: BeatEvent }
  | { tag: 'music-track'; val: MusicTrackEvent }
  | { tag: 'anim-event'; val: AnimEventData }
  | { tag: 'resized'; val: ResizedEvent }
  | { tag: 'cutscene-event'; val: CutsceneEvent }
  | { tag: 'world-event'; val: WorldEvent }
  | { tag: 'motion-event'; val: MotionEvent }
  | NetEvent
  | { tag: 'ui'; val: UiEvent }
  | { tag: 'fight-set'; val: FightSetEvent }
  | { tag: 'fight-contact'; val: FightContactEvent }
  | { tag: 'fight-body'; val: FightBodyEvent };

/**
 * A fighter's body the host leads this step (thrown, lying, or rising): where it is (the pelvis, world), whether
 * it is in the air, whether it lies face up, and the yaw it faces. Said every step the body is the host's, so the
 * game's rules keep its place.
 */
export interface FightBodyEvent {
  entity: Entity;
  point: Vec3;
  airborne: boolean;
  faceUp: boolean;
  facing: number;
}

/**
 * The fight pack the page's bridge loaded (the fight kit's script door), handed to the game once it is read: the
 * pack's name and its fight block as the pack carries it, JSON text (`strikes`: every strike's frames, level, limb,
 * radius, push, hitstop, strength, launch, travel, aim, its power version, its styles). Read it with `JSON.parse`
 * and keep no table of your own. Said once, on the first tick after the set is in.
 */
export interface FightSetEvent {
  name: string;
  json: string;
}

/**
 * A fighter's strike met the other body this step (the fight kit's script door): the striker, the body it met (the
 * strike's `target`), the part struck (0 the head, 1 the body, 2 the legs), where (world), and which of the struck
 * body's legs is the nearer to the striker (+1 its left, -1 its right). Said every step the striking part is in the
 * other body while the strike can hit; take the first and decide what the blow does.
 */
export interface FightContactEvent {
  entity: Entity;
  target: Entity;
  zone: number;
  point: Vec3;
  leg: number;
}

/** The camera the host should render from this frame. */
export interface CameraState {
  mode: CameraMode;
  projection: ProjectionKind;
  position: Vec3;
  rotation: Quat;
  target?: Vec3;
  fovYDeg: number;
  near: number;
  far: number;
  follow?: Entity;
  armLength: number;
  offset: Vec3;
  /** Orthographic horizontal span in metres; omitted retains legacy armLength half-height. */
  orthoWidth?: number;
  /** Automatically choose orthographic clipping from view span and target distance. */
  autoCalculateOrthoPlanes?: boolean;
  /** Translate automatically calculated clipping planes, in metres. */
  autoPlaneShift?: number;
  /** Refresh orthographic clipping using viewTargetPosition each step. */
  updateOrthoPlanes?: boolean;
  /** Use eye height as the target distance when no target is supplied. */
  useCameraHeightAsViewTarget?: boolean;
  /** Target used for automatic orthographic clipping, independent of look-at. */
  viewTargetPosition?: Vec3;
  /** Reference aspect ratio (width divided by height). */
  aspectRatio?: number;
  /** Lock the drawing rectangle to aspectRatio with black bars. */
  constrainAspectRatio?: boolean;
  /** FOV axis retained when the drawing aspect differs from the reference aspect. */
  aspectRatioAxisConstraint?: 'maintain-x' | 'maintain-y' | 'major-axis';
  /** False ignores the supplied FOV-axis constraint; omission honors it. */
  overrideAspectRatioAxisConstraint?: boolean;
  /** Vertical FOV before aspect adjustment, degrees. */
  desiredFOV?: number;
  /** Normalized projection centre offset; positive x/right, y/up. */
  offCenterProjectionOffset?: { x: number; y: number };
  /** Symmetric frustum expansion fraction, zero by default. */
  overscan?: number;
  /** Additional frustum margins: x left, y right, z top, w bottom. */
  asymmetricOverscan?: { x: number; y: number; z: number; w: number };
  /** Reset camera interpolation on this step only. */
  cameraCut?: boolean;
  /** Weight of the supported camera post-process overrides, clamped to 0..1. */
  postProcessBlendWeight?: number;
  /** Camera colour/exposure overrides; absent fields retain the renderer baseline. */
  postProcessSettings?: CameraPostProcessSettings;
  /** Explicit previous pose for interpolation; cameraCut takes precedence. */
  previousTransform?: { position: Vec3; rotation: Quat };
}

/**
 * Camera post processing supported by the renderer; DOF uses the optional splat layer.
 *
 * @example const settings: CameraPostProcessSettings = { exposure: 1.2, vignette: 0.3 };
 */
export interface CameraPostProcessSettings {
  /** Perspective-only blur of the scene behind characters, when a splat layer is present. */
  depthOfField?: { focus: number; fStop?: number; strength?: number; maxRadius?: number };
  /** Exposure multiplier; neutral 1. */
  exposure?: number;
  /** Edge darkening, 0..1; neutral 0. */
  vignette?: number;
  /** Contrast multiplier; neutral 1. */
  contrast?: number;
  /** Saturation multiplier; neutral 1. */
  saturation?: number;
  /** Linear RGB multiplier; neutral white. */
  tint?: Vec3;
}

/** The error payload of `init` and `restore`. */
export interface GameError {
  code: ErrorCode;
  message: string;
}

/** Collision shape description carried by `add-body`. */
export interface Shape {
  kind: ShapeKind;
  halfExtents: Vec3;
  asset?: AssetId;
}

/** A material parameter value. */
export type MaterialValue =
  | { tag: 'scalar'; val: number }
  | { tag: 'boolean'; val: boolean }
  | { tag: 'color'; val: Rgba }
  | { tag: 'vector'; val: Vec3 }
  | { tag: 'texture'; val: AssetId };

/** Create an entity, optionally with a renderable asset. */
export interface SpawnCmd {
  entity: Entity;
  asset?: AssetId;
  position: Vec3;
  rotation: Quat;
  scale: Vec3;
  parent?: Entity;
  visible: boolean;
  name?: string;
}

/** Attach or detach an entity's renderable. */
export interface SetAssetCmd {
  entity: Entity;
  asset?: AssetId;
}

/** Reparent an entity in the scene graph. */
export interface SetParentCmd {
  entity: Entity;
  parent?: Entity;
  keepWorldTransform: boolean;
}

/** Play or cross-fade an animation clip on one layer. */
export interface SetAnimCmd {
  entity: Entity;
  clip: string;
  looping: boolean;
  speed: number;
  fadeMs: number;
  weight: number;
}

/** Set one material uniform. */
export interface SetMaterialParamCmd {
  entity: Entity;
  name: string;
  value: MaterialValue;
}

/** Create a rigid body or character controller. */
export interface AddBodyCmd {
  body: BodyId;
  entity: Entity;
  kind: BodyKind;
  shape: Shape;
  position: Vec3;
  rotation: Quat;
  mass: number;
  friction: number;
  restitution: number;
  linearDamping: number;
  angularDamping: number;
  layer: CollisionLayers;
  mask: CollisionLayers;
  flags: BodyFlags;
  /** Mixed response companion sensor mask. */
  overlapMask?: CollisionLayers;
}

/** Move a body directly. */
export interface SetBodyTransformCmd {
  body: BodyId;
  position: Vec3;
  rotation: Quat;
  teleport: boolean;
}

/** Overwrite a body's velocities. `undefined` leaves one untouched. */
export interface SetBodyVelocityCmd {
  body: BodyId;
  linear?: Vec3;
  angular?: Vec3;
}

/** Apply a one-shot impulse. */
export interface ApplyImpulseCmd {
  body: BodyId;
  impulse: Vec3;
  atPoint?: Vec3;
}

/** Enable or disable a body in the broad phase. */
export interface SetBodyEnabledCmd {
  body: BodyId;
  enabled: boolean;
}

/** Drive a `character` body for one step. */
export interface MoveCharacterCmd {
  body: BodyId;
  desiredVelocity: Vec3;
  jump: boolean;
  crouch: boolean;
  maxSlopeDeg: number;
}

/** Instantiate a splat character bundle. */
export interface SpawnCharacterCmd {
  entity: Entity;
  bundle: AssetId;
  position: Vec3;
  rotation: Quat;
}

/** Drive a character's locomotion state machine. */
export interface SetCharacterStateCmd {
  /** Optional held world yaw in radians. */
  facing?: number;
  entity: Entity;
  state: string;
  velocity: Vec3;
  grounded: boolean;
}

/** Set explicit per-clip weights on a character's body layer. */
export interface SetClipWeightsCmd {
  entity: Entity;
  clips: readonly string[];
  weights: readonly number[] | Float32Array;
  timeScale: number;
}

/** Set a character's facial expression coefficients. */
export interface SetExpressionCmd {
  entity: Entity;
  space: ExpressionSpace;
  weights: readonly number[] | Float32Array;
}

/** Aim a character's head and eyes at a world point. */
export interface LookAtCmd {
  entity: Entity;
  target?: Vec3;
  weight: number;
}

/** Structural interview controls; service addresses stay in host configuration. */
export interface ConversationCmd {
  entity: Entity;
  action: 'start' | 'end' | 'ask' | 'interrupt' | 'microphone-on' | 'microphone-off';
  character: string;
  text: string;
}
/** Low-frequency conversation UI/input event. No audio or facial frames cross WIT. */
export interface ConversationEvent {
  entity: Entity;
  kind: 'input' | 'status' | 'subtitle' | 'error' | 'story';
  /** Story events carry the versioned full snapshot as JSON. */
  text: string;
}

/**
 * A cutscene: a clip the page draws over the stage at a moment that matters.
 * `preload` fetches it ahead so `play` starts at once; `skip` ends the one
 * playing. The clip is a `video` asset of the manifest, never a URL.
 */
export interface CutsceneCmd {
  action: 'preload' | 'play' | 'skip';
  /** The `video` asset; 0 for `skip`. */
  asset: AssetId;
  /** Milliseconds of fade in over the stage. */
  fadeInMs: number;
  /** Milliseconds of fade out. */
  fadeOutMs: number;
  /** A tap or a key ends it early. */
  skippable: boolean;
  /** The stage pauses under it and the game's sound is ducked. */
  pause: boolean;
}
/** How a cutscene ended. */
export interface CutsceneEvent {
  /** The `video` asset that was played. */
  asset: AssetId;
  /** The clip reached its end, the person skipped it, or it could not play. */
  kind: 'ended' | 'skipped' | 'failed';
  /** Seconds from the call to the end, fades included. */
  seconds: number;
}

/**
 * Something a game asks of a loose thing in a made world (`gameable/world`):
 * `push` an impulse at its middle (newton-seconds), `move` the middle of its
 * base to a point (at rest), `reset` it to where the package had it, or
 * `reset-all` for every loose thing. Of a thing with moving parts: `joint` and
 * `drive`. Of a thing with rider spots: `ride` sits a character on it, or takes
 * whoever sits on it off. Of a thing in pieces: `break` lets its pieces go (named
 * for one piece, that piece alone). The thing is named by its place in the world's list.
 */
export interface ThingCmd {
  action: 'push' | 'move' | 'reset' | 'reset-all' | 'joint' | 'drive' | 'ride' | 'break';
  /** The thing's place in the world's list; ignored by `reset-all`. */
  thing: number;
  /**
   * `push`: the impulse. `move`: the point. `joint`: `x` the joint's place in the thing's
   * list of joints, `y` its value. `drive`: `x` steering to the right (-1 to 1), `y` the
   * brakes (0 to 1), `z` the throttle (-1 to 1). `ride`: `x` the character's entity, 0 for
   * getting off. Zero otherwise.
   */
  vector: Vec3;
}
/**
 * A playtest mark (`playtest` facade): something a playtest should know
 * happened. It changes nothing in the game; the page's recorder, its agent and
 * the playtest reports read it.
 */
export interface PlaytestCmd {
  /**
   * What happened: `death`, `win`, `checkpoint`, `damage`, `reward`, `goal`,
   * `player`, `restart`, or a word of the game's own.
   */
  kind: string;
  /** How much: damage taken, a reward; 0 when it has no amount. */
  value: number;
  /** The entity it concerns (the player, the goal), or 0. */
  entity: Entity;
  /** Where, in world space, or undefined. */
  position: Vec3 | undefined;
  /** Why, in a few words: a death's cause. May be empty. */
  note: string;
}
/**
 * What a made world tells the game: `loaded` (the list of things, as JSON in
 * `text`), `hit` (a loose thing took a real knock: where, and how hard from 0
 * to 1), `moved` (a loose thing is somewhere new: the middle of its base and
 * its turn), `unloaded`, and `joint` (a joint of a thing with moving parts
 * stands somewhere new: `position.x` its place in the thing's list of joints,
 * `strength` its value).
 */
export interface WorldEvent {
  /**
   * As above, and for a thing in pieces: `broken` (`text` the places in the list of the pieces
   * that came off, with commas; `strength` 1 when nothing of it holds together) and `mended`.
   */
  kind: 'loaded' | 'hit' | 'moved' | 'unloaded' | 'joint' | 'broken' | 'mended';
  /** The thing's place in the world's list; 0 for `loaded` and `unloaded`. */
  thing: number;
  /** `loaded`: the world's list as JSON (`readWorldList`). Empty otherwise. */
  text: string;
  /** `hit`: where the thing was when knocked. `moved`: the middle of its base now. `joint`: `x` is which joint. */
  position: Vec3;
  /** `moved`: how the thing is turned now. */
  rotation: Quat;
  /** `hit`: how hard, 0 to 1. `joint`: the joint's value. */
  strength: number;
}

/** What the movement system says of a character. */
export interface MotionEvent {
  entity: Entity;
  /**
   * `ready` (its motion set has the body), `arrived` (a walk to a spot got there), an
   * action's moments (`started`, `contact`, `release`, `landed`, `done`), or `failed`.
   */
  kind:
    | 'ready'
    | 'arrived'
    | 'started'
    | 'contact'
    | 'release'
    | 'landed'
    | 'done'
    | 'failed'
    | 'limited';
  /**
   * The action's name; the set's name for `ready`; `'walk'` for a walk to a spot, `'face'`
   * for a turn on the spot; the gait (`'walk'`, `'run'`) for `limited`.
   */
  name: string;
  /** Why, for `failed`; empty otherwise. */
  reason: string;
  /** The limb (0 left hand, 1 right hand, 2 left foot, 3 right foot), or -1. */
  limb: number;
  /** The object's id as the game gave it, or -1. */
  object: number;
  /** Where, world space: the contact, the hand at a release, where the walk arrived. */
  point: Vec3;
  /** How fast that point moves, world metres a second: a release gives the object this. */
  velocity: Vec3;
  /** The way the character faces there, radians about +Y (0 faces +Z): where a walk left it. */
  facing: number;
  /**
   * For `arrived`: how far from the spot asked it stands, metres (for `'face'`: how far from
   * the facing asked, radians). For `limited`: the speed it is given, metres a second.
   */
  amount: number;
}

/**
 * Which kind of stop a running character asked to stand makes: `'gradual'`, it slows and
 * stands upright; `'hard'`, it brakes. It says WHICH KIND of stop; `arrive` (see
 * `character.walkTo`) says how soon it must be there. Read where the character's motion
 * set has stops that state a kind (a run's, on the engine's shared set); a walk's stop and
 * a sprint's stop are the same under both there.
 */
export type StopStyle = 'gradual' | 'hard';

/**
 * How a walk to a spot is begun when the game knows more than the character's takes show:
 * `'moving'`, the body is under way already (it comes out of a get-up, it was carried or
 * thrown), so the walk is planned as of a body under way: no turn on the spot first, no one
 * take from stand to stand, and a pace above the walk's needs room for its stop only, not
 * for a start from standing. See `character.walkTo`.
 */
export type WalkStart = 'moving';

/** How the movement system moves a character (see `character.motion`). */
export interface SetCharacterMotionCmd {
  entity: Entity;
  /** Whether the movement system moves this character at all. */
  on: boolean;
  /** `'own'`, `'shared'` or a name the page gave its bridge; absent keeps the set it has. */
  set?: string;
  /** Whether the take carries the walker. */
  carry: boolean;
  /** 0..1; negative keeps what it has. */
  responsiveness: number;
  naturalness: number;
  /**
   * Which kind of stop it makes when it runs and is asked to stand: `'gradual'` (it slows
   * and stands upright) or `'hard'` (it brakes). Absent keeps what it has.
   */
  stop?: StopStyle;
}

/** Walk a character to a spot (see `character.walkTo`). */
export interface WalkCharacterToCmd {
  entity: Entity;
  /** The spot, world space, on the floor. */
  target: Vec3;
  /** The facing to arrive with, radians about +Y (0 faces +Z); absent: as it arrives. */
  facing?: number;
  /** Metres a second; 0 is the set's own walk. */
  pace: number;
  /** The shortest stops and turns the set has, instead of unhurried ones. */
  quick: boolean;
  /**
   * Which kind of stop this one walk ends with: `'gradual'` (it slows and stands upright)
   * or `'hard'` (it brakes). Absent: the character's own; a quick walk that states none
   * stops as a quick walk always did.
   */
  stop?: StopStyle;
  /**
   * How it is begun: `'moving'`, the game says the body is under way already. Absent: as
   * the character's takes have the body, as ever.
   */
  start?: WalkStart;
}

/** Turn a character on the spot to face a way (see `character.face`). */
export interface FaceCharacterCmd {
  entity: Entity;
  /** Radians about +Y (0 faces +Z). */
  facing: number;
  /** The quickest turn the set has, instead of an unhurried one. */
  quick: boolean;
}

/** The thing an action is done at, as the game has it. */
export interface ActionObject {
  /** The game's own number for it, said back in events. */
  id: number;
  /** Its middle, on the floor it stands on, world space. */
  position: Vec3;
  /** The way across it, radians about +Y (0 is +Z). */
  yaw: number;
  /** Its top over that floor, and its size across and along the way, metres. */
  height: number;
  width: number;
  depth: number;
}

/** Ask a character to do an action of its motion set (see `character.do`). */
export interface DoCharacterActionCmd {
  entity: Entity;
  /** The action's name in the set. */
  action: string;
  object?: ActionObject;
  /** The plain way, for a comparison: the take simply started, nothing fitted. */
  plain: boolean;
}

/** The side a move from the seat goes to; `either` is the set's own (the first take of that move). */
export type SeatedSide = 'either' | 'left' | 'right';

/** What the hands that do not act do in a move from the seat: as the take was `performed`, `follow` the lean off the bars, or `hold` both on the bars. */
export type SeatedHands = 'performed' | 'follow' | 'hold';

/**
 * A performed move from the seat of a thing the character sits on: a kick, a punch, a grab, a
 * throw, a reaction, by the move's name in the riding set. What follows comes as `motion-event`s
 * named by the move: `started`, `contact`, `release`, `done`, `failed` with its reason.
 */
export interface SeatedMoveCmd {
  entity: Entity;
  /** The move's name in the set (`kick`, `punch`, `grab`, `throw`, `hit` ...). */
  move: string;
  side: SeatedSide;
  /** Played that many times quicker than performed; 0 or 1 is the take's own rate. */
  rate: number;
  hands: SeatedHands;
  /** Hold the pose the move ends in (a thing carried) until the next move or `stop-seated-move`. */
  hold: boolean;
  /** A point the acting wrist or ankle is bent to at the strike, world space; left out: the take as performed. */
  target?: Vec3;
}

/** Where a move from the seat is aimed now; left out takes the target away. */
export interface SeatedTargetCmd {
  entity: Entity;
  target?: Vec3;
}

/**
 * Thrown off what it sits on: the body leaves the seat on the physics moving as what it rode
 * moved (`linear` metres a second, `angular` radians a second about `centre`, world space; left
 * out: about the hips). The `anim-event`s `fell` and `recovered` say where it came to rest.
 */
export interface EjectCharacterCmd {
  entity: Entity;
  linear: Vec3;
  angular: Vec3;
  centre?: Vec3;
}

/**
 * A character sat on a thing with rider spots, with a racing game's additions: the hips shifted
 * (`seatShift`, metres in the seat spot's frame: x left, y up, z forward), the rider's own foot
 * rests (`footRest`: the left one in the rest's parent's frame, the right mirrored), the knees
 * fitted to the machine's side once sat (`fitKnees`). Entity 0 takes whoever sits there off.
 */
export interface RideCmd {
  /** The thing's place in the world's list. */
  thing: number;
  entity: Entity;
  seatShift?: Vec3;
  footRest?: Vec3;
  fitKnees: boolean;
}

/**
 * The game's handling numbers for a thing that drives: the engine's own driving layer's (the
 * launch, the grip, the turn), which a page's racing game runs on its machines and the
 * authority runs on a machine once `things.tune` has given them.
 */
export interface MachineHandling {
  /** Unboosted top speed, metres a second. */
  topSpeed: number;
  /** Seconds from rest to 20 metres a second on flat ground (a target the launch meets). */
  zeroToTwenty: number;
  /** Yaw rate at full steer at low speed, radians a second. */
  turnLow: number;
  /** Yaw rate at full steer at top speed, radians a second. */
  turnHigh: number;
  /** How quickly sideways slip is taken out, per second. */
  grip: number;
  /** Grip kept while braking hard and steering (a controlled slide), share. */
  slideGrip: number;
}

/** Where a machine is put, upright and still: the middle of its base on the point, turned to `heading` (radians, 0 is +z). */
export interface MachinePlace {
  position: Vec3;
  heading: number;
}

/**
 * How a thing that drives is driven for a game (`things.tune`): its handling for the engine's
 * own driving layer, which then runs on the authority under the thing's `drive` wishes as a
 * page's game runs it, and the conditions the game's rules set. The handling and the
 * conditions are held until the next command for that thing; the timed effects and the place
 * happen once, when given. A thing never given a handling drives on the physics' own
 * controller alone.
 */
export interface MachineCmd {
  /** The thing's place in the world's list. */
  thing: number;
  /** The game's handling for it; none leaves the handling it has. */
  handling?: MachineHandling;
  /** The ground's grip under it now, 1 being asphalt (a game's surfaces). */
  surface: number;
  /** Held upright by its rider; false once thrown off, when it goes over and slides. */
  balanced: boolean;
  /**
   * A person's machine: its turn grows the longer the steer is held and its lean is held to
   * its turn. A bot's never by accident.
   */
  playerDriven: boolean;
  /** Braking from a stop backs it up (off on a grid, while frozen). */
  mayReverse: boolean;
  /** A boost's speed gain (0.25 is a quarter more) for these seconds from now; 0 seconds: nothing changes. */
  boost: number;
  boostSeconds: number;
  /** Oil: the share of its grip left for these seconds from now; 0 seconds: nothing changes. */
  gripScale: number;
  gripSeconds: number;
  /** A power cut: no engine and no grip help for these seconds from now; 0: nothing changes. */
  powerOffSeconds: number;
  /** Put it somewhere now (a grid, a recovery pocket); none leaves it where it is. */
  place?: MachinePlace;
}

/** What `things.tune` takes: a machine command without the thing. */
export type MachineTuning = Omit<MachineCmd, 'thing'>;

/** Speak a line, optionally with audio and a viseme track. */
export interface SayCmd {
  entity: Entity;
  text: string;
  audio?: AssetId;
  visemes?: string;
}

/**
 * How hard a blow lands on a character's physics body: `small` (a flinch and a recovery
 * over about a second), `big` (a fall that stays down until `recover-character`), `shot`
 * (a sharp blow with a flinch), `big-shot` (a sharp blow that floors), or a `push` of so
 * many newton-seconds (40 staggers, 90 and over floors).
 */
export type HitStrength =
  | { tag: 'small' }
  | { tag: 'big' }
  | { tag: 'shot' }
  | { tag: 'big-shot' }
  | { tag: 'push'; val: number };

/**
 * A blow on a character: the nearest part of its physics body to `at` takes an impulse
 * along `direction`, and the body reacts on the physics. The `anim-event`s `hit`, `fell`
 * and `recovered` on the clip `ragdoll` say what happened.
 */
export interface HitCharacterCmd {
  entity: Entity;
  /** Where the blow lands, world space. */
  at: Vec3;
  /** Which way the blow travels, world space; zero means from the character's front. */
  direction: Vec3;
  strength: HitStrength;
}

/**
 * The fight kit's script door: the take under a fighter's state and how it plays (the pack's name, or `''` for
 * the key-pose stance; a `hold`, `start`, `end` or `frames` below 0 means none; `upper` `''` for none).
 */
export interface FightBase {
  name: string;
  looped: boolean;
  rate: number;
  fade: number;
  hold: number;
  start: number;
  end: number;
  frames: number;
  upper: string;
}

/** A strike under way: the pack's strike id (`''` none), its frame, the fighter's speed stretch, extra recovery frames, the aim. */
export interface FightStrike {
  id: string;
  frame: number;
  speed: number;
  extra: number;
  aim: Vec3 | undefined;
  aimWeight: number;
}

/** What a fighter's body is doing this step (see `character.fight`). */
export interface FightStateCmd {
  entity: Entity;
  /** False ends the fight on this body; the next true starts afresh. */
  on: boolean;
  /** Where the fighter stands (world) and the yaw its object is turned by. */
  place: Vec3;
  yaw: number;
  base: FightBase;
  crouched: boolean;
  guardUp: boolean;
  /** The take whose hands make the fists in the guard (the fighter's idle); '' for the base's own hands. */
  fists: string;
  mirrored: boolean;
  facing: number;
  grounded: boolean;
  crouch: boolean;
  guard: number;
  posture: boolean;
  look: Vec3 | undefined;
  lookWeight: number;
  strike: FightStrike;
  turning: number;
  frozen: boolean;
  /** The impact freeze as it was at the start of the step: the physics and the reaction stand still. */
  held: boolean;
  bounce: number;
  /** The other fighter (0 none): the strike is aimed at its body and met against it (`fight-contact` events). */
  target: Entity;
  /** The fighter's real reach, metres (0: the figure's own). */
  reach: number;
  /** How thick the body is to a blow, 1 as built. */
  bulk: number;
  /** Frames to blend from the pose as it was, on the step the state changes (0 none; -1 the driver's own). */
  blend: number;
  /** A jump with no strike in it: its arc (0 to 1; below 0 none), its way (+1 in, -1 back, 0 up), a somersault. */
  arc: number;
  jumpDir: number;
  flip: boolean;
  /** Nudges on the springs this step: the legs' give, the spine's pitch; the legs' give cleared; the striker's recoil. */
  squash: number;
  pitch: number;
  squashReset: boolean;
  recoil: number;
  /** The base take's root held (1 where it started, 2 in place); a turn laid on the pose, radians. */
  anchor: number;
  turnTo: number;
  /** A round starts again: the blows' push, the stagger, the springs and the rag-doll cleared. */
  reset: boolean;
}

/** A blow on a fighter (see `character.fightHit`). */
export interface FightHitCmd {
  entity: Entity;
  zone: number;
  k: number;
  side: number;
  rising: boolean;
  leg: number;
  /** The way the blow came along the floor (+1 / -1, the striker's facing) and the striker's line's turn. */
  dir: number;
  turn: number;
  reaction: string;
  reactionAmount: number;
  reactionFrames: number;
  stagger: boolean;
  staggerSide: number;
  staggerUp: number;
  /** Taken on the guard: the block's push and the legs' give by `k`, nothing else. */
  blocked: boolean;
  /** The blow throws the body (a `fightFall` follows): the push on the joints only. */
  throws: boolean;
}

/** A fighter thrown into the rag-doll (see `character.fightFall`). */
export interface FightFallCmd {
  entity: Entity;
  velocity: Vec3;
  spin: number;
  turn: number;
  /** The body is thrown already: the blow is blended into its flight. */
  kick: boolean;
}

/** A fighter up off the floor (see `character.fightGetUp`). */
export interface FightGetUpCmd {
  entity: Entity;
  quick: boolean;
}

/** The fight camera, run on the host (see `camera.fight`). */
export interface FightCameraCmd {
  on: boolean;
  a: Entity;
  b: Entity;
  closeUp: number;
  wideFor: number;
  shake: number;
  hero: Entity;
  openFloor: boolean;
  half: number;
  ropeLine: number;
  sides: number;
}

/**
 * Guest-minted effect handle; 0 is a one-shot.
 *
 * @example
 * ```ts
 * import type { EffectId } from 'gameable';
 * const effect: EffectId = 1;
 * ```
 */
export type EffectId = number;
/**
 * Built-in particle presets.
 *
 * @example
 * ```ts
 * import type { VfxPreset } from 'gameable';
 * const preset: VfxPreset = 'hit-sparks';
 * ```
 */
export type VfxPreset = 'hit-sparks' | 'explosion' | 'smoke' | 'fire' | 'magic' | 'dust' | 'trail';
/**
 * An emitter operation.
 *
 * @example
 * ```ts
 * import type { EffectAction } from 'gameable';
 * const action: EffectAction = 'play';
 * ```
 */
export type EffectAction = 'play' | 'move' | 'stop';
/**
 * Particle command payload, copied into a pool by the SDK.
 *
 * @example
 * ```ts
 * import type { EffectCmd } from 'gameable';
 * const command: EffectCmd = {
 *   action: 'play', effect: 0, preset: 'dust', position: { x: 0, y: 0, z: 0 },
 *   direction: { x: 0, y: 0, z: 0 }, scale: 1, intensity: 1,
 * };
 * ```
 */
export interface EffectCmd {
  action: EffectAction;
  /**
   * Guest-minted handle; 0 is a one-shot that cannot be moved or stopped.
   */
  effect: number;
  /**
   * Preset name: hit-sparks, explosion, smoke, fire, magic, dust, trail. `play` only.
   */
  preset: string;
  /**
   * World position; with `entity`, an offset from the entity.
   */
  position: Vec3;
  /**
   * Emission direction (a surface normal for sparks); zero is the preset's own.
   */
  direction: Vec3;
  /**
   * Follow an entity.
   */
  entity?: Entity;
  /**
   * Size multiplier; 1 is the preset.
   */
  scale: number;
  /**
   * Count and brightness multiplier; 1 is the preset.
   */
  intensity: number;
  /**
   * Colour override, linear RGB; over 1 glows under bloom.
   */
  tint?: Vec3;
}
/**
 * Supported post tone mapping operators.
 *
 * @example
 * ```ts
 * import type { ToneMapping } from 'gameable';
 * const toneMapping: ToneMapping = 'aces';
 * ```
 */
export type ToneMapping = 'none' | 'aces' | 'agx' | 'neutral';
/**
 * Partial post command; absent fields preserve the current look.
 *
 * @example
 * ```ts
 * import type { PostCmd } from 'gameable';
 * const command: PostCmd = { reset: true, bloom: 0.5 };
 * ```
 */
export interface PostCmd {
  /**
   * Back to neutral before this command's fields apply.
   */
  reset: boolean;
  bloom?: number;
  bloomThreshold?: number;
  bloomRadius?: number;
  exposure?: number;
  toneMapping?: ToneMapping;
  contrast?: number;
  saturation?: number;
  tint?: Vec3;
  vignette?: number;
  fogColor?: Vec3;
  fogDensity?: number;
}

/** Start a sound. */
export interface PlaySoundCmd {
  sound: SoundId;
  asset: AssetId;
  entity?: Entity;
  position?: Vec3;
  volume: number;
  pitch: number;
  looping: boolean;
  bus: AudioBus;
}

/** Stop a playing sound. */
export interface StopSoundCmd {
  sound: SoundId;
  fadeMs: number;
}

/** Place the audio listener. */
export interface SetListenerCmd {
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
}

/** Ask the host to start loading an asset. */
export interface LoadAssetCmd {
  asset: AssetId;
  priority: number;
}

/** Everything the guest can ask the host to do, applied front to back. */
export type Command =
  | { tag: 'add-vehicle'; val: AddVehicleCmd }
  | { tag: 'set-vehicle-input'; val: SetVehicleInputCmd }
  | { tag: 'reset-vehicle'; val: ResetVehicleCmd }
  | { tag: 'remove-vehicle'; val: number }
  | { tag: 'conversation'; val: ConversationCmd }
  | { tag: 'spawn'; val: SpawnCmd }
  | { tag: 'despawn'; val: Entity }
  | { tag: 'set-asset'; val: SetAssetCmd }
  | { tag: 'set-parent'; val: SetParentCmd }
  | { tag: 'set-anim'; val: SetAnimCmd }
  | { tag: 'set-material-param'; val: SetMaterialParamCmd }
  | { tag: 'add-body'; val: AddBodyCmd }
  | { tag: 'add-joint'; val: AddJointCmd }
  | { tag: 'remove-joint'; val: JointId }
  | { tag: 'set-joint-motor'; val: SetJointMotorCmd }
  | { tag: 'remove-body'; val: BodyId }
  | { tag: 'set-body-transform'; val: SetBodyTransformCmd }
  | { tag: 'set-body-velocity'; val: SetBodyVelocityCmd }
  | { tag: 'apply-impulse'; val: ApplyImpulseCmd }
  | { tag: 'set-body-enabled'; val: SetBodyEnabledCmd }
  | { tag: 'move-character'; val: MoveCharacterCmd }
  | { tag: 'spawn-character'; val: SpawnCharacterCmd }
  | { tag: 'set-character-state'; val: SetCharacterStateCmd }
  | { tag: 'set-clip-weights'; val: SetClipWeightsCmd }
  | { tag: 'set-expression'; val: SetExpressionCmd }
  | { tag: 'look-at'; val: LookAtCmd }
  | { tag: 'say'; val: SayCmd }
  | { tag: 'hit-character'; val: HitCharacterCmd }
  | { tag: 'recover-character'; val: Entity }
  | { tag: 'set-character-motion'; val: SetCharacterMotionCmd }
  | { tag: 'walk-character-to'; val: WalkCharacterToCmd }
  | { tag: 'face-character'; val: FaceCharacterCmd }
  | { tag: 'stop-character-walk'; val: Entity }
  | { tag: 'do-character-action'; val: DoCharacterActionCmd }
  | { tag: 'cancel-character-action'; val: Entity }
  | { tag: 'seated-move'; val: SeatedMoveCmd }
  | { tag: 'stop-seated-move'; val: Entity }
  | { tag: 'seated-target'; val: SeatedTargetCmd }
  | { tag: 'eject-character'; val: EjectCharacterCmd }
  | { tag: 'ride'; val: RideCmd }
  | { tag: 'play-sound'; val: PlaySoundCmd }
  | { tag: 'stop-sound'; val: StopSoundCmd }
  | { tag: 'play-music'; val: PlayMusicCmd }
  | { tag: 'stop-music'; val: number }
  | { tag: 'set-music-layer'; val: SetMusicLayerCmd }
  | { tag: 'play-sound-on-beat'; val: PlaySoundOnBeatCmd }
  | { tag: 'set-bus-fx'; val: SetBusFxCmd }
  | { tag: 'set-sound-occlusion'; val: SetSoundOcclusionCmd }
  | { tag: 'set-listener'; val: SetListenerCmd }
  | { tag: 'load-asset'; val: LoadAssetCmd }
  | { tag: 'set-pointer-lock'; val: boolean }
  | { tag: 'set-time-scale'; val: number }
  | { tag: 'pause-push'; val: string }
  | { tag: 'pause-pop'; val: string }
  | { tag: 'cutscene'; val: CutsceneCmd }
  | { tag: 'thing'; val: ThingCmd }
  | { tag: 'machine'; val: MachineCmd }
  | { tag: 'playtest'; val: PlaytestCmd }
  | { tag: 'effect'; val: EffectCmd }
  | { tag: 'set-post'; val: PostCmd }
  | { tag: 'set-spot-light'; val: SpotLightCmd }
  | { tag: 'fight-state'; val: FightStateCmd }
  | { tag: 'fight-hit'; val: FightHitCmd }
  | { tag: 'fight-fall'; val: FightFallCmd }
  | { tag: 'fight-get-up'; val: FightGetUpCmd }
  | { tag: 'fight-camera'; val: FightCameraCmd }
  | NetCommand;

/** Every `Command['tag']`, useful for exhaustive host-side switches. */
export type CommandTag = Command['tag'];

/** One fixed simulation step of host state handed to the guest. */
export interface FrameInput {
  /**
   * Monotonic fixed-step counter. jco lifts `u64` as a `bigint` on the host
   * and a `number` in the guest, so both are legal here; the runtime
   * `Number()`s it once, on the way in.
   */
  frame: number | bigint;
  dt: number;
  elapsed: number;
  input: InputState;
  /** Post-step body transforms, stride 15, sorted ascending by body id. */
  bodies: ArrayLike<number>;
  /** Versioned vehicle telemetry; absent for older direct hosts. */
  vehicles?: ArrayLike<number>;
  contacts: readonly Contact[];
  events: readonly GameEvent[];
  /**
   * Every player's input in a room, ascending by id. Empty for a single-player
   * game. A held seat (its player dropped) is left out until they are back.
   */
  players: readonly PlayerInput[];
}

/** Everything the guest hands back for one fixed step. */
export interface FrameOutput {
  /** Final local player look after game camera rules, for the page input sequence. */
  look?: { yaw: number; pitch: number };
  /** Entity transforms, stride 12. Never empty: see the zero-row rule. */
  transforms: Float32Array;
  commands: readonly Command[];
  /** Applied by the authority after `commands`; never forwarded to a client. */
  localCommands: readonly Command[];
  camera: CameraState;
  /** HUD JSON, present only on the frames it changed. */
  hud?: string;
  /** UI JSON, present only on the frames it changed. */
  ui?: string;
}

/** The `init` payload. */
export interface GameConfig {
  /**
   * Deterministic run seed. A `bigint` on the host, a `number` in the guest;
   * the runtime `Number()`s it once, on the way in.
   */
  seed: number | bigint;
  fixedHz: number;
  viewportWidth: number;
  viewportHeight: number;
  devMode: boolean;
  options?: string;
}

/**
 * The host services a guest may call, in guest-side JS shapes.
 *
 * This is the SDK's own narrow view of the three `gameable:engine` import
 * interfaces. `packages/sdk/src/wit/entry.ts` adapts the real WIT imports to
 * it; `gameable/test` implements it directly for node tests.
 */
export interface HostApi {
  /** Route a message to the host logger. */
  log(level: LogLevel, msg: string): void;
  /** The deterministic run seed, as a `number` (already `Number()`-coerced). */
  seed(): number;
  /** Monotonic milliseconds since engine start. Never feed this to simulation. */
  nowMs(): number;
  /** Closest hit along a ray, or nullish on a miss. */
  raycast(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    filter: QueryFilter,
  ): RayHit | undefined | null;
  /** One round trip for many rays; result index `i` matches `rays[i]`. */
  raycastBatch(rays: readonly RayQuery[]): readonly (RayHit | undefined | null)[];
  /** Bodies overlapping a sphere, nearest first. */
  overlapSphere(
    center: Vec3,
    radius: number,
    filter: QueryFilter,
    maxResults: number,
  ): readonly OverlapHit[];
  /** Sweep a primitive shape, in metres. */
  shapeCast(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    filter: QueryFilter,
  ): RayHit | undefined | null;
  /** Bodies overlapping a primitive shape. */
  overlapShape(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    filter: QueryFilter,
    maxResults: number,
  ): readonly OverlapHit[];
  /** Joint coordinate, in radians or metres. */
  jointValue(joint: JointId, axis: number): number | undefined | null;
  /** Manifest string id to handle, or nullish when the manifest has no entry. */
  resolveId(name: string): AssetId | undefined | null;
  /** Metadata for a handle, or nullish when the handle is unknown. */
  describe(id: AssetId): AssetDesc | undefined | null;
}

/**
 * `frame-input` in **host-side** shapes.
 *
 * jco lifts `u64` to `bigint` on the host and to `number` in the guest, and
 * the host is free to hand over real typed arrays. Everything else is
 * identical, which is why the guest types accept `ArrayLike<number>`.
 */
export interface HostFrameInput {
  frame: bigint;
  dt: number;
  elapsed: number;
  input: InputState;
  bodies: Float32Array;
  /** Versioned packed vehicle telemetry. */
  vehicles?: Float32Array;
  contacts: readonly Contact[];
  events: readonly GameEvent[];
  players: readonly PlayerInput[];
}

/** `game-config` in host-side shapes: `seed` is a `bigint`. */
export interface HostGameConfig {
  seed: bigint;
  fixedHz: number;
  viewportWidth: number;
  viewportHeight: number;
  devMode: boolean;
  options?: string;
}

/** The five functions the WIT `game` interface exports. */
export interface GuestExports {
  init(config: GameConfig): void;
  tick(input: FrameInput): FrameOutput;
  shutdown(): void;
  snapshot(): Uint8Array;
  restore(state: ArrayLike<number>): void;
}

/** Scheduling grid.
 *
 * @example `audio.playOnBeat('kick', { quantize: 'beat' });`
 */
export type BeatQuantize = 'now' | 'beat' | 'bar';
/** Bus effect preset.
 *
 * @example `audio.fx('sfx', 'cave');`
 */
export type FxPreset =
  'dry' | 'room' | 'hall' | 'cave' | 'underwater' | 'radio' | 'muffled' | 'arena';

/** play-music payload.
 *
 * @example `const value: PlayMusicCmd = {tracks: [], stems: [], stemGains: [], bpm: 0, beatsPerBar: 4, firstBeat: 0, fadeMs: 0, start: 'now', looping: false, volume: 1};`
 */
export interface PlayMusicCmd {
  /** Streamed playlist in order. */
  tracks: number[];
  /** Sample-locked layers; ignores tracks when non-empty. */
  stems: number[];
  /** Initial gains; missing entries mean 1. */
  stemGains: number[];
  /** Beats per minute; 0 disables the clock. */
  bpm: number;
  /** Beats per bar; 0 means 4. */
  beatsPerBar: number;
  /** Seconds from file start to beat zero. */
  firstBeat: number;
  /** Crossfade duration in milliseconds. */
  fadeMs: number;
  /** Start relative to the current grid. */
  start: BeatQuantize;
  /** Loop tracks or stems. */
  looping: boolean;
  /** Linear gain. */
  volume: number;
}

/** set-music-layer payload.
 *
 * @example `const value: SetMusicLayerCmd = {layer: 0, gain: 1, fadeMs: 0};`
 */
export interface SetMusicLayerCmd {
  /** Stem index. */
  layer: number;
  /** Linear gain. */
  gain: number;
  /** Ramp duration in milliseconds. */
  fadeMs: number;
}

/** play-sound-on-beat payload.
 *
 * @example `const value: PlaySoundOnBeatCmd = {sound: 0, asset: 0, quantize: 'beat', subdivision: 1, volume: 1, bus: 'sfx'};`
 */
export interface PlaySoundOnBeatCmd {
  /** Guest-minted sound handle. */
  sound: SoundId;
  /** Manifest asset handle. */
  asset: AssetId;
  /** Grid to schedule on. */
  quantize: BeatQuantize;
  /** Grid points per beat; ignored for bars. */
  subdivision: number;
  /** Linear gain. */
  volume: number;
  /** Mixer bus. */
  bus: AudioBus;
}

/** set-bus-fx payload.
 *
 * @example `const value: SetBusFxCmd = {bus: 'sfx', preset: 'dry', reverb: undefined, lowpassHz: undefined, highpassHz: undefined, compressor: undefined, fadeMs: 0};`
 */
export interface SetBusFxCmd {
  /** Mixer bus. */
  bus: AudioBus;
  /** Base effect preset. */
  preset: FxPreset;
  /** Optional wet level. */
  reverb?: number;
  /** Optional low-pass cutoff in Hz. */
  lowpassHz?: number;
  /** Optional high-pass cutoff in Hz. */
  highpassHz?: number;
  /** Optional compression switch. */
  compressor?: boolean;
  /** Ramp duration in milliseconds. */
  fadeMs: number;
}

/** set-sound-occlusion payload.
 *
 * @example `const value: SetSoundOcclusionCmd = {sound: 0, amount: 0, fadeMs: 0};`
 */
export interface SetSoundOcclusionCmd {
  /** Sound handle. */
  sound: SoundId;
  /** Occlusion from 0 to 1. */
  amount: number;
  /** Ramp duration in milliseconds. */
  fadeMs: number;
}

/** beat-event payload.
 *
 * @example `const value: BeatEvent = { beat: 0, bar: 0, beatInBar: 0, lateMs: 4 };`
 */
export interface BeatEvent {
  /** Beat number from zero. */
  beat: number;
  /** Bar number from zero. */
  bar: number;
  /** Beat within the bar. */
  beatInBar: number;
  /** Milliseconds since the beat was heard. */
  lateMs: number;
}

/** music-track-event payload.
 *
 * @example `const value: MusicTrackEvent = { index: 0, asset: 1 };`
 */
export interface MusicTrackEvent {
  /** Playlist track index. */
  index: number;
  /** Manifest asset handle. */
  asset: AssetId;
}
