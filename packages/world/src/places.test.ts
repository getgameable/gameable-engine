/**
 * A world made of several places: which comes first, which next, what the budget lets go.
 */
import { describe, expect, it } from 'vitest';

import type { WorldPlaceLayer, WorldRoute } from './format';
import {
  insideRings,
  nextPlaceStep,
  placeDistance,
  rankPlaces,
  rankPlacesAhead,
  ridePath,
  startPlace,
  worldSphere,
  type PlaceSlot,
} from './places';

/**
 * A square of ground.
 *
 * @param x Its low corner, x.
 * @param z Its low corner, z.
 * @param side Metres.
 * @returns The ring.
 */
function square(x: number, z: number, side: number): [number, number][] {
  return [
    [x, z],
    [x + side, z],
    [x + side, z + side],
    [x, z + side],
  ];
}

/**
 * A place as the order sees it.
 *
 * @param x Its ground's low corner, x.
 * @param z Its ground's low corner, z.
 * @param priority Its priority.
 * @returns The place.
 */
function place(
  x: number,
  z: number,
  priority = 0,
): Pick<WorldPlaceLayer, 'good' | 'bounds' | 'priority'> {
  return { good: [square(x, z, 10)], bounds: null, priority };
}

describe('the ground a place is the one to show on', () => {
  it('holds a point inside its ring and not one outside', () => {
    const rings = [square(0, 0, 10)];
    expect(insideRings(5, 5, rings)).toBe(true);
    expect(insideRings(11, 5, rings)).toBe(false);
    expect(insideRings(-0.1, 5, rings)).toBe(false);
  });

  it('takes a ring inside a ring as a hole, and a second ring apart as more ground', () => {
    expect(insideRings(5, 5, [square(0, 0, 10), square(4, 4, 2)])).toBe(false);
    expect(insideRings(1, 1, [square(0, 0, 10), square(4, 4, 2)])).toBe(true);
    expect(insideRings(25, 5, [square(0, 0, 10), square(20, 0, 10)])).toBe(true);
  });

  it('is no metres away on it, and the metres to its edge off it', () => {
    const one = place(0, 0);
    expect(placeDistance(one, 5, 5)).toBe(0);
    expect(placeDistance(one, 13, 5)).toBeCloseTo(3, 12);
    expect(placeDistance(one, 13, 14)).toBeCloseTo(5, 12);
  });

  it('falls back on the box of a place with no such ground', () => {
    const boxed = { good: [], bounds: { min: [0, 0, 0], max: [10, 5, 10] } as const, priority: 0 };
    expect(placeDistance(boxed, 5, 5)).toBe(0);
    expect(placeDistance(boxed, -4, 5)).toBe(4);
    expect(placeDistance({ good: [], bounds: null }, 99, 99)).toBe(0);
  });
});

