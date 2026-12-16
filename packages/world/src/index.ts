/**
 * `gameable/world`: a world package loaded and made playable.
 *
 * A world package is one folder with `world.json`: the place, every thing in
 * it with a name and a position, what can move, what it sounds like, and where
 * the player starts (`docs/concepts/worlds.md`). This package reads it and puts
 * it in the engine:
 *
 * - {@link readWorld} reads and checks the record (pure, runs in node).
 * - {@link world} is the `EngineModule`; its service, `engine.get('world')`,
 *   loads a package and answers questions about its things.
 * - {@link createWorldBridge} hands the world to game code in the wasm guest:
 *   `world-event`s in, `thing` commands out (the SDK's `things` facade).
 *
 * Every export below carries its own TSDoc and a runnable `@example` at its
 * declaration site.
 *
 * @example
 * ```ts
 * import { world } from 'gameable/world';
 *
 * const engine = await createEngine({ canvas, manifest, modules: [physics(), audio(), splat(), world()] });
 * await engine.get('world').load('worlds/forgotten-attic/');
 * console.log(engine.get('world').find('the trunk')?.label); // 'steamer trunk'
 * ```
 */

export { worldAssetId, worldAssets, type WorldAsset } from './assets.js';

export {
  createWorldBridge,
  type WorldBridge,
  type WorldBridgeOptions,
  type WorldRiders,
} from './bridge.js';

export {
  materialOf,
  readWorld,
  WORLD_FORMAT,
  WorldFormatError,
  type Quadruple,
  type Triple,
  type WorldBody,
  type WorldBox,
  type WorldCollision,
  type WorldFileTransform,
  type WorldForms,
  type WorldLayer,
  type WorldLayerSplat,
  type WorldLayerTransform,
  type WorldLight,
  type WorldMeshForm,
  type WorldPlace,
  type WorldPlaceLayer,
  type WorldRecord,
  type WorldRoute,
  type WorldSplatForm,
  type WorldThingRecord,
  type WorldWalkRecord,
} from './format.js';

export {
  createMotionTracker,
  nextSound,
  type MotionStep,
  type MotionTracker,
  type MotionTuning,
} from './impacts.js';

export { FIT_AGREE, fitOf } from './fit.js';
export {
  BARS,
  HOLD_TURN,
  MachineDrive,
  outlineOverlap,
  STEERING,
  steerAngleAt,
  TURNING,
  UPRIGHT,
  type DriveLayers,
  type DriveWorld,
  type ExternalMotion,
  type MachineHandling,
} from './driving.js';
export {
  castingSun,
  enableShadows,
  SUN_SHADOW,
  SunShadows,
  type SplatShadowReceiver,
  type SunShadowsOptions,
} from './sunShadows.js';
export {
  BLADE_ATTRIBUTES,
  bladeMaterial,
  bladeShape,
  CellLayer,
  fbm,
  GroundMap,
  seeded,
  smoothShare,
  STONE_ATTRIBUTES,
  stoneMaterial,
  stoneShape,
  vnoise,
  type BladeKind,
  type BladeSpec,
  type CellLayerSpec,
  type GroundMapOptions,
  type GroundPainting,
  type LayCell,
  type RoutePath,
} from './groundCover.js';
export { Crowds, type CrowdGroup, type CrowdsOptions } from './crowds.js';
export { FarThings, type FarThingsOptions } from './farThings.js';
export {
  blendedByVertexAlpha,
  capTextures,
  CELL_HALF_METRE,
  countTriangles,
  halfMetreCell,
  loadModel,
  opaqueCells,
  placeCopies,
  placeInCells,
  rockShapes,
  rocksMesh,
  TiledCollision,
  turnPiece,
  type CollisionCut,
  type CollisionShape,
  type PlaceCopiesOptions,
  type PlaceInCellsOptions,
  type Placement,
  type Rock,
  type TiledCollisionOptions,
} from './drops.js';

export { createWorldLabels, type WorldLabels } from './labels.js';

export { type WorldLayerState } from './layers.js';

export { createWorldLights } from './light.js';

export { turnOf, worldListOf, yawToQuaternion } from './list.js';

export {
  axleRise,
  controlValue,
  jointMatrix,
  jointsOver,
  orderParts,
  spotFrame,
  steerShown,
  travelFor,
  type Matrix16,
  type WorldControlRecord,
  type WorldJointRecord,
  type WorldPartRecord,
  type WorldRiderSpot,
  type WorldVehicleRecord,
  type WorldWheelRecord,
} from './parts.js';

export {
  createBreaker,
  hullSetsOf,
  isInPieces,
  pieceCentre,
  pieceRecord,
  piecesOf,
  type Breaker,
  type BreakerHost,
  type BreakerPiece,
  type BreakerThing,
  type HullSource,
  type WorldPiece,
} from './pieces.js';

export {
  world,
  WORLD_BODY_BASE,
  type LoadedWorld,
  type WorldLoadOptions,
  type WorldLoadProgress,
  type WorldModuleOptions,
  type WorldNotice,
  type WorldRide,
  type WorldService,
  type WorldThingsForm,
} from './module.js';

export {
  applyFileTransform,
  heightsToMesh,
  layerMatrixOf,
  placeTransformOf,
  type PlaceTransform,
} from './place.js';

export {
  DESK_PLACES_BUDGET,
  insideRings,
  nextPlaceStep,
  PHONE_PLACES_BUDGET,
  placeDistance,
  rankPlaces,
  rankPlacesAhead,
  ridePath,
  startPlace,
  worldSphere,
  type PlaceSlot,
  type PlaceStep,
} from './places.js';

export {
  createPlainWorld,
  plainWorldOf,
  type PlainWorld,
  type PlainWorldNumbers,
} from './plain.js';

/**
 * Package identity marker for `gameable/world`.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/world';
 *
 * console.log(PACKAGE); // 'gameable/world'
 * ```
 */
export const PACKAGE = '@gameable/world' as const;
