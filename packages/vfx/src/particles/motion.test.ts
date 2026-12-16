import { describe, expect, it } from 'vitest';
import { particleAt } from './motion';

function fixture() {
  const row = new Float32Array([
    1, 2, 3, 0, 2, 4, 6, 2, 4, 2, 1, 0.8, 0, 0, 0, 0, 2, 0.5, 10, 0, 0.25, 2, 0, 0,
  ]);
  const out = {
    position: { x: 0, y: 0, z: 0 },
    colour: { x: 0, y: 0, z: 0 },
    size: 0,
    alpha: 0,
    rotation: 0,
  };
  return { row, out };
}

describe('particleAt', () => {
  it('matches ballistic motion, interpolation, rotation and the initial fade', () => {
    const { row, out } = fixture();
    particleAt(row, 1, out);
    expect(out.position).toEqual({ x: 3, y: 1, z: 9 });
    expect(out.size).toBe(1.25);
    expect(out.colour).toEqual({ x: 2, y: 1, z: 0.5 });
    expect(out.alpha).toBeCloseTo(0.4);
    expect(out.rotation).toBe(2.25);
    particleAt(row, 0, out);
    expect(out.alpha).toBe(0);
    particleAt(row, 0.1, out);
    expect(out.alpha).toBeCloseTo(0.8 * 0.95 * 0.5);
  });

  it('matches a hand-computed drag trajectory', () => {
    const { row, out } = fixture();
    row[19] = 2;
    particleAt(row, 1, out);
    const travel = (1 - Math.exp(-2)) / 2;
    const fall = 0.5 - (1 - Math.exp(-2)) / 4;
    expect(out.position.x).toBeCloseTo(1 + 2 * travel);
    expect(out.position.y).toBeCloseTo(2 + 4 * travel - 10 * fall);
    expect(out.position.z).toBeCloseTo(3 + 6 * travel);
  });

  it('uses the ballistic branch at tiny drag and is alive exactly through end of life', () => {
    const { row, out } = fixture();
    row[19] = 0.00001;
    particleAt(row, 2, out);
    expect(out.position).toEqual({ x: 5, y: -10, z: 15 });
    expect(out.size).toBe(0.5);
    expect(out.alpha).toBe(0);
    particleAt(row, 2.001, out);
    expect(out.size).toBe(0);
    particleAt(row, -1, out);
    expect(out.size).toBe(0);
    row[7] = 0;
    particleAt(row, 0, out);
    expect(out.size).toBe(0);
  });
});
