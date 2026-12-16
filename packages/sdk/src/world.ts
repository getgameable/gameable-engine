/**
 * A made world: the list of things in it and the questions a game can ask.
 *
 * A world package (`docs/concepts/worlds.md`) is a place with every thing in it
 * named and placed: loose things (their own objects, which fall and can be
 * pushed) and fixed things (part of the place). The host loads the package
 * (`gameable/world`) and hands the game the list once, as a `world-event` of
 * kind `loaded`; a loose thing that comes to rest somewhere new arrives as
 * `moved`, a real knock as `hit`. Everything here answers from that list, in
 * the guest, with no call to the host:
 *
 * - {@link findThing} / {@link findThings}: by words ("the trunk").
 * - {@link thingsNear}: what is near a point.
 * - {@link standFor}: where to stand to use a thing.
 * - {@link limitWalk}: how far the player may walk.
 *
 * The same functions run on the host (the loader keeps its list with them), so
 * a page, a character and game code get the same answers.
 */
import { requireRuntime, type RuntimeState } from './state';
import type { GameEvent, MachineTuning, Quat, Vec3 } from './types';

/**
 * Where a joint is in a thing's list of joints.
 *
 * @param thing The thing.
 * @param id The joint's name.
 * @returns Its place, or -1.
 */
function jointIndex(thing: WorldThing, id: string): number {
  const joints = thing.joints;
  for (let i = 0; i < joints.length; i += 1) if (joints[i]?.id === id) return i;
  return -1;
}

/** A place to stand: a point on the ground and which way to face. */
export interface WorldStand extends Vec3 {
  /** Degrees about y, as a turn of a figure whose front is +z: 0 looks along +z, 90 along +x. */
  facing: number;
}

/** One joint of a thing with moving parts, as a game sees it. */
export interface WorldJoint {
  /** The joint's name in the package, for example `steering`. */
  id: string;
  /** A `hinge` turns (degrees); a `slide` moves (metres); a `break` holds two pieces until the thing breaks. */
  kind: 'hinge' | 'slide' | 'break';
  /** The least its value may be; 0 for a joint that turns freely. */
  min: number;
  /** The most its value may be; 0 for a joint that turns freely. */
  max: number;
  /** True for a joint with no limits (a wheel on its axle). */
  free: boolean;
  /** The value the thing is drawn at when nothing is asked. */
  rest: number;
  /** Where it stands now (kept up to date by the `joint` event for a joint with limits). */
  value: number;
  /** A point on its axis, in the thing's own frame at rest. */
  at: Vec3;
  /** Its axis, of length 1: a positive value turns right-handed about it, or slides along it. */
  axis: Vec3;
}

/**
 * A named place where a rider meets a thing (`seat`, `gripLeft`, `gripRight`, `footLeft`,
 * `footRight`), in the thing's own frame at rest (metres, the origin at the middle of its
 * base, its front along +z, its left +x). It moves with the part it is on:
 * {@link spotOf} says where it is now.
 */
export interface WorldSpot {
  /** The spot's name in the package. */
  name: string;
  /** Where, at rest. */
  position: Vec3;
  /** The way a character there faces (a grip: the way the knuckles point). */
  forward: Vec3;
  /** Up at the spot. */
  up: Vec3;
  /** The joints that move it, by their place in the thing's list of joints, the nearest to the spot first. */
  joints: number[];
}

/** Where a rider's spot is now, in the world: what {@link spotOf} fills. */
export interface WorldSpotNow {
  /** Where. */
  position: Vec3;
  /** The way a character there faces. */
  forward: Vec3;
  /** Up at the spot. */
  up: Vec3;
}

/** One thing in a world: its own object (`loose`) or part of the place (`fixed`). */
export interface WorldThing {
  /** Its place in the list; what `world-event` and the `world` command name it by. */
  index: number;
  /** The package's id for it, for example `steamer-trunk`. */
  id: string;
  /** What a person calls it, for example `steamer trunk`. */
  label: string;
  /** One plain noun, for example `chest`. */
  kind: string;
  /** One sentence about it. */
  about: string;
  /** `loose`: its own object, which may move. `fixed`: part of the place. */
  state: 'loose' | 'fixed';
  /** The middle of its base, now, in metres. */
  position: Vec3;
  /** How it is turned, now. */
  rotation: Quat;
  /**
   * How fast it moves, world metres a second: there once the host's rows have put the thing where the physics
   * has it (each tick, on a page and on the authority alike); absent in a list as written.
   */
  velocity?: Vec3;
  /** Width (x), height (y) and depth (z), in metres. */
  size: Vec3;
  /** The low corner of its box, now, along the world's axes. */
  min: Vec3;
  /** The high corner of its box, now. */
  max: Vec3;
  /** Where the package says to stand to use it, or null when it says nothing. */
  stand: WorldStand | null;
  /** What it rests on: `floor`, `on:<thing id>`, `hanging` or `wall`. */
  rests: string;
  /** The host's physics body for it, or 0 when it has none. */
  body: number;
  /** True once it has moved from where the package put it. */
  moved: boolean;
  /** Its joints, when it has moving parts; a joint's place here is what the `joint` command names. */
  joints: WorldJoint[];
  /** True for a thing that can be driven (`things.drive`). */
  drives: boolean;
  /** Where a rider meets it (`things.getOn`), when the package names such spots; else empty. */
  rider: WorldSpot[];
  /** For one piece of a thing in pieces: that thing's place in the list. Left out otherwise. */
  pieceOf?: number;
  /** For a thing in pieces: its pieces' places in the list (`things.breakApart`). Left out otherwise. */
  pieces?: number[];
  /**
   * True while it is not in the world: a piece that has not come off its thing, and a thing
   * all of whose pieces have. `find` and `near` pass over it.
   */
  away?: boolean;
}

