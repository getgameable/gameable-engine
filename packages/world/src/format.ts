/**
 * The world package's record (`world.json`, format 1), read and checked.
 *
 * A world package is one folder a game can load and play at once: the place,
 * every thing in it with a name and a position, what can move, what it sounds
 * like, and where the player starts (`docs/concepts/worlds.md`). This file is
 * the reader: it turns the JSON into a {@link WorldRecord} with every default
 * filled in, ignores fields it does not know, and refuses in plain words a
 * record it cannot honour (a newer format, a file outside the folder, a thing
 * with no id). Pure: no DOM, no three, tested in node.
 */

/** The format this engine reads. A package of a newer one is refused. */
export const WORLD_FORMAT = 1;

import type { SplatPointShape } from '@gameable/splat';
import type {
  WorldControlRecord,
  WorldJointRecord,
  WorldPartRecord,
  WorldRiderSpot,
  WorldVehicleRecord,
  WorldWheelRecord,
} from './parts.js';

/** Three numbers: a point, a size or a colour. */
export type Triple = readonly [number, number, number];

/** A turn as a quaternion, xyzw. */
export type Quadruple = readonly [number, number, number, number];

/** A box along the world's axes. */
export interface WorldBox {
  /** The low corner. */
  readonly min: Triple;
  /** The high corner. */
  readonly max: Triple;
}

/** A thing or a place as points. */
export interface WorldSplatForm {
  /** The file, by its path inside the folder. */
  readonly file: string;
  /** The exact SHA-256 of the full imported place archive, when known. */
  readonly sha256?: string;
  /** Rotation from the file's axes into the place's file frame, before its shared transform. */
  readonly sourceRotation?: Quadruple;
  /** A lighter copy for phones, or null. */
  readonly lite: string | null;
  /** How many points the full file holds, when the package says. */
  readonly points: number | null;
  /**
   * How the points are lit, when the package says: `place` for a thing whose points already
   * carry the place's light (the maker worked it out per point), so they are drawn as they are.
   */
  readonly light: string | null;
  /**
   * The place's light probe grid (`<name>.probes.json`, gameable/splat's `writeLightProbeGrid`),
   * or null: the light at each spot of the place, which the characters standing in it take. The
   * full file and the lighter copy share it. Read for the place's points; a thing's is not used.
   */
  readonly lightProbes: string | null;
  /**
   * How each of the place's points is drawn (gameable/splat's `SplatPointShape`), when the package
   * says; absent, the splat object's own default (`'engine'`, three's point) holds. `'size-aware'`
   * softens the rim of a large faint point. Read for the place's points; a thing's is not used.
   */
  readonly pointShape?: SplatPointShape;
}

/** The point shapes a splat form may name, as the splat object accepts them. */
const POINT_SHAPES: readonly SplatPointShape[] = [
  'engine',
  'studio',
  'full-opacity',
  'trained',
  'size-aware',
];

/**
 * A splat form's point shape, or undefined when the record does not name one.
 *
 * @param value The record's `pointShape`.
 * @param path Where in the record.
 * @returns The shape, or undefined when absent.
 * @throws {WorldFormatError} When it names a shape the splat object does not draw.
 */
function pointShapeOf(value: unknown, path: string): SplatPointShape | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && (POINT_SHAPES as readonly string[]).includes(value)) {
    return value as SplatPointShape;
  }
  throw new WorldFormatError(
    path,
    `${JSON.stringify(value)} is not a point shape; expected one of ${POINT_SHAPES.join(', ')}`,
  );
}

/** A thing or a place as a mesh. */
export interface WorldMeshForm {
  /** The file, by its path inside the folder. */
  readonly file: string;
  /** A lighter copy for games, or null. */
  readonly lite: string | null;
  /** How many triangles the full file holds, when the package says. */
  readonly triangles: number | null;
  /**
   * The longest side, in pixels, of the full file's largest texture, when the package says
   * (`textures`). A made model's colour texture may be 8192 a side or more: a desk's card takes
   * it, a phone takes the lighter copy.
   */
  readonly textureSide: number | null;
  /** The same for the lighter copy (`liteTextures`), when the package says. */
  readonly liteTextureSide: number | null;
  /** How many triangles the lighter copy holds, when the package says (`liteTriangles`). */
  readonly liteTriangles: number | null;
}

/** The forms something comes in: either, or both. Nothing is forced to be points or a mesh. */
export interface WorldForms {
  /** As points, or null. */
  readonly splat: WorldSplatForm | null;
  /** As a mesh, or null. */
  readonly mesh: WorldMeshForm | null;
}

/**
 * What brings the place's own files (points, mesh, collision) to the package's
 * metres with the floor at y = 0: multiply by `scale`, turn over when `flipY`
 * (half a turn about x: up becomes up, forward stays in front), then lift by
 * `floorOffset` metres.
 */
export interface WorldFileTransform {
  /** File units to metres. */
  readonly scale: number;
  /** The file's y points down. */
  readonly flipY: boolean;
  /** Metres to lift, so the floor is at y = 0. */
  readonly floorOffset: number;
}

/**
 * What brings one layer's file (the backdrop, or one of several places) to the world's own
 * frame: the place's {@link WorldFileTransform}, then a turn about up and a move.
 *
 *   p = position + Q * ((0, floorOffset, 0) + F(scale * p_file))
 *
 * `F` is the half turn about x when `flipY`; `Q` is the whole turn (`rotation`) when the package
 * gives one, else a turn of `yaw` degrees about y, the same way a thing's `yaw` turns it. With
 * no `position`, `yaw` or `rotation` it is the place's own transform.
 */
export interface WorldLayerTransform extends WorldFileTransform {
  /** Where the file's origin stands in the world, metres. */
  readonly position: Triple;
  /** Degrees about y: the heading alone. */
  readonly yaw: number;
  /**
   * The whole turn, xyzw, when the package gives one (a place may lean a degree so its ground
   * lies on its neighbour's); it then wins over `yaw`, as a thing's `placement.rotation` does.
   */
  readonly rotation: Quadruple | null;
}

/** One layer's points: the full file and its lighter copy, with what each holds. */
export interface WorldLayerSplat {
  /** The file, by its path inside the folder. */
  readonly file: string;
  /** How many points it holds, when the package says. */
  readonly points: number | null;
  /** Its size in bytes, when the package says. */
  readonly bytes: number | null;
  /** A lighter copy for phones, or null. */
  readonly lite: string | null;
  /** How many points the lighter copy holds, when the package says. */
  readonly litePoints: number | null;
  /** The lighter copy's size in bytes, when the package says. */
  readonly liteBytes: number | null;
}

