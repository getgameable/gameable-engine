import { describe, expect, it } from 'vitest';
import { checkSupport, groundActor } from './support';

const spawn = { x: 0, y: 3, z: 0 };
const walk = { centre: [0, 0, 0] as [number, number, number], radius: 2 };

describe('checkSupport', () => {
  it('stands the spawn on fully covered ground without changing x/z or inputs', () => {
    expect(checkSupport(() => 1, spawn, walk)).toEqual({
      spawn: { x: 0, y: 1, z: 0 },
      moved: false,
      coverage: 1,
      radius: 2,
      messages: [],
    });
    expect(spawn.y).toBe(3);
  });
  it('moves a hole spawn to the nearest supported sample, with stable ties', () => {
    const floor = (x: number, z: number) => (Math.hypot(x, z) >= 0.5 ? 2 : null);
    const first = checkSupport(floor, spawn, walk);
    expect(first.spawn).toEqual({ x: -0.5, y: 2, z: 0 });
    expect(first.moved).toBe(true);
    expect(first.messages[0]).toBe(
      'the spawn at (0, 0) has no floor under it; moved it to (-0.5, 0)',
    );
    expect(checkSupport(floor, spawn, walk)).toEqual(first);
  });
  it('leaves the spawn alone and reports no floor when the search finds none', () => {
    const result = checkSupport(() => null, spawn, walk);
    expect(result.spawn).toEqual(spawn);
    expect(result.coverage).toBe(0);
    expect(result.moved).toBe(false);
    expect(result.messages.join()).toContain('no floor');
  });
  it('measures the circle and selects the largest qualifying radius', () => {
    const result = checkSupport((x, z) => (Math.hypot(x, z) <= 1 ? 0 : null), spawn, walk, {
      minCoverage: 1,
    });
    expect(result.coverage).toBeCloseTo(13 / 49);
    expect(result.radius).toBe(1);
    expect(result.messages).toEqual([
      'only 27% of the walk area has floor under it; the walk limit is now 1 m instead of 2 m',
    ]);
  });
  it('samples coverage around walk.centre and searches around spawn', () => {
    const result = checkSupport((x) => (x < 3 ? 0 : null), spawn, {
      centre: [10, 0, 0],
      radius: 2,
    });
    expect(result.moved).toBe(false);
    expect(result.coverage).toBe(0);
    expect(result.radius).toBe(0.5);
  });
  it('keeps a fully supported non-step radius and honours custom sampling', () => {
    expect(checkSupport(() => 0, spawn, { ...walk, radius: 2.3 }, { step: 1 }).radius).toBe(2.3);
    expect(
      checkSupport((x, z) => (Math.hypot(x, z) <= 1 ? 0 : null), spawn, walk, {
        step: 1,
        minCoverage: 1,
      }).radius,
    ).toBe(1);
  });
  it('rejects invalid options instead of looping forever', () => {
    expect(() => checkSupport(() => 0, spawn, walk, { step: 0 })).toThrow();
    expect(() => checkSupport(() => 0, spawn, walk, { minCoverage: NaN })).toThrow();
  });
});

describe('groundActor', () => {
  it('lifts buried feet', () => {
    expect(groundActor(() => 1, { x: 0, y: 0.7, z: 0 })).toEqual({
      y: 1,
      lifted: 1 - 0.7,
      unsupported: false,
    });
  });
  it.each([1, 2])('keeps feet at or above floor (%s)', (y) => {
    expect(groundActor(() => 1, { x: 0, y, z: 0 })).toEqual({
      y,
      lifted: null,
      unsupported: false,
    });
  });
  it('reports holes without moving', () => {
    expect(groundActor(() => null, spawn)).toEqual({ y: 3, lifted: null, unsupported: true });
  });
});