/** How far the player may walk. */
export interface WorldWalk {
  /** `inside-collision`: the walls stop the player. `radius`: a circle with a soft edge. */
  shape: 'inside-collision' | 'radius';
  /** The circle's middle (`radius` only). */
  centre: Vec3;
  /** Past this the player goes no further (`radius` only). */
  radius: number;
  /** From here outward the player slows (`radius` only). */
  fadeFrom: number;
}

/** A world as a game sees it: the list handed over by the `loaded` event. */
export interface WorldList {
  /** The list's own format; 1 today. */
  version: 1;
  /** The package's id. */
  id: string;
  /** The world's name, for a page. */
  name: string;
  /** One or two plain sentences about it. */
  about: string;
  /** `room`: walls all round. `open`: a field, a street. `object`: no place, a thing by itself on a level floor. */
  kind: 'room' | 'open' | 'object';
  /**
   * Where the player starts, on the ground. In a game that spawns at its level's PlayerStart,
   * a start a person placed in a level that names its `place` (or `null`) wins: the guest
   * reports it here, the ground 5 cm under its capsule (the templates' settle gap) and its
   * facing, so a world system that stands players on the spawn keeps the placed start.
   */
  spawn: WorldStand;
  /** The height of a standing person's eyes above the ground, metres. */
  eyeHeight: number;
  /** How far the player may walk. */
  walk: WorldWalk;
  /** The place's box, when the package gives one. */
  bounds: { min: Vec3; max: Vec3 } | null;
  /** Every thing, loose or fixed, in the package's order. */
  things: WorldThing[];
}

/** Words that say nothing about which thing is meant. */
const QUIET = new Set([
  'the',
  'a',
  'an',
  'my',
  'this',
  'that',
  'to',
  'of',
  'at',
  'in',
  'on',
  'by',
  'near',
  'is',
  'where',
  'find',
  'go',
  'walk',
  'please',
]);

/** What a thing's words are, split once and kept. */
interface ThingWords {
  label: string[];
  other: string[];
  about: string[];
}

const wordsOf = new WeakMap<WorldThing, ThingWords>();

/**
 * Split a phrase into plain lower-case words, a plural's `s` dropped.
 *
 * @param text The phrase.
 * @param keepQuiet Keep the words that say nothing ("the", "to").
 * @returns The words.
 */
function split(text: string, keepQuiet: boolean): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw === '' || (!keepQuiet && QUIET.has(raw))) continue;
    out.push(raw.length > 3 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw);
  }
  return out;
}

/**
 * A thing's words, split the first time they are asked for.
 *
 * @param thing The thing.
 * @returns Its words.
 */
function thingWords(thing: WorldThing): ThingWords {
  let words = wordsOf.get(thing);
  if (words === undefined) {
    words = {
      label: split(thing.label, true),
      other: [...split(thing.id, true), ...split(thing.kind, true)],
      about: split(thing.about, false),
    };
    wordsOf.set(thing, words);
  }
  return words;
}

/**
 * How well a thing answers some words: 0 is not at all.
 *
 * @param thing The thing.
 * @param asked The words asked for, already split.
 * @returns The score.
 */
function score(thing: WorldThing, asked: readonly string[]): number {
  const words = thingWords(thing);
  let total = 0;
  for (const word of asked) {
    if (words.label.includes(word)) total += 4;
    else if (words.other.includes(word)) total += 3;
    else if (words.label.some((w) => w.startsWith(word) || word.startsWith(w))) total += 2;
    else if (words.about.includes(word)) total += 1;
  }
  // The whole label, word for word, beats a thing that only shares a word with it.
  if (
    total > 0 &&
    asked.length === words.label.length &&
    asked.every((w) => words.label.includes(w))
  )
    total += 5;
  return total;
}

/**
 * Every thing that answers some words, the best first.
 *
 * An occasional question, not a per-step one: it splits the words asked.
 *
 * @param things The world's things.
 * @param words What was said, for example `"the trunk"` or `"walk to the round window"`.
 * @param out The array to fill; emptied first.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { findThings, type WorldThing } from 'gameable';
 *
 * const found: WorldThing[] = [];
 * findThings(things, 'a box', found);
 * console.log(found.map((thing) => thing.label)); // ['hat box', 'steamer trunk']
 * ```
 */
export function findThings(
  things: readonly WorldThing[],
  words: string,
  out: WorldThing[] = [],
): WorldThing[] {
  out.length = 0;
  const asked = split(words, false);
  if (asked.length === 0) return out;
  const scores: number[] = [];
  for (const thing of things) {
    if (thing.away === true) continue;
    const s = score(thing, asked);
    if (s <= 0) continue;
    // Insertion keeps the best first and the package's order among equals.
    let at = out.length;
    while (at > 0 && (scores[at - 1] ?? 0) < s) at -= 1;
    out.splice(at, 0, thing);
    scores.splice(at, 0, s);
  }
  return out;
}

const FOUND: WorldThing[] = [];

