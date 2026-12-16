/**
 * `gameable` — the only package game code imports.
 *
 * Everything a game needs on the guest side of the wasm boundary:
 * `defineGame`, the bitecs re-exports and built-in SoA components, prefabs,
 * and the `input` / `physics` / `camera` / `hud` / `audio` / `character`
 * facades that marshal across the boundary without allocating.
 *
 * @example
 * ```ts
 * import { defineGame, prefab, input, physics, hud } from 'gameable';
 *
 * const Player = prefab({
 *   body: { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' },
 * });
 *
 * export default defineGame({
 *   assets: ['arena'],
 *   player: { prefab: Player, spawn: [0, 1, 0], camera: 'firstPerson' },
 *   systems: [
 *     (ctx) => {
 *       const move = ctx.input.axis2('A', 'D', 'S', 'W');
 *       ctx.physics.moveCharacter(ctx.player, move.x * 4, 0, move.y * 4);
 *       ctx.hud.set({ frame: ctx.frame });
 *     },
 *   ],
 * });
 * ```
 */

/**
 * Package identity marker.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable';
 *
 * console.log(PACKAGE); // 'gameable'
 * ```
 */
export const PACKAGE = '@gameable/sdk' as const;

export type {
  VehicleCurve,
  VehicleWheel,
  VehicleSettings,
  VehicleInput,
  VehicleWheelState,
  VehicleState,
  AddVehicleCmd,
  SetVehicleInputCmd,
  ResetVehicleCmd,
} from './vehicleTypes';

export { defineGame } from './defineGame';

export { featuresOf } from './features';
export type {
  CharactersOptions,
  VfxOptions,
  FeatureOptions,
  FeatureSpec,
  MultiplayerOptions,
} from './features';
export type {
  GameContext,
  GameDefinition,
  GameSpec,
  PlayerSpawn,
  PlayerSpec,
  SpawnSpec,
  System,
  WorldSpec,
} from './defineGame';

export { createGuest, maxEntities, activeRuntime } from './runtime';
export type { Guest } from './runtime';

export { LAYER_KEYS, prefab, resetPrefabRegistry, spawn, despawn } from './prefab';
export type { BodySpec, PlaceholderSpec, PrefabDef, PrefabSpec } from './prefab';

export {
  Actor,
  BODY_KINDS,
  BUILTIN_COMPONENTS,
  BUILTIN_COMPONENT_NAMES,
  Character,
  DEFAULT_MAX_ENTITIES,
  Enemy,
  Health,
  Pickup,
  Player,
  Renderable,
  RigidBody,
  SHAPE_KINDS,
  Transform,
  Velocity,
  addComponent,
  addEntity,
  createWorld,
  getMaxEntities,
  hasComponent,
  query,
  removeComponent,
  removeEntity,
  And,
  Not,
  Or,
} from './ecs';
export type {
  CharacterStore,
  HealthStore,
  RenderableStore,
  RigidBodyStore,
  TransformStore,
  VelocityStore,
} from './ecs';

export { input, combineMove, MOUSE_BUTTONS } from './input';
export type { Axis2 } from './input';
export {
  AUTHORITY_SENDER,
  DEFAULT_MAX_PLAYERS,
  DEFAULT_ROOM_SEATS,
  defineMessage,
  hasKeys,
  isRecord,
  MessageDef,
  roomSeats,
  roomSendHz,
} from './net';
export type {
  MessageCheck,
  MessageOptions,
  NetFacade,
  NetMessage,
  NetRole,
  NetStats,
  PlayerHandle,
  Players,
  SendOptions,
  SidedSystem,
} from './net';
export { applyTransfer } from './data';
export type { DataFacade, TransferDoc } from './data';
export { physics } from './physics';
export { camera, quatFromYawPitch } from './camera';
/**
 * Turning things about `+Y` without writing rotation math: `setYaw`, `faceToward`, `yawToward`, and `yawRotation`
 * for a spawn's `rotation`. Yaw `0` faces `+Z`.
 *
 * @example
 * ```ts
 * import { faceToward, yawRotation } from 'gameable';
 * declare const npc: number;
 * declare const hero: number;
 * faceToward(npc, hero);
 * const rotation = yawRotation(Math.PI);
 * ```
 */
export { faceToward, setYaw, yawRotation, yawToward, type FlatPoint } from './facing';
export type { FirstPersonOptions, FollowOptions } from './camera';
export { hud } from './hud';
/**
 * Retained game screens and this tick's UI interactions.
 *
 * @example
 * ```ts
 * import { defineGame, ui } from 'gameable';
 * defineGame({ systems: [() => { ui.set({ type: 'text', text: 'Ready' }); }] });
 * ```
 */
export { ui } from './ui/ui';

export { audio } from './audio';
/**
 * Marks for the playtest recorder and agent.
 *
 * @example
 * ```ts
 * import { defineGame, playtest } from 'gameable';
 *
 * export default defineGame({
 *   init() {
 *     playtest.goal({ x: 0, y: 12, z: -40 });
 *   },
 * });
 * ```
 */
export { playtest } from './playtest';
/**
 * Music and grid audio.
 *
 * @example
 * ```ts
 * import { music, audio } from 'gameable';
 * music.play('theme', { bpm: 120 });
 * audio.playOnBeat('kick');
 * ```
 */
export { music } from './music';
/**
 * Music and grid audio.
 *
 * @example
 * ```ts
 * import { music, audio } from 'gameable';
 * music.play('theme', { bpm: 120 });
 * audio.playOnBeat('kick');
 * ```
 */
export type { MusicOptions, StemOptions } from './music';
/**
 * Music and grid audio.
 *
 * @example
 * ```ts
 * import { music, audio } from 'gameable';
 * music.play('theme', { bpm: 120 });
 * audio.playOnBeat('kick');
 * ```
 */
export type { PlayOnBeatOptions, FxOptions } from './audio';
/**
 * Music and grid audio.
 *
 * @example
 * ```ts
 * import { music, audio } from 'gameable';
 * music.play('theme', { bpm: 120 });
 * audio.playOnBeat('kick');
 * ```
 */
export type {
  BeatQuantize,
  FxPreset,
  BeatEvent,
  MusicTrackEvent,
  PlayMusicCmd,
  SetMusicLayerCmd,
  PlaySoundOnBeatCmd,
  SetBusFxCmd,
  SetSoundOcclusionCmd,
} from './types';
/**
 * The `lighting` block of `settings.json`: a style, a quality, the sun, the sky and lamps. The
 * page reads it; game code only types it.
 *
 * @example
 * ```ts
 * import type { LightingSettings } from 'gameable';
 * const lighting: LightingSettings = { style: 'golden-hour', quality: 'auto' };
 * console.log(lighting.style);
 * ```
 */
