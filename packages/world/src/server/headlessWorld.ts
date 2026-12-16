/**
 * A world package on the authority: its collision and its bodies in a Jolt world with no three.js, for the room
 * server (a headless engine). The same pieces as the page's module: the place's collision read from its file and
 * cut into tiles, built round whatever moves and let go behind it ({@link createCollisionPieces}); the painted
 * grounds' shapes cut into tiles as the page's drop does; the placed models' round bodies; each loose thing's own
 * body (its hull, its closed shapes, its mesh, or a box of its size), fitted to the record's size as the page fits
 * it; and a thing that drives on the physics' own motorcycle or monowheel with the page's wheel numbers, driven
 * through the thing door (`thing('drive', ...)`), and a rider's seat on a thing (`ride`: its entity carried on the
 * thing's base, turned as the seat is), with the body ids the page uses, so a game's own ids never meet them. The models are read by {@link readGlbMeshes} (meshopt through the decoder handed in).
 */
import type { MachineTuning, Vec3, WorldEvent, WorldList } from '@gameable/sdk';

import {
  BODY_STRIDE,
  compoundShapeFromHulls,
  convexHullFromPoints,
  meshShapeFromGeometry,
  MONOWHEEL,
  type JoltModule,
  type JoltShape,
  type Motorcycle,
  type PhysicsWorld,
} from '@gameable/physics-jolt';

import {
  addHeldCharacters,
  COLLISION_PIECES,
  createCollisionPieces,
  cutCollision,
  heldCharacterSpots,
  readCollisionFile,
  type CollisionPiecesLoader,
  type FetchedCollision,
  type PieceRows,
} from '../collision-pieces.js';
import { fitOf } from '../fit.js';
import { createMotionTracker } from '../impacts.js';
import { worldListOf } from '../list.js';
import { materialOf, type WorldRecord, type WorldThingRecord } from '../format.js';
import { DROP_BODY_BASE, WORLD_BODY_BASE } from '../ids.js';
import { turnOf } from '../list.js';
import { MachineDrive, type DriveWorld, type MachineHandling } from '../driving.js';
import { driveShare, monowheelClear, spotFrame, TUNED_BIKE } from '../parts.js';
import { applyFileTransform } from '../place.js';
import { meshBounds, readGlbMeshes, type GlbMesh, type MeshoptDecoderLike } from './glb.js';

/** The page's layers for the ground and for a loose thing (the world module's own values). */
const LAYER_DEFAULT = 1 << 0;
const LAYER_STATIC = 1 << 1;
/** A ground's collision tile, metres a side (the page's). */
const GROUND_TILE = 24;
/** A placed model's round body: its share of the model's width, and the least round and half-height that get one. */
const ROUND = { share: 0.85, least: 0.2, leastHalf: 0.3 };
/** A driving thing's weight is put on its wheels' line when its shape has it further to one side than this, metres. */
const VEHICLE_ASIDE = 0.01;

/** One placement of a model, as a drop's json lists them (what the bodies need of it). */
interface PlacedRecord {
  readonly file: string;
  readonly at: readonly [number, number, number];
  readonly scale?: number;
  readonly instanced?: boolean;
}

/** What the physics world must offer: what the pieces loader, the bodies and the machines use. */
export type HeadlessPhysics = Pick<
  PhysicsWorld,
  | 'addBody'
  | 'removeBody'
  | 'isAwake'
  | 'sleep'
  | 'setTransform'
  | 'setVelocity'
  | 'readBodies'
  | 'readHeldCharacterRows'
  | 'readBodyPose'
  | 'applyImpulse'
  | 'createMotorcycle'
  | 'createMonowheel'
  | 'raycast'
>;

/** What a thing may be asked, as the script door's `thing` command names it. */
export type ThingAction =
  'push' | 'move' | 'reset' | 'reset-all' | 'joint' | 'drive' | 'ride' | 'break';

export interface HeadlessWorldOptions {
  /** The record, as `readWorld` gives it. */
  readonly record: WorldRecord;
  /** The package's folder, as a URL or a path; the record's files are read under it. */
  readonly base: string;
  /**
   * Read a file of the package: `fetch` on a page, the file system on a server. A ground's or a placement list's
   * file that starts with `/` or `http` is asked for as it is, as the page would.
   */
  readonly file: (url: string) => Promise<ArrayBuffer>;
  readonly physics: HeadlessPhysics;
  readonly jolt: JoltModule;
  /** The meshopt decoder for the drops' and the things' files; without it a compressed file is skipped (a box stands). */
  readonly decoder?: MeshoptDecoderLike;
  /** The clock for the pieces' own times, milliseconds. Default `performance.now`. */
  readonly clock?: () => number;
  /** Metres round the place's spawn brought in before `openHeadlessWorld` returns. Default 28, as the page. */
  readonly settleReach?: number;
  /** Let the loose things fall into place at once; by default they sleep where the package placed them, as on the page. */
  readonly settle?: boolean;
  /** The machines' top speed on their own controller, metres a second. Default 10, as the page before a game says. */
  readonly rideSpeed?: number;
}

/**
 * Where a rider's entity is this step: on its machine's base, turned as the seat is. `snap` on the first step of a
 * seat (a client puts the entity there at once, as the page's seat does, rather than gliding to it).
 */
export type RiderWrite = (
  entity: number,
  x: number,
  y: number,
  z: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  snap: boolean,
) => void;

/** How a world on the authority stands. */
export interface HeadlessWorldState {
  readonly pieces: ReturnType<CollisionPiecesLoader['state']> | null;
  /** Loose things with a body. */
  readonly things: number;
  /** The things' bodies by shape. */
  readonly shapes: { box: number; convex: number; mesh: number };
  /** Things that drive, on the physics' own controller. */
  readonly machines: number;
  /** How many of them the game has tuned (the driving layer on them). */
  readonly tuned: number;
  /** Entities on a thing's seat. */
  readonly riders: number;
  /** The painted grounds' tiles. */
  readonly grounds: { tiles: number; triangles: number; aboveCeiling: number; cut: number };
  /** The placed models' round bodies. */
  readonly placed: number;
  /** Files that could not be read (the thing or ground took the next best body), with why. */
  readonly skipped: readonly string[];
}