/**
 * The thing some words name, or null.
 *
 * @param things The world's things.
 * @param words What was said, for example `"the trunk"`.
 * @returns The best match, or null when nothing answers.
 *
 * @example
 * ```ts
 * import { findThing } from 'gameable';
 *
 * const trunk = findThing(things, 'the trunk');
 * console.log(trunk?.label); // 'steamer trunk'
 * ```
 */
export function findThing(things: readonly WorldThing[], words: string): WorldThing | null {
  const first = findThings(things, words, FOUND)[0] as WorldThing | undefined;
  FOUND.length = 0;
  return first ?? null;
}

/**
 * How far a point is from a thing's box; 0 inside it.
 *
 * @param thing The thing.
 * @param point The point.
 * @returns Metres.
 */
function distanceTo(thing: WorldThing, point: Vec3): number {
  const dx = Math.max(thing.min.x - point.x, 0, point.x - thing.max.x);
  const dy = Math.max(thing.min.y - point.y, 0, point.y - thing.max.y);
  const dz = Math.max(thing.min.z - point.z, 0, point.z - thing.max.z);
  return Math.hypot(dx, dy, dz);
}

const NEAR_DISTANCES: number[] = [];

/**
 * What is near a point: every thing whose box is within `radius`, the nearest first.
 *
 * Allocates nothing when `out` is reused, so a system may ask every step.
 *
 * @param things The world's things.
 * @param point The point, for example the player's feet.
 * @param radius Metres.
 * @param out The array to fill; emptied first.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { thingsNear, type WorldThing } from 'gameable';
 *
 * const near: WorldThing[] = [];
 * thingsNear(things, { x: 0, y: 0, z: -2 }, 1.5, near);
 * console.log(near[0]?.label); // the nearest thing within a metre and a half
 * ```
 */
export function thingsNear(
  things: readonly WorldThing[],
  point: Vec3,
  radius: number,
  out: WorldThing[] = [],
): WorldThing[] {
  out.length = 0;
  NEAR_DISTANCES.length = 0;
  for (let i = 0; i < things.length; i += 1) {
    const thing = things[i];
    if (thing.away === true) continue;
    const d = distanceTo(thing, point);
    if (d > radius) continue;
    let at = out.length;
    out.push(thing);
    NEAR_DISTANCES.push(d);
    while (at > 0 && (NEAR_DISTANCES[at - 1] ?? 0) > d) {
      out[at] = out[at - 1];
      NEAR_DISTANCES[at] = NEAR_DISTANCES[at - 1];
      at -= 1;
    }
    out[at] = thing;
    NEAR_DISTANCES[at] = d;
  }
  return out;
}

/** How far from a thing's side a person stands when the package gives no spot. */
const STAND_BACK = 0.45;

/**
 * Where to stand to use a thing, and which way to face.
 *
 * The package's own spot while the thing is where it was made. For a thing that
 * has moved, or one the package gave no spot, a spot beside it, facing it: on
 * the side of `from` when given (the nearest side to whoever asks), else on the
 * side the package's spot was, else on its +z side.
 *
 * @param thing The thing.
 * @param from Where the asker is, or null.
 * @param out The record to fill.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { findThing, standFor } from 'gameable';
 *
 * const trunk = findThing(things, 'the trunk');
 * if (trunk) {
 *   const spot = standFor(trunk, null);
 *   console.log(spot.x, spot.z, spot.facing); // walk here, turn to this
 * }
 * ```
 */
export function standFor(
  thing: WorldThing,
  from: Vec3 | null = null,
  out: WorldStand = { x: 0, y: 0, z: 0, facing: 0 },
): WorldStand {
  const given = thing.stand;
  if (given !== null && !thing.moved && from === null) {
    out.x = given.x;
    out.y = given.y;
    out.z = given.z;
    out.facing = given.facing;
    return out;
  }
  const cx = (thing.min.x + thing.max.x) / 2;
  const cz = (thing.min.z + thing.max.z) / 2;
  let dx = 0;
  let dz = 1;
  if (from !== null) {
    dx = from.x - cx;
    dz = from.z - cz;
  } else if (given !== null) {
    // The side the package chose, carried along with the thing.
    dx = -Math.sin((given.facing * Math.PI) / 180);
    dz = -Math.cos((given.facing * Math.PI) / 180);
  }
  const length = Math.hypot(dx, dz);
  if (length < 1e-4) {
    dx = 0;
    dz = 1;
  } else {
    dx /= length;
    dz /= length;
  }
  // Out of the box along that direction, then a step back.
  const hx = (thing.max.x - thing.min.x) / 2;
  const hz = (thing.max.z - thing.min.z) / 2;
  const reach = Math.min(
    Math.abs(dx) > 1e-4 ? hx / Math.abs(dx) : Infinity,
    Math.abs(dz) > 1e-4 ? hz / Math.abs(dz) : Infinity,
  );
  out.x = cx + dx * (reach + STAND_BACK);
  out.z = cz + dz * (reach + STAND_BACK);
  out.y = given !== null ? given.y : thing.rests === 'floor' ? thing.min.y : 0;
  out.facing = (Math.atan2(-dx, -dz) * 180) / Math.PI;
  if (out.facing < 0) out.facing += 360;
  return out;
}