export type {
  LightingSettings,
  LightingStyle,
  LightingQuality,
  LightingAutoSettings,
  LightingColor,
  LightingPoint,
  LightingSunSettings,
  LightingSkySettings,
  LightingLampSettings,
  LightingPlaceSettings,
  LightingCharacterSettings,
  LightingShadowSettings,
} from './lightingSettings';
/**
 * Particle effects and partial post settings for games declaring the vfx feature.
 *
 * @example
 * ```ts
 * import { defineGame, vfx } from 'gameable';
 * export default defineGame({
 *   features: { vfx: true },
 *   init() { vfx.burst('dust', { x: 0, y: 0, z: 0 }); },
 * });
 * ```
 */
export { vfx } from './vfx';
/**
 * Reusable options for bursts, emitters and the page's look.
 *
 * @example
 * ```ts
 * import type { BurstOptions, StartOptions, PostSettings } from 'gameable';
 * const burst: BurstOptions = { scale: 2 };
 * const start: StartOptions = { ...burst, at: { x: 0, y: 1, z: 0 } };
 * const post: PostSettings = { bloom: 0.5 };
 * ```
 */
export type { BurstOptions, StartOptions, PostSettings } from './vfx';
export type { PlayOptions } from './audio';
export { character, EXPRESSION_DIMS } from './character';
export type {
  FightBaseOptions,
  FightHitOptions,
  FightStateOptions,
  FightStrikeOptions,
} from './character';
export type { FightShotOptions } from './camera';
export type { EjectMotion, SeatedMoveOptions } from './character';
export { assetId, describeAsset, loadAsset } from './assets';

export { createRng } from './rng';
export type { Rng, RngState } from './rng';

export {
  BODY_STRIDE,
  BodyIndex,
  TRANSFORM_ALL,
  TRANSFORM_FLAGS,
  TRANSFORM_STRIDE,
  TransformPacker,
  markMoved,
} from './packing';
export { CommandBuffer, TAG_ORDINAL } from './commands';

export { SNAPSHOT_VERSION, readSnapshot, writeSnapshot, peekSnapshotHeader } from './save';
export type { SnapshotPeek } from './save';

export {
  KEY_BITS,
  KEY_COUNT,
  KEY_NAMES,
  KEY_WORDS,
  keyIndex,
  keyIndex2,
  readKeyBit,
  writeKeyBit,
} from './keycodes';
export type { KeyName } from './keycodes';

export { utf8Decode, utf8Encode, IS_COMPONENT_GUEST } from './prelude';

export type {
  AddBodyCmd,
  AnimEventData,
  ApplyImpulseCmd,
  AssetDesc,
  AssetId,
  AssetKind,
  AssetLoadedEvent,
  AudioBus,
  BodyFlags,
  BodyId,
  JointId,
  JointKind,
  JointAxisMode,
  MotorMode,
  JointSpring,
  JointAxis,
  QueryShape,
  AddJointCmd,
  SetJointMotorCmd,
  BodyKind,
  CameraMode,
  CameraState,
  CharacterReadyEvent,
  CollisionLayers,
  Command,
  CommandTag,
  ConversationCmd,
  ConversationEvent,
  CutsceneCmd,
  CutsceneEvent,
  Contact,
  ContactPhase,
  Entity,
  ErrorCode,
  ExchangeCmd,
  ExchangeResultEvent,
  ExpressionSpace,
  FrameInput,
  FrameOutput,
  GameConfig,
  GameDataEvent,
  GameError,
  GameEvent,
  GamepadState,
  GuestExports,
  HitCharacterCmd,
  FightBase,
  FightBodyEvent,
  FightCameraCmd,
  FightContactEvent,
  FightFallCmd,
  FightGetUpCmd,
  FightHitCmd,
  FightSetEvent,
  FightStateCmd,
  FightStrike,
  MotionEvent,
  SetCharacterMotionCmd,
  StopStyle,
  WalkCharacterToCmd,
  WalkStart,
  FaceCharacterCmd,
  ActionObject,
  DoCharacterActionCmd,
  EjectCharacterCmd,
  MachineCmd,
  MachineHandling,
  MachinePlace,
  MachineTuning,
  RideCmd,
  SeatedHands,
  SeatedMoveCmd,
  SeatedSide,
  SeatedTargetCmd,
  HitStrength,
  HostApi,
  HostFrameInput,
  HostGameConfig,
  InputMods,
  InputState,
  KeyState,
  LoadAssetCmd,
  LogLevel,
  LookAtCmd,
  MaterialValue,
  MouseState,
  MoveCharacterCmd,
  NetCommand,
  NetEvent,
  NetMessageEvent,
  OverlapHit,
  PlayerInput,
  PlayerJoinedEvent,
  PlayerLeftEvent,
  EffectCmd,
  EffectAction,
  EffectId,
  VfxPreset,
  PostCmd,
  ToneMapping,
  PlaySoundCmd,
  ProjectionKind,
  Quat,
  QueryFilter,
  RayHit,
  RayQuery,
  Rgba,
  SaveGameDataCmd,
  SavePlayerDataCmd,
  SayCmd,
  SendCmd,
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
  SetPlayerCameraCmd,
  SetPlayerEntityCmd,
  SetPlayerHudCmd,
  Shape,
  ShapeKind,
  SoundEndedEvent,
  SoundId,
  SpawnCharacterCmd,
  SpawnCmd,
  StopSoundCmd,
  ThingCmd,
  PlaytestCmd,
  Vec3,
  WorldEvent,
} from './types';

/**
 * Guest interview controls.
 *
 * @example
 * ```ts
 * import { conversation } from "gameable";
 * conversation.command(npc, "start", "steward");
 * ```
 */
export { conversation, type ConversationStory } from './conversation';

/**
 * A cutscene at a moment that matters: a `video` asset of the manifest played
 * over the stage by the host, the stage paused and the sound ducked under it,
 * the end back as a `cutscene-event`.
 *
 * @example
 * ```ts
 * import { cutscene } from 'gameable';
 *
 * cutscene.preload('kael-falls');
 * cutscene.play('kael-falls', { fadeIn: 300, skippable: true });
 * ```
 */
export { cutscene } from './cutscene';
export type { CutscenePlayOptions } from './cutscene';

/**
 * The things of a made world (a world package the host loaded with
 * `gameable/world`): every thing, loose or fixed, with its label, its box and
 * where it is now, and the questions a game, a character or Gizmo asks of them.
 *
 * @example
 * ```ts
 * import { things } from 'gameable';
 *
 * const trunk = things.find('the trunk');
 * if (trunk) {
 *   const spot = things.standFor(trunk); // walk here, face spot.facing
 *   things.push(trunk, 0, 0, -40); // shove it
 * }
 * const close = things.near({ x: 0, y: 0, z: 0 }, 2); // nearest first
 * ```
 */
export { things } from './world';
export type { RideOptions } from './world';