/**
 * A layer of a world made of several places: points in a file of their own, with where the
 * file stands. The world's `backdrop` (its sky and far distance, always loaded, first) is one.
 */
export interface WorldLayer {
  /** The layer as points. */
  readonly forms: { readonly splat: WorldLayerSplat };
  /** What brings the file to the world's frame. */
  readonly fileTransform: WorldLayerTransform;
  /** The box of what the file holds, in the world's frame, or null. */
  readonly bounds: WorldBox | null;
}

/** One of a world's several places: a layer with a name and the ground it is the one to show on. */
export interface WorldPlaceLayer extends WorldLayer {
  /** The package's id for it, unique among the world's places. */
  readonly id: string;
  /** What a person calls it. */
  readonly name: string;
  /**
   * The ground this place is the one to show on: rings of corners, each `[x, z]`, in the
   * world's frame (the record's `good.points`, then each of `good.more`). Empty when the
   * package gives none. The fade at its edges is in the file's own points; a game fades nothing.
   */
  readonly good: readonly (readonly (readonly [number, number])[])[];
  /** Lower loads earlier among places equally far. */
  readonly priority: number;
}

/** A line through the world: a lap, a path. */
export interface WorldRoute {
  /** The package's id for it. */
  readonly id: string;
  /** What a person calls it. */
  readonly name: string;
  /** What it runs on, in one word, or empty. */
  readonly surface: string;
  /** Its points, in order: x, y, z in the world's frame, and the width there in metres. */
  readonly points: readonly (readonly [number, number, number, number])[];
}

/** A place's collision as files by square (`place.collision.tiles`). */
export interface WorldCollisionTiles {
  /** A square's side, metres. */
  readonly size: number;
  /** The most triangles in one of a file's meshes. */
  readonly cap: number;
  /** Each file, the lowest and highest corner of what it holds (the world's frame), and its triangles. */
  readonly files: readonly {
    readonly file: string;
    readonly min: Triple;
    readonly max: Triple;
    readonly triangles: number;
    /** The level ground that runs on round a single open place: always loaded. */
    readonly far?: true;
    /** Which stretches of the world's lines run through this file, as the maker wrote them: for a game, carried untouched. */
    readonly routes?: unknown;
  }[];
}

/** What stops a body in the place. */
export type WorldCollision =
  | {
      readonly shape: 'mesh';
      readonly file: string;
      /**
       * The same collision as files of its own, one for each square of the world's frame that
       * has any, already cut into meshes under a cap of triangles: fetched as something comes
       * near, never all at once. Left out when the package has only the one file (it is then
       * cut as it loads).
       */
      readonly tiles?: WorldCollisionTiles;
      /**
       * The lines a game's own drivers follow (`place.collision.lines`), as the maker wrote
       * them: for a game, carried untouched (a game reads them on the loaded world's record).
       */
      readonly lines?: unknown;
    }
  | {
      readonly shape: 'heightfield';
      readonly file: string;
      /** Samples along x. */
      readonly columns: number;
      /** Samples along z. */
      readonly rows: number;
      /** Metres between samples. */
      readonly cell: number;
      /** Where the first sample is. */
      readonly origin: Triple;
    }
  | {
      /** A level floor without end: what a world with no place stands on. */
      readonly shape: 'plane';
      /** The floor's height, metres. */
      readonly height: number;
    }
  | { readonly shape: 'none' };

/** How far the player may walk. */
export type WorldWalkRecord =
  | { readonly shape: 'inside-collision' }
  | {
      readonly shape: 'radius';
      readonly centre: Triple;
      readonly radius: number;
      readonly fadeFrom: number;
    };

/** The place's light, read from its panorama by the maker. */
export interface WorldLight {
  /** The strongest light: where it travels (not where it is), its colour and its strength. */
  readonly sun: {
    readonly direction: Triple;
    readonly colour: Triple;
    readonly strength: number;
  } | null;
  /**
   * The surrounding light: the nine terms of a second-order light probe, each
   * as red, green, blue (27 numbers, term by term), or null. The package writes
   * nine numbers per colour; the reader turns them term by term.
   */
  readonly ambient: readonly number[] | null;
}

/** The place: what you see, what stops you, where you start. */
export interface WorldPlace {
  /** The place as points, as a mesh, or both; neither in a world with no place (`kind: 'object'`). */
  readonly forms: WorldForms;
  /** Which form a game draws by default, or null in a world with no place. */
  readonly use: 'splat' | 'mesh' | null;
  /**
   * The colour of a world with no place, linear red, green, blue: its floor and everything all
   * round. Null for a world that has a place.
   */
  readonly background: Triple | null;
  /** What brings the place's files to metres. */
  readonly fileTransform: WorldFileTransform;
  /** What stops a body. */
  readonly collision: WorldCollision;
  /** The view all round from the origin (the sky and the far distance), or null. */
  readonly panorama: string | null;
  /** The starting picture, or null. */
  readonly picture: string | null;
  /** Where the player starts, on the floor, and which way they face (degrees about y). */
  readonly spawn: { readonly position: Triple; readonly facing: number };
  /** A standing person's eye height, metres. */
  readonly eyeHeight: number;
  /** The place's box, or null. */
  readonly bounds: WorldBox | null;
  /** How far the player may walk. */
  readonly walk: WorldWalkRecord;
  /** The light, or null (things are then lit by the panorama). */
  readonly light: WorldLight | null;
}

/** How a thing takes part in the physics. */
export interface WorldBody {
  /** `dynamic` moves, `static` is solid and never moves, `none` has no collision. */
  readonly kind: 'dynamic' | 'static' | 'none';
  /** A box from `size`, the thing's simple closed shape (`hull`), or its own triangles. */
  readonly shape: 'box' | 'hull' | 'mesh';
  /** Kilograms. */
  readonly mass: number;
  /** What it is made of, in one word. */
  readonly material: string;
  /** The simple closed shape's file, when `shape` is `hull`. */
  readonly hull: string | null;
  /**
   * The same thing as several closed shapes in one file, each mesh one shape, or null: where
   * it is open (under a table, between a chair's legs) it stays open. The body is built from
   * these when they are there, from `hull` when not.
   */
  readonly hulls: string | null;
}