/**
 * Put a thing somewhere new: its position, its turn, and its box round both.
 *
 * The host's loader and the guest's list both call this, so the box a game
 * reads is the same on either side.
 *
 * @param thing The thing; changed in place.
 * @param position The middle of its base.
 * @param rotation How it is turned.
 * @param moved Whether this counts as having moved from where it was made.
 * @returns Nothing.
 *
 * @example
 * ```ts
 * import { moveThing } from 'gameable';
 *
 * moveThing(thing, { x: 1, y: 0, z: -2 }, { x: 0, y: 0, z: 0, w: 1 });
 * console.log(thing.min, thing.max); // the box where it is now
 * ```
 */
export function moveThing(thing: WorldThing, position: Vec3, rotation: Quat, moved = true): void {
  thing.position.x = position.x;
  thing.position.y = position.y;
  thing.position.z = position.z;
  thing.rotation.x = rotation.x;
  thing.rotation.y = rotation.y;
  thing.rotation.z = rotation.z;
  thing.rotation.w = rotation.w;
  thing.moved = moved;
  // The turn as a matrix; the box along the world's axes is |R| times the half sizes.
  const { x, y, z, w } = rotation;
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;
  const m00 = 1 - 2 * (yy + zz);
  const m01 = 2 * (xy - wz);
  const m02 = 2 * (xz + wy);
  const m10 = 2 * (xy + wz);
  const m11 = 1 - 2 * (xx + zz);
  const m12 = 2 * (yz - wx);
  const m20 = 2 * (xz - wy);
  const m21 = 2 * (yz + wx);
  const m22 = 1 - 2 * (xx + yy);
  const hx = thing.size.x / 2;
  const hy = thing.size.y / 2;
  const hz = thing.size.z / 2;
  // The box's middle: half its height up its own axis from the base.
  const cx = position.x + m01 * hy;
  const cy = position.y + m11 * hy;
  const cz = position.z + m21 * hy;
  const ex = Math.abs(m00) * hx + Math.abs(m01) * hy + Math.abs(m02) * hz;
  const ey = Math.abs(m10) * hx + Math.abs(m11) * hy + Math.abs(m12) * hz;
  const ez = Math.abs(m20) * hx + Math.abs(m21) * hy + Math.abs(m22) * hz;
  thing.min.x = cx - ex;
  thing.min.y = cy - ey;
  thing.min.z = cz - ez;
  thing.max.x = cx + ex;
  thing.max.y = cy + ey;
  thing.max.z = cz + ez;
}

/**
 * Take a point (or, with `w` 0, a direction) through a joint's move at a value.
 *
 * @param joint The joint.
 * @param value Degrees for a hinge, metres for a slide.
 * @param p The point; changed in place.
 * @param w 1 for a point, 0 for a direction.
 * @returns Nothing.
 */
function throughJoint(joint: WorldJoint, value: number, p: Vec3, w: number): void {
  const { x, y, z } = joint.axis;
  if (joint.kind === 'slide') {
    p.x += x * value * w;
    p.y += y * value * w;
    p.z += z * value * w;
    return;
  }
  const t = (value * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // About the line through `at`: the point less `at`, turned (Rodrigues), plus `at`.
  const px = p.x - joint.at.x * w;
  const py = p.y - joint.at.y * w;
  const pz = p.z - joint.at.z * w;
  const dot = (x * px + y * py + z * pz) * (1 - c);
  p.x = px * c + (y * pz - z * py) * s + x * dot + joint.at.x * w;
  p.y = py * c + (z * px - x * pz) * s + y * dot + joint.at.y * w;
  p.z = pz * c + (x * py - y * px) * s + z * dot + joint.at.z * w;
}

/**
 * Turn a vector by a quaternion, in place.
 *
 * @param q The turn.
 * @param p The vector.
 * @returns Nothing.
 */
function turnBy(q: Quat, p: Vec3): void {
  const { x, y, z, w } = q;
  const tx = 2 * (y * p.z - z * p.y);
  const ty = 2 * (z * p.x - x * p.z);
  const tz = 2 * (x * p.y - y * p.x);
  const cx = y * tz - z * ty;
  const cy = z * tx - x * tz;
  const cz = x * ty - y * tx;
  p.x += w * tx + cx;
  p.y += w * ty + cy;
  p.z += w * tz + cz;
}

/**
 * Where one of a thing's rider spots is now, in the world: the seat, a grip, a foot rest.
 *
 * A spot is on a part and moves with it, so a grip turns with the handlebars: the spot
 * goes through each joint between its part and the thing's root at the value the joint
 * stands at (`thing.joints[i].value`), then to where the thing is and how it is turned.
 * Allocates nothing when `out` is reused.
 *
 * @param thing The thing.
 * @param name The spot's name: `seat`, `gripLeft`, `gripRight`, `footLeft`, `footRight`.
 * @param out The record to fill.
 * @returns `out`, or null when the thing has no such spot.
 *
 * @example
 * ```ts
 * import { spotOf, type WorldSpotNow } from 'gameable';
 *
 * const seat: WorldSpotNow = {
 *   position: { x: 0, y: 0, z: 0 },
 *   forward: { x: 0, y: 0, z: 1 },
 *   up: { x: 0, y: 1, z: 0 },
 * };
 * if (spotOf(bike, 'seat', seat)) console.log(seat.position); // where the seat is now
 * ```
 */
export function spotOf(thing: WorldThing, name: string, out: WorldSpotNow): WorldSpotNow | null {
  const spots = thing.rider;
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    if (spot.name !== name) continue;
    const { position, forward, up } = out;
    position.x = spot.position.x;
    position.y = spot.position.y;
    position.z = spot.position.z;
    forward.x = spot.forward.x;
    forward.y = spot.forward.y;
    forward.z = spot.forward.z;
    up.x = spot.up.x;
    up.y = spot.up.y;
    up.z = spot.up.z;
    for (let k = 0; k < spot.joints.length; k += 1) {
      const joint = thing.joints[spot.joints[k]];
      throughJoint(joint, joint.value, position, 1);
      throughJoint(joint, joint.value, forward, 0);
      throughJoint(joint, joint.value, up, 0);
    }
    turnBy(thing.rotation, position);
    turnBy(thing.rotation, forward);
    turnBy(thing.rotation, up);
    position.x += thing.position.x;
    position.y += thing.position.y;
    position.z += thing.position.z;
    return out;
  }
  return null;
}