/**
 * The same questions as plain functions over a list of things, for a host, a
 * tool or a test: `findThing('the trunk')`, `thingsNear(point, radius)`,
 * `standFor(thing)`, `limitWalk(walk, x, z, velocity)`, `moveThing`,
 * `spotOf(thing, 'seat', out)` (where a rider's spot is now), and
 * `readWorldList` for the list a `world-event` of kind `loaded` carries.
 *
 * @example
 * ```ts
 * import { findThing, readWorldList, standFor, thingsNear } from 'gameable';
 *
 * const list = readWorldList(text);
 * const trunk = findThing(list.things, 'the trunk');
 * const near = thingsNear(list.things, { x: 0, y: 0, z: 0 }, 2);
 * if (trunk) console.log(standFor(trunk), near.length);
 * ```
 */
export {
  findThing,
  findThings,
  limitWalk,
  moveThing,
  readWorldList,
  spotOf,
  standFor,
  thingsNear,
} from './world';
export type {
  WorldJoint,
  WorldList,
  WorldSpot,
  WorldSpotNow,
  WorldStand,
  WorldThing,
  WorldWalk,
} from './world';

/**
 * Camera-relative acceleration, idle turning and contact-driven jump phases.
 *
 * @example
 * ```ts
 * import { createThirdPersonController } from 'gameable';
 * const controller = createThirdPersonController();
 * console.log(controller.state.facing); // Math.PI: +Z rig faces into the level
 * ```
 */
export { createThirdPersonController, type ThirdPersonClips } from './thirdPerson';

/**
 * Optional third-person double jump, dash and wall-jump tuning.
 *
 * @example
 * ```ts
 * import type { PlatformingOptions } from 'gameable';
 * const abilities: PlatformingOptions = { dashCooldown: 1 };
 * console.log(abilities.dashCooldown);
 * ```
 */
export type { PlatformingOptions } from './platforming';

/**
 * Headless gameplay modules; compose their fixed-step systems in game order.
 *
 * @example
 * ```ts
 * import { createMatchModule } from 'gameable';
 * console.log(createMatchModule);
 * ```
 */
export {
  createMatchModule,
  type GameplayModule,
  type MatchModuleOptions,
  type MatchModule,
} from './gameplay/match';

/**
 * Headless gameplay modules; compose their fixed-step systems in game order.
 *
 * @example
 * ```ts
 * import { createCheckpointModule } from 'gameable';
 * console.log(createCheckpointModule);
 * ```
 */
export { createCheckpointModule, type CheckpointModuleOptions } from './gameplay/checkpoints';

/**
 * Headless gameplay modules; compose their fixed-step systems in game order.
 *
 * @example
 * ```ts
 * import { createPlacingModule } from 'gameable';
 * console.log(createPlacingModule);
 * ```
 */
export { createPlacingModule, type PlacingModuleOptions } from './gameplay/placing';

/**
 * Headless gameplay modules; compose their fixed-step systems in game order.
 *
 * @example
 * ```ts
 * import { createMoverModule } from 'gameable';
 * console.log(createMoverModule);
 * ```
 */
export { createMoverModule, type MoverModuleOptions, type MoverModule } from './gameplay/movers';

/**
 * Headless gameplay modules; compose their fixed-step systems in game order.
 *
 * @example
 * ```ts
 * import { createWalkJumpModule } from 'gameable';
 * console.log(createWalkJumpModule);
 * ```
 */
export {
  createWalkJumpModule,
  type WalkJumpModuleOptions,
  type WalkJumpModule,
} from './gameplay/walkJump';

/**
 * Headless gameplay modules; compose their fixed-step systems in game order.
 *
 * @example
 * ```ts
 * import { createMatchHudModule } from 'gameable';
 * console.log(createMatchHudModule);
 * ```
 */
export { createMatchHudModule, type MatchHudModuleOptions } from './gameplay/matchHud';

/**
 * Shared authority pose and prediction support calculations.
 *
 * @example
 * import { moverPose, moverCarry } from 'gameable';
 * console.log(typeof moverPose, typeof moverCarry);
 */
export { moverPose, moverCarry } from './gameplay/moverModel';

/**
 * The gameplay library's shared lifecycle and step conversion: every part has
 * `reset`, `snapshot` and `restore`, and counts time in whole fixed steps.
 *
 * @example
 * import { secondsToSteps, type GameplayPart } from 'gameable';
 * console.log(secondsToSteps(0.5, 1 / 60)); // 30
 */
export { secondsToSteps, type GameplayPart } from './gameplay/steps';

/**
 * Timers, easing curves and tweens, counted in fixed steps.
 *
 * @example
 * import { createTimers, createTweens, ease } from 'gameable';
 * const timers = createTimers({ capacity: 4 });
 * const tweens = createTweens({ capacity: 8 });
 * console.log(ease.quadOut(0.5), timers, tweens);
 */
export { createTimers, type Timers } from './gameplay/timers';
export { ease, type EaseName } from './gameplay/ease';
export { createTweens, type Tweens } from './gameplay/tweens';

/**
 * Trigger volumes with enter and exit callbacks, and damage on the `Health` component.
 *
 * @example
 * import { createDamage, createTriggers } from 'gameable';
 * const zones = createTriggers({ capacity: 4, watchCapacity: 8 });
 * const hits = createDamage({ invulnerableSeconds: 0.5 });
 * console.log(zones, hits);
 */
export { createTriggers, type Triggers } from './gameplay/triggers';
export { createDamage, type Damage } from './gameplay/damage';

/**
 * Inventories with stacks, and abilities with cooldowns and charges.
 *
 * @example
 * import { createAbilities, createInventory } from 'gameable';
 * const bag = createInventory({ owners: 1, slots: 8, items: [{ id: 'coin', stack: 99 }] });
 * const skills = createAbilities({ owners: 1, abilities: [{ id: 'dash', cooldown: 2 }] });
 * console.log(bag, skills);
 */
export { createInventory, type Inventory } from './gameplay/inventory';
export { createAbilities, type Abilities } from './gameplay/abilities';

/**
 * Quests with objectives, enemy waves, and turn order for turn-based games.
 *
 * @example
 * import { createQuests, createTurns, createWaves } from 'gameable';
 * const quests = createQuests({ owners: 1, quests: [{ id: 'first', objectives: [{ id: 'win' }] }] });
 * const waves = createWaves({ waves: [{ count: 3, every: 1 }], onSpawn: () => 0 });
 * const turns = createTurns({ seats: 2 });
 * console.log(quests, waves, turns);
 */
export { createQuests, type Quests } from './gameplay/quests';
export { createWaves, type Waves } from './gameplay/waves';
export { createTurns, type Turns } from './gameplay/turns';

/**
 * Actor declarations, instances and lifecycle operations.
 *
 * @example
 * import { defineActor, scene } from 'gameable';
 * const Marker = defineActor('Marker', { components: { root: scene() } });
 */
export { defineActor, actorClass, resetActorRegistry } from './actors/registry';
/**
 * Spawn actors from registered classes.
 *
 * @example const actor = spawnActor(ctx, Marker, { position: { x: 0, y: 0, z: 0 } });
 */
export { spawnActor } from './actors/spawn';
/**
 * Spawn atomically within world limits, returning null on failure.
 *
 * @example const actor = trySpawnActor(ctx, Marker, { position: { x: 0, y: 0, z: 0 } });
 */