/** One thing: its own object (`loose`) or part of the place (`fixed`). */
export interface WorldThingRecord {
  /** The package's id for it, unique in the world. */
  readonly id: string;
  /** What a person calls it. */
  readonly label: string;
  /** One plain noun. */
  readonly kind: string;
  /** One sentence about it. */
  readonly about: string;
  /** `loose`: its own object. `fixed`: part of the place and of its collision. */
  readonly state: 'loose' | 'fixed';
  /** Where the middle of its base is, how it is turned, and its scale. */
  readonly placement: {
    readonly position: Triple;
    /** Degrees about y. */
    readonly yaw: number;
    /** The whole turn, when the package gives one; it then wins over `yaw`. */
    readonly rotation: Quadruple | null;
    /** A multiplier on the thing's own files; 1 for a file in metres. */
    readonly scale: number;
  };
  /** Width, height, depth in metres. */
  readonly size: Triple;
  /** Its box along the world's axes, as made. */
  readonly box: WorldBox;
  /** What it rests on. */
  readonly rests: string;
  /** Where a character stands to use it, or null. */
  readonly stand: { readonly position: Triple; readonly facing: number } | null;
  /** The forms it comes in; both null for a fixed thing. */
  readonly forms: WorldForms;
  /** Which form a game draws by default, or null when it has none. */
  readonly use: 'splat' | 'mesh' | null;
  /** How it takes part in the physics. */
  readonly body: WorldBody;
  /** The sounds it makes when it hits something. */
  readonly impact: readonly string[];
  /** Its rigid parts, the root first; empty for a thing that is one piece. */
  readonly parts: readonly WorldPartRecord[];
  /** The joints between its parts; empty for a thing that is one piece. */
  readonly joints: readonly WorldJointRecord[];
  /** Where a rider meets it; empty when the package names no spots. */
  readonly rider: readonly WorldRiderSpot[];
  /** The numbers a vehicle needs, or null for a thing that does not drive. */
  readonly vehicle: WorldVehicleRecord | null;
}

/** A whole world package's record. */
export interface WorldRecord {
  /** The format. */
  readonly version: 1;
  /** The package's id. */
  readonly id: string;
  /** Its name, for a page. */
  readonly name: string;
  /** One or two plain sentences. */
  readonly about: string;
  /**
   * `room`: walls all round. `open`: a field, a street. `object`: no place at all, a thing
   * standing by itself on a level floor in a plain world of one colour.
   */
  readonly kind: 'room' | 'open' | 'object';
  /** The place. */
  readonly place: WorldPlace;
  /**
   * The places of a world made of several, each a layer of points in the world's own frame;
   * empty for a world of one place. The world's own facts (its collision, light, sky, start)
   * are then in `place`, which has no points of its own.
   */
  readonly places: readonly WorldPlaceLayer[];
  /** The world's sky and far distance as points, always loaded and first; null when it has none. */
  readonly backdrop: WorldLayer | null;
  /** Lines through the world, in its own frame; empty when the package gives none. */
  readonly routes: readonly WorldRoute[];
  /** Every thing, loose or fixed. */
  readonly things: readonly WorldThingRecord[];
  /** Loops for the place. */
  readonly room: readonly string[];
  /**
   * Painted models dropped over the world (a dressed ground, a house), each with its collision
   * shape cut into tiles; empty when the package gives none.
   */
  readonly grounds: readonly WorldGround[];
  /** Lists of placed models (statues, urns, a wood's trees); empty when the package gives none. */
  readonly placements: readonly WorldPlacementList[];
}

/**
 * A painted model dropped over the world: a file drawn where it stands, with a fade in its vertex
 * colours or none, taking the sun's shadows or casting them, and a shape of its own that stops
 * bodies (cut into square tiles of one static body each, the triangles above a ceiling left out).
 * Its footprint is the ground it stands in place of: a place's points inside it are hidden, and
 * things placed inside it are left out when it says so.
 */
export interface WorldGround {
  /** The package's id for it. */
  readonly id: string;
  /** What a person calls it. */
  readonly name: string;
  /** The drawn model: a glb by its path inside the folder, or an absolute path on the same host. */
  readonly file: string;
  /** Where it stands in the world's frame. */
  readonly position: Triple;
  /** Textures drawn no larger than this a side, or null for as they are. */
  readonly textureCap: number | null;
  /** `vertex-alpha`: drawn blended by its vertex colours' alpha (its own fade); `none`: as the file says. */
  readonly blend: 'vertex-alpha' | 'none';
  /** `take`: it takes the sun's shadows; `both`: it casts them too; `cast`: casts and takes none; `none`: neither. */
  readonly shadows: 'take' | 'both' | 'cast' | 'none';
  /** The shape that stops bodies, or null for a model that stops nothing. */
  readonly shape: {
    readonly file: string;
    /** Triangles whose lowest corner is above this height are left out (a house's roofs), or null. */
    readonly ceiling: number | null;
    /** Boxes cut out of the shape (x0, x1, y0, y1, z0, z1). */
    readonly cuts: readonly (readonly [number, number, number, number, number, number])[];
  } | null;
  /** The ground it stands in place of, as boxes (x0, z0, x1, z1) in the world's frame. */
  readonly footprint: readonly Quadruple[];
  /** Whether the package's things placed inside the footprint are left out. */
  readonly skipThingsInside: boolean;
}

/** A list of placed models, as a json file of placements. */
export interface WorldPlacementList {
  /** The json file (an array of `{ file, at, yaw?, tilt?, scale?, instanced? }`), by its path or absolute. */
  readonly list: string;
  /** The folder the placements' model files are under, with its trailing slash. */
  readonly folder: string;
  /** Textures of the models drawn no larger than this a side, or null. */
  readonly textureCap: number | null;
  /** Instanced placements are drawn by cells of this side, metres. */
  readonly cell: number;
  /** Whether a placed copy gets a round static body under it (its own width at the ground). */
  readonly bodies: boolean;
}

/**
 * A world record that cannot be read. The message is for a person: it says
 * what is wrong and where.
 *
 * @example
 * ```ts
 * import { readWorld, WorldFormatError } from 'gameable/world';
 *
 * try {
 *   readWorld({ version: 2, id: 'attic' });
 * } catch (error) {
 *   if (error instanceof WorldFormatError) console.log(error.message);
 * }
 * ```
 */
export class WorldFormatError extends Error {
  /** Where in the record, for example `things[2].placement.position`. */
  readonly path: string;

  /**
   * @param path Where in the record.
   * @param message What is wrong, in plain words.
   */
  constructor(path: string, message: string) {
    super(path === '' ? message : `${path}: ${message}`);
    this.name = 'WorldFormatError';
    this.path = path;
  }
}

type Json = Record<string, unknown>;

/**
 * A JSON object, or an empty one.
 *
 * @param value Anything.
 * @returns The object.
 */
function object(value: unknown): Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {};
}

/**
 * A finite number, or the fallback.
 *
 * @param value Anything.
 * @param fallback What to answer otherwise.
 * @returns The number.
 */