/**
 * Keep a walker inside the world's walk limit: change the velocity it asked for.
 *
 * A room's walls do the stopping (`inside-collision`: nothing changes here). An
 * open place has a circle with a soft edge: from `fadeFrom` outward the speed
 * away from the middle falls off, at `radius` it is none, and past it the
 * walker is eased back in. Walking along the edge or back in is never slowed.
 *
 * @param walk The world's walk limit.
 * @param x Where the walker is, x.
 * @param z Where the walker is, z.
 * @param velocity The velocity asked for; `x` and `z` are changed in place.
 * @returns Nothing.
 *
 * @example
 * ```ts
 * import { limitWalk } from 'gameable';
 *
 * const velocity = { x: 2, y: 0, z: 0 };
 * limitWalk(list.walk, 12.5, 0, velocity);
 * console.log(velocity.x); // 1: half way through the soft edge of an 11 to 14 metre limit
 * ```
 */
export function limitWalk(walk: WorldWalk, x: number, z: number, velocity: Vec3): void {
  if (walk.shape !== 'radius') return;
  const rx = x - walk.centre.x;
  const rz = z - walk.centre.z;
  const r = Math.hypot(rx, rz);
  if (r <= walk.fadeFrom || r < 1e-6) return;
  const nx = rx / r;
  const nz = rz / r;
  const outward = velocity.x * nx + velocity.z * nz;
  const span = Math.max(1e-3, walk.radius - walk.fadeFrom);
  const keep = Math.min(1, Math.max(0, (walk.radius - r) / span));
  if (outward > 0) {
    velocity.x -= nx * outward * (1 - keep);
    velocity.z -= nz * outward * (1 - keep);
  }
  if (r > walk.radius) {
    const back = Math.min(3, (r - walk.radius) * 2);
    velocity.x -= nx * back;
    velocity.z -= nz * back;
  }
}

/**
 * A number, or a fallback when the value is not a finite number.
 *
 * @param value Anything.
 * @param fallback What to answer otherwise.
 * @returns The number.
 */
function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * A point from `{x, y, z}`.
 *
 * @param value Anything.
 * @returns The point; zeros where the value has none.
 */
