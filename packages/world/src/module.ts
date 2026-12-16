/**
 * The `world` engine module: a world package loaded and made playable.
 *
 * `engine.get('world').load(address)` reads the package's record, adds its
 * files to the asset registry by id, and puts the world in the engine: the
 * place in either form where the record says, its collision as one solid
 * body, the sky and far distance from its panorama, its light, every loose
 * thing drawn at its placement as a body that falls and can be pushed, and the
 * sounds (the place's loop, a thing's own sound on a real knock). It keeps the
 * list of things up to date as they move and answers the questions a page, a
 * character or game code asks of it.
 *
 * A loose thing is drawn in either form the package gives it: its model, or its
 * points (`forms.splat`, lit by the maker to match the place). Points only sort
 * against points of the same object, so in a place made of points a thing's
 * points are put in the place's own object (`createSplatParts`) and move there
 * with the thing's body: what is in front of the thing hides it, and it hides
 * what is behind. `drawThingsAs` changes the form while the world is in.
 *
 * Per fixed step the module reads each loose thing's pose after the physics
 * step (one wasm crossing a thing that is awake), and allocates nothing.
 */
import { fetchGameFile, gameUrl } from '@gameable/assets';
import { parseManifest } from '@gameable/assets';
import type { AudioEngine } from '@gameable/audio';
import { requireRenderContext, type EngineContext, type EngineModule } from '@gameable/core';
import {
  compoundShapeFromHulls,
  BODY_STRIDE,
  convexHullFromPoints,
  loadJolt,
  meshShapeFromGeometry,
  MONOWHEEL,
  MOTORCYCLE_WHEEL_STRIDE,
  type JoltShape,
  type Motorcycle,
  type PhysicsService,
} from '@gameable/physics-jolt';
import {
  findThing,
  limitWalk,
  moveThing,
  standFor,
  thingsNear,
  type WorldList,
  type WorldStand,
  type WorldThing,
} from '@gameable/sdk';
import {
  createSplatParts,
  isWebGPUBackend,
  SPLAT_RENDER_ORDER,
  type SplatParts,
  type SplatPartsIn,
  type SplatService,
} from '@gameable/splat';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  Box3,
  type DirectionalLight,
  type LightProbe,
  EquirectangularReflectionMapping,
  Group,
  HemisphereLight,
  Matrix4,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  type Mesh,
  type Object3D,
  type Texture,
} from 'three/webgpu';

import { worldAssetId, worldAssets } from './assets.js';
import { checkSupport } from './support.js';
import { sharedModels, type SharedModels } from './shared.js';
import { freezeStill, isStillThing, placeStill } from './still.js';
import {
  blendedByVertexAlpha,
  loadModel,
  placeCopies,
  placeInCells,
  TiledCollision,
  type Placement,
} from './drops.js';
import { materialOf, readWorld, type WorldRecord, type WorldThingRecord } from './format.js';
import {
  createMotionTracker,
  nextSound,
  type MotionTracker,
  type MotionTuning,
} from './impacts.js';
import {
  addHeldCharacters,
  COLLISION_PIECES,
  createCollisionPieces,
  cutCollision,
  fetchCollision,
  heldCharacterSpots,
  type CollisionPiecesLoader,
  type CollisionPiecesState,
  type PieceRows,
} from './collision-pieces.js';
import { createWorldLabels, type WorldLabels } from './labels.js';
import { loadWorldLayers, type WorldLayers, type WorldLayerState } from './layers.js';
import { createWorldLights } from './light.js';
import { thingOrder } from './order.js';
import { fitOf } from './fit.js';
import { turnOf, worldListOf } from './list.js';
import {
  controlValue,
  driveShare,
  jointMatrix,
  monowheelClear,
  orderParts,
  spotFrame,
  steerShown,
  travelFor,
  TUNED_BIKE,
  type WorldJointRecord,
} from './parts.js';
import {
  createBreaker,
  hullSetsOf,
  isInPieces,
  pieceCentre,
  pieceRecord,
  piecesOf,
  type Breaker,
  type BreakerThing,
} from './pieces.js';
import { applyFileTransform, heightsToMesh, placeTransformOf } from './place.js';
import { castShadows, createPlainWorld, plainSlab, plainWorldOf } from './plain.js';
import { markSplatFree } from './splatFree.js';

import { DROP_BODY_BASE, WORLD_BODY_BASE } from './ids.js';

export { DROP_BODY_BASE, WORLD_BODY_BASE };
/** A ground's collision tile, metres a side, and how many are built a frame. */
const GROUND_TILE = 24;
const GROUND_TILES_PER_FRAME = 3;

/** Sound handles the module plays on; a game mints its own from 1 up. */
const SOUND_BASE = 2_000_000_000;
const IMPACT_VOICES = 32;
const ROOM_SOUND = SOUND_BASE + 100;

/** `defaultLayer` and `staticGeometry` of the WIT collision layers. */
const LAYER_DEFAULT = 1 << 0;
const LAYER_STATIC = 1 << 1;
/** Seconds a part the rider works (a lever, a pedal) takes to follow what is asked. */
const CONTROL_SECONDS = 0.18;
/** A driving thing's weight is put on its wheels' line when its shape has it further to one side than this, metres. */
const VEHICLE_ASIDE = 0.01;

/** A point as three numbers or as `{x, y, z}`. */
type PointLike = { readonly x: number; readonly y: number; readonly z: number };

/** What `load` is asked. */
export interface WorldLoadOptions {
  /** Take the place's lighter copy when it has one (a phone). Default false. */
  readonly lite?: boolean;
  /**
   * Which copy of each loose thing to draw: `lite`, its lighter copy for games
   * when the package has one, or `full`. Left out: the lighter copy, except in a
   * world with no place (`kind: 'object'`) on a desk (`lite` not set), where the
   * thing is the whole picture and its full copy is taken, textures of 8192 a
   * side and all.
   */
  readonly thingCopies?: 'lite' | 'full';
  /** Draw the place in this form when the package has it, instead of the record's `use`. */
  readonly placeForm?: 'splat' | 'mesh';
  /**
   * Draw every loose thing in this form when the package has it for that thing: its model
   * (`mesh`) or its points (`splat`). Left out, the form last asked of `drawThingsAs`, which
   * starts as `record`: each thing's own `use`.
   */
  readonly thingsAs?: WorldThingsForm;
  /** What the place's colour bytes mean when it is points; `srgb` (the default) for a made place. */
  readonly placeColorSpace?: 'srgb' | 'linear';
  /**
   * The largest side a thing's textures keep, in pixels; larger ones are made
   * smaller once, on arrival. 0 (the default) keeps them as authored, up to
   * the largest the graphics card takes (8192 on most): a larger one is made
   * that size on arrival, and the console says so.
   */
  readonly maxTextureSize?: number;
  /**
   * Load each model file once for every thing made from it (`shared.ts`): each thing draws its own
   * objects and materials, sharing the file's geometry and pictures. Default false: every thing
   * loads its own copy, as always. A game that changes one thing's geometry or pictures in place
   * leaves it off.
   */
  readonly shareModels?: boolean;
  /** How loud the place's loop plays, 0 to 1. Default 0.5. */
  readonly roomVolume?: number;
  /**
   * Things to have in before the world is playable, by id (a game's own player's vehicle, say:
   * games load in order). The load then resolves once the place, its collision and these are in;
   * every other loose thing comes after, each given its body and drawn as it lands (`stage:
   * 'thing'` goes on being told), and `thingsIn` says when the last is in. Until a thing is in,
   * the calls that take it do nothing and {@link WorldService.isIn} says false. Left out, or
   * naming no thing of the package: every thing is in before playable, as always.
   */
  readonly thingsFirst?: readonly string[];
  /**
   * With `thingsFirst`: the other things start loading only once this resolves (the game's own
   * first rider standing, say, so they never take the line from it). Left out: at once.
   */
  readonly thingsAfter?: Promise<unknown>;
  /**
   * For a world made of several places: the points held at once, its backdrop and its places
   * together. Left out: `DESK_PLACES_BUDGET`, or `PHONE_PLACES_BUDGET` with `lite`. A place
   * beyond it waits, and the farthest one in is let go when a nearer one needs its room; the
   * backdrop and the place the rider starts in are held whatever it says.
   */
  readonly placesBudget?: number;
  /**
   * Keep still things out of the per-frame place update: a loose thing that moves only as its body
   * does (no moving parts, no rider's seat, not a vehicle) has its holder placed only when the body
   * moves, and its model's objects worked out once (`still.ts`). A game that moves an object inside
   * such a model by hand must leave this off: the model would no longer show it. Default false.
   */
  readonly stillThings?: boolean;
  /**
   * Mark every loose thing's model as holding no splat, so the splat layer's walk of the scene
   * each frame does not look below it (`splatFree.ts`). A game that hangs a splat inside a loose
   * thing's model must leave this off: the layer would no longer find it. Default false.
   */
  readonly splatFreeThings?: boolean;
  /** Told as each part arrives. */
  readonly onProgress?: (progress: WorldLoadProgress) => void;
}

/** Which form the loose things are drawn in: each thing's own `use`, models, or points. */
export type WorldThingsForm = 'record' | 'mesh' | 'splat';

/** One step of a load. */
export interface WorldLoadProgress {
  /**
   * What just arrived. In a world made of several places `backdrop` is told once and `place`
   * once for each place as it is drawn (and again when one is let go), before and after
   * `playable`.
   */
  readonly stage:
    'record' | 'sky' | 'collision' | 'backdrop' | 'place' | 'thing' | 'playable' | 'sounds';
  /** Milliseconds since `load` was called. */
  readonly ms: number;
  /**
   * For `thing`: how many things are in, and how many there are. For `place` in a world made
   * of several: how many places are in, and how many there are.
   */
  readonly done: number;
  readonly total: number;
  /** For `place` in a world made of several: the id of the place that came (or went). */
  readonly place?: string;
}

/** A world that is in the engine. */
/** A painted model of the package, as it stands now. */
export interface WorldGroundState {
  readonly id: string;
  /** Whether its model is in the scene. */
  state: 'waiting' | 'in';
  /** The model, once in. */
  object: Object3D | null;
}

/**
 * A game's rules for a package's instanced placements (`placements` laid by cell): when they may be laid, where one may
 * stand, and the ground's height under it. Without rules every placement stands where its list says, at once.
 */
export interface PlacingRules {
  /** When the lists may be laid (a game whose ground map comes with its places waits for them); asked each frame until true. */
  readonly ready?: () => boolean;
  /** Whether a placement may stand at a point; one that may not is left out. */
  readonly standable?: (x: number, z: number) => boolean;
  /** The ground's height at a point; the placement's own when absent. */
  readonly ground?: (x: number, z: number) => number;
}

export interface LoadedWorld {
  /** The record as read. */
  readonly record: WorldRecord;
  /** The list of things, kept up to date as loose things move. */
  readonly list: WorldList;
  /** The address of the package's folder, with its trailing slash. */
  readonly base: string;
  /** Milliseconds from the call to each part arriving: `record`, `sky`, `collision`, `place`, `things`, `sounds`. */
  readonly timings: Readonly<Record<string, number>>;
  /** Resolves when everything is in, the sounds included. */
  readonly complete: Promise<void>;
  /**
   * Resolves when every loose thing is in: with the load itself, unless the load named
   * `thingsFirst` (then when the last of the others has landed).
   */
  readonly thingsIn: Promise<void>;
  /**
   * The places of a world made of several, as they stand now, in the record's order: each
   * one's id, whether it is `waiting`, `loading` or `in`, its points and its file's bytes, and
   * when it was asked for and drawn. Empty for a world of one place.
   */
  readonly places: readonly WorldLayerState[];
  /** The same for the world's backdrop; null for a world without one. */
  readonly backdrop: WorldLayerState | null;
  /**
   * Resolves when every place is in (with a budget too small for all of them: when every place
   * it has room for is in). At once for a world of one place.
   */
  readonly placesIn: Promise<void>;
  /** The points a world made of several places holds at once at most; 0 for a world of one place. */
  readonly placesBudget: number;
  /**
   * The sounds, as they stand: whether the place's loop is playing, how many of the things'
   * own sounds are in, and how many times one has been played on a knock.
   */
  readonly sounds: { room: boolean; impacts: number; played: number };
  /**
   * The loose things' points: how many things the package gives points for, how many points
   * that is, and whether they are drawn inside the place's own object (`inPlace`: sorted with
   * the place's points, WebGPU and a place made of points) or each as an object of its own
   * (drawn over the place's points, wherever they stand).
   */
  readonly points: { things: number; total: number; inPlace: boolean };
  /** Which copy of each loose thing's model was taken: its lighter one or its full one. */
  readonly copies: 'lite' | 'full';
  /** The package's painted models (`grounds`), in the record's order, as they stand now. */
  readonly grounds: readonly WorldGroundState[];
  /** True once every ground's collision tile is in the physics (at once for a package with none). */
  groundsSolid: boolean;
  /** The package's placed models: copies (a body each), instances laid, and placements left out by the rules. */
  readonly placements: { copies: number; instanced: number; dropped: number };
  /**
   * True for a world with no place (`kind: 'object'`): a plain world of one colour, a level
   * floor that is solid and takes the things' shadows, no horizon and no walls.
   */
  readonly plain: boolean;
  /**
   * The place's light as live engine lights, or null when the package gives none: its suns
   * and its surrounding light (nine red-green-blue terms, three's light-probe order). It is
   * the shape the character bridge's `lighting.set` takes, so one line lights exported
   * characters like the place.
   */
  readonly light: {
    readonly suns: readonly DirectionalLight[];
    readonly ambient: readonly (readonly [number, number, number])[];
  } | null;
}

/**
 * Where a rider meets a thing: an object at each of its rider spots, in the scene, moving
 * with the part the spot is on (a grip turns with the handlebars). Each object's own +z is
 * the way a character there faces, its +y up, its +x the character's left; a grip's +x
 * runs along its bar. It is the shape the character bridge's `seat` takes, so one line
 * sits a character on the thing: `characters.seat(entity, world.rideOf(thing))`.
 */
export interface WorldRide {
  /** The seat: the top of its surface. */
  readonly seat: Object3D;
  /** The grips, left then right; null for one the package does not name. */
  readonly hands: readonly [Object3D | null, Object3D | null];
  /** The foot rests, left then right (the top of each); null for one the package does not name. */
  readonly feet: readonly [Object3D | null, Object3D | null];
  /** Every spot by its name in the package (`seat`, `gripLeft`, `gripRight`, `footLeft`, `footRight`). */
  readonly spots: ReadonlyMap<string, Object3D>;
  /** The middle of the thing's base: what stands on the floor under the seat. */
  readonly floor: Object3D;
  /**
   * Bring the thing's drawing, and so its spots, to where they stand this frame (the
   * service's `present`); the character bridge calls it before it reads the objects.
   *
   * @param alpha The frame's interpolation factor between the last two fixed steps.
   */
  refresh(alpha: number): void;
}

/** What the world tells whoever listens. The record is reused: read it, do not keep it. */
export interface WorldNotice {
  /**
   * `loaded`, `hit` (a loose thing was knocked), `moved` (a loose thing is somewhere new),
   * `unloaded`, `joint` (a joint with limits of a thing with moving parts stands somewhere new),
   * `broken` (pieces came off a thing in pieces), `mended` (it is whole again), `held` (a loose
   * thing is held asleep where it is until the ground under it is in: `isHeld`) or `freed` (its
   * ground is in and it goes on as it was going).
   */
  kind: 'loaded' | 'hit' | 'moved' | 'unloaded' | 'joint' | 'broken' | 'mended' | 'held' | 'freed';
  /** The thing, for `hit`, `moved`, `joint`, `broken` and `mended`. */
  thing: WorldThing | null;
  /** For `hit`: how hard, 0 to 1. For `joint`: the joint's value. For `broken`: 1 when nothing of the thing holds together. */
  strength: number;
  /** For `broken`: the pieces that came off; for `mended`: the ones that went back. */
  pieces?: readonly WorldThing[];
  /** For `joint`: the joint's place in the thing's list of joints. */
  joint: number;
  /** The world's list, for `loaded`. */
  list: WorldList | null;
}

/** What `engine.get('world')` returns. */
export interface WorldService {
  /** The world in the engine now, or null. */
  readonly current: LoadedWorld | null;
  /** Every thing of the current world, loose or fixed; empty with none. */
  readonly things: readonly WorldThing[];
  /** Each thing's name over it and its box round it; a page's switch. */
  labels: boolean;
  /**
   * A multiplier on the light the package gives (its sun and its surrounding
   * light). 1, the default, is the package's own numbers.
   */
  lightGain: number;
  /** The form the loose things are drawn in now (`drawThingsAs` changes it). */
  readonly thingsAs: WorldThingsForm;