/** A world opened on the authority. */
export interface HeadlessWorld {
  /** The collision by piece, or null for a place without a mesh collision. */
  readonly pieces: CollisionPiecesLoader | null;
  /** The loose things' body ids, in the record's order (0 for a thing with no body). */
  readonly things: readonly number[];
  /** The grounds' tiles' and the placed models' body ids. */
  readonly drop: readonly number[];
  /**
   * Each simulation step: say what moves, so the ground round it and ahead of it is built, and build a share.
   *
   * @param nowMs The clock, milliseconds.
   * @returns How many pieces were built.
   */
  step(nowMs: number): number;
  /**
   * What the script door asks of a thing (`thing(action, thing, x, y, z)`): a push (an impulse), a move (its base
   * on the point, upright as the package had it), a reset (back where the package placed it; `reset-all` every
   * thing), a drive (`x` steering to the right, `y` the brakes, `z` the throttle). A joint, a ride or a break is
   * the page's: nothing happens here.
   *
   * @param action The action.
   * @param thing The thing's place in the record's list.
   * @param x The first number.
   * @param y The second.
   * @param z The third.
   */
  thing(action: ThingAction, thing: number, x: number, y: number, z: number): void;
  /** Hold a machine upright (a rider on it) or let it fall. */
  balance(thing: number, on: boolean): boolean;
  /** A machine's own speed, metres a second; 0 for a thing that does not drive. */
  speedOf(thing: number): number;
  /** The physics' controller of a thing that drives, or null. */
  machineOf(thing: number): Motorcycle | null;
  /**
   * How a thing that drives is driven for the game (the script's `things.tune`): with a handling the engine's own
   * driving layer (`MachineDrive`, the page's) runs on the machine each step under its `drive` wishes, ridden when
   * a rider sits on it; the conditions are held until the next call, the timed effects and the place happen now.
   * Without a handling ever given the conditions change nothing: the machine drives on the controller alone.
   *
   * @param thing The thing's place in the list.
   * @param tuning The handling and the conditions, as the command carries them.
   * @returns False when the thing is no machine.
   */
  tune(thing: number, tuning: MachineTuning): boolean;
  /** The driving layer on a machine the game has tuned, or null. */
  driveOf(thing: number): MachineDrive | null;
  /**
   * Sit an entity on a thing's seat (the thing's `seat` rider spot), or take whoever sits there off with entity 0.
   * One rider a seat, one seat a rider: whoever sat there before is off, and the entity leaves any other seat. The
   * entity's own body is the script's to take out of the simulation meanwhile, as on the page.
   *
   * @param thing The thing's place in the record's list.
   * @param entity The rider's entity, or 0.
   * @returns False when the thing has no seat or no body.
   */
  ride(
    thing: number,
    entity: number,
    options?: {
      readonly seatShift?: { readonly x: number; readonly y: number; readonly z: number };
    },
  ): boolean;
  /**
   * Where a rider's hips are now, 7 floats: the seat spot (shifted as the ride asked) in the world, then the
   * seat's turn.
   *
   * @param entity The rider's entity.
   * @param out Filled.
   * @returns False when it sits on nothing.
   */
  riderHips(entity: number, out: Float32Array): boolean;
  /**
   * How fast a rider's seat moves, world metres a second (3 floats; nothing for a thing at rest).
   *
   * @param entity The rider's entity.
   * @param out Filled.
   * @returns False when it sits on nothing.
   */
  riderVelocity(entity: number, out: Float32Array): boolean;
  /**
   * After a physics step: where every rider's entity is, on its machine's base and turned as the seat is (the
   * page's seated frame), for whoever writes the entities.
   *
   * @param write Told each rider.
   */
  riders(write: RiderWrite): void;
  /**
   * Where a rider's frame is now (the page's seated frame), 7 floats: position, turn.
   *
   * @param entity The rider's entity.
   * @param out Filled.
   * @returns False when it sits on nothing.
   */
  seatFrame(entity: number, out: Float32Array): boolean;
  /** The entity on a thing's seat, or 0. */
  riderOf(thing: number): number;
  /** The thing an entity sits on, or -1. */
  seatOf(entity: number): number;
  /** The list a script asks questions of (the sdk's `things`), with the things' body ids. */
  list(): WorldList;
  /**
   * After each physics step: what the page's world bridge tells a script, as `world-event`s: `loaded` with the
   * list once, then `moved` for a loose thing somewhere new and `hit` for one knocked (the page's own motion
   * tracker, the same rule), each with the thing's pose.
   *
   * @param push Told each event (the record is reused: read it, do not keep it).
   */
  notices(push: (event: WorldEvent) => void): void;
  /** How it stands. */
  state(): HeadlessWorldState;
  /** Every piece out of the physics; every body removed. */
  dispose(): void;
}

/** A thing's fit to the record's size: one scale, then a shift, as the page measures the model. */
interface Fitted {
  readonly fit: number;
  readonly shift: readonly [number, number, number];
}

/**
 * Open a world package on the authority: its collision cut and settled round the start, its grounds' tiles, its
 * placed models' round bodies, its loose things' own bodies and its machines.
 *
 * @param options The record, its files, the physics and Jolt.
 * @returns The world, settled round its spawn.
 */