export { trySpawnActor } from './actors/spawn';
/**
 * Actor lifecycle and damage.
 *
 * @example destroyActor(ctx, actor);
 */
export { destroyActor, applyDamage } from './actors/lifecycle';
/**
 * Queries in actor spawn order.
 *
 * @example const found = actors.named('gate');
 */
export { actors } from './actors/query';
/**
 * Guest-side actor attachments.
 *
 * @example attach(ctx, child, parent, { offset: [0, 1, 0] });
 */
export { attach, detach } from './actors/attachment';
/**
 * Base actor components.
 *
 * @example const root = box([1, 1, 1]);
 */
export { scene, box, sphere, capsule, mesh, characterBody } from './actors/components';
/**
 * Actor component and attachment options.
 *
 * @example const options: AttachmentOptions = { offset: [0, 1, 0] };
 */
export type {
  ActorComponent,
  AttachmentOptions,
  ComponentOptions,
  ShapeOptions,
} from './actors/components';
/**
 * Actor declaration, handle and spawn contracts.
 *
 * @example const reason: EndPlayReason = 'destroyed';
 */
export type {
  ActorClass,
  ActorHandle,
  ActorSpec,
  ActorSpawnOptions,
  ActorOther,
  DamageInfo,
  EndPlayReason,
} from './actors/types';
export * from './actors/premade/world';
export * from './actors/premade/gameplay';

/**
 * Presentation actors.
 *
 * @example const cls = CameraActor;
 */
export * from './actors/premade/scene';

/**
 * Which controller drives which pawn.
 *
 * @example possess(ctx, controller, pawn); const move = inputFor(ctx, pawn)?.axis('move');
 */
export {
  possess,
  unPossess,
  controllerOf,
  pawnOf,
  seatOf,
  setSeat,
  inputFor,
  NO_SEAT,
} from './actors/framework/possession';
export type { PawnInput } from './actors/framework/possession';

/** Pawn sight and noise hearing. @example const eyes = senses(); reportNoise(ctx, self.position, 1); */
export { senses, canSee, type SensesOptions } from './actors/premade/components/senses';
export { reportNoise } from './actors/premade/components/noise';

/**
 * Entity-attached audio playback and solo reverb regions.
 *
 * @example playSound(ctx, ambient); stopSound(ctx, ambient);
 */
export {
  audioComponent,
  playSound,
  stopSound,
  isSoundPlaying,
  type AudioComponentOptions,
} from './actors/premade/components/audioComponent';
export { AudioVolume, type AudioVolumeProps } from './actors/premade/world/AudioVolume';

/**
 * Physics constraints between actor roots.
 *
 * @example setConstraintMotor(ctx, door, { mode: 'position', target: 90 });
 */
export {
  physicsJoint,
  constraintValue,
  setConstraintMotor,
  breakConstraint,
  type ConstraintKind,
  type PhysicsJointOptions,
} from './actors/premade/components/physicsJoint';
export { PhysicsJoint, type PhysicsJointProps } from './actors/premade/world/PhysicsJoint';

/**
 * Navigation volumes and pawn behavior trees.
 *
 * @example spawnActor(ctx, NavigationBounds, { position: { x: 0, y: 0, z: 0 } });
 */
export {
  NavigationBounds,
  type NavigationBoundsProps,
} from './actors/premade/world/NavigationBounds';
/**
 * Blocking navigation areas.
 *
 * @example spawnActor(ctx, NavigationModifier, { position: { x: 0, y: 0, z: 0 } });
 */
export {
  NavigationModifier,
  type NavigationModifierProps,
} from './actors/premade/world/NavigationModifier';
/**
 * One-way or two-way navigation links between two points the grid cannot connect.
 *
 * @example spawnActor(ctx, NavigationLink, { position: { x: 0, y: 0, z: 0 }, props: { end: [4, 0, 0] } });
 */
export { NavigationLink, type NavigationLinkProps } from './actors/premade/world/NavigationLink';
/**
 * Gameplay Ability System: attributes, tags, effects and abilities on one component.
 *
 * @example defineEffect({ id: 'poison', duration: 5, period: 1, modifiers: [{ attribute: 'health', op: 'add', magnitude: -2 }] });
 */
export {
  abilities,
  defineEffect,
  defineAbility,
  resetAbilitiesRegistry,
  hasTag,
  hasAnyTag,
  hasAllTags,
  addTag,
  removeTag,
  getAttribute,
  getAttributeBase,
  setAttributeBase,
  applyEffect,
  removeEffect,
  hasEffect,
  grantAbility,
  canActivate,
  activateAbility,
  abilityCooldownRemaining,
  type EffectDefinition,
  type AbilityDefinition,
  type AbilitiesOptions,
} from './actors/premade/components/abilities';
/**
 * Actor inventory and equipment over the gameplay inventory library.
 *
 * @example addItem(player, 'key', 1);
 */
export {
  inventoryComponent,
  addItem,
  removeItem,
  countItem,
  hasItem,
  moveItem,
  transferItem,
  equipItem,
  unequipItem,
  equipped,
  type InventoryComponentOptions,
} from './actors/premade/components/inventoryComponent';
/**
 * Data tables, data assets and row handles for authored content.
 *
 * @example defineDataTable('items', { rows: { sword: { damage: 7 } } });
 */
export {
  defineDataTable,
  dataTable,
  defineDataAsset,
  dataAsset,
  rowHandle,
  resolveRow,
  validateDataTables,
  describeDataTables,
  resetDataTableRegistry,
  type DataFieldSchema,
  type DataSchema,
  type DataRowHandle,
  type DataTable,
  type DataTableCatalogEntry,
} from './data/dataTable';
/**
 * Shared navigation queries and controller behavior trees.
 *
 * @example if (navigationReady()) runBehaviorTree(ctx, ai, tree);
 */
export {
  navigationOf,
  navigationReady,
  runBehaviorTree,
  stopBehaviorTree,
} from './actors/premade/framework/navigation';

/**
 * Persistent ParticleEffect effects and one-shot particle bursts.
 *
 * @example const emitter = particleEffect('fire'); activateEffect(ctx, actor);
 */
export {
  particleEffect,
  activateEffect,
  deactivateEffect,
  spawnEmitterAtLocation,
  type ParticleEffectOptions,
} from './actors/premade/components';
export { ParticleEffect } from './actors/premade/scene/ParticleEffect';
export { PostProcessVolume } from './actors/premade/world/PostProcessVolume';
export { HeightFog } from './actors/premade/world/HeightFog';

/**
 * World widgets and text composed into the game-owned UI model.
 *
 * @example ctx.ui.set([...myScreens, ...actorWidgets()]);
 */
export { worldWidget, setWidget, setWidgetVisible } from './actors/premade/components/worldWidget';
export { worldText, setText } from './actors/premade/components/worldText';
export { actorWidgets } from './actors/premade/components/actorWidgets';

/**
 * The instigator of the last `applyDamage` that removed an entity's health.
 *
 * @example const killer = lastDamageInstigator(pawn);
 */
