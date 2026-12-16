import { describe, expect, it } from 'vitest';
import { teleportArc, teleportValid } from './teleport';
import { createGrabTracker } from './grab';

const floor = { minX: -3, maxX: 3, minZ: -3, maxZ: 3, y: 0, clearance: 0.3 };
describe('teleport floor and arc', () => {
  it('accepts clear interior points, excludes edges, obstacles, wrong floors and nonfinite targets', () => {
    expect(teleportValid([0, 0, 0], floor, () => true)).toBe(true);
    for (const p of [
      [3, 0, 0],
      [0, 1, 0],
      [NaN, 0, 0],
      [0, 0, -3],
    ] as const)
      expect(teleportValid(p, floor, () => true)).toBe(false);
    expect(teleportValid([0, 0, 0], floor, () => false)).toBe(false);
  });
  it('samples a curved arc, interpolates its first downward landing, and refuses unusable directions', () => {
    const out = new Float32Array(99);
    const end = teleportArc(out, [0, 1.6, 0], [0, 0, -1], 0);
    expect(end).toBeGreaterThan(1);
    expect(out[end * 3 + 1]).toBe(0);
    expect(out[end * 3 + 2]).toBeLessThan(-3);
    expect(out[4]).toBeLessThan(out[1]);
    expect(teleportArc(out, [0, -1, 0], [0, 0, -1], 0)).toBe(-1);
    expect(teleportArc(out, [0, 1, 0], [0, 0, 0], 0)).toBe(-1);
    expect(teleportArc(new Float32Array(3), [0, 1, 0], [0, 0, -1], 0)).toBe(-1);
  });
});
describe('two-hand grab and throw', () => {
  it('holds distinct bodies, prevents stealing, and transfers sampled velocity on release', () => {
    const grips = createGrabTracker();
    const velocity: [number, number, number] = [0, 0, 0];
    expect(grips.take(0, 10, [0, 1, 0])).toBe(true);
    expect(grips.take(1, 10, [0, 1, 0])).toBe(false);
    expect(grips.take(1, 11, [1, 1, 0])).toBe(true);
    grips.move(0, [0.1, 1.2, 0], 0.1);
    expect(grips.release(0, velocity)).toBe(10);
    expect(velocity[0]).toBeCloseTo(1);
    expect(velocity[1]).toBeCloseTo(2);
    expect(grips.held(1)).toBe(11);
    expect(grips.take(0, 10, [0, 1, 0])).toBe(true);
    expect(grips.release(0, velocity)).toBe(10);
    expect(velocity).toEqual([0, 0, 0]);
  });
  it('drops with zero velocity after tracking stalls and clamps tracking spikes', () => {
    const grips = createGrabTracker();
    const v: [number, number, number] = [0, 0, 0];
    grips.take(0, 1, [0, 1, 0]);
    grips.move(0, [2, 1, 0], 0);
    grips.release(0, v);
    expect(v).toEqual([0, 0, 0]);
    grips.take(1, 2, [0, 0, 0]);
    grips.move(1, [100, 0, 0], 0.01);
    grips.release(1, v);
    expect(v[0]).toBeCloseTo(12);
    expect(v.slice(1)).toEqual([0, 0]);
    expect(grips.release(1, v)).toBe(0);
    expect(v).toEqual([0, 0, 0]);
  });
});