export async function openHeadlessWorld(options: HeadlessWorldOptions): Promise<HeadlessWorld> {
  const { record, physics, jolt } = options;
  const clock = options.clock ?? ((): number => performance.now());
  const rideSpeed = options.rideSpeed ?? 10;
  const base = options.base.endsWith('/') ? options.base : `${options.base}/`;
  const urlOf = (f: string): string => (f.startsWith('/') || f.startsWith('http') ? f : base + f);
  const skipped: string[] = [];
  const files = new Map<string, Promise<ArrayBuffer>>();
  const read = (url: string): Promise<ArrayBuffer> => {
    let got = files.get(url);
    if (got === undefined) {
      got = options.file(url);
      files.set(url, got);
    }
    return got;
  };
  const models = new Map<string, Promise<GlbMesh[]>>();
  const model = (url: string): Promise<GlbMesh[]> => {
    let got = models.get(url);
    if (got === undefined) {
      got = read(url).then((bytes) => readGlbMeshes(bytes, options.decoder));
      models.set(url, got);
    }
    return got;
  };
  const place = record.place;
  const collision = place.collision;
  let pieces: CollisionPiecesLoader | null = null;
  if (collision.shape === 'mesh') {
    const t = place.fileTransform;
    const plain = t.scale === 1 && !t.flipY && t.floorOffset === 0;
    pieces = createCollisionPieces({
      physics: {
        addPiece(id, positions, indices) {
          const shape = meshShapeFromGeometry(jolt, positions, indices);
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
          shape.Release();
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
      clock,
      ...(collision.tiles !== undefined
        ? { size: collision.tiles.size, cap: collision.tiles.cap }
        : {}),
      // A file read through the package's own reader and cut here (the page's worker has no place on a server).
      fetch: async (request): Promise<FetchedCollision> => {
        const meshes = readCollisionFile(await read(request.url));
        if (meshes === null) {
          throw new Error(`openHeadlessWorld: ${request.url} is not a plain collision file`);
        }
        const tiles: number[] = [];
        const cut: FetchedCollision['pieces'] = [];
        let bytes = 0;
        for (const mesh of meshes) {
          bytes += mesh.positions.byteLength + mesh.indices.byteLength;
          const got = cutCollision(mesh.positions, mesh.indices, request.size, request.cap);
          for (let k = 0; k < got.pieces.length; k += 1) {
            tiles.push(got.tiles[k * 2] ?? 0, got.tiles[k * 2 + 1] ?? 0);
            cut.push(got.pieces[k] ?? []);
          }
        }
        return { bytes, tiles, pieces: cut };
      },
      ...(plain
        ? {}
        : {
            transform: (positions: Float32Array) => {
              applyFileTransform(t, positions);
            },
          }),
    });
    if (collision.tiles !== undefined) {
      // The package's own tile files: read as the loader asks for them.
      pieces.addFiles(
        collision.tiles.files.map((f) => ({
          url: base + f.file,
          min: f.min,
          max: f.max,
          triangles: f.triangles,
          ...(f.far === true ? { far: true } : {}),
        })),
      );
    } else {
      // The one file: read and cut now, every piece on hand (built as something comes near).
      const meshes = readCollisionFile(await read(base + collision.file));
      if (meshes === null) {
        throw new Error(`openHeadlessWorld: ${collision.file} is not a plain collision file`);
      }
      const tiles: number[] = [];
      const cut: FetchedCollision['pieces'] = [];
      for (const mesh of meshes) {
        if (!plain) applyFileTransform(t, mesh.positions);
        const piece = cutCollision(mesh.positions, mesh.indices, pieces.size, 1500);
        for (let k = 0; k < piece.pieces.length; k += 1) {
          tiles.push(piece.tiles[k * 2] ?? 0, piece.tiles[k * 2 + 1] ?? 0);
          cut.push(piece.pieces[k] ?? []);
        }
      }
      pieces.add({ tiles, pieces: cut });
    }
    await pieces.settle(
      [place.spawn.position[0], place.spawn.position[2]],
      options.settleReach ?? 28,
    );
    // A hero the game already holds at a start a person placed, out of the simulation until a
    // floor is found there: its ground too.
    const held = heldCharacterSpots(physics, BODY_STRIDE);
    if (held.length > 0) await pieces.settle(held, COLLISION_PIECES.characterSpawn);
  }

  // The painted grounds' shapes, cut into tiles as the page's drop does (the triangles above a ceiling and inside
  // the cut-outs left out), one static mesh body a tile, every tile built now.
  const drop: number[] = [];
  let dropNext = DROP_BODY_BASE;
  const grounds = { tiles: 0, triangles: 0, aboveCeiling: 0, cut: 0 };
  const cuts = record.grounds.flatMap(
    (g) =>
      g.shape?.cuts.map((c) => ({
        x: [c[0], c[1]] as const,
        y: [c[2], c[3]] as const,
        z: [c[4], c[5]] as const,
      })) ?? [],
  );
  const shapes: { positions: Float32Array; indices: Uint32Array; ceiling: number }[] = [];
  for (const g of record.grounds) {
    if (g.shape === null) continue;
    let meshes: GlbMesh[];
    try {
      meshes = await model(urlOf(g.shape.file));
    } catch (error) {
      skipped.push(`${g.shape.file}: ${String(error)}`);
      continue;
    }
    for (const m of meshes) {
      const positions = new Float32Array(m.positions.length);
      for (let i = 0; i + 2 < positions.length; i += 3) {
        positions[i] = m.positions[i] + g.position[0];
        positions[i + 1] = m.positions[i + 1] + g.position[1];
        positions[i + 2] = m.positions[i + 2] + g.position[2];
      }
      shapes.push({ positions, indices: m.indices, ceiling: g.shape.ceiling ?? Infinity });
    }
  }
  if (shapes.length > 0) {
    const tiles = cutShapes(shapes, GROUND_TILE, cuts);
    grounds.aboveCeiling = tiles.aboveCeiling;
    grounds.cut = tiles.cut;
    for (const t of tiles.tiles) {
      const shape = meshShapeFromGeometry(jolt, t.positions, t.indices);
      const id = dropNext++;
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
        friction: 0.85,
        restitution: 0.05,
        geometry: shape,
      });
      shape.Release();
      drop.push(id);
      grounds.tiles += 1;
      grounds.triangles += t.indices.length / 3;
    }
  }

  // The placed models: a round static body under each copy, from the model's own width at the ground.
  let placed = 0;
  for (const list of record.placements) {
    if (!list.bodies) continue;
    let placements: PlacedRecord[];
    try {
      placements = JSON.parse(
        new TextDecoder().decode(await read(urlOf(list.list))),
      ) as PlacedRecord[];
    } catch (error) {
      skipped.push(`${list.list}: ${String(error)}`);
      continue;
    }
    const byFile = new Map<string, PlacedRecord[]>();
    for (const pl of placements) {
      if (pl.instanced === true) continue;
      const group = byFile.get(pl.file) ?? [];
      group.push(pl);
      byFile.set(pl.file, group);
    }
    for (const [file, group] of byFile) {
      let meshes: GlbMesh[];
      try {
        meshes = await model(urlOf(list.folder + file));
      } catch (error) {
        skipped.push(`${list.folder}${file}: ${String(error)}`);
        continue;
      }
      const box = meshBounds(meshes);
      if (box === null) continue;
      const radius = Math.max(
        Math.abs(box.min[0]),
        Math.abs(box.max[0]),
        Math.abs(box.min[2]),
        Math.abs(box.max[2]),
      );
      const height = box.max[1];
      for (const pl of group) {
        const scale = pl.scale ?? 1;
        const r = radius * scale * ROUND.share;
        const half = (height * scale) / 2;
        if (r <= ROUND.least || half <= ROUND.leastHalf) continue;
        const id = dropNext++;
        physics.addBody({
          id,
          shape: 'cylinder',
          dims: [r, half],
          position: [pl.at[0], pl.at[1] + half, pl.at[2]],
          rotation: [0, 0, 0, 1],
          mass: 0,
          kind: 'static',
          layer: LAYER_STATIC,
          mask: 0xffff,
          friction: 0.7,
          restitution: 0.1,
        });
        drop.push(id);
        placed += 1;
      }
    }
  }

  // The loose things: each one's own body as the page builds it (its closed shapes, its hull, its mesh, or a box
  // of its size), at rest where the package placed it, with the page's ids; a thing that drives on the physics'
  // own controller with the page's wheel numbers.
  const things: number[] = [];
  const homes: [number, number, number, number, number, number, number][] = [];
  const machines = new Map<number, Motorcycle>();
  /** The driving layer on the machines the game has tuned, and whether each is held upright by its rider. */
  const drives = new Map<number, MachineDrive>();
  const held = new Map<number, boolean>();
  let listed: WorldList | null = null;
  const driveWorld: DriveWorld = {
    drive(thing, throttle, right, brake = 0) {
      const bike = machines.get(thing.index);
      if (bike === undefined) return false;
      bike.drive(throttle, right, brake);
      return true;
    },
    balance(thing, on) {
      const bike = machines.get(thing.index);
      if (bike === undefined) return false;
      bike.balanced = on;
      return true;
    },
    speedOf(thing) {
      return machines.get(thing.index)?.speed ?? 0;
    },
  };
  // A thing's seat: the `seat` rider spot's turn and place in the thing's frame (every part's frame is the thing's
  // at rest).
  const seats: ({
    turn: [number, number, number, number];
    at: readonly [number, number, number];
  } | null)[] = record.things.map((made) => {
    const spot = made.rider.find((r) => r.name === 'seat');
    if (spot === undefined) return null;
    const { forward, up, left } = spotFrame(spot);
    return { turn: quaternionOfBasis(left, up, forward), at: spot.position };
  });
  const shifts = new Map<number, readonly [number, number, number]>();
  const riders = new Map<number, number>();
  const seated = new Map<number, number>();
  const fresh = new Set<number>();
  const pose = new Float32Array(7);
  // The page reports a thing at the base of its model. Jolt's body sits half a height above it.
  const baseOf = (index: number, rows: Float32Array, offset: number, out: Vec3): void => {
    const half = record.things[index].size[1] / 2;
    const qx = rows[offset + 3];
    const qy = rows[offset + 4];
    const qz = rows[offset + 5];
    const qw = rows[offset + 6];
    out.x = rows[offset] - 2 * (qx * qy - qw * qz) * half;
    out.y = rows[offset + 1] - (1 - 2 * (qx * qx + qz * qz)) * half;
    out.z = rows[offset + 2] - 2 * (qy * qz + qw * qx) * half;
  };
  const basePosition = { x: 0, y: 0, z: 0 };
  // The page's seated frame of a thing's rider: the thing's base (half the thing's height back down its axis
  // from the body's middle), turned as the seat is.
  const frameOf = (index: number, out: Float32Array): boolean => {
    const seat = seats[index];
    if (seat === null || !physics.readBodyPose(things[index], pose, 0)) return false;
    const [qx, qy, qz, qw] = [pose[3], pose[4], pose[5], pose[6]];
    const turned = quaternionMultiply([qx, qy, qz, qw], seat.turn);
    baseOf(index, pose, 0, basePosition);
    out[0] = basePosition.x;
    out[1] = basePosition.y;
    out[2] = basePosition.z;
    out[3] = turned[0];
    out[4] = turned[1];
    out[5] = turned[2];
    out[6] = turned[3];
    return true;
  };
  const frame = new Float32Array(7);
  let lastRows = new Float32Array(0);
  let lastCount = 0;
  let lastNow = 0;
  let lastDt = 0;
  // The page's own motion tracker: when a loose thing is knocked, and when it is somewhere new.
  const tracker = createMotionTracker(record.things.length);
  // (the things' bodies by id, read once the things are all in)
  const bodyIndex = new Map<number, number>();
  let said: WorldList | null = null;
  const event: WorldEvent = {
    kind: 'moved',
    thing: 0,
    text: '',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    strength: 0,
  };
  const counts = { box: 0, convex: 0, mesh: 0 };
  for (const [index, made] of record.things.entries()) {
    if (made.state !== 'loose' || made.body.kind === 'none') {
      things.push(0);
      homes.push([0, 0, 0, 0, 0, 0, 1]);
      continue;
    }
    const id = WORLD_BODY_BASE + 1 + index;
    const [sx, sy, sz] = made.size;
    const [qx, qy, qz, qw] = turnOf(made);
    const { friction, restitution } = materialOf(made.body.material);
    const [px, py, pz] = made.placement.position;
    // The body's middle is half the thing's height up its own axis from its base.
    const home: [number, number, number, number, number, number, number] = [
      px + 2 * (qx * qy - qw * qz) * (sy / 2),
      py + (1 - 2 * (qx * qx + qz * qz)) * (sy / 2),
      pz + 2 * (qy * qz + qw * qx) * (sy / 2),
      qx,
      qy,
      qz,
      qw,
    ];
    const dynamic = made.body.kind === 'dynamic';
    const vehicle = made.vehicle;
    // Two kinds drive: a motorbike (two wheels in line) and a monowheel (one wheel the whole thing stands in).
    const oneWheel =
      vehicle !== null && vehicle.kind === 'monowheel' && vehicle.wheels.length === 1;
    const drives =
      vehicle !== null &&
      ((vehicle.kind === 'motorbike' && vehicle.wheels.length === 2) || oneWheel) &&
      dynamic;
    const fitted = await measureThing(made, urlOf, model);
    const own = await ownShape(made, fitted, { drives, oneWheel }, urlOf, model, jolt, skipped);
    const kind = own === null ? 'box' : own.kind;
    counts[kind] += 1;
    physics.addBody({
      id,
      shape: kind,
      dims: kind === 'box' ? [sx / 2, sy / 2, sz / 2] : [],
      position: [home[0], home[1], home[2]],
      rotation: [qx, qy, qz, qw],
      mass: dynamic ? (drives ? vehicle.mass : made.body.mass) : 0,
      kind: dynamic ? 'dynamic' : 'static',
      layer: dynamic ? LAYER_DEFAULT : LAYER_STATIC,
      mask: 0xffff,
      friction,
      restitution,
      angularDamping: 0.3,
      flags: { asleep: options.settle !== true },
      ...(own !== null ? { geometry: own.shape } : {}),
    });
    own?.shape.Release();
    things.push(id);
    homes.push(home);
    if (drives && kind === 'convex') {
      const { fit, shift } = fitted;
      if (oneWheel) {
        // The one wheel: its axle in the body's own frame, the tyre's own give for springing.
        const wheel = vehicle.wheels[0];
        const radius = wheel.radius * fit;
        machines.set(
          index,
          physics.createMonowheel({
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
          }),
        );
      } else {
        // The wheels: each axle in the body's own frame (the thing's, fitted, then down half its height), front
        // then rear, with the room its travel joint gives it. The engine's pull and the brakes' hold were found on
        // one bike (`TUNED_BIKE`): a thing of its weight on its wheels, or a lighter one, gets exactly those
        // numbers; a heavier thing on taller wheels gets them in proportion (`driveShare`).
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
        machines.set(
          index,
          physics.createMotorcycle({
            body: id,
            wheels: [spec[0], spec[1]],
            layer: LAYER_DEFAULT,
            mask: LAYER_STATIC | LAYER_DEFAULT,
            torque: TUNED_BIKE.torque * pull,
            topSpeed: rideSpeed,
          }),
        );
      }
    }
  }
  const driverIds = new Set<number>();
  for (const index of machines.keys()) driverIds.add(things[index]);
  let rows = new Float32Array(64 * BODY_STRIDE);
  const pieceBodies: PieceRows = { rows, count: 0 };
  const isDriver = (id: number): boolean => driverIds.has(id);
  const placeAt = (index: number, pose: readonly number[]): void => {
    const id = things[index];
    if (id === 0) return;
    physics.setTransform(
      id,
      [pose[0], pose[1], pose[2]],
      [pose[3], pose[4], pose[5], pose[6]],
      true,
    );
    physics.setVelocity(id, [0, 0, 0], [0, 0, 0]);
  };
  return {
    pieces,
    things,
    drop,
    step(nowMs) {
      if (pieces === null) return 0;
      let count = physics.readBodies(rows);
      if (count * BODY_STRIDE > rows.length) {
        rows = new Float32Array(count * 2 * BODY_STRIDE);
        count = physics.readBodies(rows);
      }
      lastRows = rows;
      lastCount = count;
      lastDt = lastNow === 0 ? 1 / 60 : Math.max(1e-3, nowMs / 1000 - lastNow);
      lastNow = nowMs / 1000;
      // The tuned machines: the page's order (read the last step, probe the ground, drive on the wishes held),
      // ridden as a rider sits on them, and no two ridden ones inside each other.
      if (drives.size > 0) {
        MachineDrive.readMotion(physics, [...drives.values()]);
        const ridden: MachineDrive[] = [];
        for (const [index, drive] of drives) {
          drive.read(physics, lastDt);
          drive.probe(physics);
          const onIt = riders.has(index);
          drive.ridden = onIt;
          const upright = onIt && (held.get(index) ?? true);
          if (drive.balanced !== upright) {
            drive.balanced = upright;
            driveWorld.balance(drive.thing, upright);
          }
          drive.drive(driveWorld, physics, lastDt, lastNow);
          if (onIt) ridden.push(drive);
        }
        if (ridden.length > 1) MachineDrive.keepApart(physics, ridden);
      }
      // Characters taken out of the simulation too: a hero held at its start until a floor is
      // found there is in no row, and would wait for ever for ground nothing asked for.
      pieceBodies.rows = rows;
      pieceBodies.count = count;
      addHeldCharacters(physics, pieceBodies, BODY_STRIDE);
      rows = pieceBodies.rows;
      pieces.step(nowMs / 1000, rows, pieceBodies.count, BODY_STRIDE, isDriver, null);
      return pieces.build();
    },
    thing(action, index, x, y, z) {
      if (action === 'reset-all') {
        for (let k = 0; k < things.length; k += 1) placeAt(k, homes[k]);
        return;
      }
      if (index < 0 || index >= things.length || things[index] === 0) return;
      const id = things[index];
      switch (action) {
        case 'push':
          physics.applyImpulse(id, [x, y, z]);
          return;
        case 'move': {
          // Upright as the package had it, its base on the point.
          const h = homes[index];
          const half = record.things[index].size[1] / 2;
          const [hx, hy, hz, hw] = [h[3], h[4], h[5], h[6]];
          placeAt(index, [
            x + 2 * (hx * hy - hw * hz) * half,
            y + (1 - 2 * (hx * hx + hz * hz)) * half,
            z + 2 * (hy * hz + hw * hx) * half,
            hx,
            hy,
            hz,
            hw,
          ]);
          return;
        }
        case 'reset':
          placeAt(index, homes[index]);
          return;
        case 'drive': {
          // (a tuned machine takes the wish through its driving layer; a bare one on its controller)
          const drive = drives.get(index);
          if (drive === undefined) machines.get(index)?.drive(z, x, y);
          else {
            drive.steer = x;
            drive.brake = y;
            drive.throttle = z;
          }
          return;
        }
        default:
          // (a joint, a ride or a break: the page's)
          return;
      }
    },
    balance(index, on) {
      const bike = machines.get(index);
      if (bike === undefined) return false;
      bike.balanced = on;
      return true;
    },
    speedOf(index) {
      return machines.get(index)?.speed ?? 0;
    },
    machineOf(index) {
      return machines.get(index) ?? null;
    },
    tune(index, tuning) {
      const bike = machines.get(index);
      const rec = record.things.at(index);
      if (bike === undefined || rec === undefined || rec.vehicle === null) return false;
      let drive = drives.get(index);
      if (tuning.handling !== undefined) {
        const handling: MachineHandling = {
          topSpeed: tuning.handling.topSpeed,
          zeroTo20: tuning.handling.zeroToTwenty,
          turnLow: tuning.handling.turnLow,
          turnHigh: tuning.handling.turnHigh,
          grip: tuning.handling.grip,
          slideGrip: tuning.handling.slideGrip,
        };
        if (drive === undefined) {
          listed ??= worldListOf(record, (k) => things[k] ?? 0);
          const thing = listed.things.at(index);
          if (thing === undefined) return false;
          drive = new MachineDrive(thing, handling, rec.vehicle.kind, rec.vehicle.mass, {
            ground: LAYER_STATIC,
          });
          drive.wheelbase = rec.vehicle.wheelbase;
          drive.steerLock = (rec.vehicle.steeringLimit * Math.PI) / 180;
          drives.set(index, drive);
        } else drive.handling = handling;
      }
      held.set(index, tuning.balanced);
      if (drive === undefined) return true;
      drive.surface = tuning.surface;
      drive.playerDriven = tuning.playerDriven;
      drive.mayReverse = tuning.mayReverse;
      if (tuning.boostSeconds > 0) {
        drive.boost = tuning.boost;
        drive.boostUntil = lastNow + tuning.boostSeconds;
      }
      if (tuning.gripSeconds > 0) {
        drive.gripScale = tuning.gripScale;
        drive.gripUntil = lastNow + tuning.gripSeconds;
      }
      if (tuning.powerOffSeconds > 0) drive.powerOffUntil = lastNow + tuning.powerOffSeconds;
      if (tuning.place !== undefined) {
        const at = tuning.place.position;
        drive.place(physics, at.x, at.y, at.z, tuning.place.heading);
      }
      return true;
    },
    driveOf(index) {
      return drives.get(index) ?? null;
    },
    ride(index, entity, options) {
      if (entity === 0) {
        const was = riders.get(index);
        if (was === undefined) return true;
        riders.delete(index);
        seated.delete(was);
        shifts.delete(was);
        return true;
      }
      if (index < 0 || index >= things.length || things[index] === 0 || seats[index] === null) {
        return false;
      }
      const before = seated.get(entity);
      if (before !== undefined) riders.delete(before);
      const was = riders.get(index);
      if (was !== undefined) seated.delete(was);
      riders.set(index, entity);
      seated.set(entity, index);
      const shift = options?.seatShift;
      shifts.set(entity, shift === undefined ? [0, 0, 0] : [shift.x, shift.y, shift.z]);
      fresh.add(entity);
      return true;
    },
    riderHips(entity, out) {
      const index = seated.get(entity);
      const seat = index === undefined ? null : seats[index];
      if (index === undefined || seat === null || !frameOf(index, frame)) return false;
      // The spot's place in the thing's frame, the shift in the spot's own (x left, y up, z forward), then the
      // thing's turn: the body's turn is the thing's.
      const shift = shifts.get(entity) ?? [0, 0, 0];
      const inSpot = rotate(seat.turn, shift);
      const local: [number, number, number] = [
        seat.at[0] + inSpot[0],
        seat.at[1] + inSpot[1],
        seat.at[2] + inSpot[2],
      ];
      const q: [number, number, number, number] = [pose[3], pose[4], pose[5], pose[6]];
      const inWorld = rotate(q, local);
      out[0] = frame[0] + inWorld[0];
      out[1] = frame[1] + inWorld[1];
      out[2] = frame[2] + inWorld[2];
      out[3] = frame[3];
      out[4] = frame[4];
      out[5] = frame[5];
      out[6] = frame[6];
      return true;
    },
    riderVelocity(entity, out) {
      const index = seated.get(entity);
      if (index === undefined) return false;
      const id = things[index];
      out[0] = 0;
      out[1] = 0;
      out[2] = 0;
      for (let i = 0; i < lastCount; i += 1) {
        const o = i * BODY_STRIDE;
        if (lastRows[o] !== id) continue;
        out[0] = lastRows[o + 8];
        out[1] = lastRows[o + 9];
        out[2] = lastRows[o + 10];
        break;
      }
      return true;
    },
    riders(write) {
      for (const [index, entity] of riders) {
        if (!frameOf(index, frame)) continue;
        write(
          entity,
          frame[0],
          frame[1],
          frame[2],
          frame[3],
          frame[4],
          frame[5],
          frame[6],
          fresh.has(entity),
        );
      }
      fresh.clear();
    },
    seatFrame(entity, out) {
      const index = seated.get(entity);
      return index !== undefined && frameOf(index, out);
    },
    riderOf(index) {
      return riders.get(index) ?? 0;
    },
    seatOf(entity) {
      return seated.get(entity) ?? -1;
    },
    list() {
      return worldListOf(record, (index) => things[index] ?? 0);
    },
    notices(push) {
      if (said === null) {
        for (const [index, id] of things.entries()) if (id !== 0) bodyIndex.set(id, index);
        said = worldListOf(record, (index) => things[index] ?? 0);
        event.kind = 'loaded';
        event.thing = 0;
        event.text = JSON.stringify(said);
        event.strength = 0;
        push(event);
        event.text = '';
      }
      for (let i = 0; i < lastCount; i += 1) {
        const o = i * BODY_STRIDE;
        const index = bodyIndex.get(lastRows[o]);
        if (index === undefined) continue;
        const result = tracker.step(index, lastRows, o + 1, lastDt, lastNow);
        if (result.hit === 0 && !result.moved) continue;
        event.thing = index;
        baseOf(index, lastRows, o + 1, event.position);
        event.rotation.x = lastRows[o + 4];
        event.rotation.y = lastRows[o + 5];
        event.rotation.z = lastRows[o + 6];
        event.rotation.w = lastRows[o + 7];
        if (result.hit > 0) {
          event.kind = 'hit';
          event.strength = result.hit;
          push(event);
        }
        if (result.moved) {
          event.kind = 'moved';
          event.strength = 0;
          push(event);
        }
      }
    },
    state() {
      return {
        pieces: pieces?.state() ?? null,
        things: things.filter((id) => id !== 0).length,
        shapes: { ...counts },
        machines: machines.size,
        tuned: drives.size,
        riders: riders.size,
        grounds: { ...grounds },
        placed,
        skipped: [...skipped],
      };
    },
    dispose() {
      drives.clear();
      held.clear();
      pieces?.dispose();
      for (const id of things) if (id !== 0) physics.removeBody(id);
      for (const id of drop) physics.removeBody(id);
    },
  };
}