  /**
   * Draw the loose things as their models, as their points, or each as the package says. A
   * thing that lacks the form asked for keeps the one it has. The files a form needs are
   * brought in the first time it is asked for; the choice holds for the worlds loaded after.
   *
   * @param form `mesh` (models), `splat` (points) or `record` (each thing's own `use`).
   * @returns Resolves when every thing is drawn in the form.
   */
  drawThingsAs(form: WorldThingsForm): Promise<void>;

  /**
   * Load a world package and make it playable. A world already in is taken out first.
   *
   * @param address The package's `world.json`, or its folder.
   * @param options The lighter copies, the form, the progress.
   * @returns The world, once it is playable: the place drawn, the collision and every thing in.
   *   The sounds may still be arriving; `complete` says when they are in.
   */
  load(address: string, options?: WorldLoadOptions): Promise<LoadedWorld>;
  /** Take the current world out: its objects, bodies, lights and sounds. */
  unload(): void;

  /**
   * The thing some words name ("the trunk"), or null.
   *
   * @param words What was said.
   */
  find(words: string): WorldThing | null;
  /**
   * What is near a point, the nearest first. The array is reused by the next call.
   *
   * @param point The point.
   * @param radius Metres.
   */
  near(point: PointLike, radius: number): readonly WorldThing[];
  /**
   * Where to stand to use a thing. The record is reused by the next call.
   *
   * @param thing The thing.
   * @param from Where the asker is, to stand on the nearest side.
   */
  standFor(thing: WorldThing, from?: PointLike | null): WorldStand;
  /**
   * Keep a walker inside the world's walk limit: changes `velocity` in place.
   *
   * @param x Where the walker is, x.
   * @param z Where the walker is, z.
   * @param velocity The velocity asked for.
   */
  limit(x: number, z: number, velocity: { x: number; y: number; z: number }): void;

  /**
   * Shove a loose thing: an impulse at its middle, newton-seconds.
   *
   * @param thing The thing.
   * @param impulse The impulse.
   */
  push(thing: WorldThing, impulse: PointLike): void;
  /**
   * Put a loose thing somewhere, upright and at rest: the middle of its base at this point.
   *
   * @param thing The thing.
   * @param point Where.
   */
  move(thing: WorldThing, point: PointLike): void;
  /**
   * Put a loose thing back where the package had it; with no thing, all of them.
   *
   * @param thing The thing, or nothing for every loose thing.
   */
  reset(thing?: WorldThing): void;
  /**
   * Break a thing in pieces (`thing.pieces`): each piece becomes a body of its own where it
   * stands, with its own collision and weight, moving as the thing moved; a piece the package
   * marks fixed stays an immovable body. Until then the thing is one body, drawn whole.
   * `reset` makes it whole again. Tells `broken`.
   *
   * @param thing The thing, or one of its pieces (that piece alone comes off).
   * @param options `parts`: the ids of the pieces to break off, all of them when left out.
   *   `kick`: metres a second added to every piece that comes off.
   * @returns The pieces that came off; empty for a thing that is not in pieces.
   */
  breakThing(
    thing: WorldThing,
    options?: { readonly parts?: readonly string[]; readonly kick?: PointLike },
  ): readonly WorldThing[];

  /**
   * Set one joint of a thing with moving parts: the part it moves, and every part that
   * hangs from that one, turn or slide to the value. Held to the joint's limits.
   *
   * @param thing The thing.
   * @param joint The joint's name in the package, or its place in the thing's list of joints.
   * @param value Degrees for a hinge, metres for a slide.
   * @returns The value the joint now stands at, or NaN when the thing has no such joint.
   */
  setJoint(thing: WorldThing, joint: string | number, value: number): number;
  /**
   * Where a joint of a thing stands now.
   *
   * @param thing The thing.
   * @param joint The joint's name or its place in the thing's list of joints.
   * @returns Degrees for a hinge, metres for a slide; NaN when the thing has no such joint.
   */
  jointOf(thing: WorldThing, joint: string | number): number;
  /**
   * Drive a thing that can be driven: the rider's wish, held until the next call. The
   * thing's wheels, arms and handlebars follow what the physics does.
   *
   * @param thing The thing.
   * @param throttle From -1 (back) to 1 (forward).
   * @param right Steering, from -1 (left) to 1 (right).
   * @param brake The brakes, from 0 to 1.
   * @returns True when the thing drives.
   */
  drive(thing: WorldThing, throttle: number, right: number, brake?: number): boolean;
  /**
   * How fast a thing that drives is going along its own front, metres a second.
   *
   * @param thing The thing.
   * @returns Metres a second; 0 for a thing that does not drive.
   */
  speedOf(thing: WorldThing): number;
  /**
   * Whether a thing that drives is held upright as a rider holds it (true, the default) or
   * left to fall over and slide (nobody aboard: its rider was thrown off).
   *
   * @param thing The thing.
   * @param on Held upright.
   * @returns False for a thing that does not drive.
   */
  balance(thing: WorldThing, on: boolean): boolean;
  /**
   * The fastest a thing that drives goes, metres a second: past it the throttle is let go.
   * 10 by default; a page sets it to suit the room a world has.
   */
  rideSpeed: number;
  /**
   * Where a rider meets a thing: an object at each of its rider spots (the seat, the grips,
   * the foot rests), moving with the thing and with the part each spot is on.
   *
   * @param thing The thing.
   * @returns The spots, or null for a thing whose package names no seat.
   */
  rideOf(thing: WorldThing): WorldRide | null;
  /**
   * Whether a loose thing is in: loaded, drawn and given its body. False for one still coming
   * after the things a load named first (`thingsFirst`), or for a thing not of this world.
   *
   * @param thing The thing.
   * @returns True once it is in.
   */
  isIn(thing: WorldThing): boolean;
  /**
   * A painted model of the package (`grounds`) by its id, once in the scene.
   *
   * @param id The ground's id.
   * @returns Its object, or null before it is in or for no such ground.
   */
  groundOf(id: string): Object3D | null;
  /**
   * The game's rules for the package's instanced placements (`PlacingRules`): set before the world loads, or before
   * the lists are laid.
   *
   * @param rules When they may be laid, where one may stand, the ground's height.
   */
  placeBy(rules: PlacingRules): void;
  /**
   * Whether a loose thing is held asleep where it is because the ground under it is not in yet
   * (a world made of several places brings its collision in by piece as things come near; a
   * thing that gets ahead of it waits, with the speed it had, and never falls through). A game
   * reads it to decide what a machine nobody steers does meanwhile; `held` and `freed` are
   * told too.
   *
   * @param thing The thing.
   * @returns True while it waits.
   */
  isHeld(thing: WorldThing): boolean;
  /**
   * Name the players' eyes, in a world whose collision comes by piece: a thing that drives
   * further than 60 m from every eye (a machine a game drives out of sight) gets only a narrow
   * band of ground, about its own width and 2 m each side, where a near one gets 12 m round
   * it; it widens as it comes within 60 m. Call it once, or every frame as the players move.
   * With none named, every machine is near.
   *
   * @param eyes Where each player looks from, or null for none.
   * @param within How near an eye a machine counts as near, metres; 60 when left out (further
   * than a game shows a machine clearly: the wide band is in before it is).
   */
  players(
    eyes: readonly { readonly x: number; readonly z: number }[] | null,
    within?: number,
  ): void;
  /**
   * How the collision by piece stands: tiles and pieces in, pieces waiting, the longest build.
   *
   * @returns The numbers, or null in a world whose collision is one piece.
   */
  collision(): CollisionPiecesState | null;
  /**
   * Put every loose thing's drawing where it stands at a point between the last two fixed
   * steps. The module does this in its own `update`; whoever reads a thing's drawing earlier
   * in the frame (a character seated on it) calls it first with the frame's factor.
   *
   * @param alpha The interpolation factor, 0 to 1.
   */
  present(alpha: number): void;

  /**
   * Hear what the world does.
   *
   * @param listener Called with a record that is reused.
   * @returns Call it to stop listening.
   */
  onNotice(listener: (notice: WorldNotice) => void): () => void;
}

declare module '@gameable/core' {
  interface EngineServices {
    /** Made worlds: load a world package, ask about its things. */
    world: WorldService;
  }
}

/** Options for {@link world}. */
export interface WorldModuleOptions {
  /** How a knock and a move are told from a thing's motion. */
  readonly motion?: MotionTuning;
  /**
   * Let every loose thing drop and settle the moment the world loads. Off by
   * default: a thing stays exactly where the package placed it, asleep, until
   * something touches it.
   */
  readonly settle?: boolean;
  /** Where the module runs among the others; after physics. Default 10. */
  readonly order?: number;
}

/** One loose thing in the engine. */
interface Loose {
  /** Loaded, drawn and given its body (`isIn`); a thing loaded after playable is not until then. */
  landed?: boolean;
  readonly index: number;
  readonly made: WorldThingRecord;
  readonly thing: WorldThing;
  /** Stands at the body's middle; the drawing hangs under it. */
  readonly holder: Group;
  /**
   * Moves only as its body does (no moving parts, no rider's seat, not a vehicle): its holder is
   * placed only when the body moves and its model's objects are worked out once (`still.ts`).
   */
  readonly still: boolean;
  /** The form on screen now, or null before the first is in. */
  drawn: 'mesh' | 'splat' | null;
  /** The model, fitted, under the holder; null until it is asked for. */
  mesh: Object3D | null;
  /** The model itself (its triangles make a body of shape `mesh`). */
  model: Object3D | null;
  /** The points as an object of their own under the holder (when they are not in the place's). */
  points: Object3D | null;
  /** Which part of the place's object holds the points, or -1. */
  readonly part: number;
  /** True once the part holds the thing's points. */
  filled: boolean;
  /** The holder's pose when the part was last written: position (3) and turn (4). */
  readonly written: Float32Array;
  /** What brings the thing's own files to its frame: one scale, then a shift. */
  fit: number;
  readonly shift: [number, number, number];
  /** Each form's load, started once. */
  readonly loading: { mesh: Promise<void> | null; splat: Promise<void> | null };
  /** The body, or 0. */
  body: number;
  /** True when the body moves. */
  dynamic: boolean;
  /** The body's pose as made: position (3) and turn (4). */
  readonly home: Float32Array;
  buffers: AudioBuffer[];
  lastSound: number;
  /** For a thing with moving parts: each joint's value now, and the object each joint moves (null until the model is in). */
  readonly jointValues: Float32Array;
  readonly jointObjects: (Object3D | null)[];
  /**
   * For a thing that drives: what drives it (a motorbike, or a monowheel, which is driven and
   * read the same way), the wheels' numbers after the last step, and each wheel's joints by
   * their place.
   */
  bike: Motorcycle | null;
  /** What the rider asks of it, and the same eased: throttle, right, brake. The parts the rider works follow it. */
  readonly asked: Float32Array;
  readonly easedAsk: Float32Array;
  /** Each control's joint by its place, or -1. */
  controlJoints: Int16Array;
  /** Seconds since a game was last told where the thing is, while it is under way. */
  told: number;
  /**
   * For a thing with rider spots: the thing's own frame under its holder, the object each
   * joint moves in it (null for a joint no spot hangs from), and the spots.
   */
  frame: Group | null;
  readonly jointFrames: (Object3D | null)[];
  ride: WorldRide | null;
  /** Each joint's value as a game was last told it, and the seconds since it was last looked at. */
  readonly jointTold: Float32Array;
  jointClock: number;
  readonly wheels: Float32Array;
  readonly wheelJoints: Int16Array;
  /**
   * For a thing in pieces: its own closed shapes in its body's frame, and its pieces.
   * For a piece: its thing, its shapes in that thing's body's frame, the middle of its box
   * there, and its node of the thing's model with where the node hangs at rest.
   */
  whole?: { readonly sets: Float32Array[]; readonly items: Loose[] };
  piece?: {
    readonly of: Loose;
    readonly id: string;
    readonly sets: Float32Array[];
    readonly centre: readonly [number, number, number];
    readonly node: Object3D;
    readonly parent: Object3D;
    readonly rest: Float32Array;
  };
}

/** Everything one load put in the engine. */
interface Live {
  dead: boolean;
  playable: boolean;
  readonly made: LoadedWorld;
  readonly timings: Record<string, number>;
  readonly root: Group;
  /** Things added outside `root`: the place's points, the lights. */
  readonly extras: Object3D[];
  /** The loose things' points inside the place's own object, or null. */
  parts: SplatPartsIn | null;
  /** A world made of several places: its backdrop and places as one object; else null. */
  layers: WorldLayers | null;
  /** From the world to the place object's own frame (the parts are written there). */
  readonly toPlace: Matrix4;
  /** Bring a form of a thing in (once) and show it. */
  show: (item: Loose, form: 'mesh' | 'splat') => Promise<void>;
  readonly bodies: number[];
  readonly loose: Loose[];
  /** Pose of each loose thing before and after the last step, seven numbers each. */
  prev: Float32Array;
  curr: Float32Array;
  tracker: MotionTracker;
  labels: WorldLabels | null;
  textures: Texture[];
  /** The package's lights with the strength each was made with. */
  lights: { light: DirectionalLight | LightProbe; strength: number }[];
  restore: (() => void)[];
  /** The files loaded once and shared by every thing made from them (`shared.ts`), once the things begin to load. */
  shared: SharedModels | null;
  room: boolean;
  /** A world with no place: its floor and its sun, and the spot the floor's shadow is centred on. */
  plain: { floor: Object3D; sun: DirectionalLight | null; x: number; z: number } | null;
  /** What breaks the world's things in pieces, once they are in. */
  breaker?: Breaker;
  /** A world made of several places: its collision, brought in by piece. */
  pieces?: CollisionPiecesLoader | null;
  /** The grounds' collision, cut into tiles and built a few a frame; null for a package with none. */
  drop?: TiledCollision | null;
  /** How many grounds' shapes are still to arrive and be read. */
  shapesLeft?: number;
  /** The instanced placement lists loaded and waiting for the placing rules to say they may be laid. */
  pending?: {
    since: () => number;
    lists: { model: Object3D; group: Placement[]; cell: number; name: string }[];
  };
}

/**
 * Every triangle under an object, in the object's own frame after its nodes' transforms.
 *
 * @param root The object.
 * @returns Points and triangle indices.
 */
function trianglesOf(root: Object3D): { positions: Float32Array; indices: Uint32Array } {
  root.updateMatrixWorld(true);
  const positions: number[] = [];
  const indices: number[] = [];
  const v = new Vector3();
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!(mesh as { isMesh?: boolean }).isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    const base = positions.length / 3;
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      positions.push(v.x, v.y, v.z);
    }
    const index = mesh.geometry.getIndex();
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      indices.push(
        base + (index ? index.getX(i) : i),
        base + (index ? index.getX(i + 1) : i + 1),
        base + (index ? index.getX(i + 2) : i + 2),
      );
    }
  });
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** The texture slots of a standard material. */
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
] as const;

/**
 * Every texture under an object, each once.
 *
 * @param root The object.
 * @returns The textures.
 */
function texturesOf(root: Object3D): Texture[] {
  const found = new Set<Texture>();
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!(mesh as { isMesh?: boolean }).isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      for (const slot of TEXTURE_SLOTS) {
        const texture = (material as unknown as Record<string, Texture | null | undefined>)[slot];
        if (texture) found.add(texture);
      }
    }
  });
  return [...found];
}

/**
 * Make a texture no larger than `max` on its longer side, once, on arrival.
 *
 * @param texture The texture; its image is replaced when it was larger.
 * @param max The largest side to keep, pixels.
 * @returns Nothing.
 */
