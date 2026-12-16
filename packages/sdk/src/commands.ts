/**
 * The per-frame command list, and the object pool that keeps it free of
 * allocation.
 *
 * `frame-output.commands` is a list of tagged variants. Building it naively
 * would allocate one wrapper, one payload and several `Vec3`s per command,
 * every frame. Instead every tag owns a pool of fully shaped `{ tag, val }`
 * slots that are handed out in order and mutated in place; `reset()` rewinds
 * the cursors without freeing anything.
 *
 * Two details matter inside QuickJS, where closures and `Map` iterators cost
 * far more than they do in V8:
 *
 * - every payload factory is a module const, so a call site passes a reference
 *   instead of building a closure;
 * - pools are a plain array indexed by `TAG_ORDINAL[tag]`, so `reset()` is one
 *   `Int32Array.fill` and taking a slot is two index reads.
 */
import type { SpotLightCmd } from './lightTypes';
import { copyVehicleState, makeVehicleState } from './vehicleTypes';
import type { AddVehicleCmd, SetVehicleInputCmd, ResetVehicleCmd } from './vehicleTypes';
import type { PostSettings } from './vfx';
import type {
  JointAxis,
  MotorMode,
  AssetId,
  PlayMusicCmd,
  SetMusicLayerCmd,
  PlaySoundOnBeatCmd,
  SetBusFxCmd,
  SetSoundOcclusionCmd,
  BeatQuantize,
  FxPreset,
  EffectAction,
  EffectCmd,
  PostCmd,
  ActionObject,
  AddBodyCmd,
  ApplyImpulseCmd,
  AudioBus,
  BodyFlags,
  BodyId,
  AddJointCmd,
  SetJointMotorCmd,
  BodyKind,
  CollisionLayers,
  Command,
  CommandTag,
  ConversationCmd,
  CutsceneCmd,
  DoCharacterActionCmd,
  FaceCharacterCmd,
  Entity,
  ExpressionSpace,
  HitCharacterCmd,
  FightCameraCmd,
  FightFallCmd,
  FightGetUpCmd,
  FightHitCmd,
  FightStateCmd,
  SetCharacterMotionCmd,
  StopStyle,
  WalkCharacterToCmd,
  WalkStart,
  HitStrength,
  LoadAssetCmd,
  LookAtCmd,
  MaterialValue,
  MoveCharacterCmd,
  PlaySoundCmd,
  Quat,
  SayCmd,
  SetAnimCmd,
  SetAssetCmd,
  SetBodyEnabledCmd,
  SetBodyTransformCmd,
  SetBodyVelocityCmd,
  SetCharacterStateCmd,
  SetClipWeightsCmd,
  SetExpressionCmd,
  SetListenerCmd,
  SetMaterialParamCmd,
  SetParentCmd,
  ShapeKind,
  SoundId,
  SpawnCharacterCmd,
  SpawnCmd,
  StopSoundCmd,
  ThingCmd,
  PlaytestCmd,
  Vec3,
  EjectCharacterCmd,
  MachineCmd,
  MachineTuning,
  RideCmd,
  SeatedHands,
  SeatedMoveCmd,
  SeatedSide,
  SeatedTargetCmd,
} from './types';

/**
 * Round to f32.
 *
 * Every float in the WIT contract is an `f32`. The wasm boundary rounds on the
 * way out; direct mode would otherwise hand the engine full `f64` precision
 * and the two modes would drift apart. One `Math.fround` per assignment keeps
 * them bit-identical, and it is a single machine instruction.
 *
 * Writing into a `Float32Array` rounds the same way, which is why the two
 * `list<f32>` payloads are copied into pooled typed arrays instead.
 */
const f = Math.fround;

/** `Math.fround(0.5)`, the default body friction. Rounded once, not per call. */
const F32_HALF = f(0.5);

/** `Math.fround(0.05)`, the default linear and angular damping. */
const F32_DAMPING = f(0.05);

/**
 * Fresh zero vector.
 *
 * @returns A mutable `Vec3` at the origin.
 */
const v3 = (): Vec3 => ({ x: 0, y: 0, z: 0 });

/**
 * Fresh identity rotation.
 *
 * @returns A mutable `Quat`.
 */
const q4 = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

/**
 * Every command tag mapped to its pool index.
 *
 * Written out rather than derived so the compiler checks it: `Record` over the
 * `CommandTag` union rejects both a missing tag and one that is not in the WIT
 * variant. `packages/wasm-host/src/apply.test.ts` pins the same list from the
 * host side.
 *
 * @example
 * ```ts
 * import { TAG_ORDINAL } from 'gameable';
 *
 * console.log(TAG_ORDINAL['set-time-scale']); // 24
 * ```
 */
export const TAG_ORDINAL: Record<CommandTag, number> = {
  'add-vehicle': 60,
  'set-vehicle-input': 61,
  'reset-vehicle': 62,
  'remove-vehicle': 63,
  'pause-push': 64,
  'pause-pop': 65,
  'set-spot-light': 66,
  spawn: 0,
  despawn: 1,
  'set-asset': 2,
  'set-parent': 3,
  'set-anim': 4,
  'set-material-param': 5,
  'add-body': 6,
  'remove-body': 7,
  'set-body-transform': 8,
  'set-body-velocity': 9,
  'apply-impulse': 10,
  'set-body-enabled': 11,
  'move-character': 12,
  'spawn-character': 13,
  'set-character-state': 14,
  'set-clip-weights': 15,
  'set-expression': 16,
  'look-at': 17,
  say: 18,
  'play-sound': 19,
  'stop-sound': 20,
  'set-listener': 21,
  'load-asset': 22,
  'set-pointer-lock': 23,
  'set-time-scale': 24,
  conversation: 25,
  'hit-character': 26,
  'recover-character': 27,
  cutscene: 28,
  thing: 29,
  'set-character-motion': 30,
  'walk-character-to': 31,
  'stop-character-walk': 32,
  'do-character-action': 33,
  'cancel-character-action': 34,
  'face-character': 35,
  send: 36,
  'set-player-camera': 37,
  'set-player-hud': 38,
  'save-player-data': 39,
  'save-game-data': 40,
  exchange: 41,
  'set-player-entity': 42,
  playtest: 43,
  'add-joint': 44,
  'remove-joint': 45,
  'set-joint-motor': 46,
  'play-music': 47,
  'stop-music': 48,
  'set-music-layer': 49,
  'play-sound-on-beat': 50,
  'set-bus-fx': 51,
  'set-sound-occlusion': 52,
  effect: 53,
  'set-post': 54,
  'fight-state': 55,
  'fight-hit': 56,
  'fight-fall': 57,
  'fight-get-up': 58,
  'fight-camera': 59,
  'seated-move': 67,
  'stop-seated-move': 68,
  'seated-target': 69,
  'eject-character': 70,
  ride: 71,
  machine: 72,
};

/** Optional vectors owned by pooled payloads, retained even when absent. */
const makeSpotLight = (): SpotLightCmd => ({
  entity: 0,
  color: { x: 1, y: 1, z: 1 },
  intensity: 1,
  radius: 10,
  angle: 45,
  penumbra: 0,
  cameraAttached: false,
  enabled: true,
});
const effectTints = new WeakMap<EffectCmd, Vec3>();
const postVectors = new WeakMap<PostCmd, { tint: Vec3; fogColor: Vec3 }>();

/** @returns A fully shaped effect payload. */
const makeEffect = (): EffectCmd => {
  const c: EffectCmd = {
    action: 'play',
    effect: 0,
    preset: '',
    position: v3(),
    direction: v3(),
    entity: undefined,
    scale: 1,
    intensity: 1,
    tint: undefined,
  };
  effectTints.set(c, v3());
  return c;
};

/** @returns A fully shaped partial post payload. */
const makePost = (): PostCmd => {
  const c: PostCmd = {
    reset: false,
    bloom: undefined,
    bloomThreshold: undefined,
    bloomRadius: undefined,
    exposure: undefined,
    toneMapping: undefined,
    contrast: undefined,
    saturation: undefined,
    tint: undefined,
    vignette: undefined,
    fogColor: undefined,
    fogDensity: undefined,
  };
  postVectors.set(c, { tint: v3(), fogColor: v3() });
  return c;
};

/**
 * The pooled tint vector of an `effect` payload, made once per payload.
 *
 * @param c A pooled payload.
 * @returns Its tint vector.
 */
const tintOf = (c: EffectCmd): Vec3 => {
  let v = effectTints.get(c);
  if (v === undefined) {
    v = v3();
    effectTints.set(c, v);
  }
  return v;
};

/**
 * The pooled vectors of a `set-post` payload, made once per payload.
 *
 * @param c A pooled payload.
 * @returns Its tint and fog colour vectors.
 */
const postVectorsOf = (c: PostCmd): { tint: Vec3; fogColor: Vec3 } => {
  let v = postVectors.get(c);
  if (v === undefined) {
    v = { tint: v3(), fogColor: v3() };
    postVectors.set(c, v);
  }
  return v;
};

/**
 * Copy and round vector lanes into an owned vector.
 *
 * @param out Owned destination.
 * @param input Borrowed source.
 * @returns The destination.
 */
const copyVfxVec = (out: Vec3, input: Vec3): Vec3 => {
  out.x = f(input.x);
  out.y = f(input.y);
  out.z = f(input.z);
  return out;
};

/** How many pools a `CommandBuffer` holds. Computed once, at module scope. */
const TAG_COUNT = Object.keys(TAG_ORDINAL).length;

/** The weights a freshly minted clip/expression slot starts with. */
// componentize-qjs 0.4.4 copies empty typed arrays to dangling pointer 1,
// which is invalid for list<f32>. Ordinary arrays use the aligned list path.
const EMPTY_WEIGHTS: number[] = [];