describe('the order the places come in', () => {
  const places = [place(100, 0), place(0, 0), place(30, 0)];

  it('is the place the rider is on, then the others by how far they are', () => {
    expect(rankPlaces(places, 5, 5).map((entry) => entry.index)).toEqual([1, 2, 0]);
    expect(rankPlaces(places, 5, 5)[1].distance).toBeCloseTo(25, 12);
    expect(rankPlaces(places, 104, 5).map((entry) => entry.index)).toEqual([0, 2, 1]);
  });

  it('breaks a tie by the lower priority, then by the order of the record', () => {
    const twins = [place(20, 0, 5), place(-20, 0, 1), place(-20, 0, 1)];
    expect(rankPlaces(twins, 5, 5).map((entry) => entry.index)).toEqual([1, 2, 0]);
  });

  it('goes by the way the rider will go when there is a route', () => {
    // The route leaves the rider's place away from the near place and reaches the far one first.
    const route: WorldRoute = {
      id: 'lap',
      name: 'lap',
      surface: '',
      points: [
        [5, 0, 5, 4],
        [5, 0, 40, 4],
        [105, 0, 40, 4],
        [105, 0, 5, 4],
        [70, 0, 5, 4],
        [35, 0, 5, 4],
        [5, 0, 5, 4],
      ],
    };
    const ranked = rankPlaces(places, 5, 5, route);
    expect(ranked.map((entry) => entry.index)).toEqual([1, 0, 2]);
    // 35 up, 100 across, 35 down: the far place is 170 m along; the near one 240.
    expect(ranked[1].distance).toBeCloseTo(170, 9);
    expect(ranked[2].distance).toBeCloseTo(240, 9);
    // From further round the lap the order is the lap's: the place ahead, then round to the start's.
    expect(rankPlaces(places, 100, 30, route).map((entry) => entry.index)).toEqual([0, 2, 1]);
  });

  it('counts a place the route never reaches by the straight line', () => {
    const route: WorldRoute = {
      id: 'short',
      name: 'short',
      surface: '',
      points: [
        [5, 0, 5, 4],
        [5, 0, 60, 4],
      ],
    };
    const ranked = rankPlaces(places, 5, 5, route);
    expect(ranked.map((entry) => entry.index)).toEqual([1, 2, 0]);
    expect(ranked[2].distance).toBeCloseTo(95, 12);
  });

  it('starts in the place whose ground holds the start, else in the nearest', () => {
    const at = (x: number, z: number): { spawn: { position: [number, number, number] } } => ({
      spawn: { position: [x, 0, z] },
    });
    expect(startPlace({ places, place: at(33, 4) } as never)).toBe(2);
    expect(startPlace({ places, place: at(60, 4) } as never)).toBe(2);
    expect(startPlace({ places, place: at(90, 4) } as never)).toBe(0);
    expect(startPlace({ places: [], place: at(0, 0) } as never)).toBe(-1);
  });
});

describe('where a rider will be', () => {
  it('is only where it is when it is nearly still', () => {
    expect(ridePath(3, 4, 0.1, 0.1, 4)).toEqual([[3, 4]]);
    expect(ridePath(3, 4, 20, 0, 0)).toEqual([[3, 4]]);
  });

  it('is a straight line along its movement, about ten metres a point', () => {
    const path = ridePath(0, 0, 20, 0, 4);
    expect(path[0]).toEqual([0, 0]);
    expect(path).toHaveLength(9);
    expect(path[8][0]).toBeCloseTo(80, 9);
    expect(path[1][0]).toBeCloseTo(10, 9);
    // Never more than twelve points, however fast.
    expect(ridePath(0, 0, 70, 0, 4)).toHaveLength(12);
  });

  it('follows a route it is near, the way it is moving along it', () => {
    const route: WorldRoute = {
      id: 'bend',
      name: 'bend',
      surface: '',
      points: [
        [0, 0, 0, 4],
        [20, 0, 0, 4],
        [40, 0, 0, 4],
        [40, 0, 20, 4],
        [40, 0, 40, 4],
      ],
    };
    // Moving along +x near the route's second point: the way turns the corner with the route.
    expect(ridePath(21, 1, 20, 0, 3, route)).toEqual([
      [21, 1],
      [40, 0],
      [40, 20],
      [40, 40],
    ]);
    // Against the route, it goes back down it and stops at its end.
    expect(ridePath(21, 1, -20, 0, 3, route)).toEqual([
      [21, 1],
      [0, 0],
    ]);
    // Far from the route, the route says nothing.
    expect(ridePath(21, 60, 20, 0, 1, route)[1]).toEqual([31, 60]);
    // Nor to a rider that crosses it: its own movement says where it goes.
    expect(ridePath(21, 1, 0, 20, 1, route)).toEqual([
      [21, 1],
      [21, 11],
      [21, 21],
    ]);
  });

  it('goes round a lap', () => {
    const lap: WorldRoute = {
      id: 'lap',
      name: 'lap',
      surface: '',
      points: [
        [0, 0, 0, 4],
        [30, 0, 0, 4],
        [30, 0, 30, 4],
        [0, 0, 30, 4],
        [0, 0, 2, 4],
      ],
    };
    // Sixty metres ahead, a point every six at most: down the last side, round, along the first.
    expect(ridePath(1, 29, 0, -20, 3, lap)).toEqual([
      [1, 29],
      [0, 2],
      [30, 0],
    ]);
  });

  it('looks the whole way ahead along a route whose points are close together', () => {
    const dense: WorldRoute = {
      id: 'dense',
      name: 'dense',
      surface: '',
      points: Array.from({ length: 60 }, (_, i) => [0, 0, i * 2, 4] as const),
    };
    const path = ridePath(0, 10, 0, 20, 4, dense);
    // Eighty metres at 20 m/s for four seconds: a point every eight, the last 80 m on.
    expect(path).toHaveLength(11);
    expect(path[1]).toEqual([0, 18]);
    expect(path[10]).toEqual([0, 90]);
  });
});