function point(value: unknown): Vec3 {
  const p = (value !== null && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { x: num(p.x, 0), y: num(p.y, 0), z: num(p.z, 0) };
}

/**
 * Read the list a `world-event` of kind `loaded` carries.
 *
 * The world facade does this for a game; the function is here for a host, a
 * test, or a tool that holds the same text.
 *
 * @param text The event's `text`: the list as JSON.
 * @returns The list.
 * @throws {Error} When the text is not a world list, or is of a newer format.
 *
 * @example
 * ```ts
 * import { readWorldList } from 'gameable';
 *
 * const list = readWorldList(event.val.text);
 * console.log(list.name, list.things.length);
 * ```
 */
export function readWorldList(text: string): WorldList {
  const doc = JSON.parse(text) as Record<string, unknown> | null;
  if (doc === null || typeof doc !== 'object' || !Array.isArray(doc.things)) {
    throw new Error('world: the list is not a world list');
  }
  if (doc.version !== 1) {
    throw new Error(
      `world: this list is format ${String(doc.version)} and this engine reads format 1`,
    );
  }
  const walk = (doc.walk ?? {}) as Record<string, unknown>;
  const spawn = (doc.spawn ?? {}) as Record<string, unknown>;
  const bounds = doc.bounds as { min?: unknown; max?: unknown } | null | undefined;
  const things: WorldThing[] = (doc.things as Record<string, unknown>[]).map((t, index) => {
    const stand = t.stand as Record<string, unknown> | null | undefined;
    const rotation = (t.rotation ?? {}) as Record<string, unknown>;
    return {
      // A thing in pieces, and each of its pieces (left out for every other thing).
      ...(typeof t.pieceOf === 'number' ? { pieceOf: t.pieceOf } : {}),
      ...(Array.isArray(t.pieces) ? { pieces: (t.pieces as unknown[]).map((n) => num(n, 0)) } : {}),
      ...(t.away === true ? { away: true } : {}),
      index,
      id: typeof t.id === 'string' ? t.id : `thing-${String(index)}`,
      label: typeof t.label === 'string' ? t.label : '',
      kind: typeof t.kind === 'string' ? t.kind : '',
      about: typeof t.about === 'string' ? t.about : '',
      state: t.state === 'fixed' ? 'fixed' : 'loose',
      position: point(t.position),
      rotation: {
        x: num(rotation.x, 0),
        y: num(rotation.y, 0),
        z: num(rotation.z, 0),
        w: num(rotation.w, 1),
      },
      ...(t.velocity === undefined ? {} : { velocity: point(t.velocity) }),
      size: point(t.size),
      min: point(t.min),
      max: point(t.max),
      stand:
        stand === null || stand === undefined
          ? null
          : { ...point(stand), facing: num(stand.facing, 0) },
      rests: typeof t.rests === 'string' ? t.rests : 'floor',
      body: num(t.body, 0),
      moved: t.moved === true,
      joints: (Array.isArray(t.joints) ? (t.joints as Record<string, unknown>[]) : []).map(
        (j, at) => ({
          id: typeof j.id === 'string' ? j.id : `joint-${String(at)}`,
          kind: j.kind === 'slide' ? 'slide' : j.kind === 'break' ? 'break' : 'hinge',
          min: num(j.min, 0),
          max: num(j.max, 0),
          free: j.free === true,
          rest: num(j.rest, 0),
          value: num(j.value, num(j.rest, 0)),
          at: point(j.at),
          axis: point(j.axis),
        }),
      ),
      drives: t.drives === true,
      rider: (Array.isArray(t.rider) ? (t.rider as Record<string, unknown>[]) : []).map((s) => ({
        name: typeof s.name === 'string' ? s.name : '',
        position: point(s.position),
        forward: point(s.forward),
        up: point(s.up),
        joints: (Array.isArray(s.joints) ? (s.joints as unknown[]) : []).map((j) => num(j, 0)),
      })),
    };
  });
  return {
    version: 1,
    id: typeof doc.id === 'string' ? doc.id : '',
    name: typeof doc.name === 'string' ? doc.name : '',
    about: typeof doc.about === 'string' ? doc.about : '',
    kind: doc.kind === 'open' ? 'open' : doc.kind === 'object' ? 'object' : 'room',
    spawn: { ...point(spawn), facing: num(spawn.facing, 0) },
    eyeHeight: num(doc.eyeHeight, 1.6),
    walk: {
      shape: walk.shape === 'radius' ? 'radius' : 'inside-collision',
      centre: point(walk.centre),
      radius: num(walk.radius, 0),
      fadeFrom: num(walk.fadeFrom, num(walk.radius, 0)),
    },
    bounds:
      bounds === null || bounds === undefined
        ? null
        : { min: point(bounds.min), max: point(bounds.max) },
    things,
  };
}

/**
 * Keep a runtime's world list up to date from this tick's events: `loaded`
 * replaces it, `moved` puts a thing where it is now, `joint` puts a joint where it
 * stands now, `unloaded` clears it. The
 * runtime calls this before the systems run; a list that does not read is
 * logged and left out, never thrown into the game.
 *
 * @param rt The runtime whose list to update.
 * @param events This tick's events.
 * @returns Nothing.
 */
export function ingestWorldEvents(rt: RuntimeState, events: readonly GameEvent[]): void {
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event.tag !== 'world-event') continue;
    const { kind, thing, text, position, rotation } = event.val;
    if (kind === 'loaded') {
      // The world brought its own assets: a name that missed before may resolve now.
      for (const [name, handle] of rt.assetIds) if (handle === 0) rt.assetIds.delete(name);
      try {
        rt.madeWorld = readWorldList(text);
      } catch (error) {
        rt.madeWorld = null;
        rt.host.log('error', error instanceof Error ? error.message : String(error));
      }
      // The things with a body, by it: the host's rows each tick put them where the physics has them.
      rt.thingByBody.clear();
      rt.tuned.clear();
      for (const thing of rt.madeWorld?.things ?? []) {
        if (thing.body > 0) rt.thingByBody.set(thing.body, thing);
      }
    } else if (kind === 'unloaded') {
      rt.madeWorld = null;
      rt.thingByBody.clear();
      rt.tuned.clear();
    } else if (kind === 'moved') {
      const moved = rt.madeWorld?.things[thing];
      if (moved !== undefined) moveThing(moved, position, rotation);
    } else if (kind === 'joint') {
      const joint = rt.madeWorld?.things[thing]?.joints[Math.round(position.x)];
      if (joint !== undefined) joint.value = event.val.strength;
    } else if (kind === 'broken' || kind === 'mended') {
      const list = rt.madeWorld?.things;
      const whole = list?.[thing];
      if (list === undefined || whole === undefined) continue;
      if (kind === 'mended') {
        // Whole again: every piece is back in it.
        whole.away = false;
        for (const at of whole.pieces ?? []) {
          const piece = list[at] as WorldThing | undefined;
          if (piece !== undefined) piece.away = true;
        }
        continue;
      }
      // The pieces named came off; the thing itself is gone when nothing of it holds together.
      for (const at of text.split(',')) {
        const piece = text === '' ? undefined : list[Number(at)];
        if (piece !== undefined && piece.pieceOf === thing) piece.away = false;
      }
      whole.away = event.val.strength >= 1;
    }
  }
}

/** What `things.all` answers before a world has loaded. */
const NO_THINGS: readonly WorldThing[] = [];
const STAND: WorldStand = { x: 0, y: 0, z: 0, facing: 0 };
const SPOT: WorldSpotNow = {
  position: { x: 0, y: 0, z: 0 },
  forward: { x: 0, y: 0, z: 1 },
  up: { x: 0, y: 1, z: 0 },
};
const NEAR: WorldThing[] = [];