/**
 * Build a `spawn` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSpawn = (): SpawnCmd => ({
  entity: 0,
  asset: undefined,
  position: v3(),
  rotation: q4(),
  scale: { x: 1, y: 1, z: 1 },
  parent: undefined,
  visible: true,
  name: undefined,
});

/**
 * Build a `set-asset` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetAsset = (): SetAssetCmd => ({ entity: 0, asset: undefined });

/**
 * Build a `set-parent` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetParent = (): SetParentCmd => ({
  entity: 0,
  parent: undefined,
  keepWorldTransform: false,
});

/**
 * Build a `set-anim` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetAnim = (): SetAnimCmd => ({
  entity: 0,
  clip: '',
  looping: false,
  speed: 1,
  fadeMs: 0,
  weight: 1,
});

/**
 * Build a `set-material-param` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetMaterialParam = (): SetMaterialParamCmd => ({
  entity: 0,
  name: '',
  value: { tag: 'scalar', val: 0 },
});

/**
 * Build an `add-body` payload.
 *
 * @returns A fully shaped payload carrying the rounded defaults.
 */
const makeAddBody = (): AddBodyCmd => ({
  body: 0,
  entity: 0,
  kind: 'dynamic',
  shape: { kind: 'box', halfExtents: v3(), asset: undefined },
  position: v3(),
  rotation: q4(),
  mass: 1,
  friction: F32_HALF,
  restitution: 0,
  linearDamping: F32_DAMPING,
  angularDamping: F32_DAMPING,
  layer: {},
  mask: {},
  flags: {},
});

/**
 * Build a `set-body-transform` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetBodyTransform = (): SetBodyTransformCmd => ({
  body: 0,
  position: v3(),
  rotation: q4(),
  teleport: false,
});

/**
 * A pooled `set-body-velocity` payload.
 *
 * WIT makes `linear` an `option<vec3>`; the pool always owns one, so the
 * setter can write through it without a null check or a fresh vector.
 */
type PooledSetBodyVelocity = SetBodyVelocityCmd & { linear: Vec3 };

/**
 * Build a `set-body-velocity` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetBodyVelocity = (): PooledSetBodyVelocity => ({
  body: 0,
  linear: v3(),
  angular: undefined,
});

/**
 * Build an `apply-impulse` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeApplyImpulse = (): ApplyImpulseCmd => ({
  body: 0,
  impulse: v3(),
  atPoint: undefined,
});

/**
 * Build a `set-body-enabled` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetBodyEnabled = (): SetBodyEnabledCmd => ({ body: 0, enabled: true });

/**
 * Build a `move-character` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeMoveCharacter = (): MoveCharacterCmd => ({
  body: 0,
  desiredVelocity: v3(),
  jump: false,
  crouch: false,
  maxSlopeDeg: 45,
});

/**
 * Build a `spawn-character` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSpawnCharacter = (): SpawnCharacterCmd => ({
  entity: 0,
  bundle: 0,
  position: v3(),
  rotation: q4(),
});

/**
 * Build a `set-character-state` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetCharacterState = (): SetCharacterStateCmd => ({
  entity: 0,
  state: 'idle',
  velocity: v3(),
  grounded: true,
});

/**
 * Build a `set-clip-weights` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetClipWeights = (): SetClipWeightsCmd => ({
  entity: 0,
  clips: [],
  weights: EMPTY_WEIGHTS,
  timeScale: 1,
});

/**
 * Build a `set-expression` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetExpression = (): SetExpressionCmd => ({
  entity: 0,
  space: 'arkit52',
  weights: EMPTY_WEIGHTS,
});

/**
 * Build a `look-at` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeLookAt = (): LookAtCmd => ({ entity: 0, target: undefined, weight: 1 });

/**
 * Build a `say` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeConversation = (): ConversationCmd => ({
  entity: 0,
  action: 'end',
  character: '',
  text: '',
});

const makeSay = (): SayCmd => ({ entity: 0, text: '', audio: undefined, visemes: undefined });

/** The four strengths without a number, shared by every `hit-character` (never mutated). */
const HIT_SMALL: HitStrength = Object.freeze({ tag: 'small' });
const HIT_BIG: HitStrength = Object.freeze({ tag: 'big' });
const HIT_SHOT: HitStrength = Object.freeze({ tag: 'shot' });
const HIT_BIG_SHOT: HitStrength = Object.freeze({ tag: 'big-shot' });

/** Optional points owned by pooled fight payloads, retained even when absent. */
const fightPoints = new WeakMap<FightStateCmd, { look: Vec3; aim: Vec3 }>();

/** @returns A fully shaped fight-state payload, its base and strike owned by the slot. */
const makeFightState = (): FightStateCmd => {
  const c: FightStateCmd = {
    entity: 0,
    on: true,
    place: v3(),
    yaw: 0,
    base: {
      name: '',
      looped: false,
      rate: 1,
      fade: 0,
      hold: -1,
      start: -1,
      end: -1,
      frames: -1,
      upper: '',
    },
    crouched: false,
    guardUp: false,
    fists: '',
    mirrored: false,
    facing: 1,
    grounded: true,
    crouch: false,
    guard: 0,
    posture: true,
    look: undefined,
    lookWeight: 0,
    strike: { id: '', frame: 0, speed: 1, extra: 0, aim: undefined, aimWeight: 0 },
    turning: 0,
    frozen: false,
    held: false,
    bounce: 0,
    target: 0,
    reach: 0,
    bulk: 1,
    blend: -1,
    arc: -1,
    jumpDir: 0,
    flip: false,
    squash: 0,
    pitch: 0,
    squashReset: false,
    recoil: 0,
    anchor: 0,
    turnTo: 0,
    reset: false,
  };
  fightPoints.set(c, { look: v3(), aim: v3() });
  return c;
};

/** @returns A fully shaped fight-hit payload. */
const makeFightHit = (): FightHitCmd => ({
  entity: 0,
  zone: 0,
  k: 0,
  side: 0,
  rising: false,
  leg: 1,
  dir: 1,
  turn: 0,
  reaction: '',
  reactionAmount: 0,
  reactionFrames: 0,
  stagger: false,
  staggerSide: 0,
  staggerUp: 0,
  blocked: false,
  throws: false,
});

/** @returns A fully shaped fight-fall payload. */
const makeFightFall = (): FightFallCmd => ({
  entity: 0,
  velocity: v3(),
  spin: 0,
  turn: 0,
  kick: false,
});

/** @returns A fully shaped fight-get-up payload. */
const makeFightGetUp = (): FightGetUpCmd => ({ entity: 0, quick: false });

/** @returns A fully shaped fight-camera payload. */
const makeFightCamera = (): FightCameraCmd => ({
  on: false,
  a: 0,
  b: 0,
  closeUp: 0,
  wideFor: 0,
  shake: 0,
  hero: 0,
  openFloor: true,
  half: 5,
  ropeLine: 4.25,
  sides: 8,
});

/**
 * Build a `hit-character` payload, its push strength owned by the slot.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeHitCharacter = (): HitCharacterCmd => ({
  entity: 0,
  at: v3(),
  direction: v3(),
  strength: { tag: 'push', val: 0 },
});

/**
 * Build a `seated-move` payload.
 *
 * @returns A fully shaped, zeroed payload (no target).
 */
const makeSeatedMove = (): SeatedMoveCmd => ({
  entity: 0,
  move: '',
  side: 'either',
  rate: 0,
  hands: 'performed',
  hold: false,
});

/**
 * Build a `seated-target` payload.
 *
 * @returns A fully shaped payload (no target).
 */
const makeSeatedTarget = (): SeatedTargetCmd => ({ entity: 0 });

/**
 * Build an `eject-character` payload.
 *
 * @returns A fully shaped, zeroed payload (no centre).
 */
const makeEjectCharacter = (): EjectCharacterCmd => ({ entity: 0, linear: v3(), angular: v3() });

/**
 * Build a `ride` payload.
 *
 * @returns A fully shaped, zeroed payload (no shift, no rest).
 */
const makeRide = (): RideCmd => ({ thing: 0, entity: 0, fitKnees: false });

/**
 * Build a `set-character-motion` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetCharacterMotion = (): SetCharacterMotionCmd => ({
  entity: 0,
  on: true,
  set: undefined,
  carry: true,
  responsiveness: -1,
  naturalness: -1,
  stop: undefined,
});

/**
 * Build a `walk-character-to` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeWalkCharacterTo = (): WalkCharacterToCmd => ({
  entity: 0,
  target: v3(),
  facing: undefined,
  pace: 0,
  quick: false,
  stop: undefined,
  start: undefined,
});

/**
 * Build a `face-character` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeFaceCharacter = (): FaceCharacterCmd => ({ entity: 0, facing: 0, quick: false });

/**
 * Build a `do-character-action` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeDoCharacterAction = (): DoCharacterActionCmd => ({
  entity: 0,
  action: '',
  object: undefined,
  plain: false,
});

/**
 * Build a `cutscene` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeCutscene = (): CutsceneCmd => ({
  action: 'play',
  asset: 0,
  fadeInMs: 0,
  fadeOutMs: 0,
  skippable: true,
  pause: true,
});

/**
 * Build a `thing` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeThing = (): ThingCmd => ({ action: 'push', thing: 0, vector: v3() });
const makeMachine = (): MachineCmd => ({
  thing: 0,
  surface: 1,
  balanced: true,
  playerDriven: false,
  mayReverse: true,
  boost: 0,
  boostSeconds: 0,
  gripScale: 1,
  gripSeconds: 0,
  powerOffSeconds: 0,
});

/**
 * Build a `playtest` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makePlaytest = (): PlaytestCmd => ({
  kind: '',
  value: 0,
  entity: 0,
  position: undefined,
  note: '',
});

/**
 * Build a `play-sound` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makePlaySound = (): PlaySoundCmd => ({
  sound: 0,
  asset: 0,
  entity: undefined,
  position: undefined,
  volume: 1,
  pitch: 1,
  looping: false,
  bus: 'sfx',
});

/**
 * Build a `stop-sound` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeStopSound = (): StopSoundCmd => ({ sound: 0, fadeMs: 0 });

/**
 * Build a `set-listener` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeSetListener = (): SetListenerCmd => ({
  position: v3(),
  rotation: q4(),
  velocity: v3(),
});

/**
 * Build a `load-asset` payload.
 *
 * @returns A fully shaped, zeroed payload.
 */
const makeLoadAsset = (): LoadAssetCmd => ({ asset: 0, priority: 0 });

/** Build a pooled play-music payload.
 *
 * @returns A fresh slot.
 */