describe('the order for a rider that is moving', () => {
  // The lane behind, the forecourt under the rider, the court ahead.
  const lane = place(0, 0);
  const forecourt = place(10, 0);
  const court = place(60, 0);
  const all = [lane, forecourt, court];

  it('counts the place ahead as near as the rider will come to it', () => {
    // Standing on the forecourt: the lane beside it is nearer than the court.
    const still = rankPlacesAhead(all, ridePath(18, 5, 0, 0, 4));
    expect(still.map((entry) => entry.index)).toEqual([1, 0, 2]);
    expect(still[2].distance).toBeCloseTo(42, 9);
    // Riding for the court at 20 m/s: it will be under the rider within four seconds.
    const riding = rankPlacesAhead(all, ridePath(18, 5, 20, 0, 4));
    expect(riding.map((entry) => entry.index)).toEqual([1, 2, 0]);
    expect(riding[1].distance).toBe(0);
    // The lane is judged from the way ahead (ten metres on), not from where the rider is.
    expect(riding[2].distance).toBeCloseTo(18, 9);
  });

  it('makes the budget let the place behind go, before the rider is on the one ahead', () => {
    // The lane and the forecourt are in, the court waits and there is no room: 12 m past the
    // lane and still 30 m short of the court, the lane goes.
    const riding = rankPlacesAhead(all, ridePath(22, 5, 20, 0, 4));
    const distance = (index: number): number =>
      riding.find((entry) => entry.index === index)?.distance ?? Infinity;
    const slots: PlaceSlot[] = [
      { points: 3, state: 'in', distance: distance(0) },
      { points: 3, state: 'in', distance: distance(1) },
      { points: 3, state: 'waiting', distance: distance(2) },
    ];
    expect(nextPlaceStep(slots, 0)).toEqual({ drop: 0, for: 2 });
    // The same spot, standing still: the court is 38 m off and the lane 12, so nothing goes.
    const still = rankPlacesAhead(all, ridePath(22, 5, 0, 0, 4));
    const stillSlots = slots.map((slot, index) => ({
      ...slot,
      distance: still.find((entry) => entry.index === index)?.distance ?? Infinity,
    }));
    expect(nextPlaceStep(stillSlots, 0)).toBeNull();
  });
});

