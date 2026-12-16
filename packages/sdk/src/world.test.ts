import { describe, expect, it } from 'vitest';

import { defineGame } from './defineGame';
import { BODY_STRIDE } from './packing';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import type { GameEvent, ThingCmd } from './types';
import {
  findThing,
  findThings,
  limitWalk,
  moveThing,
  readWorldList,
  spotOf,
  standFor,
  things,
  thingsNear,
  type WorldJoint,
  type WorldList,
  type WorldSpotNow,
  type WorldThing,
} from './world';

/**
 * A joint of a list, the fields a test does not care about filled in.
 *
 * @param part What the test says of it.
 * @returns The joint.
 */
function joint(part: Partial<WorldJoint> & { id: string }): WorldJoint {
  return {
    kind: 'hinge',
    min: 0,
    max: 0,
    free: false,
    rest: 0,
    value: 0,
    at: { x: 0, y: 0, z: 0 },
    axis: { x: 0, y: 1, z: 0 },
    ...part,
  };
}

/**
 * One thing of a list, the fields a test does not care about filled in.
 *
 * @param index
 * @param part
 */
function thing(index: number, part: Partial<WorldThing> & { label: string }): WorldThing {
  return {
    index,
    id: part.label.replaceAll(' ', '-'),
    kind: '',
    about: '',
    state: 'loose',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    size: { x: 1, y: 1, z: 1 },
    min: { x: -0.5, y: 0, z: -0.5 },
    max: { x: 0.5, y: 1, z: 0.5 },
    stand: null,
    rests: 'floor',
    body: 0,
    moved: false,
    joints: [],
    drives: false,
    rider: [],
    ...part,
  };
}

/** An attic: a trunk, a hat box, a round window and a wardrobe. */
function attic(): WorldList {
  const list: WorldList = {
    version: 1,
    id: 'forgotten-attic',
    name: 'Forgotten attic',
    about: '',
    kind: 'room',
    spawn: { x: 0, y: 0, z: 0, facing: 180 },
    eyeHeight: 1.6,
    walk: { shape: 'inside-collision', centre: { x: 0, y: 0, z: 0 }, radius: 0, fadeFrom: 0 },
    bounds: null,
    things: [
      thing(0, {
        label: 'steamer trunk',
        kind: 'chest',
        about: 'Large travel trunk in dark worn leather with rusted iron bands.',
        size: { x: 1, y: 0.6, z: 0.5 },
        position: { x: -2, y: 0, z: -2.5 },
        min: { x: -2.5, y: 0, z: -2.75 },
        max: { x: -1.5, y: 0.6, z: -2.25 },
        stand: { x: -2, y: 0, z: -1.5, facing: 180 },
        body: 1_100_001,
      }),
      thing(1, {
        label: 'hat box',
        kind: 'box',
        about: 'Round hat box, faded teal.',
        position: { x: 2, y: 0, z: -2.5 },
        min: { x: 1.8, y: 0, z: -2.7 },
        max: { x: 2.2, y: 0.22, z: -2.3 },
      }),
      thing(2, {
        label: 'window',
        id: 'round-window',
        kind: 'window',
        state: 'fixed',
        min: { x: -0.8, y: 0.9, z: -6 },
        max: { x: 0.8, y: 2.5, z: -5.9 },
      }),
      thing(3, {
        label: 'wardrobe',
        kind: 'wardrobe',
        state: 'fixed',
        min: { x: -3, y: 0, z: -4.4 },
        max: { x: -2.4, y: 2.1, z: -2 },
        stand: { x: -1.7, y: 0, z: -3.2, facing: 270 },
      }),
    ],
  };
  return list;
}