const makePlayMusicCmd = (): PlayMusicCmd => ({
  tracks: [],
  stems: [],
  stemGains: [],
  bpm: 0,
  beatsPerBar: 4,
  firstBeat: 0,
  fadeMs: 0,
  start: 'now',
  looping: false,
  volume: 1,
});
/** Build a pooled set-music-layer payload.
 *
 * @returns A fresh slot.
 */
const makeSetMusicLayerCmd = (): SetMusicLayerCmd => ({ layer: 0, gain: 1, fadeMs: 0 });
/** Build a pooled play-sound-on-beat payload.
 *
 * @returns A fresh slot.
 */
const makePlaySoundOnBeatCmd = (): PlaySoundOnBeatCmd => ({
  sound: 0,
  asset: 0,
  quantize: 'beat',
  subdivision: 1,
  volume: 1,
  bus: 'sfx',
});
/** Build a pooled set-bus-fx payload.
 *
 * @returns A fresh slot.
 */
const makeSetBusFxCmd = (): SetBusFxCmd => ({
  bus: 'sfx',
  preset: 'dry',
  reverb: undefined,
  lowpassHz: undefined,
  highpassHz: undefined,
  compressor: undefined,
  fadeMs: 0,
});
/** Build a pooled set-sound-occlusion payload.
 *
 * @returns A fresh slot.
 */
const makeSetSoundOcclusionCmd = (): SetSoundOcclusionCmd => ({ sound: 0, amount: 0, fadeMs: 0 });

let poolObjects = 0;

/**
 * Total pooled command slots created since the module loaded.
 *
 * Tests assert this stops growing once a game reaches its steady state.
 *
 * @returns The number of slots ever allocated.
 *
 * @example
 * ```ts
 * const before = commandPoolSize();
 * for (let i = 0; i < 100; i += 1) guest.tick(input);
 * console.log(commandPoolSize() === before); // true, in a steady state
 * ```
 */
export function commandPoolSize(): number {
  return poolObjects;
}

/** A material value holder the pool owns, so the guest's object is not kept. */
type ColorValue = Extract<MaterialValue, { tag: 'color' }>;
/** A material value holder the pool owns, so the guest's object is not kept. */
type VectorValue = Extract<MaterialValue, { tag: 'vector' }>;

const makeAddJoint = (): AddJointCmd => ({
  joint: 0,
  kind: 'fixed',
  bodyA: 0,
  bodyB: undefined,
  anchor: v3(),
  anchorB: undefined,
  axis: v3(),
  limitMin: 1,
  limitMax: 0,
  spring: undefined,
  maxFriction: 0,
  axes: [],
});
const makeJointMotor = (): SetJointMotorCmd => ({
  joint: 0,
  axis: 0,
  mode: 'off',
  target: 0,
  maxForce: 0,
});

const makeVehicleInput = (): SetVehicleInputCmd => ({
  body: 0,
  controls: { throttle: 0, steer: 0, brake: 0, handbrake: 0 },
  gripScale: 1,
});
const makeVehicleReset = (): ResetVehicleCmd => ({ body: 0, position: v3(), rotation: q4() });
const makeVehicleAdd = (): AddVehicleCmd => ({
  body: 0,
  settings: {} as AddVehicleCmd['settings'],
  initialState: makeVehicleState(),
});
/** Copy structural settings into pooled arrays and records, rounding every float. */
export function copyVehicleSettings(to: object, from: object): void {
  const dst = to as Record<string, unknown>,
    src = from as Record<string, unknown>;
  for (const key in src) {
    const value = src[key];
    if (typeof value === 'number') dst[key] = f(value);
    else if (typeof value === 'object' && value !== null) {
      if (dst[key] === undefined) dst[key] = Array.isArray(value) ? [] : {};
      copyVehicleSettings(dst[key] as object, value);
      if (Array.isArray(value)) (dst[key] as unknown[]).length = value.length;
    } else dst[key] = value;
  }
}
/** Builds and owns one frame's `commands` list. */
export class CommandBuffer {
  /** Attach handling to an existing dynamic body. */
  addVehicle(
    body: number,
    settings: AddVehicleCmd['settings'],
    initialState: AddVehicleCmd['initialState'],
  ): void {
    const c = this.take('add-vehicle', makeVehicleAdd);
    c.body = body;
    copyVehicleSettings(c.settings, settings);
    copyVehicleState(c.initialState, initialState);
  }
  /** Queue one step of controls in pooled storage. */
  setVehicleInput(body: number, controls: SetVehicleInputCmd['controls'], gripScale: number): void {
    const c = this.take('set-vehicle-input', makeVehicleInput);
    c.body = body;
    c.gripScale = f(Math.max(0, Math.min(1, gripScale)));
    c.controls.throttle = f(Math.max(-1, Math.min(1, controls.throttle)));
    c.controls.steer = f(Math.max(-1, Math.min(1, controls.steer)));
    c.controls.brake = f(Math.max(0, Math.min(1, controls.brake)));
    c.controls.handbrake = f(Math.max(0, Math.min(1, controls.handbrake)));
  }
  /** Reset all handling history and teleport the chassis. */
  resetVehicle(body: number, position: Vec3, rotation: Quat): void {
    const c = this.take('reset-vehicle', makeVehicleReset);
    c.body = body;
    c.position.x = f(position.x);
    c.position.y = f(position.y);
    c.position.z = f(position.z);
    c.rotation.x = f(rotation.x);
    c.rotation.y = f(rotation.y);
    c.rotation.z = f(rotation.z);
    c.rotation.w = f(rotation.w);
  }
  /** Detach handling, leaving the body alive. */
  removeVehicle(body: number): void {
    this.takePrimitive('remove-vehicle', body);
  }

  /** The list handed to the host. Reused every frame; never retain it. */
  readonly list: Command[] = [];

  /** One slot array per tag, indexed by `TAG_ORDINAL`. */
  private readonly slots: Command[][] = [];

  /** Next free slot per tag. `reset()` is one `fill(0)` over this. */
  private readonly cursors = new Int32Array(TAG_COUNT);

  /** Index of the slot the last `take` handed out, for the side stashes. */
  private slot = 0;

  /** Per-slot `look-at` targets, so releasing one does not drop the object. */
  private readonly lookTargets: Vec3[] = [];

  /** Per-slot `set-body-velocity` angular vectors. */
  private readonly angulars: Vec3[] = [];

  /** Per-slot `apply-impulse` application points. */
  private readonly impulsePoints: Vec3[] = [];

  /** Per-slot `playtest` positions. */
  private readonly playtestPoints: Vec3[] = [];

  /** Per-slot `set-clip-weights` storage. */
  private readonly clipWeights: Float32Array[] = [];

  /** Per-slot `set-expression` storage. */
  private readonly expressionWeights: Float32Array[] = [];

  /** Per-slot `hit-character` push strengths, so a push allocates nothing. */
  private readonly pushStrengths: { tag: 'push'; val: number }[] = [];
  /** Per-slot point records of the seat commands' optional points, written in place. */
  private readonly seatedPoints: Vec3[] = [];
  private readonly targetPoints: Vec3[] = [];
  private readonly centrePoints: Vec3[] = [];
  private readonly shiftPoints: Vec3[] = [];
  private readonly restPoints: Vec3[] = [];
  /** Per `do-character-action` slot, its own object record. */
  private readonly actionObjects: ActionObject[] = [];

  private readonly jointExtras: {
    anchorB: Vec3;
    spring: { frequency: number; damping: number };
    axes: JointAxis[];
  }[] = [];

  constructor() {
    for (let i = 0; i < TAG_COUNT; i += 1) this.slots.push([]);
  }

  /**
   * Rewind for a new frame. Keeps every pooled object alive.
   *
   * @returns Nothing.
   */
  reset(): void {
    this.list.length = 0;
    this.cursors.fill(0);
  }

  /**
   * Take the next pooled slot for a tag, appending it to the frame list.
   *
   * @param tag The command tag.
   * @param make Module-const factory for a fully shaped payload, called only
   *   when the pool has to grow.
   *
   * @returns The payload to mutate. Every field must be written: the slot
   *   still holds whatever the last command with this tag left behind.
   */
  protected take<T>(tag: CommandTag, make: () => T): T {
    const ordinal = TAG_ORDINAL[tag];
    // `noUncheckedIndexedAccess` is off, so read through a view that admits
    // the gap rather than annotating the binding (which control flow narrows).
    const slots = this.slots[ordinal] as (Command | undefined)[];
    const at = this.cursors[ordinal];
    let slot = slots[at];
    if (slot === undefined) {
      slot = { tag, val: make() } as Command;
      slots[at] = slot;
      poolObjects += 1;
    }
    this.cursors[ordinal] = at + 1;
    this.slot = at;
    this.list.push(slot);
    return slot.val as T;
  }

  /**
   * Append a command whose payload is a bare primitive.
   *
   * @param tag The command tag.
   * @param val The primitive payload.
   * @returns Nothing.
   */
  private takePrimitive(tag: CommandTag, val: number | boolean | string): void {
    const ordinal = TAG_ORDINAL[tag];
    const slots = this.slots[ordinal] as (Command | undefined)[];
    const at = this.cursors[ordinal];
    let slot = slots[at];
    if (slot === undefined) {
      slot = { tag, val } as Command;
      slots[at] = slot;
      poolObjects += 1;
    }
    (slot as { val: number | boolean | string }).val = val;
    this.cursors[ordinal] = at + 1;
    this.slot = at;
    this.list.push(slot);
  }

  /**
   * The pooled vector for the slot `take` just handed out.
   *
   * @param store The per-slot stash.
   * @param slot The slot index.
   * @returns A vector only this slot uses, so two commands never share one.
   */
  private vecFor(store: Vec3[], slot: number): Vec3 {
    let vec = store[slot] as Vec3 | undefined;
    if (vec === undefined) {
      vec = v3();
      store[slot] = vec;
    }
    return vec;
  }

  /**
   * The pooled `list<f32>` storage for the slot `take` just handed out.
   *
   * Writing a float into a `Float32Array` rounds it exactly as the wasm
   * boundary does, so copying here is what keeps direct mode bit-identical —
   * and it means the host never retains a guest-owned array.
   *
   * @param store The per-slot stash.
   * @param slot The slot index.
   * @param length How many floats the command carries.
   * @returns An array of exactly `length` floats, reused while the length
   *   holds steady.
   */
  private weightsFor(store: Float32Array[], slot: number, length: number): Float32Array | number[] {
    if (length === 0) return EMPTY_WEIGHTS;
    let buf = store[slot] as Float32Array | undefined;
    if (buf === undefined || buf.length !== length) {
      buf = new Float32Array(length);
      store[slot] = buf;
    }
    return buf;
  }