describe('the budget of points', () => {
  const slot = (points: number, state: PlaceSlot['state'], distance: number): PlaceSlot => ({
    points,
    state,
    distance,
  });

  it('brings the nearest waiting place in when there is room', () => {
    const places = [slot(2, 'in', 0), slot(3, 'waiting', 80), slot(3, 'waiting', 20)];
    expect(nextPlaceStep(places, 4)).toEqual({ load: 2 });
  });

  it('does one thing at a time', () => {
    const places = [slot(2, 'loading', 0), slot(3, 'waiting', 20)];
    expect(nextPlaceStep(places, 100)).toBeNull();
  });

  it('has nothing to do when every place is in', () => {
    expect(nextPlaceStep([slot(2, 'in', 0), slot(3, 'in', 50)], 0)).toBeNull();
  });

  it('lets the farthest place go when a clearly nearer one needs its room', () => {
    const places = [slot(3, 'in', 150), slot(3, 'in', 90), slot(3, 'waiting', 12)];
    expect(nextPlaceStep(places, 1)).toEqual({ drop: 0, for: 2 });
    // With that one gone there is room.
    const after = [slot(3, 'waiting', 150), slot(3, 'in', 90), slot(3, 'waiting', 12)];
    expect(nextPlaceStep(after, 4)).toEqual({ load: 2 });
  });

  it('keeps a place that is not clearly farther: ten metres and a quarter more', () => {
    // 24 m against 12 m waiting: 12 * 1.25 + 10 = 25, so it stays.
    expect(nextPlaceStep([slot(3, 'in', 24), slot(3, 'waiting', 12)], 1)).toBeNull();
    expect(nextPlaceStep([slot(3, 'in', 26), slot(3, 'waiting', 12)], 1)).toEqual({
      drop: 0,
      for: 1,
    });
  });

  it('lets nothing go when even that would not make the room', () => {
    const places = [slot(1, 'in', 200), slot(5, 'waiting', 10)];
    expect(nextPlaceStep(places, 1)).toBeNull();
  });

  it('never lets a kept place go', () => {
    const places: PlaceSlot[] = [{ ...slot(3, 'in', 200), keep: true }, slot(3, 'waiting', 10)];
    expect(nextPlaceStep(places, 1)).toBeNull();
  });

  it('takes a smaller place further on while a nearer one cannot be given room', () => {
    const places = [slot(3, 'in', 5), slot(9, 'waiting', 30), slot(2, 'waiting', 60)];
    expect(nextPlaceStep(places, 2)).toEqual({ load: 2 });
  });

  it('lets a place go for several steps until the nearer one fits', () => {
    // Two far places of 2 for a near one of 4: the farthest first, then the next.
    let places = [slot(2, 'in', 300), slot(2, 'in', 200), slot(4, 'waiting', 5)];
    let room = 0;
    const steps: unknown[] = [];
    for (let i = 0; i < 4; i += 1) {
      const step = nextPlaceStep(places, room);
      steps.push(step);
      if (step === null) break;
      if ('drop' in step) {
        room += places[step.drop].points;
        places = places.map((one, k) => (k === step.drop ? { ...one, state: 'waiting' } : one));
      } else {
        room -= places[step.load].points;
        places = places.map((one, k) => (k === step.load ? { ...one, state: 'in' } : one));
      }
    }
    expect(steps).toEqual([{ drop: 0, for: 2 }, { drop: 1, for: 2 }, { load: 2 }, null]);
  });
});

describe('the sphere a world of several places is sorted in', () => {
  it('holds every box of the record, with a little over', () => {
    const { center, radius } = worldSphere({
      backdrop: { bounds: { min: [-50, 0, 8], max: [180, 132, 222] } },
      places: [{ bounds: { min: [47, 0, 65], max: [76, 41, 105] } }, { bounds: null }],
      place: { bounds: null, spawn: { position: [0, 0, 0] } },
      things: [{ state: 'loose', box: { min: [200, 0, 0], max: [201, 1, 1] } }],
    } as never);
    expect(center).toEqual([75.5, 66, 111]);
    const corner = Math.hypot(201 - 75.5, 132 - 66, 222 - 111);
    expect(radius).toBeGreaterThan(corner);
    expect(radius).toBeLessThan(corner * 1.1 + 3);
  });

  it('is a wide one round the start when the record gives no box', () => {
    const sphere = worldSphere({
      backdrop: null,
      places: [],
      place: { bounds: null, spawn: { position: [5, 1, 7] } },
      things: [],
    } as never);
    expect(sphere).toEqual({ center: [5, 1, 7], radius: 500 });
  });
});
