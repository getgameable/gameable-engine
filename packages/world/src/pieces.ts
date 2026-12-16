/**
 * A thing in pieces: whole until it is broken, then each piece a body of its own.
 *
 * A table whose top comes off its legs, an urn whose bowl comes off its pedestal:
 * such a thing is `parts` held by joints of kind `break` (`docs/concepts/worlds.md`,
 * "A thing in pieces"). Nothing of it moves; it loads and is drawn whole, one body
 * with its whole collision. Breaking it gives each piece its own body where it
 * stood, moving as the thing moved; a piece the package marks fixed stays an
 * immovable body. Every piece is in the world's list from the start, after the
 * package's own things, named `<thing>: <piece>` and `away` until it comes off.
 *
 * This file is the record's side and the arithmetic, with no renderer and no
 * physics in it: which things are in pieces, each piece as a thing of its own,
 * and the breaker, which keeps count of what has come off and tells its host
 * what to make. The module is that host.
 */
import type { Quadruple, Triple, WorldRecord, WorldThingRecord } from './format.js';
import type { WorldPartRecord } from './parts.js';

/** One piece of a thing in pieces, by where it is in the record and in the list. */
export interface WorldPiece {
  /** The thing's place in the record's things (and in the list). */
  readonly thing: number;
  /** The piece's place among the thing's parts. */
  readonly part: number;
  /** The piece's own place in the world's list: after the package's things, in their order. */
  readonly index: number;
  /** `<thing id>.<part id>`: what its files' asset ids are made from. */
  readonly id: string;
}

/**
 * Whether a thing is in pieces: loose, at least two parts, and every joint between them of
 * kind `break`.
 *
 * @param thing The thing's record.
 * @returns True when breaking it gives pieces.
 *
 * @example
 * ```ts
 * import { isInPieces, readWorld } from 'gameable/world';
 *
 * const record = readWorld(json);
 * console.log(record.things.filter(isInPieces).map((thing) => thing.id)); // ['side-table', 'stone-urn']
 * ```
 */
export function isInPieces(thing: WorldThingRecord): boolean {
  return (
    thing.state === 'loose' &&
    thing.parts.length > 1 &&
    thing.joints.length > 0 &&
    thing.joints.every((joint) => joint.kind === 'break')
  );
}

/**
 * Every piece of a world, in the order the list holds them: the things in pieces in the
 * package's order, each one's parts in their order, numbered on from the package's things.
 *
 * @param record The world's record.
 * @returns The pieces; empty for a world with no thing in pieces.
 *
 * @example
 * ```ts
 * import { piecesOf, readWorld } from 'gameable/world';
 *
 * const record = readWorld(json);
 * for (const piece of piecesOf(record)) console.log(piece.index, piece.id); // 3 'stone-urn.pedestal' ...
 * ```
 */
export function piecesOf(record: WorldRecord): WorldPiece[] {
  const out: WorldPiece[] = [];
  let index = record.things.length;
  record.things.forEach((thing, at) => {
    if (!isInPieces(thing)) return;
    thing.parts.forEach((part, n) => {
      out.push({ thing: at, part: n, index, id: `${thing.id}.${part.id}` });
      index += 1;
    });
  });
  return out;
}

/**
 * Turn a vector by a quaternion.
 *
 * @param q The turn, xyzw, of unit length.
 * @param x The vector's x.
 * @param y The vector's y.
 * @param z The vector's z.
 * @param out Where to write the turned vector.
 * @param at The place in `out` to write at.
 * @returns Nothing.
 */
function turn(
  q: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  out: { [index: number]: number },
  at: number,
): void {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  // v + 2 q × (q × v + w v)
  const tx = qy * z - qz * y + qw * x;
  const ty = qz * x - qx * z + qw * y;
  const tz = qx * y - qy * x + qw * z;
  out[at] = x + 2 * (qy * tz - qz * ty);
  out[at + 1] = y + 2 * (qz * tx - qx * tz);
  out[at + 2] = z + 2 * (qx * ty - qy * tx);
}

/**
 * How a thing is turned as made (the same sum as the list's): its whole turn, else its yaw.
 *
 * @param thing The thing's record.
 * @returns The quaternion, xyzw, of unit length.
 */
function turnOfThing(thing: WorldThingRecord): Quadruple {
  const r = thing.placement.rotation;
  if (r === null) {
    const half = (thing.placement.yaw * Math.PI) / 360;
    return [0, Math.sin(half), 0, Math.cos(half)];
  }
  const length = Math.hypot(r[0], r[1], r[2], r[3]);
  return length < 1e-6
    ? [0, 0, 0, 1]
    : [r[0] / length, r[1] / length, r[2] / length, r[3] / length];
}