  /**
   * Create an entity in the host scene.
   *
   * @param entity Guest-minted entity id.
   * @param asset Renderable asset handle, or `undefined` for a bare node.
   * @param px Position x.
   * @param py Position y.
   * @param pz Position z.
   * @param qx Rotation x.
   * @param qy Rotation y.
   * @param qz Rotation z.
   * @param qw Rotation w.
   * @param sx Scale x.
   * @param sy Scale y.
   * @param sz Scale z.
   * @param name Debug label.
   * @returns Nothing.
   */
  spawn(
    entity: Entity,
    asset: number | undefined,
    px: number,
    py: number,
    pz: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    sx: number,
    sy: number,
    sz: number,
    name?: string,
  ): void {
    const c = this.take<SpawnCmd>('spawn', makeSpawn);
    c.entity = entity;
    c.asset = asset === 0 ? undefined : asset;
    c.position.x = f(px);
    c.position.y = f(py);
    c.position.z = f(pz);
    c.rotation.x = f(qx);
    c.rotation.y = f(qy);
    c.rotation.z = f(qz);
    c.rotation.w = f(qw);
    c.scale.x = f(sx);
    c.scale.y = f(sy);
    c.scale.z = f(sz);
    c.parent = undefined;
    c.visible = true;
    c.name = name;
  }

  /**
   * Destroy an entity in the host scene.
   *
   * @param entity Entity id.
   * @returns Nothing.
   */
  despawn(entity: Entity): void {
    this.takePrimitive('despawn', entity);
  }

  /**
   * Attach or detach a renderable.
   *
   * @param entity Entity id.
   * @param asset Asset handle, or `undefined` to detach.
   * @returns Nothing.
   */
  setAsset(entity: Entity, asset: number | undefined): void {
    const c = this.take<SetAssetCmd>('set-asset', makeSetAsset);
    c.entity = entity;
    c.asset = asset === 0 ? undefined : asset;
  }

  /**
   * Reparent an entity.
   *
   * @param entity Entity id.
   * @param parent New parent, or `undefined` for the scene root.
   * @param keepWorldTransform Preserve the world transform across the move.
   * @returns Nothing.
   */
  setParent(entity: Entity, parent: Entity | undefined, keepWorldTransform: boolean): void {
    const c = this.take<SetParentCmd>('set-parent', makeSetParent);
    c.entity = entity;
    c.parent = parent === 0 ? undefined : parent;
    c.keepWorldTransform = keepWorldTransform;
  }

  /**
   * Play or cross-fade a clip.
   *
   * @param entity Entity id.
   * @param clip Clip name inside the entity's asset.
   * @param looping Loop the clip.
   * @param speed Playback rate multiplier.
   * @param fadeMs Cross-fade duration in milliseconds.
   * @param weight Target layer weight in 0..1.
   * @returns Nothing.
   */
  setAnim(
    entity: Entity,
    clip: string,
    looping: boolean,
    speed: number,
    fadeMs: number,
    weight: number,
  ): void {
    const c = this.take<SetAnimCmd>('set-anim', makeSetAnim);
    c.entity = entity;
    c.clip = clip;
    c.looping = looping;
    c.speed = f(speed);
    c.fadeMs = f(fadeMs);
    c.weight = f(weight);
  }

  /**
   * Set one material uniform.
   *
   * The value is copied into a pooled holder, rounded to f32: the host never
   * sees the guest's own object, and a colour built inline costs nothing after
   * the first frame. Only a slot that changes variant allocates.
   *
   * @param entity Entity id.
   * @param name Uniform name.
   * @param value The value variant.
   * @returns Nothing.
   */
  setMaterialParam(entity: Entity, name: string, value: MaterialValue): void {
    const c = this.take<SetMaterialParamCmd>('set-material-param', makeSetMaterialParam);
    c.entity = entity;
    c.name = name;
    const held = c.value;
    switch (value.tag) {
      case 'scalar': {
        if (held.tag === 'scalar') held.val = f(value.val);
        else c.value = { tag: 'scalar', val: f(value.val) };
        break;
      }
      case 'boolean': {
        if (held.tag === 'boolean') held.val = value.val;
        else c.value = { tag: 'boolean', val: value.val };
        break;
      }
      case 'texture': {
        if (held.tag === 'texture') held.val = value.val;
        else c.value = { tag: 'texture', val: value.val };
        break;
      }
      case 'color': {
        let holder: ColorValue;
        if (held.tag === 'color') holder = held;
        else {
          holder = { tag: 'color', val: { r: 0, g: 0, b: 0, a: 1 } };
          c.value = holder;
        }
        holder.val.r = f(value.val.r);
        holder.val.g = f(value.val.g);
        holder.val.b = f(value.val.b);
        holder.val.a = f(value.val.a);
        break;
      }
      default: {
        let holder: VectorValue;
        if (held.tag === 'vector') holder = held;
        else {
          holder = { tag: 'vector', val: v3() };
          c.value = holder;
        }
        holder.val.x = f(value.val.x);
        holder.val.y = f(value.val.y);
        holder.val.z = f(value.val.z);
        break;
      }
    }
  }

  /**
   * Create a rigid body or character controller.
   *
   * @param body Guest-minted body id.
   * @param entity Entity the body drives.
   * @param kind Body class.
   * @param shape Collision shape family.
   * @param hx Half-extent / radius lane 0.
   * @param hy Half-extent / half-height lane 1.
   * @param hz Half-extent lane 2.
   * @param px Position x.
   * @param py Position y.
   * @param pz Position z.
   * @param mass Kilograms; ignored for fixed and kinematic bodies.
   * @param layer What this body is.
   * @param mask What this body collides with.
   * @param flags Per-body switches.
   * @returns The payload, so the caller can tune friction and damping. Round
   *   anything written onto it with `Math.fround`.
   */
  addBody(
    body: BodyId,
    entity: Entity,
    kind: BodyKind,
    shape: ShapeKind,
    hx: number,
    hy: number,
    hz: number,
    px: number,
    py: number,
    pz: number,
    mass: number,
    layer: CollisionLayers,
    mask: CollisionLayers,
    flags: BodyFlags,
  ): AddBodyCmd {
    const c = this.take<AddBodyCmd>('add-body', makeAddBody);
    c.body = body;
    c.entity = entity;
    c.kind = kind;
    c.shape.kind = shape;
    c.shape.halfExtents.x = f(hx);
    c.shape.halfExtents.y = f(hy);
    c.shape.halfExtents.z = f(hz);
    c.shape.asset = undefined;
    c.position.x = f(px);
    c.position.y = f(py);
    c.position.z = f(pz);
    c.rotation.x = 0;
    c.rotation.y = 0;
    c.rotation.z = 0;
    c.rotation.w = 1;
    c.mass = f(mass);
    c.friction = F32_HALF;
    c.restitution = 0;
    c.linearDamping = F32_DAMPING;
    c.angularDamping = F32_DAMPING;
    c.layer = layer;
    c.mask = mask;
    c.flags = flags;
    c.overlapMask = undefined;
    return c;
  }

  /**
   * Destroy a body.
   *
   * @param body Body id.
   * @returns Nothing.
   */
  removeBody(body: BodyId): void {
    this.takePrimitive('remove-body', body);
  }

  /**
   * Move a body directly.
   *
   * @param body Body id.
   * @param px Position x.
   * @param py Position y.
   * @param pz Position z.
   * @param qx Rotation x.
   * @param qy Rotation y.
   * @param qz Rotation z.
   * @param qw Rotation w.
   * @param teleport Clear velocities and skip interpolation.
   * @returns Nothing.
   */
  setBodyTransform(
    body: BodyId,
    px: number,
    py: number,
    pz: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    teleport: boolean,
  ): void {
    const c = this.take<SetBodyTransformCmd>('set-body-transform', makeSetBodyTransform);
    c.body = body;
    c.position.x = f(px);
    c.position.y = f(py);
    c.position.z = f(pz);
    c.rotation.x = f(qx);
    c.rotation.y = f(qy);
    c.rotation.z = f(qz);
    c.rotation.w = f(qw);
    c.teleport = teleport;
  }

  /**
   * Queue a joint in boundary units (radians and metres).
   *
   * @param args Joint command, copied into a pooled slot.
   */
  addJoint(args: AddJointCmd): void {
    const c = this.take<AddJointCmd>('add-joint', makeAddJoint);
    let extra = this.jointExtras[this.slot] as (typeof this.jointExtras)[number] | undefined;
    if (extra === undefined) {
      extra = {
        anchorB: v3(),
        spring: { frequency: 0, damping: 0 },
        axes: Array.from({ length: 6 }, () => ({ mode: 'free', min: 0, max: 0 })),
      };
      this.jointExtras[this.slot] = extra;
    }
    c.joint = args.joint;
    c.kind = args.kind;
    c.bodyA = args.bodyA;
    c.bodyB = args.bodyB;
    c.anchor.x = f(args.anchor.x);
    c.anchor.y = f(args.anchor.y);
    c.anchor.z = f(args.anchor.z);
    c.axis.x = f(args.axis.x);
    c.axis.y = f(args.axis.y);
    c.axis.z = f(args.axis.z);
    c.limitMin = f(args.limitMin);
    c.limitMax = f(args.limitMax);
    c.maxFriction = f(args.maxFriction);
    c.anchorB = undefined;
    if (args.anchorB !== undefined) {
      extra.anchorB.x = f(args.anchorB.x);
      extra.anchorB.y = f(args.anchorB.y);
      extra.anchorB.z = f(args.anchorB.z);
      c.anchorB = extra.anchorB;
    }
    c.spring = undefined;
    if (args.spring !== undefined) {
      extra.spring.frequency = f(args.spring.frequency);
      extra.spring.damping = f(args.spring.damping);
      c.spring = extra.spring;
    }
    const axes = c.axes as JointAxis[];
    axes.length = args.axes.length;
    for (let i = 0; i < args.axes.length; i += 1) {
      const src = args.axes[i];
      const dst = extra.axes[i];
      dst.mode = src.mode;
      dst.min = f(src.min);
      dst.max = f(src.max);
      axes[i] = dst;
    }
  }