function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Text, or the fallback.
 *
 * @param value Anything.
 * @param fallback What to answer otherwise.
 * @returns The text.
 */
function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/**
 * Three finite numbers, or null.
 *
 * @param value Anything.
 * @returns The triple, or null when the value is not one.
 */
function triple(value: unknown): Triple | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const [x, y, z] = value as unknown[];
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return null;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? [x, y, z] : null;
}

/**
 * Read a normalized turn from a file. An absent or unusable turn leaves the axes unchanged.
 *
 * @param value The file's quaternion in xyzw order.
 * @returns The normalized quaternion, or null when there is no usable turn.
 */
function normalizedTurn(value: unknown): Quadruple | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  const [x, y, z, w] = value as unknown[];
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof z !== 'number' ||
    typeof w !== 'number'
  )
    return null;
  const length = Math.hypot(x, y, z, w);
  return Number.isFinite(length) && length >= 1e-6
    ? [x / length, y / length, z / length, w / length]
    : null;
}

/**
 * A box, or null.
 *
 * @param value Anything.
 * @returns The box, or null when the value is not one.
 */
function box(value: unknown): WorldBox | null {
  const b = object(value);
  const min = triple(b.min);
  const max = triple(b.max);
  return min !== null && max !== null ? { min, max } : null;
}

/**
 * A file's path inside the folder, checked: never an address, never a way out
 * of the folder.
 *
 * @param value The path as written.
 * @param path Where in the record, for the error.
 * @returns The path, or null when none was written.
 * @throws {WorldFormatError} When the path leaves the folder.
 */
function file(value: unknown, path: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string')
    throw new WorldFormatError(path, 'a file is named by its path, as text');
  const clean = value.replaceAll('\\', '/');
  if (
    clean.startsWith('/') ||
    /^[a-z][a-z0-9+.-]*:/i.test(clean) ||
    clean.split('/').some((part) => part === '..')
  ) {
    throw new WorldFormatError(
      path,
      `"${value}" is not inside the world's folder; files are named by a path inside it`,
    );
  }
  return clean;
}

/**
 * The longest side among a list of texture sizes (`[[4096, 4096], [8192, 8192]]`).
 *
 * @param value The record's `textures` or `liteTextures`.
 * @returns The longest side in pixels, or null when the record does not say.
 */
function largestSide(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  let largest = 0;
  for (const size of value as unknown[]) {
    if (!Array.isArray(size)) continue;
    for (const side of size as unknown[]) {
      if (typeof side === 'number' && Number.isFinite(side)) largest = Math.max(largest, side);
    }
  }
  return largest > 0 ? largest : null;
}

/**
 * The forms something comes in.
 *
 * @param value The record's `forms`.
 * @param path Where in the record.
 * @returns Both forms, each null when absent.
 */
function forms(value: unknown, path: string): WorldForms {
  const f = object(value);
  const s = object(f.splat);
  const m = object(f.mesh);
  const splatFile = file(s.file, `${path}.splat.file`);
  const meshFile = file(m.file, `${path}.mesh.file`);
  const sourceRotation = normalizedTurn(s.sourceRotation);
  const pointShape =
    splatFile === null ? undefined : pointShapeOf(s.pointShape, `${path}.splat.pointShape`);
  let sha256: string | undefined;
  if (splatFile === 'place/place.sog' && s.sha256 !== undefined) {
    if (typeof s.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(s.sha256)) {
      throw new WorldFormatError(`${path}.splat.sha256`, 'expected a lowercase SHA-256 digest');
    }
    sha256 = s.sha256;
  }
  return {
    splat:
      splatFile === null
        ? null
        : {
            file: splatFile,
            ...(sha256 === undefined ? {} : { sha256 }),
            ...(sourceRotation === null ? {} : { sourceRotation }),
            ...(pointShape === undefined ? {} : { pointShape }),
            lite: file(s.lite, `${path}.splat.lite`),
            points: typeof s.points === 'number' ? s.points : null,
            light: typeof s.light === 'string' ? s.light : null,
            lightProbes: file(s.lightProbes, `${path}.splat.lightProbes`),
          },
    mesh:
      meshFile === null
        ? null
        : {
            file: meshFile,
            lite: file(m.lite, `${path}.mesh.lite`),
            triangles: typeof m.triangles === 'number' ? m.triangles : null,
            textureSide: largestSide(m.textures),
            liteTextureSide: largestSide(m.liteTextures),
            liteTriangles: typeof m.liteTriangles === 'number' ? m.liteTriangles : null,
          },
  };
}

/**
 * Which form to draw: the one asked for when the package has it, else the one it has.
 *
 * @param asked The record's `use`.
 * @param has The forms the package carries.
 * @returns The form, or null when there is none.
 */
function pickForm(asked: unknown, has: WorldForms): 'splat' | 'mesh' | null {
  if (asked === 'splat' && has.splat !== null) return 'splat';
  if (asked === 'mesh' && has.mesh !== null) return 'mesh';
  if (has.mesh !== null) return 'mesh';
  return has.splat !== null ? 'splat' : null;
}

/**
 * The surrounding light, term by term.
 *
 * The package writes "nine numbers per colour": three lists of nine, or 27
 * numbers with red's nine first. Nine lists of three (term by term already) are
 * taken as they are.
 *
 * @param value The record's `place.light.ambient`.
 * @returns 27 numbers, red, green and blue for each of the nine terms, or null.
 */
function ambientOf(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const outer = value as unknown[];
  const flat = outer.flat(2);
  if (flat.length !== 27 || !flat.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return null;
  }
  const numbers = flat as number[];
  if (outer.length === 9) return numbers;
  const byTerm: number[] = [];
  for (let term = 0; term < 9; term += 1) {
    for (let colour = 0; colour < 3; colour += 1) byTerm.push(numbers[colour * 9 + term] ?? 0);
  }
  return byTerm;
}

/** Ids are a folder's name: lower-case letters, digits, dots, dashes and underscores. */
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * A count the package may give: a whole number of points or bytes.
 *
 * @param value Anything.
 * @returns The count, or null when the package does not say.
 */
function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

/**
 * One layer of a world made of several places: its points and where its file stands.
 *
 * @param value The record's `backdrop`, or one entry of `places`.
 * @param path Where in the record.
 * @returns The layer.
 * @throws {WorldFormatError} When the layer names no file of points.
 */