/**
 * The things facade: the made world the host loaded, as game code sees it.
 *
 * The list arrives once (`world-event`, kind `loaded`) and is kept up to date
 * as loose things move (`moved`); the questions answer from it with no call to
 * the host. `push`, `move` and `reset` are commands the host applies to a loose
 * thing's body. A knock arrives in `ctx.events` as a `world-event` of kind
 * `hit`, with the thing's index, where, and how hard (0 to 1).
 *
 * @example
 * ```ts
 * import { defineGame, things } from 'gameable';
 *
 * export default defineGame({
 *   update(ctx) {
 *     for (const event of ctx.events) {
 *       if (event.tag !== 'world-event') continue;
 *       if (event.val.kind === 'loaded') {
 *         const trunk = things.find('the trunk');
 *         if (trunk) console.log('stand at', things.standFor(trunk));
 *       } else if (event.val.kind === 'hit') {
 *         console.log(things.all[event.val.thing]?.label, 'was knocked', event.val.strength);
 *       }
 *     }
 *   },
 * });
 * ```
 */
/**
 * What a racing game adds to a rider's seat (`things.getOn`): the hips shifted from the
 * package's seat spot (`seatShift`, metres in the spot's frame: x left, y up, z forward), the
 * rider's own foot rests in place of the package's (`footRest`: the left one in the rest's
 * parent's frame, the right mirrored), the knees fitted to the machine's side once sat
 * (`fitKnees`: a knee more than 3 cm out from the side beside it is given a spot on it, and the
 * machine's shape, read off its drawn surfaces, keeps the body out of it).
 */
export interface RideOptions {
  seatShift?: Vec3 | null;
  footRest?: Vec3 | null;
  fitKnees?: boolean;
}