function capTexture(texture: Texture, max: number): void {
  const image = texture.image as { width?: number; height?: number } | null;
  const width = image?.width ?? 0;
  const height = image?.height ?? 0;
  if (max <= 0 || Math.max(width, height) <= max) return;
  const k = max / Math.max(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const context = canvas.getContext('2d');
  if (context === null) return;
  context.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  (image as { close?: () => void }).close?.();
  texture.image = canvas;
  texture.needsUpdate = true;
}

/**
 * The largest side of a texture the graphics card takes.
 *
 * @param renderer The engine's renderer, initialised.
 * @returns Pixels; 8192 when the renderer does not say (every WebGPU card takes that).
 */
function cardTextureLimit(renderer: unknown): number {
  const backend = (
    renderer as {
      backend?: {
        device?: { limits?: { maxTextureDimension2D?: number } };
        gl?: { MAX_TEXTURE_SIZE: number; getParameter(name: number): unknown };
      };
    }
  ).backend;
  const gpu = backend?.device?.limits?.maxTextureDimension2D;
  if (typeof gpu === 'number' && gpu > 0) return gpu;
  const gl = backend?.gl;
  const webgl = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : null;
  return typeof webgl === 'number' && webgl > 0 ? webgl : 8192;
}

/**
 * Free what an object's meshes hold on the card.
 *
 * @param root The object.
 * @returns Nothing.
 */
function freeMeshes(root: Object3D): void {
  for (const texture of texturesOf(root)) texture.dispose();
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!(mesh as { isMesh?: boolean }).isMesh) return;
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) material.dispose();
  });
}

/**
 * The made-world `EngineModule`.
 *
 * Register it after `physics()`, `audio()` and `splat()`; its service is
 * `engine.get('world')`.
 *
 * @param options How a knock is told from a thing's motion, and the module's order.
 * @returns The module, to be passed in `createEngine({ modules })`.
 *
 * @example
 * ```ts
 * import { audio } from 'gameable/audio';
 * import { createEngine } from 'gameable/core';
 * import { physics } from 'gameable/physics';
 * import { splat } from 'gameable/splat';
 * import { world } from 'gameable/world';
 *
 * const engine = await createEngine({
 *   canvas,
 *   manifest,
 *   modules: [physics(), audio(), splat(), world()],
 * });
 * const made = await engine.get('world').load('worlds/forgotten-attic/');
 * console.log(made.list.name, engine.get('world').find('the trunk')?.position);
 * engine.start();
 * ```
 */