function layer(value: unknown, path: string): WorldLayer {
  const l = object(value);
  const s = object(object(l.forms).splat);
  const points = file(s.file, `${path}.forms.splat.file`);
  if (points === null) {
    throw new WorldFormatError(`${path}.forms.splat`, 'this layer names no file of points');
  }
  const t = object(l.fileTransform);
  return {
    forms: {
      splat: {
        file: points,
        points: count(s.points),
        bytes: count(s.bytes),
        lite: file(s.lite, `${path}.forms.splat.lite`),
        litePoints: count(s.litePoints),
        liteBytes: count(s.liteBytes),
      },
    },
    fileTransform: {
      scale: Math.max(1e-6, number(t.scale, 1)),
      flipY: t.flipY === true,
      floorOffset: number(t.floorOffset, 0),
      position: triple(t.position) ?? [0, 0, 0],
      yaw: number(t.yaw, 0),
      // Brought to length 1: a turn written to seven places is a hair off it.
      rotation: normalizedTurn(t.rotation),
    },
    bounds: box(l.bounds),
  };
}

/**
 * A ring of corners on the ground: `[x, z]` each.
 *
 * @param value The record's ring.
 * @returns The corners that are two numbers; fewer than three is no ring.
 */
function ring(value: unknown): [number, number][] {
  const out: [number, number][] = [];
  for (const corner of Array.isArray(value) ? (value as unknown[]) : []) {
    if (!Array.isArray(corner)) continue;
    const [x, z] = corner as unknown[];
    if (typeof x === 'number' && typeof z === 'number' && Number.isFinite(x) && Number.isFinite(z))
      out.push([x, z]);
  }
  return out.length >= 3 ? out : [];
}

/**
 * The places of a world made of several.
 *
 * @param value The record's `places`.
 * @returns The places, in the record's order.
 * @throws {WorldFormatError} When a place has no usable id, shares one, or names no file.
 */
function placeLayers(value: unknown): WorldPlaceLayer[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? (value as unknown[]) : []).map((entry, index) => {
    const path = `places[${String(index)}]`;
    const p = object(entry);
    const id = text(p.id);
    if (!ID.test(id)) {
      throw new WorldFormatError(
        `${path}.id`,
        'a place needs an id of lower-case letters, digits and dashes',
      );
    }
    if (seen.has(id))
      throw new WorldFormatError(`${path}.id`, `two places are both called "${id}"`);
    seen.add(id);
    const g = object(p.good);
    const rings = [
      ring(g.points),
      ...(Array.isArray(g.more) ? (g.more as unknown[]) : []).map(ring),
    ];
    return {
      id,
      name: text(p.name, id.replaceAll('-', ' ')),
      ...layer(entry, path),
      good: rings.filter((corners) => corners.length > 0),
      priority: number(p.priority, index),
    };
  });
}

/**
 * The lines through a world.
 *
 * @param value The record's `routes`.
 * @returns The routes that have at least two points.
 */
function routes(value: unknown): WorldRoute[] {
  const out: WorldRoute[] = [];
  for (const entry of Array.isArray(value) ? (value as unknown[]) : []) {
    const r = object(entry);
    const points: [number, number, number, number][] = [];
    for (const point of Array.isArray(r.points) ? (r.points as unknown[]) : []) {
      const at = triple(point);
      if (at === null) continue;
      const width = (point as unknown[])[3];
      points.push([at[0], at[1], at[2], typeof width === 'number' ? width : 0]);
    }
    if (points.length < 2) continue;
    const id = text(r.id, `route-${String(out.length + 1)}`);
    out.push({ id, name: text(r.name, id), surface: text(r.surface), points });
  }
  return out;
}

/**
 * The painted models dropped over the world.
 *
 * @param value The record's `grounds`.
 * @returns The grounds that name a file.
 */
function grounds(value: unknown): WorldGround[] {
  const out: WorldGround[] = [];
  for (const entry of Array.isArray(value) ? (value as unknown[]) : []) {
    const g = object(entry);
    const modelFile = text(g.file);
    if (modelFile === '') continue;
    const id = text(g.id, `ground-${String(out.length + 1)}`);
    const shape = g.shape === undefined || g.shape === null ? null : object(g.shape);
    const shapeFile = shape === null ? '' : text(shape.file);
    const cuts: [number, number, number, number, number, number][] = [];
    if (shape !== null) {
      for (const cut of Array.isArray(shape.cuts) ? (shape.cuts as unknown[]) : []) {
        if (!Array.isArray(cut) || cut.length !== 6 || cut.some((n) => typeof n !== 'number'))
          continue;
        cuts.push(cut as [number, number, number, number, number, number]);
      }
    }
    const footprint: Quadruple[] = [];
    for (const box of Array.isArray(g.footprint) ? (g.footprint as unknown[]) : []) {
      if (!Array.isArray(box) || box.length !== 4 || box.some((n) => typeof n !== 'number'))
        continue;
      footprint.push(box as [number, number, number, number]);
    }
    out.push({
      id,
      name: text(g.name, id),
      file: modelFile,
      position: triple(g.position) ?? [0, 0, 0],
      textureCap: typeof g.textureCap === 'number' && g.textureCap > 0 ? g.textureCap : null,
      blend: g.blend === 'vertex-alpha' ? 'vertex-alpha' : 'none',
      shadows:
        g.shadows === 'both'
          ? 'both'
          : g.shadows === 'cast'
            ? 'cast'
            : g.shadows === 'none'
              ? 'none'
              : 'take',
      shape:
        shapeFile === '' || shape === null
          ? null
          : {
              file: shapeFile,
              ceiling: typeof shape.ceiling === 'number' ? shape.ceiling : null,
              cuts,
            },
      footprint,
      skipThingsInside: g.skipThingsInside === true,
    });
  }
  return out;
}

/**
 * The lists of placed models.
 *
 * @param value The record's `placements`.
 * @returns The lists that name a file.
 */
function placementLists(value: unknown): WorldPlacementList[] {
  const out: WorldPlacementList[] = [];
  for (const entry of Array.isArray(value) ? (value as unknown[]) : []) {
    const l = object(entry);
    const list = text(l.list);
    if (list === '') continue;
    out.push({
      list,
      folder: text(l.folder),
      textureCap: typeof l.textureCap === 'number' && l.textureCap > 0 ? l.textureCap : null,
      cell: number(l.cell, 40),
      bodies: l.bodies !== false,
    });
  }
  return out;
}

/**
 * The place.
 *
 * @param value The record's `place`.
 * @param alone True for a world with no place (`kind: 'object'`): nothing to draw is then right.
 * @param layered True for a world made of several places: its points are in `places` and
 *   `backdrop`, so a `place` with nothing to draw is right, and it is no plain world.
 * @returns The place, defaults filled in.
 * @throws {WorldFormatError} When a world that should have a place has nothing to draw.
 */