/**
 * A thing's fit to the record's size: the model measured after its nodes' transforms (the page's way), one scale
 * and a shift; without a model to measure, the placement's scale and no shift.
 *
 * @param made The thing.
 * @param urlOf A file's address.
 * @param model Read a model's meshes.
 * @returns The fit.
 */
async function measureThing(
  made: WorldThingRecord,
  urlOf: (f: string) => string,
  model: (url: string) => Promise<GlbMesh[]>,
): Promise<Fitted> {
  const meshFile = made.forms.mesh?.file ?? made.forms.mesh?.lite ?? null;
  if (meshFile === null) return { fit: made.placement.scale, shift: [0, 0, 0] };
  try {
    const box = meshBounds(await model(urlOf(meshFile)));
    if (box === null) return { fit: made.placement.scale, shift: [0, 0, 0] };
    const [sx, sy, sz] = made.size;
    const fit = fitOf(
      [sx, sy, sz],
      [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]],
      made.placement.scale,
    );
    return {
      fit,
      shift: [
        (-fit * (box.min[0] + box.max[0])) / 2,
        -fit * box.min[1],
        (-fit * (box.min[2] + box.max[2])) / 2,
      ],
    };
  } catch {
    return { fit: made.placement.scale, shift: [0, 0, 0] };
  }
}