export { lastDamageInstigator } from './actors/damageAttribution';

/**
 * Spline paths, owned child actors and radial physics forces.
 *
 * @example const path = spline([[0, 0, 0], [0, 0, 5]]); fireImpulse(ctx, source);
 */
export { spline, splineOf, type SplinePath } from './actors/premade/components/spline';
export { attachedActor, attachedActorOf } from './actors/premade/components/attachedActor';
export {
  radialForce,
  fireImpulse,
  type RadialForceOptions,
} from './actors/premade/components/radialForce';
export { ForceField, type ForceFieldProps } from './actors/premade/world/ForceField';

/**
 * The game framework: GameMode, GameState, PlayerState, PlayerController, pawns and AI controllers.
 *
 * @example moveTo(ctx, ai, target);
 */
export * from './actors/premade/framework';

/**
 * Camera booms and seated view targets.
 *
 * @example const eye = cameraComponent(); const arm = cameraArm(4); setViewTarget(ctx, 0, target);
 */
export { cameraComponent } from './actors/premade/components/camera';
export { cameraArm } from './actors/premade/components/cameraArm';
/**
 * Camera boom configuration and allocation-free per-entity readers.
 *
 * @example const options: CameraArmOptions = { rotationLag: true, lagMaxDistance: 2 };
 */
export type { CameraArmComponent, CameraArmOptions } from './actors/premade/components/cameraArm';
export {
  setViewTarget,
  setViewTargetWithBlend,
  viewTargetOf,
} from './actors/premade/components/view';

/**
 * Validate and instantiate JSON actor placements.
 *
 * @example const level = validateLevel({ format: 1, actors: [] }); loadLevel(ctx, level);
 */
export { loadLevel, validateLevel } from './actors/level';
/**
 * Suggest registered actor classes for authoring tools.
 *
 * @example const names = suggestActorClass('APlayerStart');
 */
export { suggestActorClass } from './actors/levelHints';
/**
 * Level document and actor placement contracts.
 *
 * @example const level: LevelFile = { format: 1, actors: [] };
 */
export type { LevelFile, LevelActor, LoadLevelOptions } from './actors/level';
/**
 * The game's own classes, for a reader that has not loaded the game (a tool on Node).
 *
 * @example const level = validateLevel(data, { classes: ['Portal'] });
 */
export type { ValidateLevelOptions } from './actors/validateLevel';
/**
 * The game's levels: which are declared (`defineGame({ levels })`), which is loaded, loading another during play.
 *
 * @example levels.load(ctx, 'cave'); console.log(levels.current, levels.place());
 */
export { levels, MAIN_LEVEL } from './actors/levels';
export type { LevelsFacade } from './actors/levels';
/**
 * How the page lights a run: its start level's `lighting` block, else the game's own.
 *
 * @example const lit = lightingOf(game, 'cave');
 */
export { lightingOf } from './actors/levels';
/**
 * The name of every level actor, written or automatic (`Door1`, `Door2`, ...).
 *
 * @example const names = levelActorNames(level); const first = autoActorName(level, 0);
 */
export { levelActorNames, autoActorName } from './actors/levelNames';
/**
 * Edit a level document by actor name, the way an editor writes a person's changes back.
 *
 * @example const text = levelDocumentOf(applyLevelEdits(level, [{ op: 'set', name: 'exit', position: [3, 1.2, -10.5] }]));
 */
export { applyLevelEdits, levelDocumentOf, LevelEditError } from './actors/levelEdits';
/**
 * The edit vocabulary.
 *
 * @example const edit: LevelEdit = { op: 'remove', name: 'emptyChest' };
 */
export type { LevelEdit, ApplyLevelEditsOptions, Vec3Tuple, QuatTuple } from './actors/levelEdits';
/**
 * Where a level file placed an actor, and the rows a snapshot carries for an editor.
 *
 * @example const source: ActorSource = { level: 'main', entry: 0 };
 */
export type { ActorSource } from './actors/types';
export type { ActorRow } from './actors/save';

/**
 * Describe registered actors as JSON data.
 *
 * @example const catalog = actorCatalog();
 */
export { actorCatalog } from './actors/catalog';
/**
 * Actor authoring catalog contracts.
 *
 * @example const catalog: ActorCatalog = actorCatalog();
 */
export type { ActorCatalog, ActorCatalogEntry, CatalogProp } from './actors/catalog';
/**
 * Describe reusable component factories as JSON data.
 *
 * @example const catalog = componentCatalog();
 */
export { componentCatalog } from './actors/componentCatalog';
/**
 * Component authoring catalog contracts.
 *
 * @example const catalog: ComponentCatalog = componentCatalog();
 */
export type { ComponentCatalog, ComponentCatalogEntry } from './actors/componentCatalog';
/**
 * Property descriptions and authoring constraints.
 *
 * @example const meta: PropMeta = { description: 'Speed.', min: 0 };
 */
export type { PropMeta } from './actors/metadata';

/**
 * Navigation: a grid over the level built from its colliders, paths, flow fields and obstacles.
 *
 * @example
 * ```ts
 * import { createNavGrid } from 'gameable';
 *
 * const nav = createNavGrid({ min: [-20, -20], max: [20, 20], agentRadius: 0.4 });
 * nav.buildFlat(0); // or nav.buildFromPhysics() in init, once the level is loaded
 * const path = new Float32Array(64 * 3);
 * const points = nav.findPath(-10, -10, 10, 10, path);
 * console.log(points);
 * ```
 */
export { createNavGrid } from './nav/navGrid';
/**
 * Navigation contracts and agent states.
 *
 * @example
 * ```ts
 * import { AgentState, type NavGrid } from 'gameable';
 *
 * const done = (state: AgentState) => state === AgentState.Arrived;
 * const size = (nav: NavGrid) => nav.cols * nav.rows;
 * console.log(done, size);
 * ```
 */
export {
  AgentState,
  type CrowdAgentOptions,
  type CrowdMove,
  type CrowdOptions,
  type FlowField,
  type NavGrid,
  type NavGridOptions,
  type NavPoint,
  type NavQuery,
} from './nav/types';
/**
 * Crowds: many agents steering along paths or flow fields while avoiding each other.
 *
 * @example
 * ```ts
 * import { createCrowd, createNavGrid } from 'gameable';
 *
 * const nav = createNavGrid({ min: [-10, -10], max: [10, 10] });
 * nav.buildFlat(0);
 * const crowd = createCrowd(nav, { maxAgents: 32 });
 * crowd.add(1);
 * crowd.moveTo(1, 5, 5);
 * crowd.step(1 / 60);
 * ```
 */
export { createCrowd, type Crowd } from './nav/crowd';
/**
 * Behaviour trees for enemies and units: built once, ticked per entity.
 *
 * @example
 * ```ts
 * import { bt, BtStatus, createBehaviorTree } from 'gameable';
 *
 * const tree = createBehaviorTree(
 *   bt.selector<null>(
 *     bt.sequence(bt.condition(() => false), bt.action(() => BtStatus.Running)),
 *     bt.wait(1),
 *   ),
 * );
 * tree.tick(null, 1, 1 / 60);
 * ```
 */