function place(value: unknown, alone: boolean, layered = false): WorldPlace {
  const p = object(value);
  const has = forms(p.forms, 'place.forms');
  const use = pickForm(p.use, has);
  if (use === null && !alone && !layered) {
    throw new WorldFormatError('place.forms', 'the place has neither points nor a mesh to draw');
  }
  const t = object(p.fileTransform);
  const c = object(p.collision);
  let collision: WorldCollision = { shape: 'none' };
  if (c.shape === 'plane' || (alone && c.shape === undefined && c.file === undefined)) {
    // A world with no place stands on a level floor without end.
    collision = { shape: 'plane', height: number(c.height, 0) };
  } else if (c.shape === 'heightfield') {
    const heights = file(c.file, 'place.collision.file');
    const columns = number(c.columns, 0);
    const rows = number(c.rows, 0);
    if (heights === null || columns < 2 || rows < 2) {
      throw new WorldFormatError(
        'place.collision',
        'a height map needs its file and at least two columns and two rows',
      );
    }
    collision = {
      shape: 'heightfield',
      file: heights,
      columns: Math.floor(columns),
      rows: Math.floor(rows),
      cell: Math.max(1e-3, number(c.cell, 1)),
      origin: triple(c.origin) ?? [0, 0, 0],
    };
  } else {
    const mesh = file(c.file, 'place.collision.file');
    if (mesh !== null) {
      const t = object(c.tiles);
      const files: {
        file: string;
        min: Triple;
        max: Triple;
        triangles: number;
        far?: true;
        routes?: unknown;
      }[] = [];
      for (const [k, entry] of (Array.isArray(t.files) ? (t.files as unknown[]) : []).entries()) {
        const e = object(entry);
        const name = file(e.file, `place.collision.tiles.files[${String(k)}].file`);
        const min = triple(e.min);
        const max = triple(e.max);
        if (name === null || min === null || max === null) continue;
        files.push({
          file: name,
          min,
          max,
          triangles: Math.max(0, Math.floor(number(e.triangles, 0))),
          ...(e.far === true ? { far: true as const } : {}),
          ...(e.routes !== undefined ? { routes: e.routes } : {}),
        });
      }
      collision =
        files.length > 0
          ? {
              shape: 'mesh',
              file: mesh,
              tiles: {
                size: Math.max(1, number(t.size, 16)),
                cap: Math.max(64, Math.floor(number(t.cap, 1500))),
                files,
              },
              ...(c.lines !== undefined ? { lines: c.lines } : {}),
            }
          : { shape: 'mesh', file: mesh, ...(c.lines !== undefined ? { lines: c.lines } : {}) };
    }
  }
  const w = object(p.walk);
  const radius = number(w.radius, 0);
  const walk: WorldWalkRecord =
    w.shape === 'radius' && radius > 0
      ? {
          shape: 'radius',
          centre: triple(w.centre) ?? [0, 0, 0],
          radius,
          fadeFrom: Math.min(radius, Math.max(0, number(w.fadeFrom, radius * 0.8))),
        }
      : { shape: 'inside-collision' };
  const s = object(p.spawn);
  const l = p.light === undefined || p.light === null ? null : object(p.light);
  let light: WorldLight | null = null;
  if (l !== null) {
    const sun = object(l.sun);
    const direction = triple(sun.direction);
    const ambient = ambientOf(l.ambient);
    light = {
      sun:
        direction === null
          ? null
          : {
              direction,
              colour: triple(sun.colour) ?? triple(sun.color) ?? [1, 1, 1],
              strength: Math.max(0, number(sun.strength, 1)),
            },
      ambient,
    };
    if (light.sun === null && light.ambient === null) light = null;
  }
  return {
    forms: has,
    use,
    fileTransform: {
      scale: Math.max(1e-6, number(t.scale, 1)),
      flipY: t.flipY === true,
      floorOffset: number(t.floorOffset, 0),
    },
    // White unless the package says otherwise; a world that has a place takes its panorama.
    background: use === null && !layered ? clamped(triple(p.background) ?? [1, 1, 1]) : null,
    collision,
    panorama: file(p.panorama, 'place.panorama'),
    picture: file(p.picture, 'place.picture'),
    spawn: { position: triple(s.position) ?? [0, 0, 0], facing: number(s.facing, 0) },
    eyeHeight: Math.max(0.2, number(p.eyeHeight, 1.6)),
    bounds: box(p.bounds),
    walk,
    light,
  };
}

/**
 * A colour held between 0 and 1.
 *
 * @param colour Linear red, green, blue.
 * @returns The same colour, each part between 0 and 1.
 */
function clamped(colour: Triple): Triple {
  return [
    Math.min(1, Math.max(0, colour[0])),
    Math.min(1, Math.max(0, colour[1])),
    Math.min(1, Math.max(0, colour[2])),
  ];
}

/** How a material slides and bounces: friction, restitution. */
const MATERIALS: Readonly<Record<string, readonly [number, number]>> = {
  wood: [0.5, 0.1],
  metal: [0.4, 0.2],
  glass: [0.3, 0.15],
  cardboard: [0.6, 0.05],
  paper: [0.6, 0.05],
  stone: [0.7, 0.05],
  ceramic: [0.5, 0.1],
  fabric: [0.8, 0],
  leather: [0.7, 0.05],
  plastic: [0.4, 0.2],
  rubber: [0.9, 0.5],
};

/**
 * How a material slides and bounces.
 *
 * @param material The thing's `body.material`.
 * @returns Friction and restitution, each 0 to 1; a material the engine does not know is taken as wood.
 *
 * @example
 * ```ts
 * import { materialOf } from 'gameable/world';
 *
 * console.log(materialOf('glass')); // { friction: 0.3, restitution: 0.15 }
 * ```
 */
export function materialOf(material: string): { friction: number; restitution: number } {
  const [friction, restitution] = MATERIALS[material.toLowerCase()] ?? [0.5, 0.1];
  return { friction, restitution };
}

/**
 * A thing's moving parts: its parts, the joints between them, the rider's spots and a
 * vehicle's numbers. A thing with no `parts` is one piece and gets empty lists.
 *
 * @param t The thing's entry.
 * @param path Where in the record, for an error.
 * @returns The four, defaults filled in.
 * @throws {WorldFormatError} When the parts do not make one tree, or a joint names a part that is not there.
 */
