import { describe, expect, it } from 'vitest';

import { worldAssets } from './assets';
import { readWorld, WorldFormatError } from './format';
import { worldListOf } from './list';
import { spotOf } from '@gameable/sdk';

import {
  axleRise,
  controlValue,
  driveShare,
  jointMatrix,
  monowheelClear,
  jointsOver,
  orderParts,
  spotFrame,
  steerShown,
  travelFor,
  TUNED_BIKE,
  type WorldJointRecord,
} from './parts';

/**
 * Move a point by a matrix kept as three keeps it (column after column).
 *
 * @param m The matrix.
 * @param p The point.
 * @returns The moved point.
 */
function moved(m: ArrayLike<number>, p: readonly [number, number, number]): number[] {
  return [0, 1, 2].map(
    (r) => (m[r] ?? 0) * p[0] + (m[4 + r] ?? 0) * p[1] + (m[8 + r] ?? 0) * p[2] + (m[12 + r] ?? 0),
  );
}

/**
 * A world of kind object holding one bike with parts, as the maker writes it.
 *
 * @returns The record, as parsed JSON.
 */
function bike(): Record<string, unknown> {
  const part = (id: string, parent: string | null, joint: string | null): object => ({
    id,
    parent,
    joint,
    forms: {
      mesh: { file: 'things/bike/thing.glb', lite: 'things/bike/thing.lite.glb', node: id },
    },
    box: { min: [-0.5, 0, -1], max: [0.5, 1, 1] },
    body: { shape: 'hull', hull: `things/bike/parts/${id}.hull.glb`, mass: 10 },
  });
  return {
    version: 1,
    id: 'bike-world',
    kind: 'object',
    place: { forms: {}, use: null, collision: { shape: 'plane', height: 0 } },
    things: [
      {
        id: 'bike',
        label: 'motorbike',
        kind: 'vehicle',
        state: 'loose',
        placement: { position: [0, 0.01, -4.5], yaw: 0, scale: 1 },
        size: [1, 1, 2.5],
        forms: { mesh: { file: 'things/bike/thing.glb', lite: 'things/bike/thing.lite.glb' } },
        use: 'mesh',
        body: { kind: 'dynamic', shape: 'hull', hull: 'things/bike/hull.glb', mass: 350 },
        parts: [
          part('body', null, null),
          part('handlebars', 'body', 'steering'),
          part('front-arm', 'handlebars', 'front-travel'),
          part('front-wheel', 'front-arm', 'front-wheel-spin'),
          part('rear-arm', 'body', 'rear-travel'),
          part('rear-wheel', 'rear-arm', 'rear-wheel-spin'),
        ],
        joints: [
          {
            id: 'steering',
            kind: 'hinge',
            parent: 'body',
            child: 'handlebars',
            at: [0, 0.665, 0.514],
            axis: [0, 0.894, -0.447],
            limits: [-14, 14],
            rest: 0,
          },
          {
            id: 'front-travel',
            kind: 'hinge',
            parent: 'handlebars',
            child: 'front-arm',
            at: [0, 0.51, 0.604],
            axis: [-1, 0, 0],
            limits: [-5, 8],
            rest: 0,
          },
          {
            id: 'front-wheel-spin',
            kind: 'hinge',
            parent: 'front-arm',
            child: 'front-wheel',
            at: [0, 0.349, 0.917],
            axis: [1, 0, 0],
            limits: null,
            rest: 0,
          },
          {
            id: 'rear-travel',
            kind: 'hinge',
            parent: 'body',
            child: 'rear-arm',
            at: [0, 0.51, -0.638],
            axis: [1, 0, 0],
            limits: [-7, 10],
            rest: 0,
          },
          {
            id: 'rear-wheel-spin',
            kind: 'hinge',
            parent: 'rear-arm',
            child: 'rear-wheel',
            at: [0, 0.354, -0.912],
            axis: [2, 0, 0],
            limits: null,
            rest: 0,
          },
        ],
        rider: {
          seat: { part: 'body', position: [0, 0.806, -0.253], forward: [0, 0, 1], up: [0, 1, 0] },
          gripLeft: {
            part: 'handlebars',
            position: [0.42, 0.8, 0.31],
            along: [0.75, -0.02, -0.66],
            up: [0, 1, 0],
          },
          lost: { part: 'no-such-part', position: [0, 0, 0] },
        },
        vehicle: {
          kind: 'motorbike',
          mass: 350,
          wheelbase: 1.829,
          steeringLimit: 14,
          wheels: [
            {
              part: 'front-wheel',
              axle: [0, 0.349, 0.917],
              radius: 0.349,
              width: 0.332,
              spin: 'front-wheel-spin',
              travel: 'front-travel',
              steer: 'steering',
              driven: false,
              rise: { up: 0.045, down: 0.027 },
            },
            {
              part: 'rear-wheel',
              axle: [0, 0.354, -0.912],
              radius: 0.354,
              width: 0.332,
              spin: 'rear-wheel-spin',
              travel: 'rear-travel',
              steer: null,
              driven: true,
              rise: { up: 0.05, down: 0.032 },
            },
          ],
        },
      },
    ],
  };
}