export {
  bt,
  BtStatus,
  createBehaviorTree,
  type BehaviorTree,
  type BtCheck,
  type BtLeaf,
  type BtNode,
} from './ai/behaviorTree';

/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiScreenAnchor } from 'gameable';
 * const example: UiScreenAnchor = 'top-right';
 * console.log(example);
 * ```
 */
export type { UiScreenAnchor } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiWorldAnchor } from 'gameable';
 * const example: UiWorldAnchor = { entity: 1, offset: [0, 2, 0] };
 * console.log(example);
 * ```
 */
export type { UiWorldAnchor } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiNodeBase } from 'gameable';
 * const example: UiNodeBase = { id: 'menu', anchor: 'center' };
 * console.log(example);
 * ```
 */
export type { UiNodeBase } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiLayout } from 'gameable';
 * const example: UiLayout = { direction: 'row', gap: 8 };
 * console.log(example);
 * ```
 */
export type { UiLayout } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiStack } from 'gameable';
 * const example: UiStack = { type: 'stack', children: [] };
 * console.log(example);
 * ```
 */
export type { UiStack } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiGrid } from 'gameable';
 * const example: UiGrid = { type: 'grid', columns: 2, children: [] };
 * console.log(example);
 * ```
 */
export type { UiGrid } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiPanel } from 'gameable';
 * const example: UiPanel = { type: 'panel', title: 'Menu', children: [] };
 * console.log(example);
 * ```
 */
export type { UiPanel } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiText } from 'gameable';
 * const example: UiText = { type: 'text', text: 'Ready' };
 * console.log(example);
 * ```
 */
export type { UiText } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiButton } from 'gameable';
 * const example: UiButton = { type: 'button', id: 'play', text: 'Play' };
 * console.log(example);
 * ```
 */
export type { UiButton } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiCard } from 'gameable';
 * const example: UiCard = { type: 'card', title: 'Ace', draggable: true, id: 'ace' };
 * console.log(example);
 * ```
 */
export type { UiCard } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiList } from 'gameable';
 * const example: UiList = { type: 'list', children: [], maxHeight: 300 };
 * console.log(example);
 * ```
 */
export type { UiList } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiBar } from 'gameable';
 * const example: UiBar = { type: 'bar', value: 80, max: 100 };
 * console.log(example);
 * ```
 */
export type { UiBar } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiInput } from 'gameable';
 * const example: UiInput = { type: 'input', id: 'name', placeholder: 'Your name' };
 * console.log(example);
 * ```
 */
export type { UiInput } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiNode } from 'gameable';
 * const example: UiNode = { type: 'text', text: 'Ready' };
 * console.log(example);
 * ```
 */
export type { UiNode } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiTheme } from 'gameable';
 * const example: UiTheme = { scale: 1.2, gap: 8 };
 * console.log(example);
 * ```
 */
export type { UiTheme } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiModel } from 'gameable';
 * const example: UiModel = { nodes: [{ type: 'text', text: 'Ready' }] };
 * console.log(example);
 * ```
 */