function moving(
  t: Json,
  path: string,
): Pick<WorldThingRecord, 'parts' | 'joints' | 'rider' | 'vehicle'> {
  const list = Array.isArray(t.parts) ? (t.parts as unknown[]) : [];
  if (list.length === 0) return { parts: [], joints: [], rider: [], vehicle: null };
  const parts: WorldPartRecord[] = list.map((entry, i) => {
    const p = object(entry);
    const id = text(p.id);
    if (!ID.test(id))
      throw new WorldFormatError(`${path}.parts[${String(i)}].id`, 'a part needs an id');
    const mesh = object(object(p.forms).mesh);
    const body = object(p.body);
    const sounds = object(p.sounds);
    return {
      id,
      label: text(p.label, id.replaceAll('-', ' ')),
      parent: typeof p.parent === 'string' && p.parent !== '' ? p.parent : null,
      joint: typeof p.joint === 'string' && p.joint !== '' ? p.joint : null,
      node: text(mesh.node, id),
      box: box(p.box),
      hull: file(body.hull, `${path}.parts[${String(i)}].body.hull`),
      mass: Math.max(0.01, number(body.mass, 1)),
      about: text(p.about),
      fixed: body.kind === 'static',
      hulls: file(body.hulls, `${path}.parts[${String(i)}].body.hulls`),
      impact: (Array.isArray(sounds.impact) ? (sounds.impact as unknown[]) : [])
        .map((sound, n) => file(sound, `${path}.parts[${String(i)}].sounds.impact[${String(n)}]`))
        .filter((sound): sound is string => sound !== null),
    };
  });
  const ids = new Set(parts.map((part) => part.id));
  if (ids.size !== parts.length)
    throw new WorldFormatError(`${path}.parts`, 'two parts share an id');
  if (parts.filter((part) => part.parent === null).length !== 1) {
    throw new WorldFormatError(
      `${path}.parts`,
      'the parts need exactly one root (a part with no parent)',
    );
  }
  const joints: WorldJointRecord[] = (Array.isArray(t.joints) ? (t.joints as unknown[]) : []).map(
    (entry, i) => {
      const j = object(entry);
      const where = `${path}.joints[${String(i)}]`;
      const id = text(j.id);
      const at = triple(j.at);
      const axis = triple(j.axis);
      if (id === '' || at === null || axis === null || Math.hypot(...axis) < 1e-6) {
        throw new WorldFormatError(where, 'a joint needs an id, a place (`at`) and an axis');
      }
      const parent = text(j.parent);
      const child = text(j.child);
      if (!ids.has(parent) || !ids.has(child)) {
        throw new WorldFormatError(where, `joint "${id}" names a part that is not there`);
      }
      const l = Array.isArray(j.limits) ? (j.limits as unknown[]) : null;
      const limits: readonly [number, number] | null =
        l !== null && l.length === 2 && typeof l[0] === 'number' && typeof l[1] === 'number'
          ? [Math.min(l[0], l[1]), Math.max(l[0], l[1])]
          : null;
      const length = Math.hypot(...axis);
      return {
        id,
        kind: j.kind === 'slide' ? 'slide' : j.kind === 'break' ? 'break' : 'hinge',
        parent,
        child,
        at,
        axis: [axis[0] / length, axis[1] / length, axis[2] / length],
        limits,
        rest: number(j.rest, 0),
      };
    },
  );
  const jointIds = new Set(joints.map((joint) => joint.id));
  for (const part of parts) {
    if (part.parent === null) continue;
    const joint = joints.find((one) => one.id === part.joint);
    if (!ids.has(part.parent) || joint?.parent !== part.parent || joint.child !== part.id) {
      throw new WorldFormatError(
        `${path}.parts`,
        `part "${part.id}" needs a parent that is there and a joint between the two`,
      );
    }
  }
  // A thing in pieces (joints of kind `break`): all of its joints, and every piece able to
  // be a body of its own.
  const breaks = joints.filter((joint) => joint.kind === 'break').length;
  if (breaks > 0 && breaks < joints.length) {
    throw new WorldFormatError(
      `${path}.joints`,
      'some joints are of kind `break` and some move: a thing is in pieces or has moving parts, not both',
    );
  }
  if (breaks > 0) {
    for (const part of parts) {
      if (part.box === null || (part.hull === null && part.hulls === null)) {
        throw new WorldFormatError(
          `${path}.parts`,
          `piece "${part.id}" needs a box and a shape of its own (body.hull) to come off as a body`,
        );
      }
    }
  }
  const rider: WorldRiderSpot[] = [];
  for (const [name, entry] of Object.entries(object(t.rider))) {
    const s = object(entry);
    const position = triple(s.position);
    const part = text(s.part);
    if (position === null || !ids.has(part)) continue;
    rider.push({
      name,
      part,
      position,
      forward: triple(s.forward),
      along: triple(s.along),
      up: triple(s.up) ?? [0, 1, 0],
    });
  }
  const v = object(t.vehicle);
  const named = (value: unknown): string | null =>
    typeof value === 'string' && jointIds.has(value) ? value : null;
  const wheels: WorldWheelRecord[] = [];
  for (const entry of Array.isArray(v.wheels) ? (v.wheels as unknown[]) : []) {
    const w = object(entry);
    const axle = triple(w.axle);
    const part = text(w.part);
    if (axle === null || !ids.has(part)) continue;
    const rise = object(w.rise);
    wheels.push({
      part,
      axle,
      radius: Math.max(0.01, number(w.radius, 0.3)),
      width: Math.max(0.01, number(w.width, 0.1)),
      spin: named(w.spin),
      travel: named(w.travel),
      steer: named(w.steer),
      steerAlso: (Array.isArray(w.steerAlso) ? (w.steerAlso as unknown[]) : [])
        .map(named)
        .filter((id): id is string => id !== null),
      driven: w.driven === true,
      up: Math.max(0, number(rise.up, 0)),
      down: Math.max(0, number(rise.down, 0)),
    });
  }
  const controls: WorldControlRecord[] = [];
  for (const entry of Array.isArray(v.controls) ? (v.controls as unknown[]) : []) {
    const c = object(entry);
    const joint = named(c.joint);
    if (joint === null) continue;
    controls.push({
      joint,
      steer: number(c.steer, 0),
      throttle: number(c.throttle, 0),
      brake: number(c.brake, 0),
    });
  }
  const vehicle: WorldVehicleRecord | null =
    wheels.length === 0
      ? null
      : {
          kind: text(v.kind, 'motorbike'),
          mass: Math.max(1, number(v.mass, number(object(t.body).mass, 100))),
          wheelbase: Math.max(0, number(v.wheelbase, 0)),
          steeringLimit: Math.max(0, number(v.steeringLimit, 0)),
          lean: Math.max(0, number(v.lean, 0)),
          tread: Math.min(1, Math.max(0.2, number(v.tread, 1))),
          wheels,
          controls,
        };
  return { parts, joints, rider, vehicle };
}