describe('finding a thing by words', () => {
  it('finds "the trunk", "walk to the round window" and a kind', () => {
    const { things: all } = attic();
    expect(findThing(all, 'the trunk')?.label).toBe('steamer trunk');
    expect(findThing(all, 'walk to the round window')?.label).toBe('window');
    expect(findThing(all, 'a chest')?.label).toBe('steamer trunk');
    expect(findThing(all, 'trunks')?.label).toBe('steamer trunk');
    expect(findThing(all, 'the piano')).toBeNull();
    expect(findThing(all, 'the')).toBeNull();
  });

  it('ranks the whole label over a shared word, and words about a thing last', () => {
    const { things: all } = attic();
    expect(findThings(all, 'box').map((t) => t.label)).toEqual(['hat box']);
    expect(findThings(all, 'hat box')[0]?.label).toBe('hat box');
    // "leather" is only in what is said about the trunk.
    expect(findThings(all, 'leather').map((t) => t.label)).toEqual(['steamer trunk']);
  });
});

describe('what is near a point', () => {
  it('answers the nearest first, by each thing’s box', () => {
    const { things: all } = attic();
    const near = thingsNear(all, { x: -2, y: 0, z: -2 }, 1.5);
    expect(near.map((t) => t.label)).toEqual(['steamer trunk', 'wardrobe']);
    expect(thingsNear(all, { x: 0, y: 0, z: 3 }, 1)).toEqual([]);
    // Inside a box is distance zero.
    expect(thingsNear(all, { x: 2, y: 0.1, z: -2.5 }, 0.01)[0]?.label).toBe('hat box');
    // The array it is given is reused.
    const out: WorldThing[] = [];
    expect(thingsNear(all, { x: 2, y: 0, z: -2 }, 1, out)).toBe(out);
  });
});