/**
 * A thing's own shape as the page builds it, or null for a box: a monowheel's hull cut clear of its ground, a
 * motorbike's root part with its weight low and on its wheels' line, a thing's closed shapes (`hulls`), its hull,
 * or its mesh (static: the triangles; moving: the closed shape round a sample of its points), every point fitted
 * and down half the height, so the body's middle is the shape's.
 *
 * @param made The thing.
 * @param fitted Its fit and shift.
 * @param drives Whether it drives, and on one wheel.
 * @param drives.drives Whether it drives.
 * @param drives.oneWheel Whether it is a monowheel.
 * @param urlOf A file's address.
 * @param model Read a model's meshes.
 * @param jolt Jolt.
 * @param skipped Where a file that would not read is noted.
 * @returns The shape and its kind, or null.
 */
async function ownShape(
  made: WorldThingRecord,
  fitted: Fitted,
  drives: { drives: boolean; oneWheel: boolean },
  urlOf: (f: string) => string,
  model: (url: string) => Promise<GlbMesh[]>,
  jolt: JoltModule,
  skipped: string[],
): Promise<{ shape: JoltShape; kind: 'convex' | 'mesh' } | null> {
  const [, sy] = made.size;
  const { fit, shift } = fitted;
  const toBody = (points: Float32Array): Float32Array => {
    const out = new Float32Array(points.length);
    for (let i = 0; i + 2 < points.length; i += 3) {
      out[i] = points[i] * fit + shift[0];
      out[i + 1] = points[i + 1] * fit + shift[1] - sy / 2;
      out[i + 2] = points[i + 2] * fit + shift[2];
    }
    return out;
  };
  const rootPart = made.parts.find((part) => part.parent === null);
  const vehicle = made.vehicle;
  const hulls = made.body.hulls;
  const hull = made.body.shape === 'hull' ? made.body.hull : null;
  const meshFile = made.forms.mesh?.file ?? made.forms.mesh?.lite ?? null;
  try {
    if (drives.drives && drives.oneWheel && hull !== null && vehicle !== null) {
      // A monowheel: the ring is all there is to run into, so its body is the whole thing's shape, cut a little
      // over the ground its one wheel rolls on and further back at the sides, so that it stays clear at its most
      // lean, with its weight low.
      const points = toBody(joinPositions(await model(urlOf(hull))));
      const wheel = vehicle.wheels[0];
      const radius = wheel.radius * fit;
      const floor = wheel.axle[1] * fit + shift[1] - sy / 2 - radius;
      const flat = Math.max(0.24 * radius, wheel.up * fit + 0.08);
      const lean = vehicle.lean > 0 ? (vehicle.lean * Math.PI) / 180 : MONOWHEEL.lean;
      const edge = Math.min((wheel.width * fit) / 2, radius);
      const give = Math.max(0.015, wheel.up * fit) + 0.03;
      const middle = wheel.axle[0] * fit + shift[0];
      for (let i = 0; i + 2 < points.length; i += 3) {
        const side = points[i] - middle;
        const clear = floor + Math.max(flat, monowheelClear(side, lean, edge, give));
        points[i + 1] = Math.max(points[i + 1], clear);
      }
      return {
        shape: convexHullFromPoints(jolt, points, { centreOfMassOffset: [0, -0.2 * radius, 0] }),
        kind: 'convex',
      };
    }
    if (drives.drives && rootPart !== undefined && rootPart.hull !== null) {
      // A thing that drives: its body is its root part alone, clear of the ground its wheels roll on, with its
      // weight low (at the height of the axles' middle and a little over), as a machine's is.
      const points = toBody(joinPositions(await model(urlOf(rootPart.hull))));
      let top = -Infinity;
      let bottom = Infinity;
      for (let i = 1; i < points.length; i += 3) {
        top = Math.max(top, points[i]);
        bottom = Math.min(bottom, points[i]);
      }
      let shape = convexHullFromPoints(jolt, points, {
        centreOfMassOffset: [0, -0.22 * (top - bottom), 0],
      });
      // ... and on its wheels' line: a shape heavier on one side leaned further turning that way than the other.
      const aside = shape.GetCenterOfMass().GetX();
      if (Math.abs(aside) > VEHICLE_ASIDE) {
        shape.Release();
        shape = convexHullFromPoints(jolt, points, {
          centreOfMassOffset: [-aside, -0.22 * (top - bottom), 0],
        });
      }
      return { shape, kind: 'convex' };
    }
    if (hulls !== null) {
      const sets = (await model(urlOf(hulls))).map((m) => toBody(m.positions));
      return { shape: compoundShapeFromHulls(jolt, sets), kind: 'convex' };
    }
    if (hull !== null) {
      const all = joinPositions(await model(urlOf(hull)));
      return { shape: convexHullFromPoints(jolt, toBody(all)), kind: 'convex' };
    }
    if (made.body.shape === 'mesh' && meshFile !== null) {
      const joined = joinMeshes(await model(urlOf(meshFile)));
      if (made.body.kind === 'static') {
        return {
          shape: meshShapeFromGeometry(jolt, toBody(joined.positions), joined.indices),
          kind: 'mesh',
        };
      }
      // Triangles cannot move in the physics: a moving thing takes the closed shape round a sample of its points.
      const step = Math.max(1, Math.floor(joined.positions.length / 3 / 3000));
      const sample = new Float32Array(Math.ceil(joined.positions.length / 3 / step) * 3);
      for (let i = 0, o = 0; i * 3 + 2 < joined.positions.length; i += step, o += 3) {
        sample[o] = joined.positions[i * 3];
        sample[o + 1] = joined.positions[i * 3 + 1];
        sample[o + 2] = joined.positions[i * 3 + 2];
      }
      return { shape: convexHullFromPoints(jolt, toBody(sample)), kind: 'convex' };
    }
    return null;
  } catch (error) {
    skipped.push(`${made.id}: a box stands (${String(error)})`);
    return null;
  }
}