  /**
   * Queue joint removal.
   *
   * @param joint Guest-minted joint id.
   */
  removeJoint(joint: number): void {
    this.takePrimitive('remove-joint', joint);
  }

  /**
   * Queue a motor command in boundary units.
   *
   * @param joint Joint id.
   * @param axis Axis index.
   * @param mode Motor mode.
   * @param target Radians or metres, per second for velocity mode.
   * @param maxForce Force or torque limit.
   */
  setJointMotor(
    joint: number,
    axis: number,
    mode: MotorMode,
    target: number,
    maxForce: number,
  ): void {
    const c = this.take<SetJointMotorCmd>('set-joint-motor', makeJointMotor);
    c.joint = joint;
    c.axis = axis;
    c.mode = mode;
    c.target = f(target);
    c.maxForce = f(maxForce);
  }

  /**
   * Overwrite a body's velocity.
   *
   * @param body Body id.
   * @param x Linear x.
   * @param y Linear y.
   * @param z Linear z.
   * @param ax Angular x, radians per second. Omit to leave spin alone.
   * @param ay Angular y.
   * @param az Angular z.
   * @returns Nothing.
   */
  setBodyVelocity(
    body: BodyId,
    x: number,
    y: number,
    z: number,
    ax?: number,
    ay?: number,
    az?: number,
  ): void {
    const c = this.take<PooledSetBodyVelocity>('set-body-velocity', makeSetBodyVelocity);
    const slot = this.slot;
    c.body = body;
    c.linear.x = f(x);
    c.linear.y = f(y);
    c.linear.z = f(z);
    if (ax === undefined) {
      c.angular = undefined;
      return;
    }
    const angular = this.vecFor(this.angulars, slot);
    angular.x = f(ax);
    angular.y = f(ay ?? 0);
    angular.z = f(az ?? 0);
    c.angular = angular;
  }

  /**
   * Apply a one-shot impulse.
   *
   * @param body Body id.
   * @param x Impulse x.
   * @param y Impulse y.
   * @param z Impulse z.
   * @param atX World-space application point x. Omit for the centre of mass.
   * @param atY Application point y.
   * @param atZ Application point z.
   * @returns Nothing.
   */
  applyImpulse(
    body: BodyId,
    x: number,
    y: number,
    z: number,
    atX?: number,
    atY?: number,
    atZ?: number,
  ): void {
    const c = this.take<ApplyImpulseCmd>('apply-impulse', makeApplyImpulse);
    const slot = this.slot;
    c.body = body;
    c.impulse.x = f(x);
    c.impulse.y = f(y);
    c.impulse.z = f(z);
    if (atX === undefined) {
      c.atPoint = undefined;
      return;
    }
    const at = this.vecFor(this.impulsePoints, slot);
    at.x = f(atX);
    at.y = f(atY ?? 0);
    at.z = f(atZ ?? 0);
    c.atPoint = at;
  }

  /**
   * Enable or disable a body in the broad phase.
   *
   * @param body Body id.
   * @param enabled Whether the body participates.
   * @returns Nothing.
   */
  setBodyEnabled(body: BodyId, enabled: boolean): void {
    const c = this.take<SetBodyEnabledCmd>('set-body-enabled', makeSetBodyEnabled);
    c.body = body;
    c.enabled = enabled;
  }

  /**
   * Drive a character body for one step.
   *
   * @param body Body id of a `character` body.
   * @param vx Desired velocity x.
   * @param vy Desired velocity y.
   * @param vz Desired velocity z.
   * @param jump Request a jump this step.
   * @param crouch Request a crouch this step.
   * @param maxSlopeDeg Maximum walkable slope in degrees.
   * @returns Nothing.
   */
  moveCharacter(
    body: BodyId,
    vx: number,
    vy: number,
    vz: number,
    jump: boolean,
    crouch: boolean,
    maxSlopeDeg: number,
  ): void {
    const c = this.take<MoveCharacterCmd>('move-character', makeMoveCharacter);
    c.body = body;
    c.desiredVelocity.x = f(vx);
    c.desiredVelocity.y = f(vy);
    c.desiredVelocity.z = f(vz);
    c.jump = jump;
    c.crouch = crouch;
    c.maxSlopeDeg = f(maxSlopeDeg);
  }

  /**
   * Instantiate a splat character bundle.
   *
   * @param entity Guest-minted entity id.
   * @param bundle Character bundle asset handle.
   * @param px Position x.
   * @param py Position y.
   * @param pz Position z.
   * @param qx Rotation x.
   * @param qy Rotation y.
   * @param qz Rotation z.
   * @param qw Rotation w.
   * @returns Nothing.
   */
  spawnCharacter(
    entity: Entity,
    bundle: number,
    px: number,
    py: number,
    pz: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
  ): void {
    const c = this.take<SpawnCharacterCmd>('spawn-character', makeSpawnCharacter);
    c.entity = entity;
    c.bundle = bundle;
    c.position.x = f(px);
    c.position.y = f(py);
    c.position.z = f(pz);
    c.rotation.x = f(qx);
    c.rotation.y = f(qy);
    c.rotation.z = f(qz);
    c.rotation.w = f(qw);
  }

  /**
   * Drive a character's locomotion state machine.
   *
   * @param entity Entity id.
   * @param state State name, for example `'idle' | 'walk' | 'run'`.
   * @param vx Velocity x.
   * @param vy Velocity y.
   * @param vz Velocity z.
   * @param grounded Whether the character is on the ground.
   * @param facing Optional held world yaw, radians.
   * @returns Nothing.
   */
  setCharacterState(
    entity: Entity,
    state: string,
    vx: number,
    vy: number,
    vz: number,
    grounded: boolean,
    facing?: number,
  ): void {
    const c = this.take<SetCharacterStateCmd>('set-character-state', makeSetCharacterState);
    c.entity = entity;
    c.state = state;
    c.velocity.x = f(vx);
    c.velocity.y = f(vy);
    c.velocity.z = f(vz);
    c.grounded = grounded;
    c.facing = facing === undefined ? undefined : f(facing);
  }

  /**
   * Set explicit per-clip weights.
   *
   * @param entity Entity id.
   * @param clips Clip names.
   * @param weights Positional weights; must match `clips` in length. Copied
   *   into pooled storage, so the caller may reuse its own array freely.
   *
   * @param timeScale Playback rate for the whole layer.
   * @returns Nothing.
   */
  setClipWeights(
    entity: Entity,
    clips: readonly string[],
    weights: readonly number[] | Float32Array,
    timeScale: number,
  ): void {
    const c = this.take<SetClipWeightsCmd>('set-clip-weights', makeSetClipWeights);
    const slot = this.slot;
    c.entity = entity;
    c.clips = clips;
    const n = weights.length;
    const buf = this.weightsFor(this.clipWeights, slot, n);
    for (let i = 0; i < n; i += 1) buf[i] = weights[i] ?? 0;
    c.weights = buf;
    c.timeScale = f(timeScale);
  }

  /**
   * Set facial expression coefficients.
   *
   * @param entity Entity id.
   * @param space Coordinate space the weights are in.
   * @param weights Coefficients; length must match the space. Copied into
   *   pooled storage, so the caller may reuse its own array freely.
   *
   * @returns Nothing.
   */
  setExpression(
    entity: Entity,
    space: ExpressionSpace,
    weights: readonly number[] | Float32Array,
  ): void {
    const c = this.take<SetExpressionCmd>('set-expression', makeSetExpression);
    const slot = this.slot;
    c.entity = entity;
    c.space = space;
    const n = weights.length;
    const buf = this.weightsFor(this.expressionWeights, slot, n);
    for (let i = 0; i < n; i += 1) buf[i] = weights[i] ?? 0;
    c.weights = buf;
  }

  /**
   * Aim a character's head and eyes.
   *
   * @param entity Entity id.
   * @param target World-space point, or `null` to release the look-at.
   * @param weight Blend weight in 0..1.
   * @returns Nothing.
   */
  lookAt(entity: Entity, target: Vec3 | null, weight: number): void {
    const c = this.take<LookAtCmd>('look-at', makeLookAt);
    const slot = this.slot;
    c.entity = entity;
    if (target === null) {
      c.target = undefined;
    } else {
      const t = this.vecFor(this.lookTargets, slot);
      t.x = f(target.x);
      t.y = f(target.y);
      t.z = f(target.z);
      c.target = t;
    }
    c.weight = f(weight);
  }

  /**
   * Speak a line.
   *
   * @param entity Entity id.
   * @param text Subtitle text.
   * @param audio Voice line asset handle.
   * @param visemes Viseme track as JSON.
   * @returns Nothing.
   */
  say(entity: Entity, text: string, audio?: number, visemes?: string): void {
    const c = this.take<SayCmd>('say', makeSay);
    c.entity = entity;
    c.text = text;
    c.audio = audio === 0 ? undefined : audio;
    c.visemes = visemes;
  }

  /**
   * A blow on a character's physics body.
   *
   * @param entity Entity id.
   * @param at Where the blow lands, world space.
   * @param direction Which way it travels, world space; `null` for the character's front.
   * @param strength `'small'`, `'big'`, `'shot'`, `'big-shot'`, or a push's newton-seconds.
   * @returns Nothing.
   */
  hitCharacter(
    entity: Entity,
    at: Vec3,
    direction: Vec3 | null,
    strength: 'small' | 'big' | 'shot' | 'big-shot' | number,
  ): void {
    const c = this.take<HitCharacterCmd>('hit-character', makeHitCharacter);
    c.entity = entity;
    c.at.x = f(at.x);
    c.at.y = f(at.y);
    c.at.z = f(at.z);
    c.direction.x = direction === null ? 0 : f(direction.x);
    c.direction.y = direction === null ? 0 : f(direction.y);
    c.direction.z = direction === null ? 0 : f(direction.z);
    if (typeof strength === 'number') {
      // The slot's own push record, so a push allocates nothing either.
      const push = this.pushStrengths[this.slot] ?? { tag: 'push', val: 0 };
      this.pushStrengths[this.slot] = push;
      push.val = f(strength);
      c.strength = push;
    } else {
      c.strength =
        strength === 'small'
          ? HIT_SMALL
          : strength === 'big'
            ? HIT_BIG
            : strength === 'shot'
              ? HIT_SHOT
              : HIT_BIG_SHOT;
    }
  }

