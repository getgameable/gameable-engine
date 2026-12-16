import { findThing, type GameEvent, type WorldThing } from '@gameable/sdk';
import { describe, expect, it } from 'vitest';

import { worldAssets } from './assets';
import { createWorldBridge } from './bridge';
import { readWorld, WorldFormatError } from './format';
import { worldListOf } from './list';
import type { WorldNotice, WorldService } from './module';
import { jointMatrix } from './parts';
import {
  createBreaker,
  hullSetsOf,
  isInPieces,
  pieceCentre,
  pieceRecord,
  piecesOf,
  type BreakerHost,
} from './pieces';

/**
 * A world of kind object holding a stone urn in two pieces (a pedestal that stays and a bowl
 * that comes off) and a plain pot, as the maker writes them.
 *
 * @param change Changes to the urn's entry.
 * @returns The record, as parsed JSON.
 */
function urnWorld(change: (urn: Record<string, unknown>) => void = () => undefined): object {
  const urn: Record<string, unknown> = {
    id: 'stone-urn',
    label: 'stone urn',
    kind: 'statue',
    state: 'loose',
    placement: { position: [2, 0.01, -3], yaw: 90, scale: 1 },
    size: [0.7, 1.3, 0.7],
    forms: {
      mesh: { file: 'things/stone-urn/thing.glb', lite: 'things/stone-urn/thing.lite.glb' },
    },
    use: 'mesh',
    body: {
      kind: 'static',
      shape: 'hull',
      hull: 'things/stone-urn/hull.glb',
      hulls: 'things/stone-urn/hulls.glb',
      mass: 410,
      material: 'stone',
    },
    sounds: { impact: ['things/stone-urn/impact-1.mp3'] },
    parts: [
      {
        id: 'pedestal',
        label: 'pedestal',
        parent: null,
        joint: null,
        forms: { mesh: { file: 'things/stone-urn/thing.glb', node: 'pedestal' } },
        box: { min: [-0.25, 0, -0.25], max: [0.25, 0.65, 0.25] },
        body: {
          kind: 'static',
          shape: 'hull',
          hull: 'things/stone-urn/parts/pedestal.hull.glb',
          mass: 300,
        },
      },
      {
        id: 'bowl',
        label: 'bowl',
        about: 'the bowl on its round foot',
        parent: 'pedestal',
        joint: 'pedestal-to-bowl',
        forms: { mesh: { file: 'things/stone-urn/thing.glb', node: 'bowl' } },
        box: { min: [-0.35, 0.65, -0.35], max: [0.35, 1.3, 0.35] },
        body: {
          kind: 'dynamic',
          shape: 'hull',
          hull: 'things/stone-urn/parts/bowl.hull.glb',
          hulls: 'things/stone-urn/parts/bowl.hulls.glb',
          mass: 110,
        },
        sounds: { impact: ['things/stone-urn/parts/bowl.impact-1.mp3'] },
      },
    ],
    joints: [
      {
        id: 'pedestal-to-bowl',
        kind: 'break',
        parent: 'pedestal',
        child: 'bowl',
        at: [0, 0.65, 0],
        axis: [0, 1, 0],
        limits: [0, 0],
        rest: 0,
      },
    ],
  };
  change(urn);
  return {
    version: 1,
    id: 'urn-world',
    kind: 'object',
    place: { forms: {}, use: null, collision: { shape: 'plane', height: 0 } },
    things: [
      urn,
      {
        id: 'pot',
        label: 'terracotta pot',
        state: 'loose',
        placement: { position: [0, 0, -1] },
        size: [0.4, 0.4, 0.4],
        forms: { mesh: { file: 'things/pot/thing.glb' } },
      },
    ],
  };
}