/**
 * One thing.
 *
 * @param value The record's entry.
 * @param index Its place in the list.
 * @param seen Ids already taken.
 * @returns The thing, defaults filled in.
 * @throws {WorldFormatError} When the thing has no usable id or no place in the world.
 */
function thing(value: unknown, index: number, seen: Set<string>): WorldThingRecord {
  const path = `things[${String(index)}]`;
  const t = object(value);
  const id = text(t.id);
  if (!ID.test(id)) {
    throw new WorldFormatError(
      `${path}.id`,
      'a thing needs an id of lower-case letters, digits and dashes (the name of its folder)',
    );
  }
  if (seen.has(id)) throw new WorldFormatError(`${path}.id`, `two things are both called "${id}"`);
  seen.add(id);
  const state = t.state === 'fixed' ? 'fixed' : 'loose';
  const has = forms(t.forms, `${path}.forms`);
  const p = object(t.placement);
  const given = box(t.box);
  const sizeGiven = triple(t.size);
  let position = triple(p.position);
  if (position === null) {
    if (given === null) {
      throw new WorldFormatError(path, `"${id}" has neither a placement nor a box: it is nowhere`);
    }
    // The middle of the box's base.
    position = [(given.min[0] + given.max[0]) / 2, given.min[1], (given.min[2] + given.max[2]) / 2];
  }
  const size: Triple =
    sizeGiven ??
    (given !== null
      ? [given.max[0] - given.min[0], given.max[1] - given.min[1], given.max[2] - given.min[2]]
      : [0.5, 0.5, 0.5]);
  const madeBox: WorldBox = given ?? {
    min: [position[0] - size[0] / 2, position[1], position[2] - size[2] / 2],
    max: [position[0] + size[0] / 2, position[1] + size[1], position[2] + size[2] / 2],
  };
  const r = Array.isArray(p.rotation) ? (p.rotation as unknown[]) : null;
  const rotation: Quadruple | null =
    r !== null && r.length === 4 && r.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? (r as unknown as Quadruple)
      : null;
  const s = t.stand === undefined || t.stand === null ? null : object(t.stand);
  const standAt = s === null ? null : triple(s.position);
  const b = object(t.body);
  const drawn = pickForm(t.use, has);
  // A loose thing is a body that moves unless the record says otherwise; a fixed thing is in
  // the place's own collision and needs none.
  const kind: WorldBody['kind'] =
    b.kind === 'dynamic' || b.kind === 'static' || b.kind === 'none'
      ? b.kind
      : state === 'loose' && drawn !== null
        ? 'dynamic'
        : 'none';
  const shape: WorldBody['shape'] = b.shape === 'hull' || b.shape === 'mesh' ? b.shape : 'box';
  const sounds = object(t.sounds);
  const impact = Array.isArray(sounds.impact) ? (sounds.impact as unknown[]) : [];
  return {
    id,
    label: text(t.label, id.replaceAll('-', ' ')),
    kind: text(t.kind),
    about: text(t.about),
    state,
    placement: {
      position,
      yaw: number(p.yaw, 0),
      rotation,
      scale: Math.max(1e-6, number(p.scale, 1)),
    },
    size: [Math.max(1e-3, size[0]), Math.max(1e-3, size[1]), Math.max(1e-3, size[2])],
    box: madeBox,
    rests: text(t.rests, 'floor'),
    stand:
      standAt === null || s === null ? null : { position: standAt, facing: number(s.facing, 0) },
    forms: has,
    use: drawn,
    body: {
      kind,
      shape,
      mass: Math.max(0.01, number(b.mass, 5)),
      material: text(b.material, 'wood'),
      hull:
        file(b.hull, `${path}.body.hull`) ??
        file(b.file, `${path}.body.file`) ??
        (shape === 'hull' ? `things/${id}/hull.glb` : null),
      hulls: file(b.hulls, `${path}.body.hulls`),
    },
    impact: impact
      .map((sound, i) => file(sound, `${path}.sounds.impact[${String(i)}]`))
      .filter((sound): sound is string => sound !== null),
    ...moving(t, path),
  };
}

/**
 * Read a world package's record: `world.json`, already parsed.
 *
 * Every default is filled in, fields the reader does not know are ignored, and
 * a record it cannot honour is refused in plain words: a package of a newer
 * format ("made for a newer engine"), a file outside the folder, a thing with
 * no id or nowhere to be.
 *
 * @param doc The parsed JSON.
 * @returns The record.
 * @throws {WorldFormatError} When the record cannot be read.
 *
 * @example
 * ```ts
 * import { readWorld } from 'gameable/world';
 *
 * const record = readWorld(await (await fetch('worlds/forgotten-attic/world.json')).json());
 * console.log(record.name, record.things.length);
 * ```
 */
export function readWorld(doc: unknown): WorldRecord {
  const d = object(doc);
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new WorldFormatError('', 'this is not a world record (world.json holds one object)');
  }
  if (typeof d.version !== 'number') {
    throw new WorldFormatError('version', 'the record does not say which format it is');
  }
  if (d.version > WORLD_FORMAT) {
    throw new WorldFormatError(
      '',
      `This world was made for a newer engine (format ${String(d.version)}); this engine reads ` +
        `format ${String(WORLD_FORMAT)}. Update the engine, or make the world again.`,
    );
  }
  if (d.version < 1) {
    throw new WorldFormatError('version', `format ${String(d.version)} is not a world format`);
  }
  const id = text(d.id);
  if (!ID.test(id)) {
    throw new WorldFormatError(
      'id',
      'the world needs an id of lower-case letters, digits and dashes (the name of its folder)',
    );
  }
  const seen = new Set<string>();
  const list = Array.isArray(d.things) ? (d.things as unknown[]) : [];
  const sounds = object(d.sounds);
  const room = Array.isArray(sounds.room) ? (sounds.room as unknown[]) : [];
  // A world made of several places: its points are in `places` and `backdrop`.
  const places = placeLayers(d.places);
  const backdrop =
    d.backdrop === undefined || d.backdrop === null ? null : layer(d.backdrop, 'backdrop');
  return {
    version: 1,
    id,
    name: text(d.name, id.replaceAll('-', ' ')),
    about: text(d.about),
    kind: d.kind === 'open' ? 'open' : d.kind === 'object' ? 'object' : 'room',
    place: place(d.place, d.kind === 'object', places.length > 0 || backdrop !== null),
    places,
    backdrop,
    routes: routes(d.routes),
    things: list.map((entry, index) => thing(entry, index, seen)),
    grounds: grounds(d.grounds),
    placements: placementLists(d.placements),
    room: room
      .map((sound, i) => file(sound, `sounds.room[${String(i)}]`))
      .filter((sound): sound is string => sound !== null),
  };
}