  /**
   * Back into the animation: a character that is down blends back over about a second.
   *
   * @param entity Entity id.
   * @returns Nothing.
   */
  recoverCharacter(entity: Entity): void {
    this.takePrimitive('recover-character', entity);
  }

  /**
   * The fight kit's script door: what a fighter's body is doing this step.
   *
   * @param entity Entity id.
   * @param state The body's doing, every number copied (the floats rounded to f32).
   * @returns Nothing.
   */
  fightState(entity: Entity, state: Omit<FightStateCmd, 'entity'>): void {
    const c = this.take<FightStateCmd>('fight-state', makeFightState);
    c.entity = entity;
    c.on = state.on;
    c.place.x = f(state.place.x);
    c.place.y = f(state.place.y);
    c.place.z = f(state.place.z);
    c.yaw = f(state.yaw);
    const b = state.base;
    c.base.name = b.name;
    c.base.looped = b.looped;
    c.base.rate = f(b.rate);
    c.base.fade = f(b.fade);
    c.base.hold = f(b.hold);
    c.base.start = f(b.start);
    c.base.end = f(b.end);
    c.base.frames = b.frames;
    c.base.upper = b.upper;
    c.crouched = state.crouched;
    c.guardUp = state.guardUp;
    c.fists = state.fists;
    c.mirrored = state.mirrored;
    c.facing = f(state.facing);
    c.grounded = state.grounded;
    c.crouch = state.crouch;
    c.guard = f(state.guard);
    c.posture = state.posture;
    const points = fightPoints.get(c);
    const look = state.look;
    if (look === undefined || points === undefined) c.look = undefined;
    else {
      points.look.x = f(look.x);
      points.look.y = f(look.y);
      points.look.z = f(look.z);
      c.look = points.look;
    }
    c.lookWeight = f(state.lookWeight);
    const s = state.strike;
    c.strike.id = s.id;
    c.strike.frame = s.frame;
    c.strike.speed = f(s.speed);
    c.strike.extra = s.extra;
    const aim = s.aim;
    if (aim === undefined || points === undefined) c.strike.aim = undefined;
    else {
      points.aim.x = f(aim.x);
      points.aim.y = f(aim.y);
      points.aim.z = f(aim.z);
      c.strike.aim = points.aim;
    }
    c.strike.aimWeight = f(s.aimWeight);
    c.turning = f(state.turning);
    c.frozen = state.frozen;
    c.held = state.held;
    c.bounce = f(state.bounce);
    c.target = state.target;
    c.reach = f(state.reach);
    c.bulk = f(state.bulk);
    c.blend = state.blend;
    c.arc = f(state.arc);
    c.jumpDir = f(state.jumpDir);
    c.flip = state.flip;
    c.squash = f(state.squash);
    c.pitch = f(state.pitch);
    c.squashReset = state.squashReset;
    c.recoil = f(state.recoil);
    c.anchor = state.anchor;
    c.turnTo = f(state.turnTo);
    c.reset = state.reset;
  }

  /**
   * A blow on a fighter.
   *
   * @param entity Entity id.
   * @param hit The blow, every number copied.
   * @returns Nothing.
   */
  fightHit(entity: Entity, hit: Omit<FightHitCmd, 'entity'>): void {
    const c = this.take<FightHitCmd>('fight-hit', makeFightHit);
    c.entity = entity;
    c.zone = hit.zone;
    c.k = f(hit.k);
    c.side = f(hit.side);
    c.rising = hit.rising;
    c.leg = f(hit.leg);
    c.dir = f(hit.dir);
    c.turn = f(hit.turn);
    c.reaction = hit.reaction;
    c.reactionAmount = f(hit.reactionAmount);
    c.reactionFrames = hit.reactionFrames;
    c.stagger = hit.stagger;
    c.staggerSide = f(hit.staggerSide);
    c.staggerUp = f(hit.staggerUp);
    c.blocked = hit.blocked;
    c.throws = hit.throws;
  }

  /**
   * A fighter thrown into the rag-doll.
   *
   * @param entity Entity id.
   * @param velocity Metres a second, world.
   * @param spin Radians a second about the axis across the blow's line.
   * @param turn The blow's line's angle on the floor.
   * @returns Nothing.
   */
  fightFall(entity: Entity, velocity: Vec3, spin: number, turn: number, kick = false): void {
    const c = this.take<FightFallCmd>('fight-fall', makeFightFall);
    c.entity = entity;
    c.velocity.x = f(velocity.x);
    c.velocity.y = f(velocity.y);
    c.velocity.z = f(velocity.z);
    c.spin = f(spin);
    c.turn = f(turn);
    c.kick = kick;
  }

  /**
   * A fighter up off the floor.
   *
   * @param entity Entity id.
   * @param quick The kip-up, when the body lies on its back.
   * @returns Nothing.
   */
  fightGetUp(entity: Entity, quick: boolean): void {
    const c = this.take<FightGetUpCmd>('fight-get-up', makeFightGetUp);
    c.entity = entity;
    c.quick = quick;
  }

  /**
   * The fight camera, run on the host.
   *
   * @param shot The camera's request, every number copied.
   * @returns Nothing.
   */
  fightCamera(shot: FightCameraCmd): void {
    const c = this.take<FightCameraCmd>('fight-camera', makeFightCamera);
    c.on = shot.on;
    c.a = shot.a;
    c.b = shot.b;
    c.closeUp = f(shot.closeUp);
    c.wideFor = f(shot.wideFor);
    c.shake = f(shot.shake);
    c.hero = shot.hero;
    c.openFloor = shot.openFloor;
    c.half = f(shot.half);
    c.ropeLine = f(shot.ropeLine);
    c.sides = shot.sides;
  }

  /**
   * How the movement system moves a character.
   *
   * @param entity Entity id.
   * @param on Whether the movement system moves it at all.
   * @param set `'own'`, `'shared'` or a name the page gave its bridge; `undefined` keeps the set it has.
   * @param carry Whether the take carries the walker.
   * @param responsiveness 0..1; negative keeps what it has.
   * @param naturalness 0..1; negative keeps what it has.
   * @param stop Which kind of stop it makes when it runs and is asked to stand: `'gradual'`
   *   (it slows and stands upright) or `'hard'` (it brakes); `undefined` keeps what it has.
   *
   * @returns Nothing.
   */
  setCharacterMotion(
    entity: Entity,
    on: boolean,
    set: string | undefined,
    carry: boolean,
    responsiveness: number,
    naturalness: number,
    stop?: StopStyle,
  ): void {
    const c = this.take<SetCharacterMotionCmd>('set-character-motion', makeSetCharacterMotion);
    c.entity = entity;
    c.on = on;
    c.set = set === '' ? undefined : set;
    c.carry = carry;
    c.responsiveness = f(responsiveness);
    c.naturalness = f(naturalness);
    c.stop = stop;
  }

  /**
   * Walk a character to a spot.
   *
   * @param entity Entity id.
   * @param target The spot, world space.
   * @param facing The facing to arrive with, radians about +Y; `undefined`: as it arrives.
   * @param pace Metres a second; 0 is the set's own walk.
   * @param quick The shortest stops and turns the set has, instead of unhurried ones.
   * @param stop Which kind of stop this one walk ends with: `'gradual'` (it slows and stands
   *   upright) or `'hard'` (it brakes); `undefined`: the character's own.
   *
   * @param start How it is begun: `'moving'`, the game says the body is under way already;
   *   `undefined`: as the character's takes have the body.
   *
   * @returns Nothing.
   */
  walkCharacterTo(
    entity: Entity,
    target: Vec3,
    facing: number | undefined,
    pace: number,
    quick = false,
    stop?: StopStyle,
    start?: WalkStart,
  ): void {
    const c = this.take<WalkCharacterToCmd>('walk-character-to', makeWalkCharacterTo);
    c.entity = entity;
    c.target.x = f(target.x);
    c.target.y = f(target.y);
    c.target.z = f(target.z);
    c.facing = facing === undefined ? undefined : f(facing);
    c.pace = f(pace);
    c.quick = quick;
    c.stop = stop;
    c.start = start;
  }

  /**
   * Turn a character on the spot to face a way.
   *
   * @param entity Entity id.
   * @param facing Radians about +Y (0 faces +Z).
   * @param quick The quickest turn the set has, instead of an unhurried one.
   * @returns Nothing.
   */
  faceCharacter(entity: Entity, facing: number, quick = false): void {
    const c = this.take<FaceCharacterCmd>('face-character', makeFaceCharacter);
    c.entity = entity;
    c.facing = f(facing);
    c.quick = quick;
  }

  /**
   * Give up a walk to a spot.
   *
   * @param entity Entity id.
   * @returns Nothing.
   */
  stopCharacterWalk(entity: Entity): void {
    this.takePrimitive('stop-character-walk', entity);
  }

  /**
   * Ask a character to do an action of its motion set.
   *
   * @param entity Entity id.
   * @param action The action's name.
   * @param object The thing it is done at, or `null` for none.
   * @param plain The plain way, for a comparison.
   * @returns Nothing.
   */
  doCharacterAction(
    entity: Entity,
    action: string,
    object: Readonly<ActionObject> | null,
    plain: boolean,
  ): void {
    const c = this.take<DoCharacterActionCmd>('do-character-action', makeDoCharacterAction);
    c.entity = entity;
    c.action = action;
    c.plain = plain;
    if (object === null) {
      c.object = undefined;
      return;
    }
    // The slot's own object record, so an action at an object allocates nothing either.
    const o =
      this.actionObjects[this.slot] ??
      (this.actionObjects[this.slot] = {
        id: 0,
        position: v3(),
        yaw: 0,
        height: 0,
        width: 0,
        depth: 0,
      });
    o.id = object.id >>> 0;
    o.position.x = f(object.position.x);
    o.position.y = f(object.position.y);
    o.position.z = f(object.position.z);
    o.yaw = f(object.yaw);
    o.height = f(object.height);
    o.width = f(object.width);
    o.depth = f(object.depth);
    c.object = o;
  }