export type { UiModel } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiEventKind } from 'gameable';
 * const example: UiEventKind = 'click';
 * console.log(example);
 * ```
 */
export type { UiEventKind } from './ui/model';
/**
 * UI data contract.
 *
 * @example
 * ```ts
 * import type { UiEvent } from 'gameable';
 * const example: UiEvent = { kind: 'click', id: 'play', target: '', value: '', x: 0, y: 0 };
 * console.log(example);
 * ```
 */
export type { UiEvent } from './ui/model';

// Collision
export type {
  CollisionChannel,
  CollisionResponse,
  CollisionResponses,
  CollisionEnabled,
  CollisionSetup,
} from './collision/channels';
export { responseBetween } from './collision/channels';
export { collisionProfile } from './collision/profiles';
export type { ProfileName } from './collision/profiles';
export { lowerCollision, traceMask } from './collision/lower';
export type { LoweredCollision } from './collision/lower';
export {
  fitBox,
  fitSphere,
  fitCapsule,
  fitKDop,
  shapeForQuery,
  shapeForSimulation,
} from './collision/bodySetup';
export type { FittedShape, CollisionTraceFlag, CollisionShapeSetup } from './collision/bodySetup';
export { mergeTileColliders, spawnTileColliders } from './collision/tileColliders';
export type {
  CollisionCell,
  TileCollisionBox,
  TileColliderOptions,
} from './collision/tileColliders';

// Character movement
export { characterMovement } from './actors/premade/components/characterMovement';
export type { CharacterMovementOptions } from './actors/premade/components/characterMovement';
export {
  addMovementInput,
  jump,
  stopMovementImmediately,
  setDesiredRotation,
  launchCharacter,
  movementOf,
} from './actors/premade/components/characterMovementInput';
export { hostMoveQuery } from './movement/hostQuery';
export {
  createCharacterMovement,
  stepCharacterMovement,
  DEFAULT_CHARACTER_MOVEMENT,
} from './movement/index';
export type {
  CharacterMovement,
  CharacterMovementSettings,
  Capsule,
  MoveQuery,
  SweepHit,
  Penetration,
  FloorResult,
} from './movement/index';
// Grid movement
export { gridMovement } from './actors/premade/components/gridMovement';
export {
  requestGridMove,
  gridStateOf,
  faceTile,
  teleportToTile,
} from './actors/premade/components/gridMovementRuntime';
export { gridInputFromKeys } from './actors/premade/components/gridMovementInput';
export type {
  GridDirection,
  GridTile,
  GridState,
  GridMovementOptions,
} from './actors/premade/components/gridMovementTypes';

/**
 * Look up component metadata by its current or deprecated factory name.
 *
 * @example const description = componentDescription('cameraArm');
 */
export { componentDescription } from './actors/componentCatalog';

/** @deprecated use senses */
export { senses as pawnSensing } from './actors/premade/components/senses';

/** @deprecated use SensesOptions */
export type { SensesOptions as PawnSensingOptions } from './actors/premade/components/senses';

/** @deprecated use physicsJoint */
export { physicsJoint as physicsConstraint } from './actors/premade/components/physicsJoint';

/** @deprecated use PhysicsJointOptions */
export type { PhysicsJointOptions as PhysicsConstraintOptions } from './actors/premade/components/physicsJoint';

/** @deprecated use PhysicsJoint */
export { PhysicsJoint as PhysicsConstraintActor } from './actors/premade/world/PhysicsJoint';

/** @deprecated use PhysicsJointProps */
export type { PhysicsJointProps as PhysicsConstraintProps } from './actors/premade/world/PhysicsJoint';

/** @deprecated use NavigationBounds */
export { NavigationBounds as NavMeshBoundsVolume } from './actors/premade/world/NavigationBounds';

/** @deprecated use NavigationBoundsProps */
export type { NavigationBoundsProps as NavMeshBoundsProps } from './actors/premade/world/NavigationBounds';

/** @deprecated use NavigationModifier */
export { NavigationModifier as NavModifierVolume } from './actors/premade/world/NavigationModifier';

/** @deprecated use NavigationModifierProps */
export type { NavigationModifierProps as NavModifierProps } from './actors/premade/world/NavigationModifier';

/** @deprecated use NavigationLink */
export { NavigationLink as NavLinkProxy } from './actors/premade/world/NavigationLink';

/** @deprecated use NavigationLinkProps */
export type { NavigationLinkProps as NavLinkProps } from './actors/premade/world/NavigationLink';

/** @deprecated use abilities */
export { abilities as abilitySystem } from './actors/premade/components/abilities';

/** @deprecated use resetAbilitiesRegistry */
export { resetAbilitiesRegistry as resetAbilitySystemRegistry } from './actors/premade/components/abilities';

/** @deprecated use AbilitiesOptions */
export type { AbilitiesOptions as AbilitySystemOptions } from './actors/premade/components/abilities';

/** @deprecated use particleEffect */
export { particleEffect as niagaraComponent } from './actors/premade/components';

/** @deprecated use ParticleEffectOptions */
export type { ParticleEffectOptions as NiagaraOptions } from './actors/premade/components';

/** @deprecated use ParticleEffect */
export { ParticleEffect as NiagaraActor } from './actors/premade/scene/ParticleEffect';

/** @deprecated use HeightFog */
export { HeightFog as ExponentialHeightFog } from './actors/premade/world/HeightFog';

/** @deprecated use worldWidget */
export { worldWidget as widgetComponent } from './actors/premade/components/worldWidget';

/** @deprecated use worldText */
export { worldText as textRender } from './actors/premade/components/worldText';

/** @deprecated use attachedActor */
export { attachedActor as childActor } from './actors/premade/components/attachedActor';

/** @deprecated use attachedActorOf */
export { attachedActorOf as childActorOf } from './actors/premade/components/attachedActor';

/** @deprecated use ForceField */
export { ForceField as RadialForceActor } from './actors/premade/world/ForceField';

/** @deprecated use ForceFieldProps */
export type { ForceFieldProps as RadialForceProps } from './actors/premade/world/ForceField';

/** @deprecated use cameraArm */
export { cameraArm as springArm } from './actors/premade/components/cameraArm';

/** @deprecated use waypointMovement */
export { waypointMovement as interpToMovement } from './actors/premade/gameplay/movement/waypointMovement';

/** @deprecated use WaypointMovementOptions */
export type { WaypointMovementOptions as InterpOptions } from './actors/premade/gameplay/movement/waypointMovement';

/** @deprecated use WaypointMovementHandle */
export type { WaypointMovementHandle as InterpHandle } from './actors/premade/gameplay/movement/waypointMovement';

/** @deprecated use WaypointMovementComponent */
export type { WaypointMovementComponent as InterpComponent } from './actors/premade/gameplay/movement/waypointMovement';

/**
 * Detached gameplay helper metadata for authoring tools.
 *
 * @example const modules = moduleCatalog().modules;
 */
export { moduleCatalog } from './gameplay/moduleCatalog';
/**
 * Gameplay helper metadata and option shapes.
 *
 * @example const catalog: ModuleCatalog = moduleCatalog();
 */
export type {
  ModuleCatalog,
  ModuleCatalogEntry,
  ModuleDescription,
  ModuleOptionMeta,
} from './gameplay/moduleCatalog';

/**
 * Circuit laps, swept gates and live standings for synthetic or physical movers.
 *
 * @example
 * ```ts
 * import { createCircuitRace } from 'gameable';
 * const race = createCircuitRace({id: 'track', laps: 3, maxRacers: 8, gates: ['start', 'turn']});
 * console.log(race.standings);
 * ```
 */
export {
  createCircuitRace,
  type CircuitOptions,
  type CircuitRacer,
  type RaceProgress,
  type CircuitRace,
} from './gameplay/circuitRace';
/**
 * Pure bounded gate and section calculations.
 *
 * @example
 * ```ts
 * import { sectionDistance } from 'gameable';
 * console.log(sectionDistance([0,0,3], [[0,0,0],[0,0,10]]));
 * ```
 */
export {
  crossingFraction,
  sectionDistance,
  type CircuitGate,
  type CircuitPoint,
} from './gameplay/circuitProgress';

/**
 * Dynamic box root and transient vehicle controls.
 *
 * @example const root = vehicleMovement({ handling: 'drift' });
 */
export {
  vehicleMovement,
  vehicleStateOf,
  setVehicleInput,
  resetVehicle,
} from './actors/premade/components/vehicleMovement';
/**
 * Vehicle handling preset and explicit overrides.
 *
 * @example const options: VehicleOptions = { maxSpeed: 30 };
 */
export type { VehicleOptions } from './actors/premade/components/vehicleSettings';

/**
 * World-space chassis impulses and timed minimum-combined tyre grip effects.
 *
 * @example setVehicleGrip(ctx, car, 'rocket', 0.3, ctx.elapsed + 0.6);
 */
export {
  applyVehicleImpulse,
  setVehicleGrip,
  clearVehicleGrip,
} from './actors/premade/gameplay/vehicleEffects';
/**
 * Place or spawn a timed spherical oil area with grip recovery after exit.
 *
 * @example spawnActor(ctx, VehicleGripVolume, { position: hit.point, props: { radius: 3 } });
 */
export {
  VehicleGripVolume,
  type VehicleGripVolumeProps,
} from './actors/premade/gameplay/VehicleGripVolume';

/**
 * Read revisioned circuit standings from the client's parsed HUD model.
 *
 * @example
 * ```ts
 * import { circuitStandings, type CircuitStandings, type CircuitStanding } from 'gameable';
 * const model = { circuits: { track: { revision: 0, rows: [] } } };
 * const state: CircuitStandings | undefined = circuitStandings(model, 'track');
 * const rows: readonly CircuitStanding[] = state?.rows ?? [];
 * console.log(rows);
 * ```
 */
export {
  circuitStandings,
  type CircuitStandings,
  type CircuitStanding,
} from './gameplay/circuitRace';

export type { ActionDecl, ActionState } from './actions';

/**
 * Fixed-tilt camera rigs for top-down, isometric and strategy games. Omit player.camera.
 *
 * @example const rig = createTopDownCamera(); rig.pan(1, 0);
 */
export { createTopDownCamera, topDownEye, topDownForward } from './view/topDown';
/**
 * JSON pose and controls for the top-down rig.
 *
 * @example const options: TopDownCameraOptions = { distance: 20 };
 */
export type { TopDownCameraState, TopDownCameraOptions, TopDownCamera } from './view/topDown';
/**
 * A snapshot-safe top-down view on an active CameraActor subclass.
 *
 * @example const view = topDownCamera({ distance: 14 });
 */
export { topDownCamera } from './actors/premade/components/topDownCamera';
/**
 * Pawn walking orders independent of player or AI possession.
 *
 * @example simpleMoveTo(ctx, player, goal); stepMoves(ctx);
 */
export { simpleMoveTo, stopMove, moveState, stepMoves } from './gameplay/command/moves';
/**
 * Allocation-free navigation previews and packed-path measurements.
 *
 * @example previewPath(ctx, start, goal, path, result, { budget: 4 });
 */
export { previewPath, pathLength, pointAlongPath, type PathPreview } from './gameplay/command/path';
/**
 * Bounded unit selection with additive click and box operations.
 *
 * @example const selection = createSelection(); selection.toggle(unit);
 */
export { createSelection, type Selection } from './gameplay/command/selection';
/**
 * Centred grid formation slots and group walking orders.
 *
 * @example orderMove(ctx, selection.entities, goal);
 */
export { formationSlot, orderMove } from './gameplay/command/formation';
/**
 * Allocation-free screen/world projection and caller-owned cursor hit results.
 *
 * @example
 * ```ts
 * import { defineGame, hitUnderCursor, type CursorHit } from 'gameable';
 * const hit: CursorHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, entity: 0, distance: 0 };
 * export default defineGame({ update(ctx) { hitUnderCursor(ctx, hit); } });
 * ```
 */
export {
  rayFromCamera,
  projectToScreen,
  viewport,
  screenRay,
  worldToScreen,
  hitUnderCursor,
  rayToGround,
  type Viewport,
  type ScreenRay,
  type ScreenPoint,
  type CursorHit,
} from './view';
/**
 * Fixed side view with directional lead, vertical dead zone and level bounds.
 *
 * @example const rig = sideScrollCamera({ minX: 0, maxX: 40 });
 */
export { sideScrollCamera } from './sideScrollCamera';
/**
 * Side camera configuration.
 *
 * @example const options: SideScrollCameraOptions = { minX: 0, maxX: 40 };
 */
export type { SideScrollCameraOptions } from './sideScrollCamera';
/**
 * One-way platform for characterMovement, with per-character drop-through.
 *
 * @example spawnActor(ctx, SoftPlatform, { position: { x: 4, y: 2, z: 0 } });
 */
export { SoftPlatform } from './actors/premade/gameplay/softPlatform';
/**
 * Ignore a supporting soft platform for this character only.
 *
 * @example dropThroughPlatform(hero.entity);
 */
export { dropThroughPlatform } from './actors/premade/gameplay/softPlatform';
export type { SpotLightCmd } from './lightTypes';
export { stamina, staminaOf } from './actors/premade/components/stamina';
export type { StaminaOptions, StaminaState } from './actors/premade/components/stamina';

/**
 * Runtime entity and actor visibility, preserved in snapshots.
 *
 * @example
 * ```ts
 * import { visibility } from 'gameable';
 * visibility.setHidden(entity, true);
 * visibility.setHidden(actor.component('mesh'), false);
 * ```
 */
export { visibility } from './visibility';

/**
 * Shared camera frustum calculation and reusable scratch for host render adapters.
 *
 * @example const frustum = makeFrustum(); cameraFrustum(camera.state, 800, 600, frustum);
 */
export { cameraFrustum, makeFrustum } from './camera/frustum';
/**
 * Minimal camera view values and blending.
 *
 * @example const view = viewInfo.create({ orthoWidth: 20, projection: 'orthographic' });
 */
export { viewInfo } from './camera/viewInfo';
/**
 * Camera component and rendering settings.
 *
 * @example const options: CameraComponentOptions = { orthoWidth: 20 };
 */
export type { CameraComponent, CameraComponentOptions } from './actors/premade/components/camera';
/**
 * Camera exposure and grading (VFX feature), plus optional splat-layer DOF.
 *
 * @example const settings: CameraPostProcessSettings = { exposure: 1.2 };
 */
export type { CameraPostProcessSettings } from './types';
/**
 * Caller-owned camera extents and drawing rectangle.
 *
 * @example const frustum: CameraFrustum = makeFrustum();
 */
export type { CameraFrustum } from './camera/frustum';

/**
 * Access CameraActor settings and signal cuts without mutating its frozen class.
 *
 * @example cameraActorComponent.configure(view, { orthoWidth: 20 }); notifyCameraCut(view);
 */
export { cameraActorComponent, notifyCameraCut } from './actors/premade/scene/CameraActor';
/** Per-seat camera transitions and effects.
 *
 * @example const manager = cameraManager.forSeat(0);
 */
export { cameraManager, CameraManager, CameraModifiers, blendAlpha } from './cameraManager';
export type {
  CameraPOV,
  CameraModifier,
  CameraShakeOptions,
  ViewTargetBlendFunction,
  ViewTargetTransitionParams,
} from './cameraManager';
export { hasActiveCameraComponent, getActorEyesViewPoint } from './cameraManager/actorView';
export { playerControllerCamera } from './actors/premade/framework/playerControllerCamera';

export type { CameraColorSettings } from './cameraManager/postProcess';
/**
 * Independent, snapshot-safe scene capture cameras and mesh texture bindings.
 *
 * @example const capture = sceneCapture.create(entity); sceneCapture.bind(capture, monitor);
 */
export { sceneCapture } from './sceneCapture';
/**
 * Capture camera configuration and source types.
 *
 * @example const options: SceneCaptureOptions = { source: 'depth' };
 */
export type {
  SceneCaptureOptions,
  SceneCaptureConfig,
  SceneCapturePostProcess,
  SceneCaptureSource,
  CapturePrimitiveRenderMode,
  SceneCaptureCamera,
} from './sceneCapture/types';
/**
 * Attach an independent capture to an actor component.
 *
 * @example const capture = sceneCaptureComponent({ fovYDeg: 60 });
 */
export { sceneCaptureComponent } from './actors/premade/components/sceneCapture';
/**
 * Placeable independent 2D capture; its root entity is the capture handle.
 *
 * @example const actor = spawnActor(ctx, SceneCaptureActor);
 */
export { SceneCaptureActor } from './actors/premade/scene/SceneCaptureActor';

/**
 * Main-view actor/component visibility options for a seated controller.
 *
 * @example const filter: ViewFilterOptions = { hiddenComponents: [entity] };
 */
export type { ViewFilterOptions } from './sceneCapture/viewFilter';

/** Placeable six-face reflection capture with an enabled prop.
 *
 * @example const probe = spawnActor(ctx, SceneCaptureCubeActor);
 */
export { SceneCaptureCubeActor } from './actors/premade/scene/SceneCaptureCubeActor';

/** Attach a cube capture to an actor component.
 *
 * @example const probe = sceneCaptureCubeComponent({ captureRotation: true });
 */
export { sceneCaptureCubeComponent } from './actors/premade/components/sceneCaptureCube';

/** Supported capture-local draw settings, using editor show-flag names.
 *
 * @example const flags: SceneCaptureShowFlags = { fog: false };
 */
export type { SceneCaptureShowFlag, SceneCaptureShowFlags } from './sceneCapture/showFlags';