describe('a thing in pieces, as read', () => {
  it('is read with its break joint, its fixed piece, its several shapes and a piece’s own sounds', () => {
    const urn = readWorld(urnWorld()).things[0];
    expect(isInPieces(urn)).toBe(true);
    expect(urn.joints[0].kind).toBe('break');
    expect(urn.body.hulls).toBe('things/stone-urn/hulls.glb');
    expect(
      urn.parts.map((part) => [part.id, part.fixed, part.hulls !== null, part.impact.length]),
    ).toEqual([
      ['pedestal', true, false, 0],
      ['bowl', false, true, 1],
    ]);
    expect(isInPieces(readWorld(urnWorld()).things[1])).toBe(false);
  });

  it('holds its pieces still: a break joint moves nothing whatever it is set to', () => {
    const urn = readWorld(urnWorld()).things[0];
    const m = jointMatrix(urn.joints[0], 40, new Float64Array(16));
    expect(Array.from(m)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('is refused in plain words when a piece could not be a body, or joints that break are mixed with ones that move', () => {
    const noShape = urnWorld((urn) => {
      const parts = urn.parts as { body: Record<string, unknown> }[];
      delete parts[0].body.hull;
    });
    expect(() => readWorld(noShape)).toThrow(WorldFormatError);
    expect(() => readWorld(noShape)).toThrow(/piece "pedestal" needs a box and a shape of its own/);
    const mixed = urnWorld((urn) => {
      (urn.parts as object[]).push({
        id: 'lid',
        parent: 'bowl',
        joint: 'lid-hinge',
        box: { min: [0, 1.3, 0], max: [0.1, 1.4, 0.1] },
        body: { hull: 'things/stone-urn/parts/lid.hull.glb', mass: 1 },
      });
      (urn.joints as object[]).push({
        id: 'lid-hinge',
        kind: 'hinge',
        parent: 'bowl',
        child: 'lid',
        at: [0, 1.3, 0],
        axis: [1, 0, 0],
      });
    });
    expect(() => readWorld(mixed)).toThrow(/in pieces or has moving parts, not both/);
  });

  it('names each piece’s own shape and sounds as assets, and the thing’s several shapes', () => {
    const ids = worldAssets(readWorld(urnWorld())).map((entry) => entry.id);
    expect(ids).toContain('urn-world.stone-urn.hulls');
    expect(ids).toContain('urn-world.stone-urn.pedestal.hull');
    expect(ids).toContain('urn-world.stone-urn.bowl.hulls');
    expect(ids).toContain('urn-world.stone-urn.bowl.impact-1');
    // The bowl has several shapes and one: both are named, the loader takes the several.
    expect(ids).toContain('urn-world.stone-urn.bowl.hull');
  });
});

describe('a thing in pieces, in the list', () => {
  it('is followed by its pieces, each a thing of its own that is away until it comes off', () => {
    const record = readWorld(urnWorld());
    expect(piecesOf(record)).toEqual([
      { thing: 0, part: 0, index: 2, id: 'stone-urn.pedestal' },
      { thing: 0, part: 1, index: 3, id: 'stone-urn.bowl' },
    ]);
    const list = worldListOf(record, (index) => 100 + index);
    expect(list.things.map((thing) => thing.label)).toEqual([
      'stone urn',
      'terracotta pot',
      'stone urn: pedestal',
      'stone urn: bowl',
    ]);
    const [urn, pot, pedestal, bowl] = list.things;
    expect(urn.pieces).toEqual([2, 3]);
    expect(urn.away).toBeUndefined();
    expect(pot.pieces).toBeUndefined();
    expect([pedestal.pieceOf, pedestal.away, bowl.pieceOf, bowl.away]).toEqual([0, true, 0, true]);
    expect(bowl.body).toBe(103);
    // The bowl's base is 0.65 m over the urn's, and the bowl is 0.7 m across and 0.65 m tall.
    expect(bowl.position.x).toBeCloseTo(2, 5);
    expect(bowl.position.y).toBeCloseTo(0.66, 5);
    expect(bowl.position.z).toBeCloseTo(-3, 5);
    expect([bowl.size.x, bowl.size.y, bowl.size.z].map((n) => Math.round(n * 100) / 100)).toEqual([
      0.7, 0.65, 0.7,
    ]);
  });

  it('answers for the thing while it is whole and for a piece once the piece is off', () => {
    const list = worldListOf(readWorld(urnWorld()));
    expect(findThing(list.things, 'the bowl')).toBeNull();
    expect(findThing(list.things, 'the urn')?.index).toBe(0);
    list.things[3].away = false;
    list.things[0].away = true;
    expect(findThing(list.things, 'the bowl')?.label).toBe('stone urn: bowl');
    expect(findThing(list.things, 'stone urn')?.index).toBe(3);
  });

  it('stands a piece where its thing is turned to', () => {
    const record = readWorld(
      urnWorld((urn) => {
        const parts = urn.parts as { box: { min: number[]; max: number[] } }[];
        // The bowl set to one side of the pedestal: 0.4 m along the urn's own +x.
        parts[1].box = { min: [0.3, 0.65, -0.1], max: [0.5, 1.3, 0.1] };
      }),
    );
    const urn = record.things[0];
    const bowl = pieceRecord(urn, urn.parts[1]);
    // The urn is turned 90 degrees about y: its own +x points along the world's -z.
    expect(bowl.placement.position[0]).toBeCloseTo(2, 5);
    expect(bowl.placement.position[2]).toBeCloseTo(-3.4, 5);
    expect(pieceCentre(urn, urn.parts[1]).map((n) => Math.round(n * 1000) / 1000)).toEqual([
      0.4, 0.325, 0,
    ]);
    expect(bowl.body).toMatchObject({ kind: 'dynamic', mass: 110, material: 'stone' });
    expect(pieceRecord(urn, urn.parts[0]).body.kind).toBe('static');
  });
});

/**
 * A host that writes down what the breaker asks of it.
 *
 * @param state Where the thing is and how it moves: thirteen numbers.
 * @returns The host and its notes.
 */
function noting(state: number[]): {
  host: BreakerHost;
  notes: string[];
  freed: Map<number, number[]>;
} {
  const notes: string[] = [];
  const freed = new Map<number, number[]>();
  const host: BreakerHost = {
    read(_thing, out) {
      out.set(state);
    },
    hold(thing, pieces) {
      notes.push(`hold ${String(thing)} ${pieces === null ? 'whole' : `[${pieces.join(',')}]`}`);
    },
    free(piece, pose, asleep) {
      freed.set(piece, Array.from(pose));
      notes.push(`free ${String(piece)}${asleep ? ' asleep' : ''}`);
    },
    join(piece) {
      notes.push(`join ${String(piece)}`);
    },
    tell(kind, thing, off, gone) {
      notes.push(`${kind} ${String(thing)} [${off.join(',')}]${gone ? ' gone' : ''}`);
    },
  };
  return { host, notes, freed };
}

const AT_REST = [2, 0.66, -3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
const URN = {
  index: 0,
  pieces: [
    { index: 2, fixed: true, centre: [0, -0.325, 0] as const },
    { index: 3, fixed: false, centre: [0, 0.325, 0] as const },
  ],
};

describe('createBreaker', () => {
  it('leaves a thing whole until it is broken', () => {
    const { host, notes } = noting(AT_REST);
    const breaker = createBreaker([URN], host);
    expect(notes).toEqual([]);
    expect(breaker.isBroken(0)).toBe(false);
    expect(breaker.isOff(3)).toBe(false);
    expect([breaker.wholeOf(0), breaker.wholeOf(3), breaker.wholeOf(1)]).toEqual([0, 0, -1]);
    expect(breaker.breakThing(1)).toEqual([]);
  });

  it('gives each piece its own body where it stood; the fixed piece stays and takes no kick', () => {
    const { host, notes, freed } = noting(AT_REST);
    const breaker = createBreaker([URN], host);
    expect(Array.from(breaker.breakThing(0, { x: 0, y: 1, z: 4 }))).toEqual([2, 3]);
    expect(notes).toEqual(['hold 0 []', 'free 2', 'free 3', 'broken 0 [2,3] gone']);
    // The pedestal's middle is 0.325 m under the urn's, the bowl's 0.325 m over it.
    expect(
      freed
        .get(2)
        ?.slice(0, 3)
        .map((n) => Math.round(n * 1000) / 1000),
    ).toEqual([2, 0.335, -3]);
    expect(
      freed
        .get(3)
        ?.slice(0, 3)
        .map((n) => Math.round(n * 1000) / 1000),
    ).toEqual([2, 0.985, -3]);
    expect(freed.get(2)?.slice(7, 10)).toEqual([0, 0, 0]);
    expect(freed.get(3)?.slice(7, 10)).toEqual([0, 1, 4]);
    expect([breaker.isBroken(0), breaker.isOff(2), breaker.isOff(3)]).toEqual([true, true, true]);
    // Nothing more can come off.
    expect(breaker.breakThing(0)).toEqual([]);
  });

  it('leaves the pieces asleep where they stand when the thing was at rest and nothing kicks them', () => {
    const { host, notes } = noting(AT_REST);
    createBreaker([URN], host).breakThing(0);
    expect(notes).toEqual(['hold 0 []', 'free 2 asleep', 'free 3 asleep', 'broken 0 [2,3] gone']);
  });

  it('keeps the thing’s own motion: a piece moves as its place on the turning thing did', () => {
    // Moving at 3 m/s along x and turning 2 radians a second about y.
    const { host, freed } = noting([0, 1, 0, 0, 0, 0, 1, 3, 0, 0, 0, 2, 0]);
    const breaker = createBreaker(
      [
        {
          index: 0,
          pieces: [
            { index: 1, fixed: false, centre: [0.5, 0, 0] },
            { index: 2, fixed: false, centre: [-0.5, 0, 0] },
          ],
        },
      ],
      host,
    );
    breaker.breakThing(0);
    // w × r for r = (0.5, 0, 0) and w = (0, 2, 0) is (0, 0, -1).
    expect(freed.get(1)?.slice(7, 13)).toEqual([3, 0, -1, 0, 2, 0]);
    expect(freed.get(2)?.slice(7, 13)).toEqual([3, 0, 1, 0, 2, 0]);
  });

  it('reset makes it whole again, and it can be broken again', () => {
    const { host, notes } = noting(AT_REST);
    const breaker = createBreaker([URN], host);
    breaker.breakThing(0);
    notes.length = 0;
    // Named by one of its pieces, as a game's reset of a piece is.
    expect(breaker.mend(3)).toBe(true);
    expect(notes).toEqual(['join 2', 'join 3', 'hold 0 whole', 'mended 0 [2,3]']);
    expect([breaker.isBroken(0), breaker.isOff(3)]).toEqual([false, false]);
    expect(breaker.mend()).toBe(false);
    expect(Array.from(breaker.breakThing(0))).toEqual([2, 3]);
  });

  it('breaks off the pieces named and keeps the rest together; the last one left comes off too', () => {
    const crate = {
      index: 5,
      pieces: [6, 7, 8].map((index) => ({ index, fixed: false, centre: [0, 0, 0] as const })),
    };
    const { host, notes } = noting(AT_REST);
    const breaker = createBreaker([crate], host);
    // Named by the piece itself: the lid alone.
    expect(Array.from(breaker.breakThing(8))).toEqual([8]);
    expect(notes).toEqual(['hold 5 [6,7]', 'free 8 asleep', 'broken 5 [8]']);
    notes.length = 0;
    // One more named by the thing: the one that would be left holding nothing comes off with it.
    expect(Array.from(breaker.breakThing(5, null, [6]))).toEqual([6, 7]);
    expect(notes).toEqual(['hold 5 []', 'free 6 asleep', 'free 7 asleep', 'broken 5 [6,7] gone']);
  });
});

describe('hullSetsOf', () => {
  it('gives each mesh of a shapes file as its own points, after its node’s place', () => {
    const mesh = (points: number[], dx: number): object => ({
      isMesh: true,
      geometry: {
        getAttribute: () => ({
          count: points.length / 3,
          getX: (i: number) => points[i * 3],
          getY: (i: number) => points[i * 3 + 1],
          getZ: (i: number) => points[i * 3 + 2],
        }),
      },
      matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, dx, 0, 0, 1] },
    });
    const nodes = [{ isMesh: false }, mesh([0, 0, 0, 1, 2, 3], 10), mesh([4, 5, 6], 0)];
    const sets = hullSetsOf({
      updateMatrixWorld: () => undefined,
      traverse: (visit) => {
        nodes.forEach(visit);
      },
    });
    expect(sets.map((set) => Array.from(set))).toEqual([
      [10, 0, 0, 11, 2, 3],
      [4, 5, 6],
    ]);
  });
});

describe('createWorldBridge, for a thing in pieces', () => {
  it('passes the game’s break on with its kick, and tells the game what came off', () => {
    const urn = {
      index: 0,
      state: 'loose',
      label: 'stone urn',
      position: { x: 2, y: 0, z: -3 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    } as WorldThing;
    const bowl = { index: 3, state: 'loose', label: 'stone urn: bowl' } as WorldThing;
    const asked: string[] = [];
    let listener: ((notice: WorldNotice) => void) | null = null;
    const world = {
      current: null,
      things: [urn, undefined, undefined, bowl],
      onNotice(cb: (notice: WorldNotice) => void) {
        listener = cb;
        return () => undefined;
      },
      breakThing: (thing: WorldThing, options: { kick: { z: number } }) => {
        asked.push(`break ${thing.label} ${String(options.kick.z)}`);
        return [];
      },
      reset: (thing?: WorldThing) => asked.push(`reset ${thing?.label ?? 'all'}`),
    } as unknown as WorldService;
    const events: GameEvent[] = [];
    const bridge = createWorldBridge({ world, events });
    bridge.handle({ action: 'break', thing: 0, vector: { x: 0, y: 0, z: 5 } });
    bridge.handle({ action: 'break', thing: 3, vector: { x: 0, y: 0, z: 1 } });
    bridge.handle({ action: 'reset', thing: 3, vector: { x: 0, y: 0, z: 0 } });
    expect(asked).toEqual([
      'break stone urn 5',
      'break stone urn: bowl 1',
      'reset stone urn: bowl',
    ]);
    const say = listener as ((notice: WorldNotice) => void) | null;
    say?.({ kind: 'broken', thing: urn, strength: 1, joint: 0, list: null, pieces: [bowl] });
    say?.({ kind: 'mended', thing: urn, strength: 0, joint: 0, list: null, pieces: [bowl] });
    expect(
      events.map((event) =>
        event.tag === 'world-event'
          ? [event.val.kind, event.val.thing, event.val.text, event.val.strength]
          : null,
      ),
    ).toEqual([
      ['broken', 0, '3', 1],
      ['mended', 0, '', 0],
    ]);
  });
});