describe('a joint', () => {
  it('turns right-handed about its axis through its place', () => {
    const lid = { kind: 'hinge', at: [0, 1, 0], axis: [1, 0, 0] } as const;
    const m = jointMatrix(lid, 90, new Float64Array(16));
    // The same sum the maker's check makes: a point one metre in front of the hinge goes down.
    const p = moved(m, [0, 1, 1]);
    expect(p[0]).toBeCloseTo(0, 9);
    expect(p[1]).toBeCloseTo(0, 9);
    expect(p[2]).toBeCloseTo(0, 9);
    // A point on the axis stays.
    expect(moved(m, [3, 1, 0])[0]).toBeCloseTo(3, 9);
    expect(moved(m, [3, 1, 0])[1]).toBeCloseTo(1, 9);
  });

  it('slides along its axis, whatever the axis measures', () => {
    const drawer = { kind: 'slide', at: [0, 0, 0], axis: [0, 0, 2] } as const;
    expect(moved(jointMatrix(drawer, 0.25, new Float64Array(16)), [1, 1, 1])).toEqual([1, 1, 1.25]);
  });

  it('is nothing at rest', () => {
    const m = jointMatrix({ kind: 'hinge', at: [0.2, 0.5, 0.6], axis: [0, 0.894, -0.447] }, 0, []);
    expect(Array.from(m).map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
  });
});

describe('a thing with moving parts', () => {
  it('is read with its parts, joints, rider and wheels, the axes made length 1', () => {
    const made = readWorld(bike()).things[0];
    expect(made.parts.map((part) => part.id)).toEqual([
      'body',
      'handlebars',
      'front-arm',
      'front-wheel',
      'rear-arm',
      'rear-wheel',
    ]);
    expect(made.parts[3]).toMatchObject({
      parent: 'front-arm',
      joint: 'front-wheel-spin',
      node: 'front-wheel',
    });
    expect(made.joints[4].axis).toEqual([1, 0, 0]);
    expect(made.joints[2].limits).toBeNull();
    expect(made.joints[0].limits).toEqual([-14, 14]);
    // A spot on a part that is not there is left out; the others are kept.
    expect(made.rider.map((spot) => spot.name)).toEqual(['seat', 'gripLeft']);
    expect(made.vehicle?.wheels[1]).toMatchObject({
      driven: true,
      steer: null,
      up: 0.05,
      down: 0.032,
    });
  });

  it('names what else turns with a wheel that steers on a joint of its own', () => {
    const doc = bike();
    const thing = (doc.things as Record<string, unknown>[])[0];
    const wheels = (thing.vehicle as { wheels: Record<string, unknown>[] }).wheels;
    // The handlebars follow the steering; a joint that is not there is left out.
    wheels[0].steerAlso = ['front-travel', 'no-such-joint'];
    const made = readWorld(doc).things[0];
    expect(made.vehicle?.wheels[0].steerAlso).toEqual(['front-travel']);
    // A wheel that says nothing has none.
    expect(made.vehicle?.wheels[1].steerAlso).toEqual([]);
  });

  it('is one piece when the record names no parts', () => {
    const doc = bike();
    const thing = (doc.things as Record<string, unknown>[])[0];
    delete thing.parts;
    const made = readWorld(doc).things[0];
    expect(made.parts).toEqual([]);
    expect(made.joints).toEqual([]);
    expect(made.vehicle).toBeNull();
  });

  it('is refused in plain words when its parts do not make one tree', () => {
    const doc = bike();
    const parts = (doc.things as { parts: { parent: string | null }[] }[])[0].parts;
    parts[4].parent = null;
    expect(() => readWorld(doc)).toThrow(WorldFormatError);
    expect(() => readWorld(doc)).toThrow(/exactly one root/);
    const other = bike();
    (other.things as { joints: { child: string }[] }[])[0].joints[0].child = 'sidecar';
    expect(() => readWorld(other)).toThrow(/names a part that is not there/);
  });

  it('orders the parts with every parent before its children', () => {
    const parts = [...readWorld(bike()).things[0].parts].reverse();
    const ordered = orderParts(parts).map((part) => part.id);
    expect(ordered.indexOf('body')).toBe(0);
    expect(ordered.indexOf('handlebars')).toBeLessThan(ordered.indexOf('front-arm'));
    expect(ordered.indexOf('front-arm')).toBeLessThan(ordered.indexOf('front-wheel'));
  });

  it('tells a game its joints and that it drives, and names its root part’s shape', () => {
    const record = readWorld(bike());
    const thing = worldListOf(record).things[0];
    expect(thing.drives).toBe(true);
    expect(thing.joints[0]).toMatchObject({
      id: 'steering',
      kind: 'hinge',
      min: -14,
      max: 14,
      free: false,
      rest: 0,
    });
    expect(thing.joints[2].free).toBe(true);
    expect(worldAssets(record).map((entry) => entry.id)).toContain('bike-world.bike.root-hull');
  });
});

describe('a wheel on its arm', () => {
  const made = readWorld(bike()).things[0];
  const travel: WorldJointRecord = made.joints[1];
  const axle = made.vehicle?.wheels[0].axle ?? [0, 0, 0];

  it('rises when its travel joint goes up, and the joint is found back from the rise', () => {
    expect(axleRise(travel, axle, 0)).toBeCloseTo(0, 9);
    expect(axleRise(travel, axle, 8)).toBeGreaterThan(0.04);
    expect(axleRise(travel, axle, -5)).toBeLessThan(-0.02);
    for (const degrees of [-4, -1, 0, 3, 7.5]) {
      expect(travelFor(travel, axle, axleRise(travel, axle, degrees))).toBeCloseTo(degrees, 4);
    }
  });

  it('stops at the joint’s limits', () => {
    expect(travelFor(travel, axle, 1)).toBe(8);
    expect(travelFor(travel, axle, -1)).toBe(-5);
  });
});

describe('a wheel that steers', () => {
  it('shows the whole turn when it has the room', () => {
    expect(steerShown({ limits: [-14, 14] }, 14, 9)).toBe(9);
    expect(steerShown({ limits: [-20, 20] }, 14, -14)).toBe(-14);
    expect(steerShown({ limits: null }, 14, 5)).toBe(5);
  });

  it('shows its share of the turn when it has less room than the thing steers by', () => {
    // A wheel inside a housing: 6 degrees of room on a thing that steers 18.
    expect(steerShown({ limits: [-6, 6] }, 18, 9)).toBeCloseTo(3, 9);
    expect(steerShown({ limits: [-6, 6] }, 18, -18)).toBeCloseTo(-6, 9);
    expect(steerShown({ limits: [-6, 6] }, 18, 0)).toBe(0);
    // More room one way than the other: each way reaches its own end.
    expect(steerShown({ limits: [-4, 8] }, 16, 16)).toBeCloseTo(8, 9);
    expect(steerShown({ limits: [-4, 8] }, 16, -16)).toBeCloseTo(-4, 9);
  });
});

describe("the engine's pull and the brakes' hold", () => {
  it('gives the bike the numbers were found on exactly its own, a model file a hair off its size too', () => {
    const { mass, drivenRadius, freeRadius } = TUNED_BIKE;
    expect(driveShare(mass, drivenRadius, true)).toBe(1);
    expect(driveShare(mass, freeRadius, false)).toBe(1);
    // The file that bike is drawn from stands 0.003 % under the record's size.
    expect(driveShare(mass, drivenRadius * 0.9999662654740866, true)).toBe(1);
    expect(driveShare(mass, freeRadius * 0.9999662654740866, false)).toBe(1);
    expect(TUNED_BIKE.torque * driveShare(mass, drivenRadius, true)).toBe(180);
    expect(TUNED_BIKE.brakeFree * driveShare(mass, freeRadius, false)).toBe(800);
    expect(TUNED_BIKE.brakeDriven * driveShare(mass, drivenRadius, true)).toBe(400);
  });

  it('never gives a lighter thing less than that bike has', () => {
    // 300 kg on wheels of 0.389 m: 0.94 by weight and wheel, kept at 1.
    expect(driveShare(300, 0.3889, true)).toBe(1);
    expect(driveShare(300, 0.3882, false)).toBe(1);
    expect(driveShare(60, 0.2, true)).toBe(1);
  });

  it('gives a heavy thing on tall wheels more, by its weight and by that wheel', () => {
    // 800 kg on wheels of 0.59 m: 3.8 times the pull, and each brake by its own wheel.
    expect(driveShare(800, 0.5895, true)).toBeCloseTo((800 / 350) * (0.5895 / 0.3536), 12);
    expect(TUNED_BIKE.torque * driveShare(800, 0.5895, true)).toBeCloseTo(685.9, 1);
    expect(TUNED_BIKE.brakeFree * driveShare(800, 0.5862, false)).toBeCloseTo(3069.6, 1);
    expect(driveShare(700, 0.3536, true)).toBe(2);
  });
});

describe('where a rider meets a thing', () => {
  const record = readWorld(bike());
  const made = record.things[0];

  it('gives each spot its own frame: forward, up and left, square to each other', () => {
    const seat = spotFrame(made.rider[0]);
    expect(seat.forward).toEqual([0, 0, 1]);
    expect(seat.up).toEqual([0, 1, 0]);
    expect(seat.left).toEqual([1, 0, 0]);
    // A grip says which way its bar runs: its left is along the bar, its forward the way the
    // knuckles point (square to the bar, so a bar swept back turns the hand outward).
    const grip = spotFrame(made.rider[1]);
    expect(grip.left[0]).toBeGreaterThan(0.7);
    expect(grip.left[2]).toBeLessThan(-0.6);
    expect(grip.forward[2]).toBeGreaterThan(0.7);
    expect(grip.forward[0]).toBeGreaterThan(0.6);
    const dot = (a: readonly number[], b: readonly number[]): number =>
      (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
    expect(dot(grip.forward, grip.up)).toBeCloseTo(0, 9);
    expect(dot(grip.forward, grip.left)).toBeCloseTo(0, 9);
    expect(dot(grip.up, grip.left)).toBeCloseTo(0, 9);
    // The right grip's bar runs the other way; its left is still the thing's left.
    const right = spotFrame({ ...made.rider[1], along: [-0.75, -0.02, -0.66] });
    expect(right.left[0]).toBeGreaterThan(0.7);
    expect(right.forward[0]).toBeLessThan(-0.6);
    expect(right.forward[2]).toBeGreaterThan(0.7);
  });

  it('knows which joints move a part, the nearest first', () => {
    expect(jointsOver(made.parts, made.joints, 'body')).toEqual([]);
    expect(jointsOver(made.parts, made.joints, 'handlebars')).toEqual([0]);
    expect(jointsOver(made.parts, made.joints, 'front-wheel')).toEqual([2, 1, 0]);
    expect(jointsOver(made.parts, made.joints, 'no-such-part')).toEqual([]);
  });

  it('hands game code the spots and what moves them, and a grip turns with the steering', () => {
    const thing = worldListOf(record).things[0];
    expect(thing.rider.map((spot) => spot.name)).toEqual(['seat', 'gripLeft']);
    expect(thing.rider[1].joints).toEqual([0]);
    expect(thing.joints[0]).toMatchObject({ value: 0, at: { x: 0, y: 0.665, z: 0.514 } });
    const out = {
      position: { x: 0, y: 0, z: 0 },
      forward: { x: 0, y: 0, z: 0 },
      up: { x: 0, y: 0, z: 0 },
    };
    const before = { ...(spotOf(thing, 'gripLeft', out)?.position ?? out.position) };
    expect(before.x).toBeCloseTo(thing.position.x + 0.42, 6);
    // The same sum as the loader's own: the spot through the joint's matrix.
    thing.joints[0].value = 14;
    const turned = spotOf(thing, 'gripLeft', out)?.position ?? out.position;
    const m = jointMatrix(made.joints[0], 14, new Float64Array(16));
    const want = moved(m, [0.42, 0.8, 0.31]);
    expect(turned.x - thing.position.x).toBeCloseTo(want[0] ?? 0, 6);
    expect(turned.y - thing.position.y).toBeCloseTo(want[1] ?? 0, 6);
    expect(turned.z - thing.position.z).toBeCloseTo(want[2] ?? 0, 6);
    // To the left, the left grip comes back toward the rider.
    expect(turned.z).toBeLessThan(before.z - 0.05);
  });
});

/**
 * A world of kind object holding one monowheel, as the maker writes it: a frame, the great
 * ring that turns round it, and two levers the rider works.
 *
 * @returns The record, as parsed JSON.
 */
function monowheel(): Record<string, unknown> {
  const part = (id: string, parent: string | null, joint: string | null): object => ({
    id,
    parent,
    joint,
    forms: {
      mesh: { file: 'things/mono/thing.glb', lite: 'things/mono/thing.lite.glb', node: id },
    },
    box: { min: [-0.3, 0, -0.95], max: [0.3, 1.9, 0.95] },
    body: { shape: 'hull', hull: `things/mono/parts/${id}.hull.glb`, mass: 10 },
  });
  const lever = (id: string, x: number): object => ({
    id,
    kind: 'hinge',
    parent: 'body',
    child: id,
    at: [x, 0.6, 0.3],
    axis: [1, 0, 0],
    limits: [-14, 14],
    rest: 0,
  });
  return {
    version: 1,
    id: 'mono-world',
    kind: 'object',
    place: { forms: {}, use: null, collision: { shape: 'plane', height: 0 } },
    things: [
      {
        id: 'mono',
        label: 'monowheel',
        kind: 'vehicle',
        state: 'loose',
        placement: { position: [0, 0.01, -4], yaw: 0, scale: 1 },
        size: [0.6, 1.9, 1.9],
        forms: { mesh: { file: 'things/mono/thing.glb', lite: 'things/mono/thing.lite.glb' } },
        use: 'mesh',
        body: { kind: 'dynamic', shape: 'hull', hull: 'things/mono/hull.glb', mass: 300 },
        parts: [
          part('body', null, null),
          part('ring', 'body', 'ring-spin'),
          part('left-lever', 'body', 'left-lever'),
          part('right-lever', 'body', 'right-lever'),
        ],
        joints: [
          {
            id: 'ring-spin',
            kind: 'hinge',
            parent: 'body',
            child: 'ring',
            at: [0, 0.95, 0],
            axis: [1, 0, 0],
            limits: null,
            rest: 0,
          },
          lever('left-lever', 0.25),
          lever('right-lever', -0.25),
        ],
        rider: {
          seat: {
            part: 'body',
            position: [0, 0.5, -0.3],
            forward: [0, 0.34, 0.94],
            up: [0, 0.94, -0.34],
          },
          gripLeft: {
            part: 'left-lever',
            position: [0.25, 0.95, 0.35],
            along: [1, 0, 0],
            up: [0, 1, 0],
          },
          gripRight: {
            part: 'right-lever',
            position: [-0.25, 0.95, 0.35],
            along: [-1, 0, 0],
            up: [0, 1, 0],
          },
        },
        vehicle: {
          kind: 'monowheel',
          mass: 300,
          wheelbase: 0,
          steeringLimit: 0,
          lean: 30,
          wheels: [
            {
              part: 'ring',
              axle: [0, 0.95, 0],
              radius: 0.95,
              width: 0.45,
              spin: 'ring-spin',
              travel: null,
              steer: null,
              driven: true,
              rise: { up: 0.02, down: 0.02 },
            },
          ],
          controls: [
            { joint: 'left-lever', steer: 12, throttle: 5, brake: -6 },
            { joint: 'right-lever', steer: -12, throttle: 5, brake: -6 },
            { joint: 'no-such-joint', steer: 1, throttle: 1, brake: 1 },
          ],
        },
      },
    ],
  };
}

describe('a monowheel', () => {
  const record = readWorld(monowheel());
  const made = record.things[0];

  it('reads as a vehicle of its own kind: one wheel, how far it leans, and the parts the rider works', () => {
    expect(made.vehicle?.kind).toBe('monowheel');
    expect(made.vehicle?.wheels).toHaveLength(1);
    expect(made.vehicle?.wheels[0]).toMatchObject({
      part: 'ring',
      spin: 'ring-spin',
      travel: null,
      steer: null,
      driven: true,
    });
    expect(made.vehicle?.lean).toBe(30);
    // A control that names a joint that is not there is left out.
    expect(made.vehicle?.controls.map((control) => control.joint)).toEqual([
      'left-lever',
      'right-lever',
    ]);
    expect(worldListOf(record).things[0].drives).toBe(true);
    // Its body in the physics is its whole shape: that file is among its assets.
    expect(worldAssets(record).map((entry) => entry.id)).toContain('mono-world.mono.hull');
  });

  it('a motorbike reads as before: no controls, and its lean left to its kind', () => {
    const vehicle = readWorld(bike()).things[0].vehicle;
    expect(vehicle?.kind).toBe('motorbike');
    expect(vehicle?.controls).toEqual([]);
    expect(vehicle?.lean).toBe(0);
  });

  it('reads how much of a tyre stands flat: all of it unless the record says, never under a fifth', () => {
    expect(readWorld(bike()).things[0].vehicle?.tread).toBe(1);
    const treaded = (tread: number): number | undefined => {
      const world = bike() as { things: { vehicle: { tread?: number } }[] };
      world.things[0].vehicle.tread = tread;
      return readWorld(world).things[0].vehicle?.tread;
    };
    expect(treaded(0.7)).toBe(0.7);
    expect(treaded(0.05)).toBe(0.2);
    expect(treaded(3)).toBe(1);
  });

  it('moves a lever by what the rider asks, inside the lever’s limits', () => {
    const controls = made.vehicle?.controls ?? [];
    const [left, right] = controls;
    const leftJoint = made.joints[1];
    const rightJoint = made.joints[2];
    expect(controlValue(left, leftJoint, 0, 0, 0)).toBe(0);
    // Steering to the right pushes the left lever forward and pulls the right one back.
    expect(controlValue(left, leftJoint, 0, 1, 0)).toBe(12);
    expect(controlValue(right, rightJoint, 0, 1, 0)).toBe(-12);
    // The throttle moves both the same way; together with a turn the lever stops at its limit.
    expect(controlValue(left, leftJoint, 1, 0, 0)).toBe(5);
    expect(controlValue(left, leftJoint, 1, 1, 0)).toBe(14);
    expect(controlValue(right, rightJoint, 0, 0, 1)).toBe(-6);
  });

  it('carries a grip with its lever', () => {
    expect(jointsOver(made.parts, made.joints, 'left-lever')).toEqual([1]);
    const m = jointMatrix(made.joints[1], 12, new Float64Array(16));
    const grip = moved(m, [0.25, 0.95, 0.35]);
    // The lever turns about its pivot below the grip: the grip goes forward and a little down.
    expect(grip[2]).toBeGreaterThan(0.35 + 0.05);
    expect(grip[1]).toBeLessThan(0.95);
  });
});

describe("a monowheel's body over the ground", () => {
  const edge = 0.2;
  const give = 0.05;
  // How high a point of the body is once it has leaned, turning about the middle of the round edge of its tyre.
  const leaned = (side: number, up: number, lean: number): number =>
    edge + (up - edge) * Math.cos(lean) - side * Math.sin(lean);

  it('keeps a point by the give of its tyre off the ground four degrees past its most lean', () => {
    for (const degrees of [30, 47, 55]) {
      const lean = (degrees * Math.PI) / 180;
      for (const side of [0, 0.1, 0.2, 0.37, 0.6]) {
        const up = monowheelClear(side, lean, edge, give);
        const said = `${String(degrees)} degrees, ${String(side)} m out`;
        expect(leaned(side, up, lean + (4 * Math.PI) / 180), said).toBeCloseTo(give, 9);
        // Outside the tyre's own width that is more room at the most lean itself.
        if (side > edge) expect(leaned(side, up, lean), said).toBeGreaterThan(give);
        // The same either side of the wheel.
        expect(monowheelClear(-side, lean, edge, give)).toBeCloseTo(up, 12);
      }
    }
  });

  it('asks more height further out and at a deeper lean', () => {
    const lean = (47 * Math.PI) / 180;
    expect(monowheelClear(0.37, lean, edge, give)).toBeGreaterThan(
      monowheelClear(0.2, lean, edge, give),
    );
    expect(monowheelClear(0.37, lean, edge, give)).toBeGreaterThan(
      monowheelClear(0.37, (30 * Math.PI) / 180, edge, give),
    );
    // 0.37 m out at 47 degrees on a tyre 0.4 m wide: 0.42 m up.
    expect(monowheelClear(0.37, lean, edge, give)).toBeCloseTo(0.418, 2);
  });
});
