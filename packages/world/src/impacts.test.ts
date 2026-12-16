import type { GameEvent, WorldList, WorldThing } from '@gameable/sdk';
import { describe, expect, it } from 'vitest';

import { createWorldBridge } from './bridge';
import { createMotionTracker, nextSound } from './impacts';
import type { WorldNotice, WorldRide, WorldService } from './module';

const DT = 1 / 60;

/**
 * Feed a tracker one thing's heights, a step each, and collect what it found.
 *
 * @param heights
 * @param tuning
 */
function run(heights: number[], tuning = {}): { hits: number[]; moves: number } {
  const tracker = createMotionTracker(1, tuning);
  const pose = new Float32Array([0, 0, 0, 0, 0, 0, 1]);
  const hits: number[] = [];
  let moves = 0;
  let now = 10;
  for (const y of heights) {
    pose[1] = y;
    const result = tracker.step(0, pose, 0, DT, now);
    if (result.hit > 0) hits.push(result.hit);
    if (result.moved) moves += 1;
    now += DT;
  }
  return { hits, moves };
}

/**
 * Heights of a thing falling from `from` under gravity until it lands on 0, then lying still.
 *
 * @param from
 * @param still
 */
function fall(from: number, still = 30): number[] {
  const out: number[] = [];
  let y = from;
  let v = 0;
  while (y > 0) {
    out.push(y);
    v -= 9.81 * DT;
    y += v * DT;
  }
  for (let i = 0; i < still; i += 1) out.push(0);
  return out;
}

describe('createMotionTracker', () => {
  it('hears nothing from a thing that lies still or falls freely', () => {
    expect(run(new Array<number>(120).fill(0.5))).toEqual({ hits: [], moves: 0 });
    const falling = fall(2, 0);
    expect(run(falling).hits).toEqual([]);
  });

  it('hears one knock when a thing lands, louder from higher', () => {
    const low = run(fall(0.2));
    const high = run(fall(1.5));
    expect(low.hits).toHaveLength(1);
    expect(high.hits).toHaveLength(1);
    expect(high.hits[0]).toBeGreaterThan(low.hits[0]);
    expect(high.hits[0]).toBeLessThanOrEqual(1);
  });

  it('never repeats like a machine gun: a rattle is one sound', () => {
    // Bouncing every third step for a second: sixty sudden changes, a handful of sounds at most.
    const rattle: number[] = [];
    for (let i = 0; i < 60; i += 1) rattle.push(i % 3 === 0 ? 0.05 : 0);
    const { hits } = run([...fall(1, 0), ...rattle]);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits.length).toBeLessThanOrEqual(2);
  });

  it('lets a harder knock through, and the same knock again once the first has receded', () => {
    const tracker = createMotionTracker(1);
    const pose = new Float32Array([0, 0, 0, 0, 0, 0, 1]);
    let now = 10;
    /** Stand still for `steps`, then jump the thing's speed by `kick` m/s; say what was heard. */
    const knock = (steps: number, kick: number): number => {
      let heard = 0;
      let v = 0;
      for (let i = 0; i < steps + 3; i += 1) {
        if (i === steps) v = kick;
        else if (i > steps) v = 0;
        pose[0] += v * DT;
        heard = Math.max(heard, tracker.step(0, pose, 0, DT, now).hit);
        now += DT;
      }
      return heard;
    };
    expect(knock(30, 1)).toBeGreaterThan(0);
    // Half a second on, the same knock is the rattle of the first: silent.
    expect(knock(30, 1)).toBe(0);
    // A knock twice as hard is a new one.
    expect(knock(30, 2.4)).toBeGreaterThan(0);
    // And two seconds of calm later a soft one sounds again.
    expect(knock(150, 1)).toBeGreaterThan(0);
  });

  it('keeps quiet while a thing settles after being put somewhere', () => {
    const tracker = createMotionTracker(1);
    const pose = new Float32Array([0, 0.3, 0, 0, 0, 0, 1]);
    tracker.placed(0, 0);
    let heard = 0;
    let now = 0;
    for (const y of fall(0.3)) {
      pose[1] = y;
      if (tracker.step(0, pose, 0, DT, now).hit > 0) heard += 1;
      now += DT;
    }
    expect(heard).toBe(0);
  });

  it('says a thing has moved once it rests somewhere new', () => {
    const slide: number[] = [];
    const tracker = createMotionTracker(1);
    const pose = new Float32Array([0, 0, 0, 0, 0, 0, 1]);
    let moves = 0;
    let now = 0;
    for (let i = 0; i < 90; i += 1) {
      // Slides 60 cm along x over half a second, then lies still.
      pose[0] = Math.min(0.6, i * 0.02);
      slide.push(pose[0]);
      if (tracker.step(0, pose, 0, DT, now).moved) moves += 1;
      now += DT;
    }
    expect(moves).toBeGreaterThanOrEqual(2);
    expect(moves).toBeLessThanOrEqual(4);
    // And nothing more once it has been reported where it lies.
    expect(tracker.step(0, pose, 0, DT, now + 1).moved).toBe(false);
  });
});

describe('nextSound', () => {
  it('never plays the same sound twice in a row', () => {
    for (let last = 0; last < 4; last += 1) {
      for (const random of [0, 0.3, 0.6, 0.99]) expect(nextSound(4, last, random)).not.toBe(last);
    }
    expect(nextSound(1, 0, 0.5)).toBe(0);
    expect(nextSound(0, -1, 0.5)).toBe(-1);
    expect(nextSound(3, -1, 0.99)).toBe(2);
  });
});