describe('where to stand for a thing', () => {
  it('uses the package’s spot while the thing is where it was made', () => {
    const { things: all } = attic();
    expect(standFor(all[3])).toEqual({ x: -1.7, y: 0, z: -3.2, facing: 270 });
  });

  it('stands beside a thing with no spot, facing it', () => {
    const { things: all } = attic();
    const spot = standFor(all[1]);
    // On its +z side, a step back from the box, looking toward -z (180 degrees).
    expect(spot.x).toBeCloseTo(2);
    expect(spot.z).toBeCloseTo(-2.3 + 0.45);
    expect(spot.facing).toBeCloseTo(180);
  });

  it('stands on the asker’s side when told where the asker is', () => {
    const { things: all } = attic();
    const spot = standFor(all[1], { x: 5, y: 0, z: -2.5 });
    expect(spot.x).toBeCloseTo(2.2 + 0.45);
    expect(spot.z).toBeCloseTo(-2.5);
    // Looking toward -x: 270 degrees.
    expect(spot.facing).toBeCloseTo(270);
  });

  it('carries the package’s side along with a thing that has moved', () => {
    const { things: all } = attic();
    const trunk = all[0];
    moveThing(trunk, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
    expect(trunk.moved).toBe(true);
    const spot = standFor(trunk);
    expect(spot.x).toBeCloseTo(0);
    expect(spot.z).toBeCloseTo(0.25 + 0.45);
    expect(spot.facing).toBeCloseTo(180);
  });
});

describe('moving a thing', () => {
  it('puts its box round where it is now, turned', () => {
    const trunk = attic().things[0];
    // A quarter turn about y: one metre wide becomes one metre deep.
    moveThing(trunk, { x: 1, y: 0.2, z: 1 }, { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 });
    expect(trunk.min.x).toBeCloseTo(0.75);
    expect(trunk.max.x).toBeCloseTo(1.25);
    expect(trunk.min.z).toBeCloseTo(0.5);
    expect(trunk.max.z).toBeCloseTo(1.5);
    expect(trunk.min.y).toBeCloseTo(0.2);
    expect(trunk.max.y).toBeCloseTo(0.8);
    // Knocked onto its side (a quarter turn about z): its base is no longer underneath.
    moveThing(trunk, { x: 0, y: 0.5, z: 0 }, { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 });
    expect(trunk.max.y - trunk.min.y).toBeCloseTo(1);
    expect(trunk.max.x - trunk.min.x).toBeCloseTo(0.6);
  });
});

describe('the walk limit', () => {
  it('leaves a room alone: its walls do the stopping', () => {
    const velocity = { x: 3, y: 0, z: 0 };
    limitWalk(attic().walk, 100, 0, velocity);
    expect(velocity.x).toBe(3);
  });

  it('slows a walker through an open place’s soft edge and stops it at the radius', () => {
    const walk = {
      shape: 'radius',
      centre: { x: 0, y: 0, z: 0 },
      radius: 14,
      fadeFrom: 11,
    } as const;
    const inside = { x: 2, y: 0, z: 0 };
    limitWalk(walk, 5, 0, inside);
    expect(inside.x).toBe(2);
    const half = { x: 2, y: 0, z: 0 };
    limitWalk(walk, 12.5, 0, half);
    expect(half.x).toBeCloseTo(1);
    const edge = { x: 2, y: 0, z: 1 };
    limitWalk(walk, 14, 0, edge);
    expect(edge.x).toBeCloseTo(0);
    // Along the edge is never slowed, and walking back in is free.
    expect(edge.z).toBe(1);
    const back = { x: -2, y: 0, z: 0 };
    limitWalk(walk, 13, 0, back);
    expect(back.x).toBe(-2);
    // Past the edge the walker is eased back in.
    const past = { x: 0, y: 0, z: 0 };
    limitWalk(walk, 15, 0, past);
    expect(past.x).toBeLessThan(0);
  });
});

describe('the list as JSON', () => {
  it('reads back what was written, and refuses a newer format', () => {
    const list = attic();
    expect(readWorldList(JSON.stringify(list))).toEqual(list);
    expect(() => readWorldList(JSON.stringify({ ...list, version: 2 }))).toThrow(/format 2/);
    expect(() => readWorldList('{}')).toThrow(/not a world list/);
  });
});

describe('the things facade', () => {
  /**
   * A `world-event` as the host sends it.
   *
   * @param kind
   * @param part
   */
  function event(kind: 'loaded' | 'hit' | 'moved' | 'unloaded', part: object = {}): GameEvent {
    return {
      tag: 'world-event',
      val: {
        kind,
        thing: 0,
        text: '',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        strength: 0,
        ...part,
      },
    };
  }

  it('answers from the list the host handed over, and follows a thing that moves', () => {
    const seen: string[] = [];
    let ask: (() => void) | null = null;
    const game = defineGame({
      systems: [
        () => {
          ask?.();
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());

    ask = () =>
      seen.push(`${String(things.all.length)} ${things.find('the trunk')?.label ?? 'none'}`);
    guest.tick(stubFrame(0));
    guest.tick({ ...stubFrame(1), events: [event('loaded', { text: JSON.stringify(attic()) })] });
    expect(seen).toEqual(['0 none', '4 steamer trunk']);

    // The trunk is pushed across the room: the list says where it is now.
    ask = () => {
      const trunk = things.find('trunk');
      seen.push(
        `${String(trunk?.position.x)} ${String(trunk?.moved)} ${things.near({ x: 2, y: 0, z: 2 }, 1)[0]?.label ?? ''}`,
      );
    };
    guest.tick({
      ...stubFrame(2),
      events: [event('moved', { thing: 0, position: { x: 2, y: 0, z: 2 } })],
    });
    expect(seen[2]).toBe('2 true steamer trunk');

    ask = () => seen.push(things.world === null ? 'gone' : 'here');
    guest.tick({ ...stubFrame(3), events: [event('unloaded')] });
    expect(seen[3]).toBe('gone');
  });

  it('reads a loose thing at its base and refreshes its bounds from body telemetry', () => {
    const seen: (WorldThing | null)[] = [];
    const near: number[][] = [];
    const game = defineGame({
      systems: [
        () => {
          seen.push(things.find('the trunk'));
          near.push(things.near({ x: 10, y: 2, z: 6 }, 0.1).map((item) => item.index));
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());

    const bodies = new Float32Array(BODY_STRIDE);
    bodies.set([1_100_001, 10, 2, 6, 0, 0, Math.SQRT1_2, Math.SQRT1_2, 3]);
    guest.tick({
      ...stubFrame(0),
      events: [event('loaded', { text: JSON.stringify(attic()) })],
      bodies,
    });

    expect(seen[0]?.position.x).toBeCloseTo(10.3);
    expect(seen[0]?.min.x).toBeCloseTo(9.7);
    expect(seen[0]?.max.x).toBeCloseTo(10.3);
    expect(seen[0]?.velocity?.x).toBe(3);
    expect(near).toEqual([[0]]);
  });

  it('asks the host to push, move and put back a thing, by its place in the list', () => {
    let frame = 0;
    const game = defineGame({
      systems: [
        () => {
          if (frame !== 1) return;
          const trunk = things.find('the trunk');
          if (trunk === null) return;
          things.push(trunk, 0, 0, -40);
          things.move(1, 1, 0, 2);
          things.reset(trunk);
          things.reset();
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    guest.tick({ ...stubFrame(0), events: [event('loaded', { text: JSON.stringify(attic()) })] });
    frame = 1;
    const asked: ThingCmd[] = [];
    for (const c of guest.tick(stubFrame(1)).commands) {
      if (c.tag === 'thing') asked.push({ ...c.val, vector: { ...c.val.vector } });
    }
    expect(asked).toEqual([
      { action: 'push', thing: 0, vector: { x: 0, y: 0, z: -40 } },
      { action: 'move', thing: 1, vector: { x: 1, y: 0, z: 2 } },
      { action: 'reset', thing: 0, vector: { x: 0, y: 0, z: 0 } },
      { action: 'reset-all', thing: 0, vector: { x: 0, y: 0, z: 0 } },
    ]);
  });

  it('asks the host to set a joint by its name and to drive a thing that drives', () => {
    let frame = 0;
    let seen: WorldThing | null = null;
    const game = defineGame({
      systems: [
        () => {
          if (frame !== 1) return;
          const bike = things.all[0];
          seen = bike;
          things.joint(bike, 'steering', 10);
          things.joint(bike, 1, -3);
          things.joint(bike, 'no-such-joint', 5);
          things.drive(bike, 1, -0.5, 0.25);
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    const list = attic();
    list.things[0] = thing(0, {
      label: 'motorbike',
      drives: true,
      joints: [
        joint({ id: 'front-travel', min: -5, max: 8 }),
        joint({ id: 'front-wheel-spin', free: true }),
        joint({ id: 'steering', min: -14, max: 14 }),
      ],
    });
    guest.tick({ ...stubFrame(0), events: [event('loaded', { text: JSON.stringify(list) })] });
    frame = 1;
    const asked: ThingCmd[] = [];
    for (const c of guest.tick(stubFrame(1)).commands) {
      if (c.tag === 'thing') asked.push({ ...c.val, vector: { ...c.val.vector } });
    }
    expect((seen as WorldThing | null)?.drives).toBe(true);
    expect((seen as WorldThing | null)?.joints[2]?.max).toBe(14);
    expect(asked).toEqual([
      { action: 'joint', thing: 0, vector: { x: 2, y: 10, z: 0 } },
      { action: 'joint', thing: 0, vector: { x: 1, y: -3, z: 0 } },
      { action: 'drive', thing: 0, vector: { x: -0.5, y: 0.25, z: 1 } },
    ]);
  });
});

describe('a rider on a thing', () => {
  /** A bike a metre long: a seat on its body, a grip on handlebars that turn about up. */
  function bike(): WorldThing {
    return thing(0, {
      label: 'motorbike',
      drives: true,
      joints: [
        joint({ id: 'steering', min: -14, max: 14, at: { x: 0, y: 0.7, z: 0.5 } }),
        joint({ id: 'front-travel', min: -5, max: 8, axis: { x: 1, y: 0, z: 0 } }),
      ],
      rider: [
        {
          name: 'seat',
          position: { x: 0, y: 0.8, z: -0.25 },
          forward: { x: 0, y: 0, z: 1 },
          up: { x: 0, y: 1, z: 0 },
          joints: [],
        },
        {
          name: 'gripLeft',
          position: { x: 0.4, y: 0.8, z: 0.5 },
          forward: { x: 0, y: 0, z: 1 },
          up: { x: 0, y: 1, z: 0 },
          joints: [0],
        },
      ],
    });
  }
  const said = (kind: 'loaded' | 'joint', part: object = {}): GameEvent => ({
    tag: 'world-event',
    val: {
      kind,
      thing: 0,
      text: '',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      strength: 0,
      ...part,
    },
  });
  const now = (): WorldSpotNow => ({
    position: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: 0 },
    up: { x: 0, y: 0, z: 0 },
  });

  it('finds a spot where the thing is and how it is turned', () => {
    const made = bike();
    const seat = spotOf(made, 'seat', now());
    expect(seat?.position).toEqual({ x: 0, y: 0.8, z: -0.25 });
    // a quarter turn to the left about up, three metres along x
    const h = Math.SQRT1_2;
    moveThing(made, { x: 3, y: 0, z: 0 }, { x: 0, y: h, z: 0, w: h });
    const turned = spotOf(made, 'seat', now());
    expect(turned?.position.x).toBeCloseTo(2.75, 6);
    expect(turned?.position.y).toBeCloseTo(0.8, 6);
    expect(turned?.position.z).toBeCloseTo(0, 6);
    expect(turned?.forward.x).toBeCloseTo(1, 6);
    expect(turned?.forward.z).toBeCloseTo(0, 6);
    expect(spotOf(made, 'no-such-spot', now())).toBeNull();
  });

  it('turns a grip with the handlebars, by the value the joint stands at', () => {
    const made = bike();
    made.joints[0].value = 90; // far past a real limit, for round numbers
    const grip = spotOf(made, 'gripLeft', now());
    // 0.4 m to the left of the axis at (0, 0.5): a quarter turn to the left puts it 0.4 m behind
    expect(grip?.position.x).toBeCloseTo(0, 6);
    expect(grip?.position.y).toBeCloseTo(0.8, 6);
    expect(grip?.position.z).toBeCloseTo(0.1, 6);
    expect(grip?.forward.x).toBeCloseTo(1, 6);
    // the seat is on the body: the steering does not move it
    expect(spotOf(made, 'seat', now())?.position).toEqual({ x: 0, y: 0.8, z: -0.25 });
  });

  it('hears where a joint stands, and asks for a character to get on and off', () => {
    let frame = 0;
    let steering = Number.NaN;
    let gripZ = Number.NaN;
    const game = defineGame({
      systems: [
        () => {
          const made = things.all[0] as WorldThing | undefined;
          if (made === undefined) return;
          steering = made.joints[0].value;
          gripZ = things.spot(made, 'gripLeft')?.position.z ?? Number.NaN;
          if (frame === 1) things.getOn(made, 7);
          if (frame === 2) things.getOff(made);
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    const list = attic();
    list.things[0] = bike();
    guest.tick({ ...stubFrame(0), events: [said('loaded', { text: JSON.stringify(list) })] });
    expect(steering).toBe(0);
    frame = 1;
    const asked: ThingCmd[] = [];
    const first = guest.tick({
      ...stubFrame(1),
      events: [said('joint', { thing: 0, position: { x: 0, y: 0, z: 0 }, strength: 90 })],
    });
    for (const c of first.commands) {
      if (c.tag === 'thing') asked.push({ ...c.val, vector: { ...c.val.vector } });
    }
    expect(steering).toBe(90);
    expect(gripZ).toBeCloseTo(0.1, 6);
    frame = 2;
    for (const c of guest.tick(stubFrame(2)).commands) {
      if (c.tag === 'thing') asked.push({ ...c.val, vector: { ...c.val.vector } });
    }
    expect(asked).toEqual([
      { action: 'ride', thing: 0, vector: { x: 7, y: 0, z: 0 } },
      { action: 'ride', thing: 0, vector: { x: 0, y: 0, z: 0 } },
    ]);
  });
});

describe('a thing in pieces, for game code', () => {
  const said = (kind: 'loaded' | 'broken' | 'mended', part: object = {}): GameEvent => ({
    tag: 'world-event',
    val: {
      kind,
      thing: 0,
      text: '',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      strength: 0,
      ...part,
    },
  });
  it('asks for a thing to break, hears what came off, and finds the pieces only then', () => {
    let frame = 0;
    let found: (string | null)[] = [];
    let away: (boolean | undefined)[] = [];
    let near: number[] = [];
    const game = defineGame({
      systems: [
        () => {
          const urn = things.all[0] as WorldThing | undefined;
          if (urn === undefined) return;
          found = [things.find('the bowl')?.label ?? null, things.find('urn')?.label ?? null];
          away = things.all.map((one) => one.away);
          near = things.near({ x: 0, y: 0, z: 0 }, 1).map((one) => one.index);
          if (frame === 1) things.breakApart(urn, 0, 1, 4);
          if (frame === 3) things.reset(things.all[2]);
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    const list = attic();
    list.things = [
      { ...thing(0, { label: 'stone urn' }), pieces: [1, 2] },
      { ...thing(1, { label: 'stone urn: pedestal' }), pieceOf: 0, away: true },
      { ...thing(2, { label: 'stone urn: bowl' }), pieceOf: 0, away: true },
    ];
    guest.tick({ ...stubFrame(0), events: [said('loaded', { text: JSON.stringify(list) })] });
    // Whole: the urn answers, its pieces do not.
    expect(found).toEqual([null, 'stone urn']);
    frame = 1;
    const asked: ThingCmd[] = [];
    for (const c of guest.tick(stubFrame(1)).commands) {
      if (c.tag === 'thing') asked.push({ ...c.val, vector: { ...c.val.vector } });
    }
    expect(asked).toEqual([{ action: 'break', thing: 0, vector: { x: 0, y: 1, z: 4 } }]);
    frame = 2;
    guest.tick({
      ...stubFrame(2),
      events: [said('broken', { thing: 0, text: '1,2', strength: 1 })],
    });
    // Broken: the pieces answer, the urn itself is gone.
    expect(found).toEqual(['stone urn: bowl', 'stone urn: pedestal']);
    expect(away).toEqual([true, false, false]);
    expect(near).toEqual([1, 2]);
    frame = 3;
    const back: ThingCmd[] = [];
    for (const c of guest.tick(stubFrame(3)).commands) {
      if (c.tag === 'thing') back.push({ ...c.val, vector: { ...c.val.vector } });
    }
    // Resetting a piece asks for it by its own place in the list; the host mends its thing.
    expect(back).toEqual([{ action: 'reset', thing: 2, vector: { x: 0, y: 0, z: 0 } }]);
    frame = 4;
    guest.tick({ ...stubFrame(4), events: [said('mended', { thing: 0 })] });
    expect(found).toEqual([null, 'stone urn']);
    expect(away).toEqual([false, true, true]);
    expect(near).toEqual([0]);
  });

  it('reads a list with pieces, and a list from before there were any', () => {
    const list = attic();
    list.things = [
      { ...thing(0, { label: 'stone urn' }), pieces: [1] },
      { ...thing(1, { label: 'stone urn: bowl' }), pieceOf: 0, away: true },
    ];
    list.things[0].joints = [joint({ id: 'pedestal-to-bowl', kind: 'break' })];
    const read = readWorldList(JSON.stringify(list));
    expect(read.things[0].pieces).toEqual([1]);
    expect(read.things[0].joints[0].kind).toBe('break');
    expect([read.things[1].pieceOf, read.things[1].away]).toEqual([0, true]);
    const old = readWorldList(JSON.stringify(attic()));
    expect([old.things[0].pieces, old.things[0].pieceOf, old.things[0].away]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