/**
 * The middle of a piece's box in its thing's body frame: the thing's own frame (metres, the
 * origin at the middle of its base) moved down half the thing's height, since a body's
 * origin is the middle of the thing.
 *
 * @param thing The thing's record.
 * @param part The piece.
 * @returns The point, or the body's own middle for a piece with no box.
 */
export function pieceCentre(thing: WorldThingRecord, part: WorldPartRecord): Triple {
  const b = part.box;
  if (b === null) return [0, 0, 0];
  return [
    (b.min[0] + b.max[0]) / 2,
    (b.min[1] + b.max[1]) / 2 - thing.size[1] / 2,
    (b.min[2] + b.max[2]) / 2,
  ];
}

/**
 * One piece as a thing of its own: where it stands in the world as the package placed its
 * thing, its own size, its own body (its hull or hulls, its weight, fixed or not) and its own
 * sounds when it has any. It has no form of its own to draw: it is drawn by its node of the
 * thing's model.
 *
 * @param thing The thing's record.
 * @param part The piece.
 * @returns The piece's record, named `<thing id>.<part id>` and labelled `<thing>: <piece>`.
 *
 * @example
 * ```ts
 * import { pieceRecord, readWorld } from 'gameable/world';
 *
 * const urn = readWorld(json).things[0];
 * console.log(pieceRecord(urn, urn.parts[1]).label); // 'stone urn: bowl'
 * ```
 */
