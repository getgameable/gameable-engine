/**
 * From a world's record to the list a game asks questions of.
 *
 * The list is the SDK's `WorldList`: every thing, loose or fixed, with its
 * label, kind, box, stand point and where it is now. The loader keeps one and
 * moves its loose things as their bodies move; the same list, as JSON, is what
 * game code receives in the `loaded` event. Pure: tested in node.
 */
import { moveThing, type WorldList, type WorldThing } from '@gameable/sdk';

import type { Quadruple, WorldRecord, WorldThingRecord } from './format.js';
import { jointsOver, spotFrame } from './parts.js';
import { pieceRecord, piecesOf } from './pieces.js';

/**
 * A turn about y as a quaternion.
 *
 * @param degrees Degrees about y, counter-clockwise seen from above.
 * @returns The quaternion, xyzw.
 *
 * @example
 * ```ts
 * import { yawToQuaternion } from 'gameable/world';
 *
 * console.log(yawToQuaternion(180)); // [0, 1, 0, ~0]
 * ```
 */
export function yawToQuaternion(degrees: number): Quadruple {
  const half = (degrees * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * How a thing is turned as made: its whole turn when the package gives one, else its yaw.
 *
 * @param thing The thing's record.
 * @returns The quaternion, xyzw, of unit length.
 */
export function turnOf(thing: WorldThingRecord): Quadruple {
  const r = thing.placement.rotation;
  if (r === null) return yawToQuaternion(thing.placement.yaw);
  const length = Math.hypot(r[0], r[1], r[2], r[3]);
  return length < 1e-6
    ? [0, 0, 0, 1]
    : [r[0] / length, r[1] / length, r[2] / length, r[3] / length];
}

/**
 * The list a game asks questions of, from a world's record.
 *
 * @param record The record, from `readWorld`.
 * @param bodyOf The physics body the host gives each thing, by its place in the list; 0 for none.
 * @returns The list: the start, the walk limit, and every thing where the package put it.
 *
 * @example
 * ```ts
 * import { findThing } from 'gameable';
 * import { readWorld, worldListOf } from 'gameable/world';
 *
 * const list = worldListOf(readWorld(json));
 * console.log(findThing(list.things, 'the trunk')?.position);
 * ```
 */
export function worldListOf(
  record: WorldRecord,
  bodyOf: (index: number) => number = () => 0,
): WorldList {
  const { place } = record;
  // A thing in pieces is followed in the list by each of its pieces, a thing of its own that
  // is `away` until it comes off (`pieces.ts`); the package's own things keep their places.
  const pieces = piecesOf(record);
  const all = [
    ...record.things,
    ...pieces.map((piece) => {
      const whole = record.things[piece.thing];
      return pieceRecord(whole, whole.parts[piece.part]);
    }),
  ];
  const things: WorldThing[] = all.map((made, index) => {
    const [px, py, pz] = made.placement.position;
    const [qx, qy, qz, qw] = turnOf(made);
    const thing: WorldThing = {
      index,
      id: made.id,
      label: made.label,
      kind: made.kind,
      about: made.about,
      state: made.state,
      position: { x: px, y: py, z: pz },
      rotation: { x: qx, y: qy, z: qz, w: qw },
      size: { x: made.size[0], y: made.size[1], z: made.size[2] },
      min: { x: made.box.min[0], y: made.box.min[1], z: made.box.min[2] },
      max: { x: made.box.max[0], y: made.box.max[1], z: made.box.max[2] },
      stand:
        made.stand === null
          ? null
          : {
              x: made.stand.position[0],
              y: made.stand.position[1],
              z: made.stand.position[2],
              facing: made.stand.facing,
            },
      rests: made.rests,
      body: bodyOf(index),
      moved: false,
      joints: made.joints.map((joint) => ({
        id: joint.id,
        kind: joint.kind,
        min: joint.limits?.[0] ?? 0,
        max: joint.limits?.[1] ?? 0,
        free: joint.limits === null,
        rest: joint.rest,
        value: joint.rest,
        at: { x: joint.at[0], y: joint.at[1], z: joint.at[2] },
        axis: { x: joint.axis[0], y: joint.axis[1], z: joint.axis[2] },
      })),
      drives: made.vehicle !== null,
      rider: made.rider.map((spot) => {
        const { forward, up } = spotFrame(spot);
        return {
          name: spot.name,
          position: { x: spot.position[0], y: spot.position[1], z: spot.position[2] },
          forward: { x: forward[0], y: forward[1], z: forward[2] },
          up: { x: up[0], y: up[1], z: up[2] },
          joints: jointsOver(made.parts, made.joints, spot.part),
        };
      }),
    };
    // A loose thing's box follows its body from here on, so it starts as the same sum: its
    // size turned and put at its placement. A fixed thing keeps the box the package measured.
    if (made.state === 'loose') moveThing(thing, thing.position, thing.rotation, false);
    const piece = index - record.things.length;
    if (piece >= 0) {
      thing.pieceOf = pieces[piece].thing;
      thing.away = true;
    } else {
      const own = pieces.filter((one) => one.thing === index).map((one) => one.index);
      if (own.length > 0) thing.pieces = own;
    }
    return thing;
  });
  const walk = place.walk;
  return {
    version: 1,
    id: record.id,
    name: record.name,
    about: record.about,
    kind: record.kind,
    spawn: {
      x: place.spawn.position[0],
      y: place.spawn.position[1],
      z: place.spawn.position[2],
      facing: place.spawn.facing,
    },
    eyeHeight: place.eyeHeight,
    walk:
      walk.shape === 'radius'
        ? {
            shape: 'radius',
            centre: { x: walk.centre[0], y: walk.centre[1], z: walk.centre[2] },
            radius: walk.radius,
            fadeFrom: walk.fadeFrom,
          }
        : { shape: 'inside-collision', centre: { x: 0, y: 0, z: 0 }, radius: 0, fadeFrom: 0 },
    bounds:
      place.bounds === null
        ? null
        : {
            min: { x: place.bounds.min[0], y: place.bounds.min[1], z: place.bounds.min[2] },
            max: { x: place.bounds.max[0], y: place.bounds.max[1], z: place.bounds.max[2] },
          },
    things,
  };
}