  /**
   * Take an action's request back.
   *
   * @param entity Entity id.
   * @returns Nothing.
   */
  cancelCharacterAction(entity: Entity): void {
    this.takePrimitive('cancel-character-action', entity);
  }

  /**
   * A performed move from the seat of the thing the character sits on.
   *
   * @param entity Entity id.
   * @param move The move's name in the riding set.
   * @param side The side it goes to; `'either'` is the set's own.
   * @param rate Played that many times quicker; 0 or 1 is the take's own rate.
   * @param hands What the hands that do not act do.
   * @param hold Hold the pose the move ends in.
   * @param target The point the acting wrist or ankle is bent to at the strike, or null.
   * @returns Nothing.
   */
  seatedMove(
    entity: Entity,
    move: string,
    side: SeatedSide,
    rate: number,
    hands: SeatedHands,
    hold: boolean,
    target: Vec3 | null,
  ): void {
    const c = this.take<SeatedMoveCmd>('seated-move', makeSeatedMove);
    c.entity = entity;
    c.move = move;
    c.side = side;
    c.rate = f(rate);
    c.hands = hands;
    c.hold = hold;
    if (target === null) delete c.target;
    else c.target = this.point(this.seatedPoints, target);
  }

  /**
   * Let go of the move a seated character is playing.
   *
   * @param entity Entity id.
   * @returns Nothing.
   */
  stopSeatedMove(entity: Entity): void {
    this.takePrimitive('stop-seated-move', entity);
  }

  /**
   * Where a move from the seat is aimed now.
   *
   * @param entity Entity id.
   * @param target The point, world space, or null to leave it where it last was.
   * @returns Nothing.
   */
  seatedTarget(entity: Entity, target: Vec3 | null): void {
    const c = this.take<SeatedTargetCmd>('seated-target', makeSeatedTarget);
    c.entity = entity;
    if (target === null) delete c.target;
    else c.target = this.point(this.targetPoints, target);
  }

  /**
   * A character thrown off what it sits on, moving as what it rode moved.
   *
   * @param entity Entity id.
   * @param linear Metres a second, world space.
   * @param angular Radians a second, world space.
   * @param centre The point the turn is about, or null for the hips.
   * @returns Nothing.
   */
  ejectCharacter(entity: Entity, linear: Vec3, angular: Vec3, centre: Vec3 | null): void {
    const c = this.take<EjectCharacterCmd>('eject-character', makeEjectCharacter);
    c.entity = entity;
    c.linear.x = f(linear.x);
    c.linear.y = f(linear.y);
    c.linear.z = f(linear.z);
    c.angular.x = f(angular.x);
    c.angular.y = f(angular.y);
    c.angular.z = f(angular.z);
    if (centre === null) delete c.centre;
    else c.centre = this.point(this.centrePoints, centre);
  }

  /**
   * Sit a character on a thing with rider spots, with a racing game's additions.
   *
   * @param thing The thing's place in the world's list.
   * @param entity Entity id; 0 takes whoever sits there off.
   * @param seatShift The hips' shift from the package's seat spot, or null.
   * @param footRest The rider's own left foot rest in the package rest's parent's frame, or null.
   * @param fitKnees Whether the knees are fitted to the machine's side once sat.
   * @returns Nothing.
   */
  ride(
    thing: number,
    entity: Entity,
    seatShift: Vec3 | null,
    footRest: Vec3 | null,
    fitKnees: boolean,
  ): void {
    const c = this.take<RideCmd>('ride', makeRide);
    c.thing = thing;
    c.entity = entity;
    c.fitKnees = fitKnees;
    if (seatShift === null) delete c.seatShift;
    else c.seatShift = this.point(this.shiftPoints, seatShift);
    if (footRest === null) delete c.footRest;
    else c.footRest = this.point(this.restPoints, footRest);
  }

  /**
   * The slot's own point record of a pool, written with a point, so an optional point
   * allocates nothing after the pool has grown.
   *
   * @param pool The pool, one record per slot.
   * @param from The point to copy.
   * @returns The record.
   */
  private point(pool: Vec3[], from: Vec3): Vec3 {
    const point = pool[this.slot] ?? v3();
    pool[this.slot] = point;
    point.x = f(from.x);
    point.y = f(from.y);
    point.z = f(from.z);
    return point;
  }

  /**
   * Control an optional host conversation module using pooled commands.
   *
   * @param entity Interviewed entity.
   * @param action Lifecycle or text command.
   * @param character Configured character id, never a URL.
   * @param text Typed/transcribed question; empty for lifecycle commands.
   */
  conversation(entity: Entity, action: ConversationCmd['action'], character = '', text = ''): void {
    const c = this.take<ConversationCmd>('conversation', makeConversation);
    c.entity = entity >>> 0;
    c.action = action;
    c.character = character;
    c.text = text;
  }

  /**
   * A cutscene: preload a clip, play it over the stage, or skip the one playing.
   *
   * @param action `'preload'`, `'play'` or `'skip'`.
   * @param asset The `video` asset handle; 0 for `skip`.
   * @param fadeInMs Fade in, milliseconds.
   * @param fadeOutMs Fade out, milliseconds.
   * @param skippable A tap or a key ends it early.
   * @param pause The stage pauses under it and the game's sound is ducked.
   */
  cutscene(
    action: CutsceneCmd['action'],
    asset: number,
    fadeInMs = 400,
    fadeOutMs = 400,
    skippable = true,
    pause = true,
  ): void {
    const c = this.take<CutsceneCmd>('cutscene', makeCutscene);
    c.action = action;
    c.asset = asset >>> 0;
    c.fadeInMs = Math.max(0, fadeInMs) >>> 0;
    c.fadeOutMs = Math.max(0, fadeOutMs) >>> 0;
    c.skippable = skippable;
    c.pause = pause;
  }

  /**
   * Ask something of a loose thing in a made world: push it, move it, put it
   * back where the package had it, set one of its joints, drive it, or sit a
   * character on it.
   *
   * @param action `'push'`, `'move'`, `'reset'`, `'reset-all'`, `'joint'`, `'drive'`, `'ride'` or `'break'` (x, y, z: metres a second added to each piece).
   * @param thing The thing's place in the world's list.
   * @param x `push`: impulse x, newton-seconds. `move`: where, x. `joint`: which joint. `drive`: steering to the right. `ride`: the character's entity, 0 for getting off.
   * @param y The same, y. `joint`: its value. `drive`: the brakes.
   * @param z The same, z. `drive`: the throttle.
   */
  thing(action: ThingCmd['action'], thing: number, x = 0, y = 0, z = 0): void {
    const c = this.take<ThingCmd>('thing', makeThing);
    c.action = action;
    c.thing = thing >>> 0;
    c.vector.x = Math.fround(x);
    c.vector.y = Math.fround(y);
    c.vector.z = Math.fround(z);
  }

  /**
   * How a thing that drives is driven for a game: its handling for the engine's own driving
   * layer and the conditions the game's rules set (`things.tune` keeps them per thing).
   *
   * @param thing The thing's place in the world's list.
   * @param tuning The handling and the conditions, the timed effects and the place.
   */
  machine(thing: number, tuning: MachineTuning): void {
    const c = this.take<MachineCmd>('machine', makeMachine);
    c.thing = thing >>> 0;
    if (tuning.handling === undefined) delete c.handling;
    else c.handling = { ...tuning.handling };
    c.surface = tuning.surface;
    c.balanced = tuning.balanced;
    c.playerDriven = tuning.playerDriven;
    c.mayReverse = tuning.mayReverse;
    c.boost = tuning.boost;
    c.boostSeconds = tuning.boostSeconds;
    c.gripScale = tuning.gripScale;
    c.gripSeconds = tuning.gripSeconds;
    c.powerOffSeconds = tuning.powerOffSeconds;
    if (tuning.place === undefined) delete c.place;
    else c.place = { position: { ...tuning.place.position }, heading: tuning.place.heading };
  }

  /**
   * Mark something for a playtest: a death and its cause, a win, the goal.
   * It changes nothing in the game.
   *
   * @param kind What happened: `death`, `win`, `checkpoint`, `damage`, `reward`, `goal`, `player`, `restart`, or the game's own word.
   * @param value How much, or 0.
   * @param entity The entity it concerns, or 0.
   * @param position Where, or null.
   * @param note Why, in a few words, or `''`.
   */
  playtest(kind: string, value: number, entity: Entity, position: Vec3 | null, note: string): void {
    const c = this.take<PlaytestCmd>('playtest', makePlaytest);
    const slot = this.slot;
    c.kind = kind;
    c.value = f(value);
    c.entity = entity >>> 0;
    if (position === null) {
      c.position = undefined;
    } else {
      const at = this.vecFor(this.playtestPoints, slot);
      at.x = f(position.x);
      at.y = f(position.y);
      at.z = f(position.z);
      c.position = at;
    }
    c.note = note;
  }

  /**
   * Start a sound.
   *
   * @param sound Guest-minted sound handle.
   * @param asset Audio asset handle.
   * @param entity Entity to follow, or `undefined` for a non-positional sound.
   * @param volume Linear gain in 0..1.
   * @param pitch Playback-rate multiplier.
   * @param looping Loop the sound.
   * @param bus Mixer bus.
   * @returns Nothing.
   */
  playSound(
    sound: SoundId,
    asset: number,
    entity: Entity | undefined,
    volume: number,
    pitch: number,
    looping: boolean,
    bus: AudioBus,
  ): void {
    const c = this.take<PlaySoundCmd>('play-sound', makePlaySound);
    c.sound = sound;
    c.asset = asset;
    c.entity = entity === 0 ? undefined : entity;
    c.position = undefined;
    c.volume = f(volume);
    c.pitch = f(pitch);
    c.looping = looping;
    c.bus = bus;
  }