describe('createWorldBridge', () => {
  /** A stand-in world service that records what is asked of it. */
  function fake(): { world: WorldService; say: (notice: WorldNotice) => void; asked: string[] } {
    const trunk = {
      index: 0,
      state: 'loose',
      label: 'trunk',
      position: { x: 1, y: 0, z: -2 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    } as WorldThing;
    const wardrobe = { index: 1, state: 'fixed', label: 'wardrobe' } as WorldThing;
    const asked: string[] = [];
    let listener: ((notice: WorldNotice) => void) | null = null;
    const world = {
      current: null,
      things: [trunk, wardrobe],
      onNotice(cb: (notice: WorldNotice) => void) {
        listener = cb;
        return () => {
          listener = null;
        };
      },
      push: (thing: WorldThing, v: { x: number }) =>
        asked.push(`push ${thing.label} ${String(v.x)}`),
      move: (thing: WorldThing, v: { x: number }) =>
        asked.push(`move ${thing.label} ${String(v.x)}`),
      reset: (thing?: WorldThing) => asked.push(`reset ${thing?.label ?? 'all'}`),
    } as unknown as WorldService;
    return { world, say: (notice) => listener?.(notice), asked };
  }

  it('turns what the world does into events for the game', () => {
    const { world, say } = fake();
    const events: GameEvent[] = [];
    const bridge = createWorldBridge({ world, events });
    const list = { version: 1, id: 'attic', things: [] } as unknown as WorldList;
    say({ kind: 'loaded', thing: null, strength: 0, joint: 0, list });
    say({ kind: 'hit', thing: world.things[0], strength: 0.5, joint: 0, list: null });
    expect(events.map((event) => event.tag)).toEqual(['world-event', 'world-event']);
    const [loaded, hit] = events as Extract<GameEvent, { tag: 'world-event' }>[];
    expect(loaded.val.kind).toBe('loaded');
    expect(JSON.parse(loaded.val.text)).toMatchObject({ id: 'attic' });
    expect(hit.val).toMatchObject({
      kind: 'hit',
      thing: 0,
      strength: 0.5,
      position: { x: 1, y: 0, z: -2 },
    });
    bridge.dispose();
    say({ kind: 'unloaded', thing: null, strength: 0, joint: 0, list: null });
    expect(events).toHaveLength(2);
  });

  it('tells the game where a joint stands: which joint, and its value', () => {
    const { world, say } = fake();
    const events: GameEvent[] = [];
    createWorldBridge({ world, events });
    say({ kind: 'joint', thing: world.things[0], strength: -7.5, joint: 2, list: null });
    const [told] = events as Extract<GameEvent, { tag: 'world-event' }>[];
    expect(told.val).toMatchObject({ kind: 'joint', thing: 0, strength: -7.5 });
    expect(told.val.position.x).toBe(2);
  });

  it('sits a character on a thing when the game says so, and takes it off again', () => {
    const { world, say } = fake();
    const ride = { seat: {} } as unknown as WorldRide;
    (world as unknown as { rideOf: (thing: WorldThing) => WorldRide | null }).rideOf = (thing) =>
      thing.label === 'trunk' ? ride : null;
    const seated: string[] = [];
    const characters = {
      seat(entity: number, on: WorldRide | null) {
        seated.push(`${String(entity)} ${on === null ? 'off' : on === ride ? 'on' : '?'}`);
        return true;
      },
    };
    const bridge = createWorldBridge({ world, events: [], characters });
    const on = { x: 7, y: 0, z: 0 };
    const off = { x: 0, y: 0, z: 0 };
    bridge.handle({ action: 'ride', thing: 0, vector: on });
    bridge.handle({ action: 'ride', thing: 0, vector: off });
    bridge.handle({ action: 'ride', thing: 0, vector: off }); // nobody on it: nothing happens
    expect(seated).toEqual(['7 on', '7 off']);
    // whoever still sits when the world is taken out, or the bridge let go, gets off
    bridge.handle({ action: 'ride', thing: 0, vector: on });
    say({ kind: 'unloaded', thing: null, strength: 0, joint: 0, list: null });
    bridge.handle({ action: 'ride', thing: 0, vector: { x: 9, y: 0, z: 0 } });
    bridge.dispose();
    expect(seated).toEqual(['7 on', '7 off', '7 on', '7 off', '9 on', '9 off']);
    // without a character bridge the wish is ignored
    const alone = createWorldBridge({ world, events: [] });
    alone.handle({ action: 'ride', thing: 0, vector: on });
    expect(seated).toHaveLength(6);
  });

  it('applies the game’s wishes to loose things only', () => {
    const { world, asked } = fake();
    const bridge = createWorldBridge({ world, events: [] });
    const vector = { x: 3, y: 0, z: 0 };
    bridge.handle({ action: 'push', thing: 0, vector });
    bridge.handle({ action: 'move', thing: 0, vector });
    bridge.handle({ action: 'reset', thing: 0, vector });
    bridge.handle({ action: 'reset-all', thing: 0, vector });
    bridge.handle({ action: 'push', thing: 1, vector }); // fixed: part of the place
    bridge.handle({ action: 'push', thing: 9, vector }); // not in the list
    expect(asked).toEqual(['push trunk 3', 'move trunk 3', 'reset trunk', 'reset all']);
  });
});