export function world(options: WorldModuleOptions = {}): EngineModule {
  let ctx: EngineContext | null = null;
  let live: Live | null = null;
  let placing: PlacingRules = {};
  let showLabels = false;
  let gain = 1;
  let thingsForm: WorldThingsForm = 'record';
  let rideSpeed = 10;
  /** Seconds on the simulation's clock. */
  let now = 0;
  let voice = 0;
  /** When the last few knock sounds started: no more than this many in any second. */
  const recent = new Float64Array(4).fill(-1e9);
  let recentAt = 0;

  const services = new Map<string, object | null>();
  const listeners = new Set<(notice: WorldNotice) => void>();
  const notice: WorldNotice = { kind: 'loaded', thing: null, strength: 0, joint: 0, list: null };
  const spotBasis = new Matrix4();
  const spotLeft = new Vector3();
  const spotUp = new Vector3();
  const spotForward = new Vector3();
  const NO_THINGS: readonly WorldThing[] = [];
  const near: WorldThing[] = [];
  const stand: WorldStand = { x: 0, y: 0, z: 0, facing: 0 };
  const basePoint = { x: 0, y: 0, z: 0 };
  const turn = { x: 0, y: 0, z: 0, w: 1 };
  const soundAt: [number, number, number] = [0, 0, 0];
  const qa = new Quaternion();
  const qb = new Quaternion();
  const qc = new Quaternion();
  const partScale = new Vector3(1, 1, 1);
  const partMatrix = new Matrix4();
  const partLocal = new Matrix4();
  const jointScratch = new Float64Array(16);

  /**
   * Which loose thing of the live world a list entry is.
   *
   * @param thing The list's entry.
   * @returns The loose thing, or null.
   */
  const looseOf = (thing: WorldThing): Loose | null => {
    const w = live;
    if (w === null) return null;
    for (let k = 0; k < w.loose.length; k += 1) if (w.loose[k].thing === thing) return w.loose[k];
    return null;
  };

  /**
   * A joint's place in a thing's list of joints.
   *
   * @param made The thing's record.
   * @param joint The joint's name or its place.
   * @returns The place, or -1.
   */
  const jointAt = (made: WorldThingRecord, joint: string | number): number => {
    if (typeof joint === 'number') return joint >= 0 && joint < made.joints.length ? joint : -1;
    for (let i = 0; i < made.joints.length; i += 1) if (made.joints[i].id === joint) return i;
    return -1;
  };

  /**
   * Put one joint at a value: the object it moves takes the joint's move.
   *
   * @param item The thing.
   * @param at The joint's place.
   * @param value The value asked for.
   * @returns The value it stands at, held to its limits.
   */
  const putJoint = (item: Loose, at: number, value: number): number => {
    const joint: WorldJointRecord = item.made.joints[at];
    const held =
      joint.limits === null ? value : Math.min(joint.limits[1], Math.max(joint.limits[0], value));
    if (item.jointValues[at] === held) return held;
    item.jointValues[at] = held;
    const object = item.jointObjects[at];
    const frame = item.jointFrames[at];
    if (object !== null || frame !== null) jointMatrix(joint, held, jointScratch);
    if (object !== null) {
      object.matrix.fromArray(jointScratch);
      object.matrixWorldNeedsUpdate = true;
    }
    // The rider's spots on that part (and on what hangs from it) move with it.
    if (frame !== null) {
      frame.matrix.fromArray(jointScratch);
      frame.matrixWorldNeedsUpdate = true;
    }
    return held;
  };

  /**
   * Put a thing's own frame (where its rider's spots hang) as its model is fitted: the same
   * scale and shift, so a spot stands on the drawn part.
   *
   * @param item The thing.
   * @returns Nothing.
   */
  const placeFrame = (item: Loose): void => {
    const { frame } = item;
    if (frame === null) return;
    frame.scale.setScalar(item.fit);
    frame.position.set(item.shift[0], item.shift[1] - item.made.size[1] / 2, item.shift[2]);
  };

  /**
   * Put every loose thing's holder where its body stands between the last two steps.
   *
   * @param alpha The interpolation factor.
   * @returns Nothing.
   */
  const present = (alpha: number): void => {
    const w = live;
    if (w === null) return;
    const { prev, curr, loose } = w;
    for (let k = 0; k < loose.length; k += 1) {
      const o = k * 7;
      const holder = loose[k].holder;
      // A thing that did not move over the last step and already stands where it was is left as it is
      // (most of a world's things, every frame: the position, the turn and the turn's angles worked
      // out again for nothing were a tenth of a game's frame with 1,362 things, Roadkill).
      if (
        prev[o] === curr[o] &&
        prev[o + 1] === curr[o + 1] &&
        prev[o + 2] === curr[o + 2] &&
        prev[o + 3] === curr[o + 3] &&
        prev[o + 4] === curr[o + 4] &&
        prev[o + 5] === curr[o + 5] &&
        prev[o + 6] === curr[o + 6] &&
        holder.position.x === (curr[o] ?? 0) &&
        holder.position.y === (curr[o + 1] ?? 0) &&
        holder.position.z === (curr[o + 2] ?? 0) &&
        holder.quaternion.x === (curr[o + 3] ?? 0) &&
        holder.quaternion.y === (curr[o + 4] ?? 0) &&
        holder.quaternion.z === (curr[o + 5] ?? 0) &&
        holder.quaternion.w === (curr[o + 6] ?? 1)
      ) {
        continue;
      }
      const x = (prev[o] ?? 0) + ((curr[o] ?? 0) - (prev[o] ?? 0)) * alpha;
      const y = (prev[o + 1] ?? 0) + ((curr[o + 1] ?? 0) - (prev[o + 1] ?? 0)) * alpha;
      const z = (prev[o + 2] ?? 0) + ((curr[o + 2] ?? 0) - (prev[o + 2] ?? 0)) * alpha;
      qa.set(prev[o + 3] ?? 0, prev[o + 4] ?? 0, prev[o + 5] ?? 0, prev[o + 6] ?? 1);
      qb.set(curr[o + 3] ?? 0, curr[o + 4] ?? 0, curr[o + 5] ?? 0, curr[o + 6] ?? 1);
      if (loose[k].still) {
        // (a still thing: its holder's matrix worked out only when it moved: `still.ts`)
        placeStill(holder, x, y, z, qc.slerpQuaternions(qa, qb, alpha));
        continue;
      }
      holder.position.set(x, y, z);
      holder.quaternion.slerpQuaternions(qa, qb, alpha);
    }
  };

  /**
   * The rider's spots of a thing as objects: the thing's own frame under its holder, an
   * object for each part a joint moves (nested as the parts are, so a joint's move carries
   * the spots below it), and an object at each spot, turned to the spot's own frame.
   *
   * @param item The thing, its holder made.
   * @returns The spots, or null when the package names no seat.
   */
  const rideFor = (item: Loose): WorldRide | null => {
    const { made } = item;
    if (!made.rider.some((spot) => spot.name === 'seat')) return null;
    const frame = new Group();
    frame.name = `ride:${made.id}`;
    item.holder.add(frame);
    item.frame = frame;
    placeFrame(item);
    const partFrames = new Map<string, Object3D>();
    for (const part of orderParts(made.parts)) {
      const at = part.joint === null ? -1 : jointAt(made, part.joint);
      const above = partFrames.get(part.parent ?? '') ?? frame;
      if (at < 0) {
        partFrames.set(part.id, above);
        continue;
      }
      const moved = new Group();
      moved.name = `ride-part:${part.id}`;
      moved.matrixAutoUpdate = false;
      moved.matrix.fromArray(jointMatrix(made.joints[at], item.jointValues[at] ?? 0, jointScratch));
      above.add(moved);
      partFrames.set(part.id, moved);
      item.jointFrames[at] = moved;
    }
    const spots = new Map<string, Object3D>();
    for (const spot of made.rider) {
      const object = new Group();
      object.name = `spot:${spot.name}`;
      const { forward, up, left } = spotFrame(spot);
      object.position.set(spot.position[0], spot.position[1], spot.position[2]);
      object.quaternion.setFromRotationMatrix(
        spotBasis.makeBasis(
          spotLeft.set(left[0], left[1], left[2]),
          spotUp.set(up[0], up[1], up[2]),
          spotForward.set(forward[0], forward[1], forward[2]),
        ),
      );
      (partFrames.get(spot.part) ?? frame).add(object);
      spots.set(spot.name, object);
    }
    const seat = spots.get('seat');
    if (seat === undefined) return null;
    return {
      seat,
      hands: [spots.get('gripLeft') ?? null, spots.get('gripRight') ?? null],
      feet: [spots.get('footLeft') ?? null, spots.get('footRight') ?? null],
      spots,
      floor: frame,
      refresh: present,
    };
  };

  /**
   * Tell whoever listens of each joint with limits that stands somewhere new since it was
   * last told (a wheel on its axle is never told: it turns all the time).
   *
   * @param item The thing.
   * @returns Nothing.
   */
  const tellJoints = (item: Loose): void => {
    const { joints } = item.made;
    for (let at = 0; at < joints.length; at += 1) {
      const joint = joints[at];
      if (joint.limits === null) continue;
      const value = item.jointValues[at] ?? 0;
      // A twentieth of a degree, or half a millimetre.
      if (Math.abs(value - (item.jointTold[at] ?? 0)) < (joint.kind === 'hinge' ? 0.05 : 0.0005))
        continue;
      item.jointTold[at] = value;
      notice.joint = at;
      tell('joint', item.thing, value, null);
    }
  };

  /**
   * The form a thing is drawn in: the one asked for when the package has it for that thing,
   * else the one it has.
   *
   * @param made The thing's record.
   * @returns The form, or null when the thing has nothing to draw.
   */
  const formOf = (made: WorldThingRecord): 'mesh' | 'splat' | null => {
    if (thingsForm === 'mesh' && made.forms.mesh !== null) return 'mesh';
    if (thingsForm === 'splat' && made.forms.splat !== null) return 'splat';
    return made.use;
  };

  /**
   * Tell every listener.
   *
   * @param kind What happened.
   * @param thing The thing, or null.
   * @param strength How hard, for a knock.
   * @param list The list, for `loaded`.
   * @returns Nothing.
   */
  const tell = (
    kind: WorldNotice['kind'],
    thing: WorldThing | null,
    strength: number,
    list: WorldList | null,
  ): void => {
    notice.kind = kind;
    notice.thing = thing;
    notice.strength = strength;
    notice.list = list;
    for (const listener of listeners) listener(notice);
  };

  /**
   * A service of another module, or null when that module is not registered.
   *
   * @param id The service's id.
   * @returns The service, or null.
   */
  const service = (id: 'physics' | 'audio' | 'splat'): object | null => {
    if (ctx === null) return null;
    if (!services.has(id)) {
      // Looked up once: a module that is not registered stays absent.
      try {
        services.set(id, ctx.get(id));
      } catch {
        services.set(id, null);
      }
    }
    return services.get(id) ?? null;
  };
  /** @returns The physics world, or null without the physics module. */
  const physicsOf = (): PhysicsService | null => service('physics') as PhysicsService | null;
  /** @returns The audio engine, or null without the audio module. */
  const audioOf = (): AudioEngine | null => service('audio') as AudioEngine | null;

  /**
   * The collision of a world made of several places, by piece: the package's own tile files, or
   * its one file cut here (off the page's thread when the file is a plain one), with the ground
   * round the start in before this returns.
   *
   * @param physics The physics.
   * @param base The package's folder, as a URL.
   * @param place The place's record.
   * @param asset The one file's id among the world's assets (read the long way when it is not plain).
   * @param w The world that owns the pieces, even before the starting ground is ready.
   * @returns Resolves once the starting ground is ready or the world is gone.
   */
  const collisionByPiece = async (
    physics: PhysicsService,
    base: string,
    place: WorldRecord['place'],
    asset: string,
    w: Live,
  ): Promise<void> => {
    const collision = place.collision;
    const engine = ctx;
    if (collision.shape !== 'mesh' || engine === null) return;
    const gone = (): boolean => w.dead;
    const jolt = await loadJolt();
    if (gone()) return;
    const tiles = collision.tiles;
    const guardCharacters =
      tiles !== undefined && typeof physics.addCharacterStepGuard === 'function';
    const t = place.fileTransform;
    const plain = t.scale === 1 && !t.flipY && t.floorOffset === 0;
    const pieces = createCollisionPieces({
      physics: {
        addPiece(id, positions, indices) {
          const shape = meshShapeFromGeometry(jolt, positions, indices);
          try {
            physics.addBody({
              id,
              shape: 'mesh',
              dims: [],
              position: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              mass: 0,
              kind: 'static',
              layer: LAYER_STATIC,
              mask: 0xffff,
              friction: 0.8,
              restitution: 0,
              geometry: shape,
            });
          } finally {
            shape.Release();
          }
        },
        removeBody: (id) => {
          physics.removeBody(id);
        },
        isAwake: (id) => physics.isAwake(id),
        sleep: (id) => {
          physics.sleep(id);
        },
        setTransform: (id, position, rotation, teleport) => {
          physics.setTransform(id, position, rotation, teleport);
        },
        setVelocity: (id, linear, angular) => {
          physics.setVelocity(id, linear, angular);
        },
      },
      firstId: WORLD_BODY_BASE - 1,
      guardCharacters,
      ...(tiles !== undefined ? { size: tiles.size, cap: tiles.cap } : {}),
      // (a single place's files are in its maker's own axes: brought to the world's as they arrive)
      ...(plain
        ? {}
        : {
            transform: (positions: Float32Array) => {
              applyFileTransform(t, positions);
            },
          }),
    });
    // Settling can install some bodies while still waiting for another file.
    let releaseGuard: (() => void) | undefined;
    w.restore.push(() => {
      releaseGuard?.();
      pieces.dispose();
    });
    if (tiles !== undefined) {
      pieces.addFiles(
        tiles.files.map((f) => ({
          url: base + f.file,
          min: f.min,
          max: f.max,
          triangles: f.triangles,
          ...(f.far === true ? { far: true } : {}),
        })),
      );
    } else {
      const cap = 1500;
      const got = await fetchCollision({ url: base + collision.file, size: pieces.size, cap });
      if (gone()) return;
      if (got !== null) pieces.add(got);
      else {
        // (not a plain file: read the long way, cut here)
        const gltf = (await engine.assets.load(asset)) as GLTF;
        if (gone()) return;
        gltf.scene.updateMatrixWorld(true);
        const { positions, indices } = trianglesOf(gltf.scene);
        pieces.add(cutCollision(positions, indices, pieces.size, cap));
      }
    }
    pieces.eyes(playerEyes, playerWithin);
    await pieces.settle(
      [place.spawn.position[0], place.spawn.position[2]],
      guardCharacters ? COLLISION_PIECES.characterSpawn : 28,
    );
    // A hero a game already holds at a start a person placed, out of the simulation until a
    // floor is found there: its ground too, or it is asked for only once a step sees it.
    const held = heldCharacterSpots(physics, BODY_STRIDE);
    if (held.length > 0 && !gone()) await pieces.settle(held, COLLISION_PIECES.characterSpawn);
    if (gone()) return;
    if (guardCharacters)
      releaseGuard = physics.addCharacterStepGuard?.((motion) => pieces.characterStep(motion));
    w.pieces = pieces;
  };

  /** The physics' rows, and which bodies drive, for the collision by piece. */
  let pieceRows = new Float32Array(64 * BODY_STRIDE);
  const pieceBodies: PieceRows = { rows: pieceRows, count: 0 };
  const pieceLook = new Vector3();
  const pieceView = { x: 0, z: 0, lookX: 0, lookZ: 0 };
  const pieceMachines = new Set<number>();
  /** The players' eyes as a game named them (x and z, two an eye), or null. */
  let playerEyes: number[] | null = null;
  let playerWithin: number | undefined;
  const drives = (id: number): boolean => pieceMachines.has(id);

  /**
   * After a step, in a world whose collision comes by piece: say what moves and where, and tell
   * a game which things wait for their ground.
   *
   * @param w The world.
   * @param physics The physics.
   * @returns Nothing.
   */
  const stepPieces = (w: Live, physics: PhysicsService): void => {
    const pieces = w.pieces;
    if (pieces === null || pieces === undefined) return;
    let rows = physics.readBodies(pieceRows);
    if (rows * BODY_STRIDE > pieceRows.length) {
      pieceRows = new Float32Array(rows * 2 * BODY_STRIDE);
      rows = physics.readBodies(pieceRows);
    }
    // Thrown bodies too, as characters: ground is wanted round them and along their way, never
    // held (a ragdoll's parts are not in the physics' rows; a body thrown beyond its machine's
    // ground fell through where none was built, 4 races of 16 in a Roadkill run).
    if (physics.readRagdollRows !== undefined) {
      if ((rows + 8) * BODY_STRIDE > pieceRows.length) {
        const grown = new Float32Array((rows + 64) * BODY_STRIDE);
        grown.set(pieceRows.subarray(0, rows * BODY_STRIDE));
        pieceRows = grown;
      }
      rows += physics.readRagdollRows(pieceRows, rows);
    }
    // And characters taken out of the simulation: a hero held at its start until a floor is
    // found there is in no row, and would wait for ever for ground nothing asked for.
    pieceBodies.rows = pieceRows;
    pieceBodies.count = rows;
    addHeldCharacters(physics, pieceBodies, BODY_STRIDE);
    pieceRows = pieceBodies.rows;
    rows = pieceBodies.count;
    pieceMachines.clear();
    for (const item of w.loose)
      if (item.bike !== null && item.body !== 0) pieceMachines.add(item.body);
    const camera = ctx?.camera;
    const view = camera?.position;
    if (view !== undefined) {
      pieceView.x = view.x;
      pieceView.z = view.z;
      pieceLook.set(0, 0, 0);
      if (pieces.guardCharacters && typeof camera?.getWorldDirection === 'function')
        camera.getWorldDirection(pieceLook);
      const horizontal = Math.hypot(pieceLook.x, pieceLook.z);
      pieceView.lookX = horizontal > 1e-4 ? pieceLook.x / horizontal : 0;
      pieceView.lookZ = horizontal > 1e-4 ? pieceLook.z / horizontal : 0;
    }
    pieces.step(now, pieceRows, rows, BODY_STRIDE, drives, view === undefined ? null : pieceView);
    for (const id of pieces.changes()) {
      const body = Math.abs(id);
      const item = w.loose.find((one) => one.body === body);
      if (item !== undefined) tell(id > 0 ? 'held' : 'freed', item.thing, 0, null);
    }
  };
  /** @returns The splat service, or null without the splat module. */
  const splatOf = (): SplatService | null => service('splat') as SplatService | null;

  /**
   * Put a loose thing's list entry where its body is: the middle of its base
   * is half its height down its own up axis from the body's middle.
   *
   * @param w The live world.
   * @param k Which loose thing.
   * @returns Nothing.
   */
  const follow = (w: Live, k: number): void => {
    const item = w.loose[k];
    const o = k * 7;
    const c = w.curr;
    const x = c[o + 3] ?? 0;
    const y = c[o + 4] ?? 0;
    const z = c[o + 5] ?? 0;
    const q = c[o + 6] ?? 1;
    const half = item.made.size[1] / 2;
    // The body's up axis: the turn's middle column.
    basePoint.x = (c[o] ?? 0) - 2 * (x * y - q * z) * half;
    basePoint.y = (c[o + 1] ?? 0) - (1 - 2 * (x * x + z * z)) * half;
    basePoint.z = (c[o + 2] ?? 0) - 2 * (y * z + q * x) * half;
    turn.x = x;
    turn.y = y;
    turn.z = z;
    turn.w = q;
    const h = item.home;
    const far =
      Math.hypot((c[o] ?? 0) - h[0], (c[o + 1] ?? 0) - h[1], (c[o + 2] ?? 0) - h[2]) > 0.03 ||
      1 - Math.abs(x * h[3] + y * h[4] + z * h[5] + q * h[6]) > 0.002;
    moveThing(item.thing, basePoint, turn, far);
  };

  /**
   * Play one of a thing's own sounds where it is.
   *
   * @param w The live world.
   * @param k Which loose thing.
   * @param strength How hard it was knocked, 0 to 1.
   * @returns Nothing.
   */
  const sound = (w: Live, k: number, strength: number): void => {
    const item = w.loose[k];
    const audio = audioOf();
    if (audio === null || item.buffers.length === 0) return;
    // The whole world, not only one thing, keeps to a few knocks a second.
    if (now - (recent[recentAt] ?? -1e9) < 1) return;
    recent[recentAt] = now;
    recentAt = (recentAt + 1) % recent.length;
    const pick = nextSound(item.buffers.length, item.lastSound, Math.random());
    if (pick < 0) return;
    const buffer = item.buffers[pick];
    item.lastSound = pick;
    soundAt[0] = w.curr[k * 7] ?? 0;
    soundAt[1] = w.curr[k * 7 + 1] ?? 0;
    soundAt[2] = w.curr[k * 7 + 2] ?? 0;
    voice = (voice + 1) % IMPACT_VOICES;
    w.made.sounds.played += 1;
    audio.play({
      id: SOUND_BASE + voice,
      buffer,
      pos: soundAt,
      volume: 0.25 + 0.75 * strength,
      bus: 'sfx',
    });
  };

  /**
   * Put a loose thing's body at a pose, at rest, and its drawing with it.
   *
   * @param w The live world.
   * @param k Which loose thing.
   * @param pose Position (3) and turn (4) of the body's middle.
   * @returns Nothing.
   */
  const place = (w: Live, k: number, pose: ArrayLike<number>): void => {
    const item = w.loose[k];
    const o = k * 7;
    for (let i = 0; i < 7; i += 1) {
      w.curr[o + i] = pose[i] ?? 0;
      w.prev[o + i] = pose[i] ?? 0;
    }
    if (item.body !== 0) {
      physicsOf()?.setTransform(
        item.body,
        [pose[0], pose[1], pose[2]],
        [pose[3], pose[4], pose[5], pose[6]],
        true,
      );
      // As when the world loaded: at rest where it was put until something touches it.
      if (options.settle !== true) physicsOf()?.sleep(item.body);
    }
    w.tracker.placed(item.index, now);
    follow(w, k);
    tell('moved', item.thing, 0, null);
  };

  /**
   * Take a live world out of the engine.
   *
   * @param w The live world.
   * @returns Nothing.
   */
  const remove = (w: Live): void => {
    w.dead = true;
    const physics = physicsOf();
    // A motorbike comes off its body before the body goes.
    for (const item of w.loose) {
      item.bike?.dispose();
      item.bike = null;
    }
    w.pieces = null;
    for (const id of w.bodies) physics?.removeBody(id);
    w.bodies.length = 0;
    if (w.room) audioOf()?.stop(ROOM_SOUND);
    w.labels?.dispose();
    w.labels = null;
    w.parts?.dispose();
    w.parts = null;
    freeMeshes(w.root);
    w.root.removeFromParent();
    for (const object of w.extras) object.removeFromParent();
    for (const undo of w.restore) undo();
    for (const texture of w.textures) texture.dispose();
  };

  const api: WorldService = {
    get current() {
      return live?.made ?? null;
    },
    get things() {
      return live?.made.list.things ?? NO_THINGS;
    },
    get labels() {
      return showLabels;
    },
    set labels(on: boolean) {
      showLabels = on;
      if (live?.labels) live.labels.visible = on;
    },
    get lightGain() {
      return gain;
    },
    set lightGain(value: number) {
      gain = Math.max(0, value);
      for (const entry of live?.lights ?? []) entry.light.intensity = entry.strength * gain;
    },
    get thingsAs() {
      return thingsForm;
    },
    get rideSpeed() {
      return rideSpeed;
    },
    set rideSpeed(value: number) {
      rideSpeed = Math.max(0.5, value);
      for (const item of live?.loose ?? []) if (item.bike !== null) item.bike.topSpeed = rideSpeed;
    },
    async drawThingsAs(form) {
      thingsForm = form;
      const w = live;
      if (w === null) return;
      await Promise.all(
        w.loose.map((item) => {
          const want = formOf(item.made);
          return want === null ? Promise.resolve() : w.show(item, want);
        }),
      );
    },

    async load(address, loadOptions = {}) {
      const engine = ctx;
      if (engine === null) throw new Error('world: load called before the engine was made');
      api.unload();
      if (loadOptions.thingsAs !== undefined) thingsForm = loadOptions.thingsAs;
      const started = performance.now();
      const since = (): number => Math.round(performance.now() - started);
      const page = (globalThis as { location?: { href?: string } }).location?.href;
      const full = new URL(gameUrl(address), page).href.split('#')[0] ?? address;
      const recordUrl = /\.json(\?.*)?$/.test(full)
        ? full
        : `${full.replace(/\/?$/, '/')}world.json`;
      const base = recordUrl.slice(0, recordUrl.lastIndexOf('/') + 1);

      const response = await fetchGameFile(recordUrl);
      if (!response.ok) {
        throw new Error(
          `The world at ${recordUrl} did not load (the server answered ${String(response.status)}).`,
        );
      }
      const record = readWorld(await response.json());
      const timings: Record<string, number> = { record: since() };
      const progress = (
        stage: WorldLoadProgress['stage'],
        done = 0,
        total = 0,
        place?: string,
      ): void => {
        loadOptions.onProgress?.({
          stage,
          ms: since(),
          done,
          total,
          ...(place !== undefined ? { place } : {}),
        });
      };

      // The package's files become assets with ids; game code names them by id from here on.
      engine.assets.add(
        parseManifest({
          version: 1,
          baseUrl: base,
          assets: worldAssets(record).map((entry) => ({ ...entry, tags: [...entry.tags] })),
        }),
      );

      const bodyOf = (index: number): number => {
        // Past the package's things come the pieces of its things in pieces (`pieces.ts`).
        const made = record.things[index] as WorldThingRecord | undefined;
        return made === undefined || (made.state === 'loose' && made.body.kind !== 'none')
          ? WORLD_BODY_BASE + 1 + index
          : 0;
      };
      const list = worldListOf(record, bodyOf);
      const looseCount = record.things.filter((t) => t.state === 'loose' && t.use !== null).length;
      // A world with no place: a plain world of one colour, and the thing in full on a desk.
      const plainNumbers = plainWorldOf(record);
      const copies: 'lite' | 'full' =
        loadOptions.thingCopies ??
        (plainNumbers !== null && loadOptions.lite !== true ? 'full' : 'lite');
      let finish: () => void = () => undefined;
      const complete = new Promise<void>((resolve) => {
        finish = resolve;
      });
      let allIn: () => void = () => undefined;
      const thingsIn = new Promise<void>((resolve) => {
        allIn = resolve;
      });
      const root = new Group();
      root.name = `world:${record.id}`;
      // Characters-only AR hides this whole group, including scenery that is still loading.
      root.userData.xrHideAsGroup = true;
      engine.scene.add(root);
      const w: Live = {
        dead: false,
        playable: false,
        made: {
          record,
          list,
          base,
          timings,
          complete,
          thingsIn,
          places: [],
          backdrop: null,
          placesIn: Promise.resolve(),
          placesBudget: 0,
          light: null,
          sounds: { room: false, impacts: 0, played: 0 },
          points: { things: 0, total: 0, inPlace: false },
          copies,
          plain: plainNumbers !== null,
          grounds: record.grounds.map((g) => ({
            id: g.id,
            state: 'waiting' as const,
            object: null,
          })),
          groundsSolid: record.grounds.every((g) => g.shape === null),
          placements: { copies: 0, instanced: 0, dropped: 0 },
        },
        timings,
        root,
        extras: [],
        parts: null,
        layers: null,
        toPlace: new Matrix4(),
        show: () => Promise.resolve(),
        bodies: [],
        loose: [],
        prev: new Float32Array(Math.max(1, looseCount) * 7),
        curr: new Float32Array(Math.max(1, looseCount) * 7),
        tracker: createMotionTracker(record.things.length, options.motion),
        labels: null,
        textures: [],
        lights: [],
        restore: [],
        shared: null,
        room: false,
        plain: null,
      };
      live = w;
      w.labels = createWorldLabels(list.things, engine.scene);
      w.labels.visible = showLabels;
      progress('record');

      const replaced = (): Error => new Error('world: this load was replaced by a newer one');
      // Another load may take this one's place while it waits: asked afresh each time.
      const gone = (): boolean => w.dead;
      const fail = (error: unknown): never => {
        if (live === w) api.unload();
        throw error;
      };
      const physics = physicsOf();
      const place_ = record.place;

      // The light first: it costs nothing and the things arrive lit.
      if (place_.light !== null) {
        const suns: DirectionalLight[] = [];
        for (const light of createWorldLights(place_.light)) {
          engine.scene.add(light);
          w.extras.push(light);
          w.lights.push({
            light: light as DirectionalLight | LightProbe,
            strength: light.intensity,
          });
          light.intensity *= gain;
          if ((light as DirectionalLight).isDirectionalLight) suns.push(light as DirectionalLight);
        }
        const ambient: [number, number, number][] = [];
        const terms = place_.light.ambient;
        for (let term = 0; terms !== null && term < 9; term += 1) {
          ambient.push([terms[term * 3] ?? 0, terms[term * 3 + 1] ?? 0, terms[term * 3 + 2] ?? 0]);
        }
        (w.made as { light: LoadedWorld['light'] }).light = { suns, ambient };
      }

      // A world with no place: its colour all round, a fog of that colour instead of a
      // horizon, a floor that is seen, and the things' shadows on it from the package's sun.
      if (plainNumbers !== null) {
        const plain = createPlainWorld(plainNumbers);
        const { background, fog } = engine.scene;
        engine.scene.background = plain.colour;
        engine.scene.fog = plain.fog;
        root.add(plain.floor);
        const sun = w.made.light?.suns[0];
        const shadowMap = engine.renderer.shadowMap;
        const shadowsWere = shadowMap.enabled;
        w.plain = {
          floor: plain.floor,
          sun: sun ?? null,
          x: plainNumbers.shadowCentre[0],
          z: plainNumbers.shadowCentre[2],
        };
        if (sun !== undefined) {
          plain.castFrom(sun, loadOptions.lite === true ? 1024 : 2048);
          shadowMap.enabled = true;
        } else if (place_.light === null) {
          const fill = new HemisphereLight(0xffffff, 0xf4f4f4, 1);
          engine.scene.add(fill);
          w.extras.push(fill);
        }
        w.restore.push(() => {
          engine.scene.background = background;
          engine.scene.fog = fog;
          shadowMap.enabled = shadowsWere;
          plain.dispose();
        });
      }

      // The sky and the far distance: the whole place at a glance while the rest arrives.
      const sky = (async (): Promise<void> => {
        if (plainNumbers !== null) {
          timings.sky = since();
          progress('sky');
          return;
        }
        if (place_.panorama === null) {
          if (place_.light === null) {
            const fill = new HemisphereLight(0xffffff, 0x444444, 1.2);
            engine.scene.add(fill);
            w.extras.push(fill);
          }
          return;
        }
        const panorama = await fetchGameFile(base + place_.panorama);
        if (!panorama.ok) throw new Error(`Panorama HTTP ${String(panorama.status)}`);
        const panoramaUrl = URL.createObjectURL(await panorama.blob());
        let texture: Awaited<ReturnType<TextureLoader['loadAsync']>>;
        try {
          texture = await new TextureLoader().loadAsync(panoramaUrl);
        } finally {
          URL.revokeObjectURL(panoramaUrl);
        }
        if (gone()) {
          texture.dispose();
          return;
        }
        if (loadOptions.lite === true) capTexture(texture, 4096);
        texture.mapping = EquirectangularReflectionMapping;
        texture.colorSpace = SRGBColorSpace;
        w.textures.push(texture);
        const { background, environment } = engine.scene;
        engine.scene.background = texture;
        // With no light of its own in the record, the panorama lights the things.
        if (place_.light === null) engine.scene.environment = texture;
        w.restore.push(() => {
          engine.scene.background = background;
          engine.scene.environment = environment;
        });
        timings.sky = since();
        progress('sky');
      })().catch((error: unknown) => {
        console.warn('world: the panorama did not load', error);
      });

      // What stops a body: the place's mesh, open ground's height map, or a plain floor.
      const collision = (async (): Promise<void> => {
        if (physics === null) return;
        let shape: JoltShape | null = null;
        if (place_.collision.shape === 'mesh') {
          if (record.places.length > 0 || place_.collision.tiles !== undefined) {
            // A world made of several places, or one whose package gives tiles: its collision comes in by piece, as things come
            // near (`collision-pieces`), the ground round the start before the world is playable.
            await collisionByPiece(
              physics,
              base,
              place_,
              worldAssetId(record.id, 'place', 'collision'),
              w,
            );
          } else {
            const gltf = (await engine.assets.load(
              worldAssetId(record.id, 'place', 'collision'),
            )) as GLTF;
            const jolt = await loadJolt();
            if (gone()) return;
            const { positions, indices } = trianglesOf(gltf.scene);
            applyFileTransform(place_.fileTransform, positions);
            shape = meshShapeFromGeometry(jolt, positions, indices);
          }
        } else if (place_.collision.shape === 'heightfield') {
          const answer = await fetchGameFile(base + place_.collision.file);
          if (!answer.ok)
            throw new Error(`world: the height map did not load (${String(answer.status)})`);
          const mesh = heightsToMesh(
            new Float32Array(await answer.arrayBuffer()),
            place_.collision,
          );
          const jolt = await loadJolt();
          if (gone()) return;
          shape = meshShapeFromGeometry(jolt, mesh.positions, mesh.indices);
        }
        if (gone()) {
          shape?.Release();
          return;
        }
        if (shape !== null) {
          try {
            physics.addBody({
              id: WORLD_BODY_BASE,
              shape: 'mesh',
              dims: [],
              position: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              mass: 0,
              kind: 'static',
              layer: LAYER_STATIC,
              mask: 0xffff,
              friction: 0.8,
              restitution: 0,
              geometry: shape,
            });
          } finally {
            shape.Release();
          }
        } else if (place_.collision.shape === 'plane') {
          // A level floor without end: a slab far wider than any walk limit, its top at the
          // height, its middle set well aside (`plainSlab` says why).
          const slab = plainSlab(place_.collision.height);
          physics.addBody({
            id: WORLD_BODY_BASE,
            shape: 'box',
            dims: slab.dims,
            position: slab.position,
            rotation: [0, 0, 0, 1],
            mass: 0,
            kind: 'static',
            layer: LAYER_STATIC,
            mask: 0xffff,
            friction: 0.8,
            restitution: 0,
          });
        } else if (place_.collision.shape === 'none') {
          // No collision in the package: a plain floor, so nothing falls for ever.
          physics.addBody({
            id: WORLD_BODY_BASE,
            shape: 'box',
            dims: [60, 0.5, 60],
            position: [0, -0.5, 0],
            rotation: [0, 0, 0, 1],
            mass: 0,
            kind: 'static',
            layer: LAYER_STATIC,
            mask: 0xffff,
            friction: 0.8,
            restitution: 0,
          });
        }
        if (!w.pieces) w.bodies.push(WORLD_BODY_BASE);
        if (place_.collision.shape === 'mesh' || place_.collision.shape === 'heightfield') {
          // Starting pieces are settled above. Check before any loose props can count as floor,
          // and before the loaded event copies this list into the guest.
          // Probe just around the authored feet in a room so its roof or another storey
          // cannot replace the start. Open terrain still needs a long ray from above.
          const roomStart = record.kind === 'room' && place_.walk.shape === 'inside-collision';
          const origin: [number, number, number] = [0, list.spawn.y + (roomStart ? 0.5 : 50), 0];
          const down: [number, number, number] = [0, -1, 0];
          const floorAt = (x: number, z: number): number | null => {
            origin[0] = x;
            origin[2] = z;
            return physics.raycast(origin, down, roomStart ? 1 : 200, LAYER_STATIC)?.py ?? null;
          };
          // A world loaded in pieces has floor only where something has come near (the start area now): its walk
          // circle cannot be sampled (sampled, Roadkill's 400 m walk read 4% floor and shrank to 65 m, and the
          // limit then shoved every rider beyond it back); its spawn, settled above, can be.
          if (place_.walk.shape === 'radius' && !w.pieces) {
            const support = checkSupport(floorAt, list.spawn, {
              centre: [...place_.walk.centre],
              radius: place_.walk.radius,
            });
            Object.assign(list.spawn, support.spawn);
            list.walk.radius = support.radius;
            list.walk.fadeFrom = Math.min(list.walk.fadeFrom, support.radius);
            for (const message of support.messages) console.error(`[world] ${message}`);
          } else {
            // Rooms have no search radius to constrain a relocation, and a world in pieces no floor beyond its
            // start. Still diagnose a hole.
            const floorY = floorAt(list.spawn.x, list.spawn.z);
            if (floorY === null) {
              console.error(
                `[world] the spawn at (${String(list.spawn.x)}, ${String(list.spawn.z)}) has no floor under it`,
              );
            } else {
              list.spawn.y = floorY;
            }
          }
        }
        timings.collision = since();
        progress('collision');
      })();

      // The painted models dropped over the world and the placed models (`grounds`, `placements`): the drop
      // mechanisms of drops.ts, each ground's shape cut into tiles as it arrives and built a few a frame
      // (`update`), the instanced lists laid once the game's placing rules allow (`placeBy`).
      const dropBodies = { next: DROP_BODY_BASE };
      const urlOf = (f: string): string =>
        f.startsWith('/') || f.startsWith('http') ? f : base + f;
      void (async (): Promise<void> => {
        if (record.grounds.length === 0 && record.placements.length === 0) return;
        w.shapesLeft = record.grounds.filter((g) => g.shape !== null).length;
        const cuts = record.grounds.flatMap(
          (g) =>
            g.shape?.cuts.map((c) => ({
              x: [c[0], c[1]] as [number, number],
              y: [c[2], c[3]] as [number, number],
              z: [c[4], c[5]] as [number, number],
            })) ?? [],
        );
        let drop: TiledCollision | null = null;
        let make: ((positions: Float32Array, indices: Uint32Array) => unknown) | null = null;
        if (w.shapesLeft > 0 && physics !== null) {
          const jolt = await loadJolt();
          if (gone()) return;
          drop = new TiledCollision(physics, {
            tile: GROUND_TILE,
            perFrame: GROUND_TILES_PER_FRAME,
            layer: LAYER_STATIC,
            bodyFrom: () => dropBodies.next++,
            cuts,
          });
          make = (positions, indices) => meshShapeFromGeometry(jolt, positions, indices);
          w.drop = drop;
        } else w.made.groundsSolid = true;
        await Promise.all(
          record.grounds.map(async (g, k) => {
            const { scene } = await loadModel(urlOf(g.file), g.textureCap ?? Infinity);
            if (gone()) return;
            scene.name = `ground:${g.id}`;
            scene.position.set(g.position[0], g.position[1], g.position[2]);
            if (g.blend === 'vertex-alpha') blendedByVertexAlpha(scene);
            scene.traverse((o) => {
              const m = o as Mesh;
              if ((m as { isMesh?: boolean }).isMesh !== true) return;
              m.receiveShadow = g.shadows === 'take' || g.shadows === 'both';
              m.castShadow = g.shadows === 'both' || g.shadows === 'cast';
            });
            w.root.add(scene);
            const state = w.made.grounds[k];
            state.state = 'in';
            state.object = scene;
            timings[`ground:${g.id}`] = since();
            if (g.shape !== null) {
              const shape = (await loadModel(urlOf(g.shape.file), Infinity)).scene;
              if (gone()) return;
              shape.position.copy(scene.position);
              if (drop !== null && make !== null) {
                drop.read(
                  [
                    {
                      root: shape,
                      ...(g.shape.ceiling !== null ? { ceiling: g.shape.ceiling } : {}),
                      name: g.id,
                    },
                  ],
                  make,
                );
              }
              w.shapesLeft = (w.shapesLeft ?? 1) - 1;
              if (w.shapesLeft === 0) timings.groundsRead = since();
            }
          }),
        );
        if (gone()) return;
        for (const list of record.placements) {
          const answer = await fetch(urlOf(list.list));
          if (!answer.ok) {
            console.warn(
              `world: the placements ${list.list} did not load (${String(answer.status)})`,
            );
            continue;
          }
          const placements = (await answer.json()) as Placement[];
          if (gone()) return;
          const byFile = new Map<string, Placement[]>();
          for (const pl of placements) {
            const group = byFile.get(pl.file) ?? [];
            group.push(pl);
            byFile.set(pl.file, group);
          }
          for (const [file, group] of byFile) {
            const { scene } = await loadModel(
              urlOf(list.folder + file),
              list.textureCap ?? Infinity,
            );
            if (gone()) return;
            const name = `placed:${file.split('/').slice(-2, -1)[0] ?? file}`;
            if (group.some((pl) => pl.instanced === true)) {
              (w.pending ??= { since, lists: [] }).lists.push({
                model: scene,
                group,
                cell: list.cell,
                name,
              });
            } else {
              const placed = placeCopies(scene, group, w.root, {
                ...(physics !== null && list.bodies
                  ? { physics, layer: LAYER_STATIC, bodyFrom: () => dropBodies.next++ }
                  : {}),
                name,
              });
              w.bodies.push(...placed.bodies);
              w.made.placements.copies += placed.copies;
            }
          }
        }
        timings.placements = since();
      })().catch((error: unknown) => {
        console.warn('world: a painted model did not load', error);
      });

      // The loose things the package gives points for: each one's place among the parts.
      const partOf = new Map<number, number>();
      const partCounts: number[] = [];
      record.things.forEach((made, index) => {
        const points = made.state === 'loose' ? (made.forms.splat?.points ?? 0) : 0;
        if (made.forms.splat === null || made.state !== 'loose') return;
        w.made.points.things += 1;
        w.made.points.total += points;
        if (points > 0) {
          partOf.set(index, partCounts.length);
          partCounts.push(points);
        }
      });

      // The place itself, in the form asked for.
      const drawn = (async (): Promise<void> => {
        const form =
          loadOptions.placeForm !== undefined && place_.forms[loadOptions.placeForm] !== null
            ? loadOptions.placeForm
            : place_.use;
        const t = placeTransformOf(place_.fileTransform);
        if (record.places.length > 0 || record.backdrop !== null) {
          // A world made of several places: its backdrop and its places are ONE object, in
          // the world's own frame, with room for the things that come as points (`layers.ts`).
          const layers = loadWorldLayers(
            {
              renderer: engine.renderer,
              scene: engine.scene,
              camera: engine.camera,
              splat: splatOf(),
            },
            record,
            base,
            {
              lite: loadOptions.lite === true,
              ...(loadOptions.placesBudget !== undefined
                ? { budget: loadOptions.placesBudget }
                : {}),
              parts: partCounts,
              colorSpace: loadOptions.placeColorSpace ?? 'srgb',
              since,
              gone,
              told: (layer, done_, total) => {
                if (layer === layers.backdrop) {
                  timings.backdrop = since();
                  progress('backdrop');
                } else progress('place', done_, total, layer.id);
              },
            },
          );
          w.layers = layers;
          w.restore.push(() => {
            layers.dispose();
          });
          const made_ = w.made as {
            places: LoadedWorld['places'];
            backdrop: LoadedWorld['backdrop'];
            placesIn: Promise<void>;
            placesBudget: number;
          };
          made_.placesBudget = layers.budget;
          made_.places = layers.places;
          made_.backdrop = layers.backdrop;
          made_.placesIn = layers.all;
          w.parts = layers.joined.parts;
          w.made.points.inPlace = w.parts !== null;
          await layers.first;
          if (gone()) return;
          timings.place = since();
          return;
        }
        if (form === 'splat' && place_.forms.splat !== null) {
          const splat = splatOf();
          if (splat === null)
            throw new Error('world: a place made of points needs the splat module');
          const lite = loadOptions.lite === true && place_.forms.splat.lite !== null;
          const sourceRotation = place_.forms.splat.sourceRotation;
          const pointShape = place_.forms.splat.pointShape;
          const id = worldAssetId(record.id, 'place', lite ? 'splat-lite' : 'splat');
          await engine.assets.load(id);
          if (gone()) return;
          // Points sort only inside one object: the loose things that come as points get room
          // in the place's own, so they are hidden by what stands in front of them. (A compute
          // pass moves them, which the WebGL fallback cannot do for a part of a buffer.)
          const placeAsset = splat.loaded.get(id);
          let grown: SplatParts | null = null;
          if (
            partCounts.length > 0 &&
            placeAsset !== undefined &&
            isWebGPUBackend(engine.renderer)
          ) {
            grown = createSplatParts(placeAsset, partCounts);
            w.parts = grown;
            w.made.points.inPlace = true;
          }
          // The place draws before anything else made of points (points do not sort across
          // objects), and its drawing is built before its first sight.
          const object = await splat.addBuilt(
            grown === null ? id : grown.asset,
            {
              renderOrder: SPLAT_RENDER_ORDER - 1,
              colorSpace: loadOptions.placeColorSpace ?? 'srgb',
            },
            (o) => {
              if (gone()) {
                o.removeFromParent();
                return;
              }
              // addBuilt attaches before compiling. Own the object while the compile is pending.
              w.extras.push(o);
              o.position.set(t.position[0], t.position[1], t.position[2]);
              o.quaternion.set(t.quaternion[0], t.quaternion[1], t.quaternion[2], t.quaternion[3]);
              if (sourceRotation !== undefined) {
                o.quaternion.multiply(new Quaternion(...sourceRotation));
              }
              o.scale.setScalar(t.scale);
              o.updateMatrixWorld(true);
              // Set before the build, so the drawing is built once with the package's shape.
              if (pointShape !== undefined) {
                if ('setPointShape' in o) o.setPointShape(pointShape);
                else
                  console.warn(
                    `world: "${record.id}" asks for "${pointShape}" points, but a linear place ` +
                      "is three's own splat, which draws only its own point; it is drawn as that",
                  );
              }
            },
          );
          if (gone()) return;
          w.parts?.bind(object);
          w.toPlace.copy(object.matrixWorld).invert();
        } else if (place_.forms.mesh !== null) {
          const lite = loadOptions.lite === true && place_.forms.mesh.lite !== null;
          const gltf = (await engine.assets.load(
            worldAssetId(record.id, 'place', lite ? 'mesh-lite' : 'mesh'),
          )) as GLTF;
          if (gone()) return;
          const holder = new Group();
          holder.name = 'world-place';
          holder.position.set(t.position[0], t.position[1], t.position[2]);
          holder.quaternion.set(t.quaternion[0], t.quaternion[1], t.quaternion[2], t.quaternion[3]);
          holder.scale.setScalar(t.scale);
          holder.add(gltf.scene);
          root.add(holder);
        }
        timings.place = since();
        progress('place');
      })();

      await Promise.all([collision, drawn]).catch(fail);
      if (gone()) throw replaced();

      // Every loose thing: drawn where the record puts it, as a body.
      const cardLimit = cardTextureLimit(engine.renderer);
      const box = new Box3();
      let done = 0;

      /**
       * A thing's model: loaded, measured and fitted to the size the record gives, under its holder.
       *
       * @param item The thing.
       * @returns Resolves when the model is in.
       */
      // One loaded copy for every thing made from the same file (a yard's 69 crates, a
      // ballroom's 234 chairs): each thing draws its own copy of the objects, sharing the first
      // one's geometry, materials and pictures (`shared.ts`).
      const shared = sharedModels(freeMeshes);
      w.restore.push(() => {
        shared.dispose();
      });
      w.shared = shared;

      const bringMesh = async (item: Loose): Promise<void> => {
        const { made, index } = item;
        if (made.forms.mesh === null) return;
        const mesh = made.forms.mesh;
        const [sx, sy, sz] = made.size;
        const part = copies === 'lite' && mesh.lite !== null ? 'mesh-lite' : 'mesh';
        const file = part === 'mesh-lite' && mesh.lite !== null ? mesh.lite : mesh.file;
        const own = async (): Promise<Object3D> =>
          ((await engine.assets.load(worldAssetId(record.id, made.id, part, index))) as GLTF).scene;
        // (one copy a file only when the game asks: `shareModels`)
        const model =
          loadOptions.shareModels === true
            ? await shared.take(`${part}:${file}`, own)
            : await own();
        if (gone()) return;
        // The file may be in any unit and stand anywhere: measure it after its nodes'
        // transforms and fit it to the size the record gives.
        model.updateMatrixWorld(true);
        box.setFromObject(model);
        const height = box.max.y - box.min.y;
        // (by its height, or by its width and depth when the height alone disagrees with both:
        // a lighter copy without its tallest parts, `fitOf`)
        const fit = fitOf(
          [sx, sy, sz],
          [box.max.x - box.min.x, height, box.max.z - box.min.z],
          made.placement.scale,
        );
        item.fit = fit;
        item.shift[0] = (-fit * (box.min.x + box.max.x)) / 2;
        item.shift[1] = -fit * box.min.y;
        item.shift[2] = (-fit * (box.min.z + box.max.z)) / 2;
        const wide = fit * (box.max.x - box.min.x);
        const deep = fit * (box.max.z - box.min.z);
        if (Math.abs(wide - sx) > 0.25 * sx || Math.abs(deep - sz) > 0.25 * sz) {
          console.warn(
            `world: "${made.id}" is ${wide.toFixed(2)} by ${deep.toFixed(2)} m across at its ` +
              `height and the record says ${sx.toFixed(2)} by ${sz.toFixed(2)}`,
          );
        }
        // A texture keeps its size up to what was asked, and never more than the card takes
        // (a colour texture of 12288 a side goes to a card that takes 8192 at 8192).
        const asked = loadOptions.maxTextureSize ?? 0;
        const keep = asked > 0 ? Math.min(asked, cardLimit) : cardLimit;
        for (const texture of texturesOf(model)) {
          const image = texture.image as { width?: number; height?: number } | null;
          const side = Math.max(image?.width ?? 0, image?.height ?? 0);
          if (side <= keep) continue;
          if (asked <= 0 || asked > cardLimit) {
            console.warn(
              `world: a texture of "${made.id}" is ${String(side)} pixels a side and this graphics ` +
                `card takes ${String(cardLimit)}; it is drawn at ${String(keep)}`,
            );
          }
          capTexture(texture, keep);
        }
        // In a world with no place the things' shadows fall on the floor.
        if (plainNumbers !== null) castShadows(model);
        // A thing with moving parts: each part's node hangs under an object of its own, the
        // objects nested as the parts are, so a joint's move carries everything below it. The
        // nodes are in the thing's frame at rest, and so are the joints: at rest every such
        // object is the identity and the thing is drawn exactly as the file has it.
        if (made.parts.length > 0) {
          const holders = new Map<string, Object3D>();
          for (const part of orderParts(made.parts)) {
            const node = model.getObjectByName(part.node);
            if (node === undefined || node.parent === null) {
              console.warn(
                `world: "${made.id}" has no part "${part.node}" in its model; it is drawn whole`,
              );
              continue;
            }
            const holderOfPart = new Group();
            holderOfPart.name = `part:${part.id}`;
            holderOfPart.matrixAutoUpdate = false;
            (holders.get(part.parent ?? '') ?? node.parent).add(holderOfPart);
            holderOfPart.add(node);
            holders.set(part.id, holderOfPart);
            const at = part.joint === null ? -1 : jointAt(made, part.joint);
            if (at >= 0) {
              item.jointObjects[at] = holderOfPart;
              // A joint set before the model arrived is shown the moment it does.
              holderOfPart.matrix.fromArray(
                jointMatrix(made.joints[at], item.jointValues[at] ?? 0, jointScratch),
              );
            }
          }
        }
        // The rider's spots stand on the model as it is fitted.
        placeFrame(item);
        const fitted = new Group();
        fitted.scale.setScalar(fit);
        fitted.position.set(item.shift[0], item.shift[1] - sy / 2, item.shift[2]);
        fitted.add(model);
        fitted.visible = false;
        // (a model holds no splat: the splat layer's walk of the scene stops here, when asked)
        markSplatFree(fitted, loadOptions.splatFreeThings === true);
        item.holder.add(fitted);
        item.mesh = fitted;
        item.model = model;
        // (a still thing's model: each object's matrix worked out once: `still.ts`)
        if (item.still) freezeStill(fitted);
      };

      /**
       * A thing's points: into its part of the place's own object when it has one (sorted with
       * the place's points), else an object of its own under its holder.
       *
       * @param item The thing.
       * @returns Resolves when the points are in.
       */
      const bringPoints = async (item: Loose): Promise<void> => {
        const { made, index } = item;
        if (made.forms.splat === null) return;
        const splat = splatOf();
        if (splat === null) throw new Error('world: a thing made of points needs the splat module');
        const lite = loadOptions.lite === true && made.forms.splat.lite !== null;
        const id = worldAssetId(record.id, made.id, lite ? 'splat-lite' : 'splat', index);
        await engine.assets.load(id);
        if (gone()) return;
        const asset = splat.loaded.get(id);
        if (w.parts !== null && item.part >= 0 && asset !== undefined) {
          const taken = w.parts.fill(item.part, asset);
          if (taken < asset.count) {
            console.warn(
              `world: "${made.id}" has ${String(asset.count)} points and the record says ` +
                `${String(taken)}; the rest are not drawn`,
            );
          }
          item.filled = true;
          return;
        }
        // An object of its own: drawn after the place's points, wherever it stands.
        const object = splat.add(id, { renderOrder: SPLAT_RENDER_ORDER, colorSpace: 'srgb' });
        object.scale.setScalar(made.placement.scale);
        object.position.set(0, -made.size[1] / 2, 0);
        object.visible = false;
        item.holder.add(object);
        item.points = object;
      };

      w.show = async (item, form) => {
        item.loading[form] ??= form === 'mesh' ? bringMesh(item) : bringPoints(item);
        await item.loading[form];
        if (gone()) return;
        // The form asked for last wins: another may have been asked while this one loaded.
        if (formOf(item.made) !== form && item.drawn !== null) return;
        if (item.mesh !== null) item.mesh.visible = form === 'mesh';
        if (item.points !== null) item.points.visible = form === 'splat';
        if (item.filled) {
          w.parts?.show(item.part, form === 'splat');
          item.written.fill(Number.NaN);
        }
        item.drawn = form;
      };
      const insideSkipped = (p: readonly [number, number, number]): boolean =>
        record.grounds.some(
          (g) =>
            g.skipThingsInside &&
            g.footprint.some((b) => p[0] >= b[0] && p[0] <= b[2] && p[2] >= b[1] && p[2] <= b[3]),
        );
      const addThing = async (index: number): Promise<void> => {
        const made = record.things[index];
        // (a thing placed inside a ground that stands in its place: left out, as the ground says)
        if (insideSkipped(made.placement.position)) return;
        const thing = list.things[index];
        const [sx, sy, sz] = made.size;
        const holder = new Group();
        holder.name = `thing:${made.id}`;
        // (moves only as its body does: no moving parts, no rider's seat, not a vehicle; and the
        // game asked for it: `stillThings`)
        const still = isStillThing(made, loadOptions.stillThings === true);
        holder.matrixAutoUpdate = !still;
        const item: Loose = {
          index,
          made,
          thing,
          holder,
          still,
          drawn: null,
          mesh: null,
          model: null,
          points: null,
          part: w.parts !== null ? (partOf.get(index) ?? -1) : -1,
          filled: false,
          written: new Float32Array(7).fill(Number.NaN),
          // What brings the thing's own files to its frame (metres, origin at the middle of
          // its base): one scale, then a shift. A model is measured when it arrives.
          fit: made.placement.scale,
          shift: [0, 0, 0],
          loading: { mesh: null, splat: null },
          body: 0,
          dynamic: made.body.kind === 'dynamic',
          home: new Float32Array(7),
          buffers: [],
          lastSound: -1,
          jointValues: Float32Array.from(made.joints, (joint) => joint.rest),
          jointObjects: made.joints.map(() => null),
          bike: null,
          asked: new Float32Array(3),
          easedAsk: new Float32Array(3),
          controlJoints: new Int16Array(0),
          told: 0,
          frame: null,
          jointFrames: made.joints.map(() => null),
          ride: null,
          jointTold: Float32Array.from(made.joints, (joint) => joint.rest),
          jointClock: 0,
          wheels: new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE),
          wheelJoints: new Int16Array(6).fill(-1),
        };
        // Where a rider meets it: there before its model arrives, and with either form.
        if (made.rider.length > 0) item.ride = rideFor(item);
        const want = formOf(made);
        if (want !== null) await w.show(item, want);
        if (gone()) return;
        const { fit, shift, model } = item;

        // The body's middle is half the thing's height up its own axis from its base.
        const [px, py, pz] = made.placement.position;
        const [qx, qy, qz, qw] = turnOf(made);
        const { home } = item;
        home.set([
          px + 2 * (qx * qy - qw * qz) * (sy / 2),
          py + (1 - 2 * (qx * qx + qz * qz)) * (sy / 2),
          pz + 2 * (qy * qz + qw * qx) * (sy / 2),
          qx,
          qy,
          qz,
          qw,
        ]);
        holder.position.set(home[0], home[1], home[2]);
        holder.quaternion.set(qx, qy, qz, qw);
        holder.updateMatrix();
        root.add(holder);

        const k = w.loose.length;
        w.loose.push(item);
        for (let i = 0; i < 7; i += 1) {
          w.prev[k * 7 + i] = home[i] ?? 0;
          w.curr[k * 7 + i] = home[i] ?? 0;
        }

        const vehicle = made.vehicle;
        // Two kinds drive: a motorbike (two wheels in line) and a monowheel (one wheel the
        // whole thing stands in).
        const oneWheel =
          vehicle !== null && vehicle.kind === 'monowheel' && vehicle.wheels.length === 1;
        const drives =
          vehicle !== null &&
          ((vehicle.kind === 'motorbike' && vehicle.wheels.length === 2) || oneWheel) &&
          made.body.kind === 'dynamic';
        if (physics !== null && made.body.kind !== 'none') {
          let shape: JoltShape | null = null;
          let kind: 'box' | 'convex' | 'mesh' = 'box';
          try {
            // Points in the body's frame: the file's, fitted, then down half the height.
            const toBody = (points: Float32Array): Float32Array => {
              for (let i = 0; i + 2 < points.length; i += 3) {
                points[i] = (points[i] ?? 0) * fit + shift[0];
                points[i + 1] = (points[i + 1] ?? 0) * fit + shift[1] - sy / 2;
                points[i + 2] = (points[i + 2] ?? 0) * fit + shift[2];
              }
              return points;
            };
            const rootPart = made.parts.find((part) => part.parent === null);
            if (drives && oneWheel && made.body.hull !== null) {
              // A monowheel: the ring is all there is to run into, so its body is the whole
              // thing's shape, cut a little over the ground its one wheel rolls on and further
              // back at the sides, so that it stays clear at its most lean, with its weight low.
              const gltf = (await engine.assets.load(
                worldAssetId(record.id, made.id, 'hull', index),
              )) as GLTF;
              const points = toBody(trianglesOf(gltf.scene).positions);
              const wheel = vehicle.wheels[0];
              const radius = wheel.radius * fit;
              const floor = wheel.axle[1] * fit + shift[1] - sy / 2 - radius;
              const flat = Math.max(0.24 * radius, wheel.up * fit + 0.08);
              const lean = vehicle.lean > 0 ? (vehicle.lean * Math.PI) / 180 : MONOWHEEL.lean;
              const edge = Math.min((wheel.width * fit) / 2, radius);
              const give = Math.max(0.015, wheel.up * fit) + 0.03;
              const middle = wheel.axle[0] * fit + shift[0];
              for (let i = 0; i + 2 < points.length; i += 3) {
                const side = (points[i] ?? 0) - middle;
                const clear = floor + Math.max(flat, monowheelClear(side, lean, edge, give));
                points[i + 1] = Math.max(points[i + 1] ?? 0, clear);
              }
              shape = convexHullFromPoints(await loadJolt(), points, {
                centreOfMassOffset: [0, -0.2 * radius, 0],
              });
              kind = 'convex';
            } else if (drives && rootPart !== undefined && rootPart.hull !== null) {
              // A thing that drives: its body is its root part alone, clear of the ground its
              // wheels roll on, with its weight low (at the height of the axles' middle and a
              // little over), as a machine's is.
              const gltf = (await engine.assets.load(
                worldAssetId(record.id, made.id, 'root-hull', index),
              )) as GLTF;
              const points = toBody(trianglesOf(gltf.scene).positions);
              let top = -Infinity;
              let bottom = Infinity;
              for (let i = 1; i < points.length; i += 3) {
                top = Math.max(top, points[i] ?? 0);
                bottom = Math.min(bottom, points[i] ?? 0);
              }
              shape = convexHullFromPoints(await loadJolt(), points, {
                centreOfMassOffset: [0, -0.22 * (top - bottom), 0],
              });
              // ... and on its wheels' line: a shape heavier on one side leaned further turning
              // that way than the other (a hair off is left as it is: nothing moves for it).
              const aside = shape.GetCenterOfMass().GetX();
              if (Math.abs(aside) > VEHICLE_ASIDE) {
                shape.Release();
                shape = convexHullFromPoints(await loadJolt(), points, {
                  centreOfMassOffset: [-aside, -0.22 * (top - bottom), 0],
                });
              }
              kind = 'convex';
            } else if (made.body.hulls !== null) {
              // Several closed shapes: where the thing is open (under a table, between a
              // chair's legs) its body is open too.
              const gltf = (await engine.assets.load(
                worldAssetId(record.id, made.id, 'hulls', index),
              )) as GLTF;
              shape = compoundShapeFromHulls(await loadJolt(), hullSetsOf(gltf.scene).map(toBody));
              kind = 'convex';
            } else if (made.body.shape === 'hull' && made.body.hull !== null) {
              const gltf = (await engine.assets.load(
                worldAssetId(record.id, made.id, 'hull', index),
              )) as GLTF;
              shape = convexHullFromPoints(
                await loadJolt(),
                toBody(trianglesOf(gltf.scene).positions),
              );
              kind = 'convex';
            } else if (made.body.shape === 'mesh' && model !== null) {
              const mesh = trianglesOf(model);
              if (made.body.kind === 'static') {
                shape = meshShapeFromGeometry(
                  await loadJolt(),
                  toBody(mesh.positions),
                  mesh.indices,
                );
                kind = 'mesh';
              } else {
                // Triangles cannot move in the physics: a moving thing takes the closed shape
                // round its own points, from a sample of them.
                const step = Math.max(1, Math.floor(mesh.positions.length / 3 / 3000));
                const sample = new Float32Array(Math.ceil(mesh.positions.length / 3 / step) * 3);
                for (let i = 0, o = 0; i * 3 + 2 < mesh.positions.length; i += step, o += 3) {
                  sample[o] = mesh.positions[i * 3] ?? 0;
                  sample[o + 1] = mesh.positions[i * 3 + 1] ?? 0;
                  sample[o + 2] = mesh.positions[i * 3 + 2] ?? 0;
                }
                shape = convexHullFromPoints(await loadJolt(), toBody(sample));
                kind = 'convex';
              }
            }
          } catch (error) {
            console.warn(
              `world: "${made.id}" takes a box for its body (its own shape did not build)`,
              error,
            );
            shape = null;
            kind = 'box';
          }
          if (gone()) {
            shape?.Release();
            return;
          }
          const { friction, restitution } = materialOf(made.body.material);
          const id = WORLD_BODY_BASE + 1 + index;
          physics.addBody({
            id,
            shape: kind,
            dims: kind === 'box' ? [sx / 2, sy / 2, sz / 2] : [],
            position: [home[0], home[1], home[2]],
            rotation: [qx, qy, qz, qw],
            mass: made.body.kind === 'dynamic' ? (drives ? vehicle.mass : made.body.mass) : 0,
            kind: made.body.kind === 'dynamic' ? 'dynamic' : 'static',
            layer: made.body.kind === 'dynamic' ? LAYER_DEFAULT : LAYER_STATIC,
            mask: 0xffff,
            friction,
            restitution,
            angularDamping: 0.3,
            // Found as the package placed it: at rest until something touches it.
            flags: { asleep: options.settle !== true },
            ...(shape !== null ? { geometry: shape } : {}),
          });
          shape?.Release();
          item.body = id;
          w.bodies.push(id);
          w.tracker.placed(index, now);
          if (drives && oneWheel && kind === 'convex') {
            // The one wheel: its axle in the body's own frame, the tyre's own give for springing.
            const wheel = vehicle.wheels[0];
            const radius = wheel.radius * fit;
            item.bike = physics.createMonowheel({
              body: id,
              wheel: {
                axle: [
                  wheel.axle[0] * fit + shift[0],
                  wheel.axle[1] * fit + shift[1] - sy / 2,
                  wheel.axle[2] * fit + shift[2],
                ],
                radius,
                width: wheel.width * fit,
                up: Math.max(0.015, wheel.up * fit),
                down: Math.max(0.015, wheel.down * fit),
                // Enough to slow it at about six metres a second each second.
                brake: vehicle.mass * 6 * radius,
              },
              layer: LAYER_DEFAULT,
              mask: LAYER_STATIC | LAYER_DEFAULT,
              // Enough to pick it up at about four and a half metres a second each second.
              torque: (vehicle.mass * 4.5 * radius) / 12,
              topSpeed: rideSpeed,
              ...(vehicle.lean > 0 ? { lean: (vehicle.lean * Math.PI) / 180 } : {}),
            });
            item.wheelJoints[2] = wheel.spin === null ? -1 : jointAt(made, wheel.spin);
          } else if (drives && kind === 'convex') {
            // The wheels: each axle in the body's own frame (the thing's, fitted, then down
            // half its height), front then rear, with the room its travel joint gives it.
            // The engine's pull and the brakes' hold were found on one bike (`TUNED_BIKE`). A thing
            // of its weight on its wheels, or a lighter one, gets exactly those numbers, so it
            // drives as it did; a heavier thing on taller wheels gets them in proportion
            // (`driveShare`), so it gets away, and stops, as briskly as that bike does.
            const driven = vehicle.wheels.find((wheel) => wheel.driven) ?? vehicle.wheels[0];
            const pull = driveShare(vehicle.mass, driven.radius * fit, true);
            const spec = vehicle.wheels.map((wheel) => ({
              axle: [
                wheel.axle[0] * fit + shift[0],
                wheel.axle[1] * fit + shift[1] - sy / 2,
                wheel.axle[2] * fit + shift[2],
              ] as const,
              radius: wheel.radius * fit,
              // (the tyre's tread: the part of its width that stands flat)
              width: wheel.width * fit * vehicle.tread,
              up: Math.max(0.01, wheel.up * fit),
              down: Math.max(0.01, wheel.down * fit),
              steer: wheel.steer === null ? 0 : (vehicle.steeringLimit * Math.PI) / 180,
              driven: wheel.driven,
              brake:
                (wheel.driven ? TUNED_BIKE.brakeDriven : TUNED_BIKE.brakeFree) *
                driveShare(vehicle.mass, wheel.radius * fit, wheel.driven),
            }));
            item.bike = physics.createMotorcycle({
              body: id,
              wheels: [spec[0], spec[1]],
              layer: LAYER_DEFAULT,
              mask: LAYER_STATIC | LAYER_DEFAULT,
              torque: TUNED_BIKE.torque * pull,
              topSpeed: rideSpeed,
            });
            vehicle.wheels.forEach((wheel, n) => {
              item.wheelJoints[n * 3] = wheel.travel === null ? -1 : jointAt(made, wheel.travel);
              item.wheelJoints[n * 3 + 1] = wheel.steer === null ? -1 : jointAt(made, wheel.steer);
              item.wheelJoints[n * 3 + 2] = wheel.spin === null ? -1 : jointAt(made, wheel.spin);
            });
          }
          if (item.bike !== null && vehicle !== null) {
            item.controlJoints = Int16Array.from(vehicle.controls, (control) =>
              jointAt(made, control.joint),
            );
          }
        }
        item.landed = true;
        done += 1;
        progress('thing', done, looseCount);
      };

      /**
       * The things in pieces: each piece gets a place among the loose things (no body, nothing
       * drawn, until its thing breaks), its shapes are brought in, and the breaker is made.
       *
       * @returns Resolves when every thing in pieces can be broken.
       */
      const setUpPieces = async (): Promise<void> => {
        const pieces = piecesOf(record);
        if (pieces.length === 0 || physics === null) return;
        const jolt = await loadJolt();
        const things = w.loose.filter((item) => isInPieces(item.made) && item.body !== 0);
        const wholes: BreakerThing[] = [];
        const itemOf = new Map<number, Loose>();
        for (const item of w.loose) itemOf.set(item.index, item);
        const body = new Float32Array(13);
        let rows = new Float32Array(15);
        /**
         * The points of a shape file, in a thing's body frame.
         *
         * @param of The thing whose frame it is.
         * @param owner The asset's owner: the thing's id, or `<thing>.<piece>`.
         * @param index The owner's place in the list.
         * @param hulls The file of several shapes, or null.
         * @param hull The file of one shape, or null.
         * @returns Each shape's points.
         */
        const setsOf = async (
          of: Loose,
          owner: string,
          index: number,
          hulls: string | null,
          hull: string | null,
        ): Promise<Float32Array[]> => {
          const which = hulls !== null ? 'hulls' : hull !== null ? 'hull' : null;
          if (which === null) return [];
          const gltf = (await engine.assets.load(
            worldAssetId(record.id, owner, which, index),
          )) as GLTF;
          const half = of.made.size[1] / 2;
          return hullSetsOf(gltf.scene).map((points) => {
            for (let i = 0; i + 2 < points.length; i += 3) {
              points[i] = (points[i] ?? 0) * of.fit + of.shift[0];
              points[i + 1] = (points[i + 1] ?? 0) * of.fit + of.shift[1] - half;
              points[i + 2] = (points[i + 2] ?? 0) * of.fit + of.shift[2];
            }
            return points;
          });
        };
        for (const item of things) {
          const { made } = item;
          const own = pieces.filter((piece) => piece.thing === item.index);
          const { model } = item;
          const missing =
            model === null
              ? '(its model is not in: it is drawn as points)'
              : made.parts.find((part) => {
                  const node = model.getObjectByName(part.node);
                  return node === undefined || node.parent === null;
                })?.node;
          if (model === null || missing !== undefined) {
            // The lighter copy must name every piece's node as the full copy does.
            console.warn(
              `world: "${made.id}" cannot break into its pieces: the ${copies} copy of its model ` +
                `has no node named "${String(missing)}". Every piece must be a named node of that copy too.`,
            );
            continue;
          }
          try {
            const sets = await setsOf(item, made.id, item.index, made.body.hulls, made.body.hull);
            const items: Loose[] = [];
            for (const piece of own) {
              const part = made.parts[piece.part];
              const node = model.getObjectByName(part.node) as Object3D;
              const centre = pieceCentre(made, part);
              const holder = new Group();
              holder.name = `thing:${piece.id}`;
              holder.visible = false;
              const rest = new Float32Array(10);
              node.position.toArray(rest, 0);
              node.quaternion.toArray(rest, 3);
              node.scale.toArray(rest, 7);
              items.push({
                index: piece.index,
                made: pieceRecord(made, part),
                thing: list.things[piece.index],
                holder,
                still: false,
                drawn: null,
                mesh: null,
                model: null,
                points: null,
                part: -1,
                filled: false,
                written: new Float32Array(7).fill(Number.NaN),
                fit: 1,
                shift: [0, 0, 0],
                loading: { mesh: null, splat: null },
                body: 0,
                dynamic: false,
                home: new Float32Array(7),
                buffers: [],
                lastSound: -1,
                jointValues: new Float32Array(0),
                jointObjects: [],
                bike: null,
                asked: new Float32Array(3),
                easedAsk: new Float32Array(3),
                controlJoints: new Int16Array(0),
                told: 0,
                frame: null,
                jointFrames: [],
                ride: null,
                jointTold: new Float32Array(0),
                jointClock: 0,
                wheels: new Float32Array(2 * MOTORCYCLE_WHEEL_STRIDE),
                wheelJoints: new Int16Array(6).fill(-1),
                piece: {
                  of: item,
                  id: part.id,
                  sets: await setsOf(item, piece.id, piece.index, part.hulls, part.hull),
                  centre,
                  node,
                  parent: node.parent as Object3D,
                  rest,
                },
              });
            }
            if (gone()) return;
            item.whole = { sets, items };
            for (const one of items) {
              root.add(one.holder);
              w.loose.push(one);
              itemOf.set(one.index, one);
            }
            wholes.push({
              index: item.index,
              pieces: items.map((one) => ({
                index: one.index,
                fixed: one.made.body.kind === 'static',
                centre: one.piece?.centre ?? [0, 0, 0],
              })),
            });
          } catch (error) {
            console.warn(
              `world: "${made.id}" stays whole (its pieces' shapes did not load)`,
              error,
            );
          }
        }
        if (wholes.length === 0) return;
        // Room for the pieces' poses, and for their motion to be told.
        const grown = (old: Float32Array): Float32Array => {
          const out = new Float32Array(w.loose.length * 7);
          out.set(old.subarray(0, Math.min(old.length, out.length)));
          return out;
        };
        w.prev = grown(w.prev);
        w.curr = grown(w.curr);
        w.tracker = createMotionTracker(list.things.length, options.motion);
        for (const item of w.loose) w.tracker.placed(item.index, now);
        const at = (item: Loose): number => w.loose.indexOf(item);
        /**
         * A body of some closed shapes, in the world.
         *
         * @param item Whose body.
         * @param sets The shapes, in the body's frame.
         * @param pose Position (3) and turn (4).
         * @param mass Kilograms; 0 for one that never moves.
         * @param asleep True to leave it at rest until something touches it.
         */
        const embody = (
          item: Loose,
          sets: readonly Float32Array[],
          pose: ArrayLike<number>,
          mass: number,
          asleep: boolean,
        ): void => {
          const id = WORLD_BODY_BASE + 1 + item.index;
          const shape = compoundShapeFromHulls(jolt, sets);
          const { friction, restitution } = materialOf(item.made.body.material);
          physics.addBody({
            id,
            shape: 'convex',
            dims: [],
            position: [pose[0], pose[1], pose[2]],
            rotation: [pose[3], pose[4], pose[5], pose[6]],
            mass,
            kind: mass > 0 ? 'dynamic' : 'static',
            layer: mass > 0 ? LAYER_DEFAULT : LAYER_STATIC,
            mask: 0xffff,
            friction,
            restitution,
            angularDamping: 0.3,
            flags: { asleep: asleep && options.settle !== true },
            geometry: shape,
          });
          shape.Release();
          item.body = id;
          item.dynamic = mass > 0;
          if (!w.bodies.includes(id)) w.bodies.push(id);
          const k = at(item);
          for (let i = 0; i < 7; i += 1) {
            w.curr[k * 7 + i] = pose[i] ?? 0;
            w.prev[k * 7 + i] = pose[i] ?? 0;
          }
          w.tracker.placed(item.index, now);
          follow(w, k);
        };
        w.breaker = createBreaker(wholes, {
          read(index, out) {
            const item = itemOf.get(index);
            out.fill(0);
            out[6] = 1;
            if (item === undefined) return;
            const k = at(item);
            for (let i = 0; i < 7; i += 1) out[i] = w.curr[k * 7 + i] ?? 0;
            if (!item.dynamic) return;
            // How it moves: its row among the bodies that do.
            if (rows.length < physics.movingBodyCount * 15)
              rows = new Float32Array(physics.movingBodyCount * 15);
            const count = physics.readBodies(rows);
            for (let r = 0; r < count; r += 1) {
              if (rows[r * 15] !== item.body) continue;
              for (let i = 0; i < 13; i += 1) out[i] = rows[r * 15 + 1 + i] ?? 0;
              return;
            }
          },
          hold(index, held) {
            const item = itemOf.get(index);
            if (item?.whole === undefined) return;
            // As it moves now, read before its body goes.
            this.read(index, body);
            physics.removeBody(item.body);
            const away = held !== null && held.length === 0;
            item.thing.away = away;
            item.holder.visible = !away;
            if (away) {
              item.dynamic = false;
              return;
            }
            if (held === null) {
              // Whole again: every shape, where the package had it, at rest.
              embody(
                item,
                item.whole.sets,
                item.home,
                item.made.body.kind === 'dynamic' ? item.made.body.mass : 0,
                true,
              );
              tell('moved', item.thing, 0, null);
              return;
            }
            // What still holds together: those pieces' shapes, weighing what they weigh.
            const left = item.whole.items.filter((one) => held.includes(one.index));
            const still =
              item.made.body.kind !== 'dynamic' ||
              left.some((one) => one.made.body.kind === 'static');
            embody(
              item,
              left.flatMap((one) => one.piece?.sets ?? []),
              body,
              still ? 0 : left.reduce((sum, one) => sum + one.made.body.mass, 0),
              false,
            );
            if (!still) {
              physics.setVelocity(
                item.body,
                [body[7], body[8], body[9]],
                [body[10], body[11], body[12]],
              );
            }
          },
          free(index, pose, asleep) {
            const item = itemOf.get(index);
            const piece = item?.piece;
            if (item === undefined || piece === undefined) return;
            // Its shapes about its own middle.
            const sets = piece.sets.map((points) => {
              const own = points.slice();
              for (let i = 0; i + 2 < own.length; i += 3) {
                own[i] = (own[i] ?? 0) - piece.centre[0];
                own[i + 1] = (own[i + 1] ?? 0) - piece.centre[1];
                own[i + 2] = (own[i + 2] ?? 0) - piece.centre[2];
              }
              return own;
            });
            const fixed = item.made.body.kind === 'static';
            // Where it comes off is where it is from: it has not moved until it moves from there.
            item.home.set(pose.subarray(0, 7));
            embody(item, sets, pose, fixed ? 0 : item.made.body.mass, asleep);
            if (!fixed && !asleep) {
              physics.setVelocity(
                item.body,
                [pose[7], pose[8], pose[9]],
                [pose[10], pose[11], pose[12]],
              );
            }
            // Its drawing: its node of the thing's model, kept where it is and carried by its own holder from now on.
            item.holder.position.set(pose[0], pose[1], pose[2]);
            item.holder.quaternion.set(pose[3], pose[4], pose[5], pose[6]);
            item.holder.visible = true;
            // The thing's own drawing stands a part of a frame behind its body: brought to the
            // body first, so the piece's drawing sits on the piece's body.
            const ko = at(piece.of) * 7;
            piece.of.holder.position.set(w.curr[ko] ?? 0, w.curr[ko + 1] ?? 0, w.curr[ko + 2] ?? 0);
            piece.of.holder.quaternion.set(
              w.curr[ko + 3] ?? 0,
              w.curr[ko + 4] ?? 0,
              w.curr[ko + 5] ?? 0,
              w.curr[ko + 6] ?? 1,
            );
            piece.of.holder.updateWorldMatrix(true, true);
            item.holder.updateWorldMatrix(true, false);
            item.holder.attach(piece.node);
            item.thing.away = false;
          },
          join(index) {
            const item = itemOf.get(index);
            const piece = item?.piece;
            if (item === undefined || piece === undefined) return;
            physics.removeBody(item.body);
            item.body = 0;
            item.dynamic = false;
            item.holder.visible = false;
            piece.parent.add(piece.node);
            piece.node.position.fromArray(piece.rest, 0);
            piece.node.quaternion.fromArray(piece.rest, 3);
            piece.node.scale.fromArray(piece.rest, 7);
            item.thing.away = true;
            // In the list it is where it stands in the thing as the package placed it.
            const made_ = item.made;
            const [qx, qy, qz, qw] = turnOf(made_);
            const half = made_.size[1] / 2;
            const [px, py, pz] = made_.placement.position;
            item.home.set([
              px + 2 * (qx * qy - qw * qz) * half,
              py + (1 - 2 * (qx * qx + qz * qz)) * half,
              pz + 2 * (qy * qz + qw * qx) * half,
              qx,
              qy,
              qz,
              qw,
            ]);
            const k = at(item);
            for (let i = 0; i < 7; i += 1) {
              w.curr[k * 7 + i] = item.home[i] ?? 0;
              w.prev[k * 7 + i] = item.home[i] ?? 0;
            }
            follow(w, k);
          },
          tell(kind, index, off, gone_) {
            notice.pieces = off.map((piece) => list.things[piece]);
            tell(kind, list.things[index], gone_ ? 1 : 0, null);
            notice.pieces = NO_THINGS;
          },
        });
      };

      // Two at a time: the files are large and each one's textures go to the card as it lands.
      // The things a game names first are in before playable; the others come after (`order.ts`).
      const order = thingOrder(record, loadOptions.thingsFirst ?? []);
      const worker = async (queue: number[]): Promise<void> => {
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
          await addThing(next);
          if (gone()) return;
        }
      };
      const firstQueue = [...order.now];
      await Promise.all([worker(firstQueue), worker(firstQueue)]).catch(fail);
      if (gone()) throw replaced();
      if (order.later.length === 0) {
        await setUpPieces();
        if (gone()) throw replaced();
        timings.things = since();
        allIn();
      } else timings.things = since();
      w.playable = true;
      // The other places of a world made of several start coming now.
      w.layers?.played();
      progress('playable');
      tell('loaded', null, 0, list);
      if (order.later.length > 0) {
        // The rest behind the first, two at a time; the things in pieces are set up once all are in.
        void (async (): Promise<void> => {
          if (loadOptions.thingsAfter !== undefined) await loadOptions.thingsAfter;
          if (gone()) return;
          const laterQueue = [...order.later];
          await Promise.all([worker(laterQueue), worker(laterQueue)]);
          if (gone()) return;
          await setUpPieces();
          if (gone()) return;
          timings.allThings = since();
          allIn();
        })().catch((error: unknown) => {
          console.warn('world: a thing loaded after the world was playable did not load', error);
          allIn();
        });
      }

      // The sounds last: the place's loop, then each thing's own.
      void (async (): Promise<void> => {
        await sky;
        const audio = audioOf();
        if (audio !== null) {
          const decode = async (id: string): Promise<AudioBuffer | null> => {
            try {
              const bytes = (await engine.assets.load(id)) as ArrayBuffer;
              // Decoding detaches the bytes it is given, so it gets a copy.
              return await audio.decode(id, bytes.slice(0));
            } catch (error) {
              console.warn(`world: the sound "${id}" did not load`, error);
              return null;
            }
          };
          if (record.room.length > 0) {
            const loop = await decode(worldAssetId(record.id, 'sounds', 'room-1'));
            if (loop !== null && !gone()) {
              audio.play({
                id: ROOM_SOUND,
                buffer: loop,
                volume: loadOptions.roomVolume ?? 0.5,
                loop: true,
                bus: 'music',
              });
              w.room = true;
              w.made.sounds.room = true;
            }
          }
          // (every thing's own, once every thing is in)
          await thingsIn;
          if (gone()) return;
          for (const item of w.loose) {
            const buffers = await Promise.all(
              item.made.impact.map((_, i) =>
                decode(
                  worldAssetId(record.id, item.made.id, `impact-${String(i + 1)}`, item.index),
                ),
              ),
            );
            if (gone()) return;
            item.buffers = buffers.filter((buffer): buffer is AudioBuffer => buffer !== null);
            w.made.sounds.impacts += item.buffers.length;
          }
          // A piece with no sounds of its own sounds as its thing does.
          for (const item of w.loose) {
            if (item.piece !== undefined && item.buffers.length === 0)
              item.buffers = item.piece.of.buffers;
          }
        }
        timings.sounds = since();
        progress('sounds');
      })().finally(finish);

      return w.made;
    },

    unload() {
      const w = live;
      if (w === null) return;
      live = null;
      const was = w.playable;
      remove(w);
      if (was) tell('unloaded', null, 0, null);
    },

    find(words) {
      return findThing(api.things, words);
    },
    near(point, radius) {
      return thingsNear(api.things, point, radius, near);
    },
    standFor(thing, from = null) {
      return standFor(thing, from, stand);
    },
    limit(x, z, velocity) {
      if (live !== null) limitWalk(live.made.list.walk, x, z, velocity);
    },

    push(thing, impulse) {
      if (thing.body === 0 || thing.away === true) return;
      physicsOf()?.applyImpulse(thing.body, [impulse.x, impulse.y, impulse.z]);
    },
    move(thing, point) {
      const w = live;
      if (w === null) return;
      const k = w.loose.findIndex((item) => item.thing === thing);
      if (k < 0 || thing.away === true) return;
      const item = w.loose[k];
      const h = item.home;
      // Upright as the package had it, its base on the point.
      const half = item.made.size[1] / 2;
      const x = h[3];
      const y = h[4];
      const z = h[5];
      const q = h[6];
      place(w, k, [
        point.x + 2 * (x * y - q * z) * half,
        point.y + (1 - 2 * (x * x + z * z)) * half,
        point.z + 2 * (y * z + q * x) * half,
        x,
        y,
        z,
        q,
      ]);
    },
    reset(thing) {
      const w = live;
      if (w === null) return;
      // A broken thing is made whole first; a piece goes back by its thing being mended.
      const whole = thing === undefined ? -1 : (w.breaker?.wholeOf(thing.index) ?? -1);
      if (thing === undefined) w.breaker?.mend();
      else if (whole >= 0) w.breaker?.mend(whole);
      for (let k = 0; k < w.loose.length; k += 1) {
        const item = w.loose[k];
        if (item.piece !== undefined) continue;
        if (thing === undefined || item.thing === thing || item.index === whole)
          place(w, k, item.home);
      }
    },
    breakThing(thing, breakOptions = {}) {
      const w = live;
      const breaker = w?.breaker;
      if (w === null || breaker === undefined) return NO_THINGS;
      const whole = breaker.wholeOf(thing.index);
      if (whole < 0) return NO_THINGS;
      const { parts } = breakOptions;
      // Named by their ids in the package: those pieces' places in the list.
      const only =
        parts === undefined || whole !== thing.index
          ? undefined
          : w.loose
              .filter((item) => item.piece?.of.index === whole && parts.includes(item.piece.id))
              .map((item) => item.index);
      const things = w.made.list.things;
      return breaker
        .breakThing(thing.index, breakOptions.kick ?? null, only)
        .map((index) => things[index]);
    },

    setJoint(thing, joint, value) {
      const item = looseOf(thing);
      if (item === null) return Number.NaN;
      const at = jointAt(item.made, joint);
      if (at < 0) return Number.NaN;
      const held = putJoint(item, at, value);
      tellJoints(item);
      return held;
    },
    jointOf(thing, joint) {
      const item = looseOf(thing);
      if (item === null) return Number.NaN;
      const at = jointAt(item.made, joint);
      return at < 0 ? Number.NaN : (item.jointValues[at] ?? Number.NaN);
    },
    drive(thing, throttle, right, brake = 0) {
      const item = looseOf(thing);
      const bike = item?.bike ?? null;
      if (item === null || bike === null) return false;
      bike.drive(throttle, right, brake);
      item.asked[0] = Math.max(-1, Math.min(1, throttle));
      item.asked[1] = Math.max(-1, Math.min(1, right));
      item.asked[2] = Math.max(0, Math.min(1, brake));
      return true;
    },
    speedOf(thing) {
      return looseOf(thing)?.bike?.speed ?? 0;
    },
    balance(thing, on) {
      const bike = looseOf(thing)?.bike ?? null;
      if (bike === null) return false;
      bike.balanced = on;
      return true;
    },
    groundOf(id) {
      return live?.made.grounds.find((g) => g.id === id)?.object ?? null;
    },
    placeBy(rules) {
      placing = rules;
    },
    isIn(thing) {
      return looseOf(thing)?.landed === true;
    },
    isHeld(thing) {
      return thing.body !== 0 && live?.pieces?.isHeld(thing.body) === true;
    },
    collision() {
      return live?.pieces?.state() ?? null;
    },
    players(eyes, within) {
      playerEyes = eyes === null ? null : eyes.flatMap((eye) => [eye.x, eye.z]);
      playerWithin = within;
      live?.pieces?.eyes(playerEyes, playerWithin);
    },
    rideOf(thing) {
      return looseOf(thing)?.ride ?? null;
    },
    present,

    onNotice(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    id: 'world',
    // After physics (0): a step's poses are read the moment it has run.
    order: options.order ?? 10,

    init(host) {
      ctx = requireRenderContext(host, 'world');
      return api;
    },

    fixedUpdate(dt) {
      now += dt;
      const w = live;
      if (w === null || !w.playable) return;
      const physics = physicsOf();
      if (physics === null) return;
      const { prev, curr, loose, tracker } = w;
      stepPieces(w, physics);
      for (let k = 0; k < loose.length; k += 1) {
        const item = loose[k];
        if (item.body === 0 || !item.dynamic) continue;
        const o = k * 7;
        let changed = false;
        for (let i = 0; i < 7; i += 1) prev[o + i] = curr[o + i] ?? 0;
        if (!physics.readBodyPose(item.body, curr, o)) continue;
        for (let i = 0; i < 7; i += 1) {
          if (Math.abs((curr[o + i] ?? 0) - (prev[o + i] ?? 0)) > 1e-6) changed = true;
        }
        const result = tracker.step(item.index, curr, o, dt, now);
        if (changed) follow(w, k);
        if (result.hit > 0) {
          sound(w, k, result.hit);
          tell('hit', item.thing, result.hit, null);
        }
        if (result.moved) tell('moved', item.thing, 0, null);
      }
      // A thing that drives: its wheels, arms and handlebars stand where the physics has them.
      for (let k = 0; k < loose.length; k += 1) {
        const item = loose[k];
        const { bike } = item;
        const vehicle = item.made.vehicle;
        // Asleep, its wheels stand as they stood: a joint set by hand stays as it was set.
        if (bike === null || vehicle === null || !bike.awake) continue;
        bike.read(item.wheels);
        // A game hears where a thing that is under way is, ten times a second (a thing at
        // rest is told once, when it comes to rest, as any other).
        if (Math.abs(bike.speed) > 0.2) {
          item.told += dt;
          if (item.told >= 0.1) {
            item.told = 0;
            tell('moved', item.thing, 0, null);
          }
        }
        for (let n = 0; n < Math.min(2, vehicle.wheels.length); n += 1) {
          const wheel = vehicle.wheels[n];
          const o = n * MOTORCYCLE_WHEEL_STRIDE;
          const travel = item.wheelJoints[n * 3] ?? -1;
          const steer = item.wheelJoints[n * 3 + 1] ?? -1;
          const spin = item.wheelJoints[n * 3 + 2] ?? -1;
          if (travel >= 0) {
            putJoint(
              item,
              travel,
              travelFor(item.made.joints[travel], wheel.axle, (item.wheels[o] ?? 0) / item.fit),
            );
          }
          // Both turn right-handed about up: a positive angle is to the left. A wheel with
          // less room to turn than the thing steers by (a wheel inside a housing) shows its
          // share of the turn, so it reaches its own end as the steering reaches its end.
          if (steer >= 0) {
            putJoint(
              item,
              steer,
              steerShown(
                item.made.joints[steer],
                vehicle.steeringLimit,
                ((item.wheels[o + 1] ?? 0) * 180) / Math.PI,
              ),
            );
          }
          // What turns with the steering on a joint of its own (the handlebars, when the
          // wheel turns inside its arm): the same angle, held to that joint's own limits.
          for (const also of wheel.steerAlso) {
            const at = jointAt(item.made, also);
            if (at >= 0) putJoint(item, at, ((item.wheels[o + 1] ?? 0) * 180) / Math.PI);
          }
          if (spin >= 0) putJoint(item, spin, (((item.wheels[o + 2] ?? 0) * 180) / Math.PI) % 360);
        }
        // The parts the rider works (a lever, a pedal) follow what is asked, eased as a hand
        // moves them.
        if (item.controlJoints.length > 0) {
          const ease = 1 - Math.exp(-dt / CONTROL_SECONDS);
          for (let i = 0; i < 3; i += 1) {
            item.easedAsk[i] =
              (item.easedAsk[i] ?? 0) + ((item.asked[i] ?? 0) - (item.easedAsk[i] ?? 0)) * ease;
          }
          for (let c = 0; c < item.controlJoints.length; c += 1) {
            const at = item.controlJoints[c] ?? -1;
            if (at < 0) continue;
            putJoint(
              item,
              at,
              controlValue(
                vehicle.controls[c],
                item.made.joints[at],
                item.easedAsk[0],
                item.easedAsk[1],
                item.easedAsk[2],
              ),
            );
          }
        }
        // A game hears where the joints with limits stand (the steering, the arms' travel)
        // ten times a second, so a rider's spot it works out is where the part is.
        item.jointClock += dt;
        if (item.jointClock >= 0.1) {
          item.jointClock = 0;
          tellJoints(item);
        }
      }
    },

    update(_dt, alpha) {
      const w = live;
      if (w === null || ctx === null) return;
      const { loose } = w;
      present(alpha);
      w.pieces?.build();
      if (w.drop !== undefined && w.drop !== null && !w.made.groundsSolid) {
        w.drop.frame();
        if (w.shapesLeft === 0 && w.drop.solid) {
          w.made.groundsSolid = true;
          w.bodies.push(...w.drop.bodies);
        }
      }
      if (w.pending !== undefined && w.pending.lists.length > 0 && (placing.ready?.() ?? true)) {
        const { since, lists } = w.pending;
        w.pending.lists = [];
        for (const p of lists) {
          const laid = placeInCells(p.model, p.group, w.root, {
            cell: p.cell,
            name: p.name,
            ...(placing.standable !== undefined ? { standable: placing.standable } : {}),
            ...(placing.ground !== undefined ? { ground: placing.ground } : {}),
          });
          w.made.placements.instanced += laid.placed;
          w.made.placements.dropped += laid.dropped;
        }
        w.timings.placed = since();
      }
      if (w.parts !== null) {
        // A thing drawn as points inside the place's object: written again when it has moved.
        for (let k = 0; k < loose.length; k += 1) {
          const item = loose[k];
          if (!item.filled || item.drawn !== 'splat') continue;
          const { holder, written } = item;
          const p = holder.position;
          const q = holder.quaternion;
          if (
            written[0] === p.x &&
            written[1] === p.y &&
            written[2] === p.z &&
            written[3] === q.x &&
            written[4] === q.y &&
            written[5] === q.z &&
            written[6] === q.w
          ) {
            continue;
          }
          written[0] = p.x;
          written[1] = p.y;
          written[2] = p.z;
          written[3] = q.x;
          written[4] = q.y;
          written[5] = q.z;
          written[6] = q.w;
          // The points' own frame is the thing's: metres (times the record's scale, which is
          // 1), the origin at the middle of its base.
          const scale = item.made.placement.scale;
          partMatrix.compose(p, q, partScale.setScalar(scale));
          partLocal.makeTranslation(0, -item.made.size[1] / 2 / scale, 0);
          partMatrix.multiply(partLocal);
          partLocal.multiplyMatrices(w.toPlace, partMatrix);
          w.parts.move(item.part, partLocal);
        }
        w.parts.flush(ctx.renderer);
      }
      // A world made of several places: the next piece of a place that is arriving.
      w.layers?.update(ctx.camera);
      // A world with no place has a floor without end, but its drawn floor and its shadow reach
      // only so far: they go along under a thing that drives.
      if (w.plain !== null) {
        for (let k = 0; k < loose.length; k += 1) {
          if (loose[k].bike === null) continue;
          const at = loose[k].holder.position;
          const dx = at.x - w.plain.x;
          const dz = at.z - w.plain.z;
          if (Math.hypot(dx, dz) > 0.5) {
            w.plain.x = at.x;
            w.plain.z = at.z;
            w.plain.floor.position.x += dx;
            w.plain.floor.position.z += dz;
            const sun = w.plain.sun;
            if (sun !== null) {
              sun.position.x += dx;
              sun.position.z += dz;
              sun.target.position.x += dx;
              sun.target.position.z += dz;
              sun.target.updateMatrixWorld(true);
            }
          }
          break;
        }
      }
      if (showLabels) w.labels?.update(ctx.camera);
    },

    dispose() {
      api.unload();
      listeners.clear();
      services.clear();
      ctx = null;
    },
  };
}