export function pieceRecord(thing: WorldThingRecord, part: WorldPartRecord): WorldThingRecord {
  const b = part.box ?? { min: [0, 0, 0] as Triple, max: thing.size };
  const size: Triple = [
    Math.max(1e-3, b.max[0] - b.min[0]),
    Math.max(1e-3, b.max[1] - b.min[1]),
    Math.max(1e-3, b.max[2] - b.min[2]),
  ];
  const q = turnOfThing(thing);
  const at: number[] = [0, 0, 0];
  // The middle of the piece's base, in the thing's frame, turned and put where the thing stands.
  turn(q, (b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2, at, 0);
  const [px, py, pz] = thing.placement.position;
  const position: Triple = [px + (at[0] ?? 0), py + (at[1] ?? 0), pz + (at[2] ?? 0)];
  const half = Math.max(size[0], size[2]) / 2;
  return {
    id: `${thing.id}.${part.id}`,
    label: `${thing.label}: ${part.label}`,
    kind: thing.kind,
    about: part.about !== '' ? part.about : thing.about,
    state: 'loose',
    placement: { position, yaw: thing.placement.yaw, rotation: q, scale: 1 },
    size,
    box: {
      min: [position[0] - half, position[1], position[2] - half],
      max: [position[0] + half, position[1] + size[1], position[2] + half],
    },
    rests: part.parent === null ? thing.rests : `on:${thing.id}`,
    stand: null,
    forms: { splat: null, mesh: null },
    use: null,
    body: {
      kind: part.fixed ? 'static' : 'dynamic',
      shape: 'hull',
      mass: part.mass,
      material: thing.body.material,
      hull: part.hull,
      hulls: part.hulls,
    },
    impact: part.impact,
    parts: [],
    joints: [],
    rider: [],
    vehicle: null,
  };
}

/** One piece as the breaker counts it. */
export interface BreakerPiece {
  /** Its place in the world's list. */
  readonly index: number;
  /** True for a piece that stays where it is (a pedestal). */
  readonly fixed: boolean;
  /** The middle of its box in its thing's body frame: {@link pieceCentre}. */
  readonly centre: Triple;
}

/** One thing in pieces as the breaker counts it. */
export interface BreakerThing {
  /** Its place in the world's list. */
  readonly index: number;
  /** Its pieces, in the order of its parts. */
  readonly pieces: readonly BreakerPiece[];
}

/**
 * Who makes what the breaker decides: the module, with the physics and the drawing; a test,
 * with a record of what it was asked.
 */
export interface BreakerHost {
  /**
   * Where a thing's body is and how it moves, now: position (3), turn (4, xyzw), velocity (3)
   * and turning (3, radians a second about the world's axes).
   *
   * @param thing The thing's place in the list.
   * @param out Thirteen numbers to fill.
   */
  read(thing: number, out: Float32Array): void;
  /**
   * Make the thing's own body of these pieces alone (the ones that still hold together), or
   * of all of it as loaded (`null`), or take it away (an empty list).
   *
   * @param thing The thing's place in the list.
   * @param pieces The pieces' places in the list, `null` for the thing whole.
   */
  hold(thing: number, pieces: readonly number[] | null): void;
  /**
   * Give a piece its own body, and its drawing its own place.
   *
   * @param piece The piece's place in the list.
   * @param pose Where: position (3) and turn (4) of the middle of its box, then its velocity (3)
   *   and turning (3). Reused by the next call.
   * @param asleep True when it should stay exactly there until something touches it.
   */
  free(piece: number, pose: Float32Array, asleep: boolean): void;
  /**
   * Take a piece's own body away and put its drawing back in the thing.
   *
   * @param piece The piece's place in the list.
   */
  join(piece: number): void;
  /**
   * Tell whoever listens.
   *
   * @param kind `broken` or `mended`.
   * @param thing The thing's place in the list.
   * @param off For `broken`: the pieces that came off now.
   * @param gone For `broken`: true when nothing of the thing holds together any more.
   */
  tell(kind: 'broken' | 'mended', thing: number, off: readonly number[], gone: boolean): void;
}

/** What breaks the things in pieces of one world and makes them whole again. */
export interface Breaker {
  /**
   * Break a thing: the pieces named come off (all of them when none is named), each where it
   * stands, moving as the thing moves, plus the kick. When only one piece would be left
   * holding, it comes off too.
   *
   * @param thing The thing's place in the list, or a piece's (that piece alone comes off).
   * @param kick Metres a second added to every piece that comes off, or nothing.
   * @param only The pieces' places in the list, to break those alone; left out, all of them.
   * @returns The places in the list of the pieces that came off now; empty when the thing is
   *   not in pieces or nothing more of it can come off. The array is reused by the next call.
   */
  breakThing(
    thing: number,
    kick?: { readonly x: number; readonly y: number; readonly z: number } | null,
    only?: readonly number[],
  ): readonly number[];
  /**
   * Make a broken thing whole again (its host puts it back where the package had it).
   *
   * @param thing The thing's place in the list, or a piece's; left out, every broken thing.
   * @returns True when something was mended.
   */
  mend(thing?: number): boolean;
  /**
   * The thing a place in the list belongs to.
   *
   * @param index A thing in pieces, or one of its pieces.
   * @returns The thing's place in the list, or -1 for anything else.
   */
  wholeOf(index: number): number;
  /**
   * Whether a piece has come off its thing.
   *
   * @param piece The piece's place in the list.
   * @returns True while it is a body of its own.
   */
  isOff(piece: number): boolean;
  /**
   * Whether anything has come off a thing.
   *
   * @param thing The thing's place in the list.
   * @returns True until it is mended.
   */
  isBroken(thing: number): boolean;
}

/**
 * The breaker of one world's things in pieces.
 *
 * @param things The things in pieces, each with its pieces.
 * @param host Who makes the bodies and the drawing, and tells the game.
 * @returns The breaker.
 *
 * @example
 * ```ts
 * import { createBreaker } from 'gameable/world';
 *
 * const breaker = createBreaker([{ index: 0, pieces: [
 *   { index: 1, fixed: true, centre: [0, -0.3, 0] },
 *   { index: 2, fixed: false, centre: [0, 0.35, 0] },
 * ] }], host);
 * breaker.breakThing(0, { x: 0, y: 0, z: 3 }); // the bowl flies off, the pedestal stays
 * breaker.mend(0);
 * ```
 */
export function createBreaker(things: readonly BreakerThing[], host: BreakerHost): Breaker {
  const wholes = new Map<number, BreakerThing>();
  const owner = new Map<number, BreakerThing>();
  const off = new Set<number>();
  for (const thing of things) {
    wholes.set(thing.index, thing);
    for (const piece of thing.pieces) owner.set(piece.index, thing);
  }
  const state = new Float32Array(13);
  const pose = new Float32Array(13);
  const came: number[] = [];
  const held: number[] = [];
  const NONE: readonly number[] = [];

  return {
    breakThing(index, kick = null, only) {
      came.length = 0;
      const thing = wholes.get(index) ?? owner.get(index);
      if (thing === undefined) return NONE;
      // Named by one of its pieces: that piece alone.
      const named = wholes.has(index) ? only : [index];
      const leaving = thing.pieces.filter(
        (piece) => !off.has(piece.index) && (named === undefined || named.includes(piece.index)),
      );
      if (leaving.length === 0) return NONE;
      let staying = thing.pieces.filter(
        (piece) => !off.has(piece.index) && !leaving.includes(piece),
      );
      // One piece left holding holds nothing: it is a piece like the others.
      if (staying.length === 1) {
        leaving.push(staying[0]);
        staying = [];
      }
      host.read(thing.index, state);
      const moving =
        Math.hypot(state[7], state[8], state[9]) > 0.02 ||
        Math.hypot(state[10], state[11], state[12]) > 0.02;
      const kicked = kick !== null && Math.hypot(kick.x, kick.y, kick.z) > 1e-6;
      // What still holds together first, so a piece's new body never meets the old whole.
      held.length = 0;
      for (const piece of staying) held.push(piece.index);
      host.hold(thing.index, held);
      const q = [state[3], state[4], state[5], state[6]];
      for (const piece of leaving) {
        // Its middle, carried by the thing: turned as the thing is, from the thing's middle.
        turn(q, piece.centre[0], piece.centre[1], piece.centre[2], pose, 7);
        const rx = pose[7];
        const ry = pose[8];
        const rz = pose[9];
        pose[0] = state[0] + rx;
        pose[1] = state[1] + ry;
        pose[2] = state[2] + rz;
        pose[3] = q[0];
        pose[4] = q[1];
        pose[5] = q[2];
        pose[6] = q[3];
        const wx = state[10];
        const wy = state[11];
        const wz = state[12];
        // A point of a turning body moves at v + w × r.
        pose[7] = state[7] + (wy * rz - wz * ry) + (kicked && !piece.fixed ? kick.x : 0);
        pose[8] = state[8] + (wz * rx - wx * rz) + (kicked && !piece.fixed ? kick.y : 0);
        pose[9] = state[9] + (wx * ry - wy * rx) + (kicked && !piece.fixed ? kick.z : 0);
        pose[10] = wx;
        pose[11] = wy;
        pose[12] = wz;
        off.add(piece.index);
        came.push(piece.index);
        host.free(piece.index, pose, !moving && !kicked);
      }
      host.tell('broken', thing.index, came, staying.length === 0);
      return came;
    },

    mend(index) {
      let mended = false;
      for (const thing of things) {
        if (index !== undefined && thing.index !== index && owner.get(index) !== thing) continue;
        came.length = 0;
        for (const piece of thing.pieces) {
          if (!off.delete(piece.index)) continue;
          host.join(piece.index);
          came.push(piece.index);
        }
        if (came.length === 0) continue;
        host.hold(thing.index, null);
        host.tell('mended', thing.index, came, false);
        mended = true;
      }
      return mended;
    },

    wholeOf(index) {
      return (wholes.get(index) ?? owner.get(index))?.index ?? -1;
    },
    isOff(piece) {
      return off.has(piece);
    },
    isBroken(thing) {
      const whole = wholes.get(thing);
      return whole !== undefined && whole.pieces.some((piece) => off.has(piece.index));
    },
  };
}

/**
 * The points of each closed shape in a file of several: one array for each mesh under the
 * object, in the object's own frame after its nodes' transforms. A `hulls` file has one mesh
 * for each shape; a `hull` file has one.
 *
 * @param root The file's scene: anything with `traverse`, whose meshes carry a `position`
 *   attribute and a world matrix (a three.js object).
 * @returns The shapes' points, stride 3, each array its own.
 */
export function hullSetsOf(root: HullSource): Float32Array[] {
  root.updateMatrixWorld(true);
  const out: Float32Array[] = [];
  root.traverse((node) => {
    const mesh = node as HullMesh;
    if (mesh.isMesh !== true || mesh.geometry === undefined) return;
    const pos = mesh.geometry.getAttribute('position');
    const e = mesh.matrixWorld.elements;
    const points = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      points[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      points[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      points[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    out.push(points);
  });
  return out;
}

/** What {@link hullSetsOf} reads of a mesh. */
interface HullMesh {
  readonly isMesh?: boolean;
  readonly geometry?: {
    getAttribute(name: 'position'): {
      readonly count: number;
      getX(i: number): number;
      getY(i: number): number;
      getZ(i: number): number;
    };
  };
  readonly matrixWorld: { readonly elements: ArrayLike<number> };
}

/** What {@link hullSetsOf} reads of a file's scene. */
export interface HullSource {
  updateMatrixWorld(force?: boolean): void;
  traverse(visit: (node: unknown) => void): void;
}