  /** Queue play-music.
   *
   * @param tracks Streamed playlist in order.
   * @param stems Sample-locked layers; ignores tracks when non-empty.
   * @param stemGains Initial gains; missing entries mean 1.
   * @param bpm Beats per minute; 0 disables the clock.
   * @param beatsPerBar Beats per bar; 0 means 4.
   * @param firstBeat Seconds from file start to beat zero.
   * @param fadeMs Crossfade duration in milliseconds.
   * @param start Start relative to the current grid.
   * @param looping Loop tracks or stems.
   * @param volume Linear gain.
   */
  playMusic(
    tracks: readonly number[],
    stems: readonly number[],
    stemGains: readonly number[],
    bpm: number,
    beatsPerBar: number,
    firstBeat: number,
    fadeMs: number,
    start: BeatQuantize,
    looping: boolean,
    volume: number,
  ): void {
    const c = this.take<PlayMusicCmd>('play-music', makePlayMusicCmd);
    c.tracks.length = tracks.length;
    for (let i = 0; i < tracks.length; i += 1) c.tracks[i] = tracks[i];
    c.stems.length = stems.length;
    for (let i = 0; i < stems.length; i += 1) c.stems[i] = stems[i];
    c.stemGains.length = stemGains.length;
    for (let i = 0; i < stemGains.length; i += 1) c.stemGains[i] = f(stemGains[i]);
    c.bpm = f(bpm);
    c.beatsPerBar = beatsPerBar;
    c.firstBeat = f(firstBeat);
    c.fadeMs = f(fadeMs);
    c.start = start;
    c.looping = looping;
    c.volume = f(volume);
  }
  /** Queue set-music-layer.
   *
   * @param layer Stem index.
   * @param gain Linear gain.
   * @param fadeMs Ramp duration in milliseconds.
   */
  setMusicLayer(layer: number, gain: number, fadeMs: number): void {
    const c = this.take<SetMusicLayerCmd>('set-music-layer', makeSetMusicLayerCmd);
    c.layer = layer;
    c.gain = f(gain);
    c.fadeMs = f(fadeMs);
  }
  /** Queue play-sound-on-beat.
   *
   * @param sound Guest-minted sound handle.
   * @param asset Manifest asset handle.
   * @param quantize Grid to schedule on.
   * @param subdivision Grid points per beat; ignored for bars.
   * @param volume Linear gain.
   * @param bus Mixer bus.
   */
  playSoundOnBeat(
    sound: SoundId,
    asset: AssetId,
    quantize: BeatQuantize,
    subdivision: number,
    volume: number,
    bus: AudioBus,
  ): void {
    const c = this.take<PlaySoundOnBeatCmd>('play-sound-on-beat', makePlaySoundOnBeatCmd);
    c.sound = sound;
    c.asset = asset;
    c.quantize = quantize;
    c.subdivision = subdivision;
    c.volume = f(volume);
    c.bus = bus;
  }
  /** Queue set-bus-fx.
   *
   * @param bus Mixer bus.
   * @param preset Base effect preset.
   * @param reverb Optional wet level.
   * @param lowpassHz Optional low-pass cutoff in Hz.
   * @param highpassHz Optional high-pass cutoff in Hz.
   * @param compressor Optional compression switch.
   * @param fadeMs Ramp duration in milliseconds.
   */
  setBusFx(
    bus: AudioBus,
    preset: FxPreset,
    reverb: number | undefined,
    lowpassHz: number | undefined,
    highpassHz: number | undefined,
    compressor: boolean | undefined,
    fadeMs: number,
  ): void {
    const c = this.take<SetBusFxCmd>('set-bus-fx', makeSetBusFxCmd);
    c.bus = bus;
    c.preset = preset;
    c.reverb = reverb === undefined ? undefined : f(reverb);
    c.lowpassHz = lowpassHz === undefined ? undefined : f(lowpassHz);
    c.highpassHz = highpassHz === undefined ? undefined : f(highpassHz);
    c.compressor = compressor;
    c.fadeMs = f(fadeMs);
  }
  /** Queue set-sound-occlusion.
   *
   * @param sound Sound handle.
   * @param amount Occlusion from 0 to 1.
   * @param fadeMs Ramp duration in milliseconds.
   */
  setSoundOcclusion(sound: SoundId, amount: number, fadeMs: number): void {
    const c = this.take<SetSoundOcclusionCmd>('set-sound-occlusion', makeSetSoundOcclusionCmd);
    c.sound = sound;
    c.amount = f(amount);
    c.fadeMs = f(fadeMs);
  }
  /** Stop music.
   *
   * @param fadeMs Fade duration.
   */
  stopMusic(fadeMs: number): void {
    this.takePrimitive('stop-music', f(fadeMs));
  }

  /**
   * Queue an effect, copying all vectors into its pooled payload.
   *
   * @param action Play, move or stop.
   * @param effect Guest-minted handle; 0 is a one-shot.
   * @param preset Built-in preset name for play.
   * @param px Position x.
   * @param py Position y.
   * @param pz Position z.
   * @param dx Direction x.
   * @param dy Direction y.
   * @param dz Direction z.
   * @param entity Followed entity, or undefined.
   * @param scale Size multiplier.
   * @param intensity Count and brightness multiplier.
   * @param tint Linear RGB override, or undefined.
   * @returns Nothing.
   */
  effect(
    action: EffectAction,
    effect: number,
    preset: string,
    px: number,
    py: number,
    pz: number,
    dx: number,
    dy: number,
    dz: number,
    entity: Entity | undefined,
    scale: number,
    intensity: number,
    tint: Vec3 | undefined,
  ): void {
    const c = this.take<EffectCmd>('effect', makeEffect);
    c.action = action;
    c.effect = effect;
    c.preset = preset;
    c.position.x = f(px);
    c.position.y = f(py);
    c.position.z = f(pz);
    c.direction.x = f(dx);
    c.direction.y = f(dy);
    c.direction.z = f(dz);
    c.entity = entity === 0 ? undefined : entity;
    c.scale = f(scale);
    c.intensity = f(intensity);
    c.tint = tint === undefined ? undefined : copyVfxVec(tintOf(c), tint);
  }

  /** Queue spotlight settings, copying into a pooled payload. @example buffer.setSpotLight(settings); */
  setSpotLight(settings: SpotLightCmd): void {
    const c = this.take<SpotLightCmd>('set-spot-light', makeSpotLight);
    c.entity = settings.entity;
    c.color.x = f(settings.color.x);
    c.color.y = f(settings.color.y);
    c.color.z = f(settings.color.z);
    c.intensity = f(settings.intensity);
    c.radius = f(settings.radius);
    c.angle = f(settings.angle);
    c.penumbra = f(settings.penumbra);
    c.cameraAttached = settings.cameraAttached;
    c.enabled = settings.enabled;
  }

  /**
   * Queue partial post settings; absent fields leave the host's setting alone.
   *
   * @param settings Settings read field by field, never retained.
   * @returns Nothing.
   */
  setPost(settings: PostSettings): void {
    const c = this.take<PostCmd>('set-post', makePost);
    const vectors = postVectorsOf(c);
    c.reset = settings.reset ?? false;
    c.toneMapping = settings.toneMapping;
    c.bloom = settings.bloom === undefined ? undefined : f(settings.bloom);
    c.bloomThreshold =
      settings.bloomThreshold === undefined ? undefined : f(settings.bloomThreshold);
    c.bloomRadius = settings.bloomRadius === undefined ? undefined : f(settings.bloomRadius);
    c.exposure = settings.exposure === undefined ? undefined : f(settings.exposure);
    c.contrast = settings.contrast === undefined ? undefined : f(settings.contrast);
    c.saturation = settings.saturation === undefined ? undefined : f(settings.saturation);
    c.vignette = settings.vignette === undefined ? undefined : f(settings.vignette);
    c.fogDensity = settings.fogDensity === undefined ? undefined : f(settings.fogDensity);
    c.tint = settings.tint === undefined ? undefined : copyVfxVec(vectors.tint, settings.tint);
    c.fogColor =
      settings.fogColor === undefined ? undefined : copyVfxVec(vectors.fogColor, settings.fogColor);
  }

  /**
   * Stop a playing sound.
   *
   * @param sound Sound handle.
   * @param fadeMs Fade-out in milliseconds.
   * @returns Nothing.
   */
  stopSound(sound: SoundId, fadeMs: number): void {
    const c = this.take<StopSoundCmd>('stop-sound', makeStopSound);
    c.sound = sound;
    c.fadeMs = f(fadeMs);
  }

  /**
   * Place the audio listener.
   *
   * @param px Position x.
   * @param py Position y.
   * @param pz Position z.
   * @param qx Rotation x.
   * @param qy Rotation y.
   * @param qz Rotation z.
   * @param qw Rotation w.
   * @returns Nothing.
   */
  setListener(
    px: number,
    py: number,
    pz: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
  ): void {
    const c = this.take<SetListenerCmd>('set-listener', makeSetListener);
    c.position.x = f(px);
    c.position.y = f(py);
    c.position.z = f(pz);
    c.rotation.x = f(qx);
    c.rotation.y = f(qy);
    c.rotation.z = f(qz);
    c.rotation.w = f(qw);
    c.velocity.x = 0;
    c.velocity.y = 0;
    c.velocity.z = 0;
  }

  /**
   * Ask the host to start loading an asset.
   *
   * @param asset Asset handle.
   * @param priority Higher runs first.
   * @returns Nothing.
   */
  loadAsset(asset: number, priority: number): void {
    const c = this.take<LoadAssetCmd>('load-asset', makeLoadAsset);
    c.asset = asset;
    c.priority = priority;
  }

  /**
   * Request or release pointer lock.
   *
   * @param locked Whether the canvas should hold pointer lock.
   * @returns Nothing.
   */
  setPointerLock(locked: boolean): void {
    this.takePrimitive('set-pointer-lock', locked);
  }

  /**
   * Acquire a named pause owner on the host.
   *
   * @param reason Owner name.
   * @example buffer.pausePush('menu');
   */
  pausePush(reason: string): void {
    this.takePrimitive('pause-push', reason);
  }
  /**
   * Release only the named pause owner.
   *
   * @param reason Owner name.
   * @example buffer.pausePop('menu');
   */
  pausePop(reason: string): void {
    this.takePrimitive('pause-pop', reason);
  }

  /**
   * Scale simulated time.
   *
   * @param scale Multiplier; 1 is real time.
   * @returns Nothing.
   */
  setTimeScale(scale: number): void {
    this.takePrimitive('set-time-scale', scale);
  }
}