/**
 * Every mesh's points, one after another.
 *
 * @param meshes The meshes.
 * @returns The points.
 */
function joinPositions(meshes: readonly GlbMesh[]): Float32Array {
  let n = 0;
  for (const m of meshes) n += m.positions.length;
  const out = new Float32Array(n);
  let at = 0;
  for (const m of meshes) {
    out.set(m.positions, at);
    at += m.positions.length;
  }
  return out;
}

/**
 * Every mesh's points and triangles as one.
 *
 * @param meshes The meshes.
 * @returns The points and the triangles.
 */
function joinMeshes(meshes: readonly GlbMesh[]): { positions: Float32Array; indices: Uint32Array } {
  const positions = joinPositions(meshes);
  let n = 0;
  for (const m of meshes) n += m.indices.length;
  const indices = new Uint32Array(n);
  let at = 0;
  let offset = 0;
  for (const m of meshes) {
    for (let i = 0; i < m.indices.length; i += 1) indices[at + i] = m.indices[i] + offset;
    at += m.indices.length;
    offset += m.positions.length / 3;
  }
  return { positions, indices };
}

/**
 * Shapes cut into square tiles, as the page's drop does: a triangle to the tile its middle is in, the ones above
 * the shape's ceiling and inside a cut-out left out, a point one point in its tile whichever mesh it came from.
 *
 * @param shapes The shapes, in the world's frame.
 * @param tile A tile's side, metres.
 * @param cuts The boxes cut out.
 * @returns The tiles, and how many triangles were left out.
 */