export const things = {
  /** The world the things are in (its name, the start, the walk limit), or null before one has loaded. */
  get world(): WorldList | null {
    return requireRuntime().madeWorld;
  },

  /** Every thing, loose or fixed; empty before a world has loaded. */
  get all(): readonly WorldThing[] {
    return requireRuntime().madeWorld?.things ?? NO_THINGS;
  },

  /**
   * The thing some words name ("the trunk"), or null.
   *
   * @param words What was said.
   * @returns The best match, or null.
   */
  find(words: string): WorldThing | null {
    return findThing(things.all, words);
  },

  /**
   * Every thing that answers some words, the best first.
   *
   * @param words What was said.
   * @param out The array to fill.
   * @returns `out`.
   */
  findAll(words: string, out: WorldThing[] = []): WorldThing[] {
    return findThings(things.all, words, out);
  },

  /**
   * What is near a point, the nearest first. The array is reused by the next call.
   *
   * @param at The point.
   * @param radius Metres.
   * @returns The things within `radius`.
   */
  near(at: Vec3, radius: number): readonly WorldThing[] {
    return thingsNear(things.all, at, radius, NEAR);
  },

  /**
   * Where to stand to use a thing. The record is reused by the next call.
   *
   * @param thing The thing.
   * @param from Where the asker is, to stand on the nearest side; omit for the package's own spot.
   * @returns The spot and the facing.
   */
  standFor(thing: WorldThing, from: Vec3 | null = null): WorldStand {
    return standFor(thing, from, STAND);
  },

  /**
   * Keep a walker inside the world's walk limit: changes `velocity` in place.
   *
   * @param x Where the walker is, x.
   * @param z Where the walker is, z.
   * @param velocity The velocity asked for.
   * @returns Nothing.
   */
  limit(x: number, z: number, velocity: Vec3): void {
    const list = requireRuntime().madeWorld;
    if (list !== null) limitWalk(list.walk, x, z, velocity);
  },

  /**
   * Shove a loose thing: an impulse at its middle, in newton-seconds.
   *
   * @param thing The thing, or its index.
   * @param x Impulse x.
   * @param y Impulse y.
   * @param z Impulse z.
   * @returns Nothing.
   */
  push(thing: WorldThing | number, x: number, y: number, z: number): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    requireRuntime().commands.thing('push', index, x, y, z);
  },

  /**
   * Put a loose thing somewhere: the middle of its base at this point, at rest.
   *
   * @param thing The thing, or its index.
   * @param x Where, x.
   * @param y Where, y.
   * @param z Where, z.
   * @returns Nothing.
   */
  move(thing: WorldThing | number, x: number, y: number, z: number): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    requireRuntime().commands.thing('move', index, x, y, z);
  },

  /**
   * Put a loose thing back where the package had it; with no thing, all of them.
   *
   * @param thing The thing, its index, or nothing for every loose thing.
   * @returns Nothing.
   */
  reset(thing?: WorldThing | number): void {
    const commands = requireRuntime().commands;
    if (thing === undefined) commands.thing('reset-all', 0);
    else commands.thing('reset', typeof thing === 'number' ? thing : thing.index);
  },

  /**
   * Break a thing in pieces (`thing.pieces`): each piece becomes a body of its own where it
   * stood, moving as the thing moved, and a piece the package marks fixed stays put. Given
   * one piece (`thing.pieceOf`), that piece alone comes off. The `broken` event follows, and
   * `reset` makes the thing whole again.
   *
   * @param thing The thing, a piece of one, or the index of either.
   * @param x Metres a second added to each piece that comes off, x.
   * @param y The same, y.
   * @param z The same, z.
   * @returns Nothing; a thing that is not in pieces is left as it is.
   */
  breakApart(thing: WorldThing | number, x = 0, y = 0, z = 0): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    requireRuntime().commands.thing('break', index, x, y, z);
  },

  /**
   * Set one joint of a thing with moving parts: a lid opened, handlebars turned. The
   * value is held to the joint's limits by the host.
   *
   * @param thing The thing.
   * @param joint The joint's name (`'steering'`) or its place in `thing.joints`.
   * @param value Degrees for a hinge, metres for a slide.
   * @returns Nothing; a name the thing does not have is ignored.
   */
  joint(thing: WorldThing, joint: string | number, value: number): void {
    const at = typeof joint === 'number' ? joint : jointIndex(thing, joint);
    if (at < 0 || at >= thing.joints.length) return;
    requireRuntime().commands.thing('joint', thing.index, at, value, 0);
  },

  /**
   * Drive a thing that can be driven (`thing.drives`): the rider's wish, held until the
   * next call. Send zeros to let go.
   *
   * @param thing The thing, or its index.
   * @param throttle From -1 (back) to 1 (forward).
   * @param right Steering, from -1 (left) to 1 (right).
   * @param brake The brakes, from 0 to 1.
   * @returns Nothing.
   */
  drive(thing: WorldThing | number, throttle: number, right: number, brake = 0): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    requireRuntime().commands.thing('drive', index, right, brake, throttle);
  },

  /**
   * Sit a character on a thing that has rider spots (`thing.rider`): its hips go on the
   * seat, its hands are held to the grips as they turn, its feet to the rests, and it
   * leans and moves with the thing. The host does it every frame from the character's own
   * skeleton; the entity itself stays where it was (take its body out of the simulation
   * with `physics.setEnabled(entity, false)` so the thing does not run into it).
   *
   * @param thing The thing, or its index.
   * @param entity The character's entity.
   * @returns Nothing; a thing with no rider spots is ignored.
   */
  getOn(thing: WorldThing | number, entity: number, options?: Readonly<RideOptions>): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    if (options === undefined) {
      requireRuntime().commands.thing('ride', index, entity, 0, 0);
      return;
    }
    requireRuntime().commands.ride(
      index,
      entity,
      options.seatShift ?? null,
      options.footRest ?? null,
      options.fitKnees ?? false,
    );
  },

  /**
   * Whoever sits on a thing gets off: the character is back on its entity. Move the
   * entity to where it should stand first (`physics.teleport`), beside the thing.
   *
   * @param thing The thing, or its index.
   * @returns Nothing.
   */
  getOff(thing: WorldThing | number): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    requireRuntime().commands.thing('ride', index, 0, 0, 0);
  },

  /**
   * How a thing that drives is driven for this game: its handling for the engine's own
   * driving layer (the launch, the grip, the turn: on the authority the layer then runs
   * under `drive`'s wishes as a page's racing game runs it) and the conditions the game's
   * rules set. The handling and the conditions given before are kept for the thing, so a
   * call changes what it names; the timed effects (a boost, oil, a power cut) and the place
   * happen once, in the call that gives them. A thing never given a handling drives on the
   * physics' own controller alone.
   *
   * @param thing The thing, or its index.
   * @param tuning What changes: the handling, the surface's grip (1 asphalt), `balanced`
   *   (held upright by its rider), `playerDriven`, `mayReverse`, a boost or oil or a power
   *   cut with its seconds, a place with its heading.
   * @returns Nothing.
   *
   * @example
   * ```ts
   * things.tune(bike, { handling: { topSpeed: 34, zeroToTwenty: 2, turnLow: 1.7, turnHigh: 0.62, grip: 7, slideGrip: 0.45 } });
   * things.tune(bike, { surface: 0.85 });
   * things.tune(bike, { boost: 0.25, boostSeconds: 3 });
   * ```
   */
  tune(thing: WorldThing | number, tuning: Partial<MachineTuning>): void {
    const index = typeof thing === 'number' ? thing : thing.index;
    const rt = requireRuntime();
    const kept = rt.tuned.get(index) ?? {
      surface: 1,
      balanced: true,
      playerDriven: false,
      mayReverse: true,
      boost: 0,
      boostSeconds: 0,
      gripScale: 1,
      gripSeconds: 0,
      powerOffSeconds: 0,
    };
    if (tuning.handling !== undefined) kept.handling = { ...tuning.handling };
    if (tuning.surface !== undefined) kept.surface = tuning.surface;
    if (tuning.balanced !== undefined) kept.balanced = tuning.balanced;
    if (tuning.playerDriven !== undefined) kept.playerDriven = tuning.playerDriven;
    if (tuning.mayReverse !== undefined) kept.mayReverse = tuning.mayReverse;
    rt.tuned.set(index, kept);
    rt.commands.machine(index, {
      ...kept,
      boost: tuning.boost ?? 0,
      boostSeconds: tuning.boostSeconds ?? 0,
      gripScale: tuning.gripScale ?? 1,
      gripSeconds: tuning.gripSeconds ?? 0,
      powerOffSeconds: tuning.powerOffSeconds ?? 0,
      ...(tuning.place === undefined ? {} : { place: tuning.place }),
    });
  },

  /**
   * Where one of a thing's rider spots is now, in the world (`seat`, `gripLeft`,
   * `gripRight`, `footLeft`, `footRight`): a grip turns with the handlebars. The record is
   * reused by the next call.
   *
   * @param thing The thing.
   * @param name The spot's name.
   * @returns The spot's place, the way it faces and its up; null when the thing has no such spot.
   */
  spot(thing: WorldThing, name: string): WorldSpotNow | null {
    return spotOf(thing, name, SPOT);
  },
};