function cutShapes(
  shapes: readonly { positions: Float32Array; indices: Uint32Array; ceiling: number }[],
  tile: number,
  cuts: readonly {
    x: readonly [number, number];
    y: readonly [number, number];
    z: readonly [number, number];
  }[],
): {
  tiles: { positions: Float32Array; indices: Uint32Array }[];
  aboveCeiling: number;
  cut: number;
} {
  const tiles = new Map<
    string,
    { positions: number[]; indices: number[]; remap: Map<number, number> }
  >();
  let aboveCeiling = 0;
  let cut = 0;
  for (const shape of shapes) {
    const w = shape.positions;
    const n = shape.indices.length;
    for (let i = 0; i + 2 < n; i += 3) {
      const a = shape.indices[i];
      const b = shape.indices[i + 1];
      const c = shape.indices[i + 2];
      if (Math.min(w[a * 3 + 1], w[b * 3 + 1], w[c * 3 + 1]) > shape.ceiling) {
        aboveCeiling += 1;
        continue;
      }
      const cx = (w[a * 3] + w[b * 3] + w[c * 3]) / 3;
      const cy = (w[a * 3 + 1] + w[b * 3 + 1] + w[c * 3 + 1]) / 3;
      const cz = (w[a * 3 + 2] + w[b * 3 + 2] + w[c * 3 + 2]) / 3;
      if (
        cuts.some(
          (k) =>
            cx > k.x[0] && cx < k.x[1] && cy > k.y[0] && cy < k.y[1] && cz > k.z[0] && cz < k.z[1],
        )
      ) {
        cut += 1;
        continue;
      }
      const key = `${String(Math.floor(cx / tile))}:${String(Math.floor(cz / tile))}`;
      let t = tiles.get(key);
      if (t === undefined) {
        t = { positions: [], indices: [], remap: new Map() };
        tiles.set(key, t);
      }
      for (const q of [a, b, c]) {
        const pk =
          (Math.round(w[q * 3] * 1000) * 73856093) ^
          (Math.round(w[q * 3 + 1] * 1000) * 19349663) ^
          (Math.round(w[q * 3 + 2] * 1000) * 83492791);
        let j = t.remap.get(pk);
        if (j === undefined) {
          j = t.positions.length / 3;
          t.positions.push(w[q * 3], w[q * 3 + 1], w[q * 3 + 2]);
          t.remap.set(pk, j);
        }
        t.indices.push(j);
      }
    }
  }
  return {
    tiles: [...tiles.values()].map((t) => ({
      positions: new Float32Array(t.positions),
      indices: new Uint32Array(t.indices),
    })),
    aboveCeiling,
    cut,
  };
}

/**
 * The turn whose axes are the three given (orthonormal, right-handed: x, y, z), as a quaternion.
 *
 * @param x The first axis.
 * @param y The second.
 * @param z The third.
 * @returns The quaternion, x y z w.
 */
function quaternionOfBasis(
  x: readonly [number, number, number],
  y: readonly [number, number, number],
  z: readonly [number, number, number],
): [number, number, number, number] {
  // (the matrix's columns are the axes; the standard reading, by its trace)
  const m00 = x[0];
  const m10 = x[1];
  const m20 = x[2];
  const m01 = y[0];
  const m11 = y[1];
  const m21 = y[2];
  const m02 = z[0];
  const m12 = z[1];
  const m22 = z[2];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

/**
 * One turn after another: `a` then `b` in `a`'s frame (a times b).
 *
 * @param a The first turn.
 * @param b The second, in the first's frame.
 * @returns The turn, x y z w.
 */
function quaternionMultiply(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): [number, number, number, number] {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/**
 * A vector turned by a quaternion (q v q^-1).
 *
 * @param q The turn, x y z w.
 * @param v The vector.
 * @returns The turned vector.
 */
function rotate(
  q: readonly [number, number, number, number],
  v: readonly [number, number, number],
): [number, number, number] {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}
