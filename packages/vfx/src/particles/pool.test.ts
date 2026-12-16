import { describe, expect, it } from 'vitest';
import { ParticlePool } from './pool';
import { particleAt } from './motion';

function row(birth = 0): Float32Array {
  const r = new Float32Array(24);
  r[0] = birth;
  r[3] = birth;
  r[7] = 1;
  r[16] = 1;
  return r;
}

describe('ParticlePool', () => {
  it('wraps, copies rows, and uploads two component ranges across the ring boundary', () => {
    const pool = new ParticlePool(4);
    const r = row();
    pool.spawn(r);
    pool.spawn(r);
    pool.spawn(r);
    pool.flush();
    for (const attribute of pool.attributes) attribute.clearUpdateRanges();
    r[0] = 3;
    expect(pool.spawn(r)).toBe(3);
    r[0] = 4;
    expect(pool.spawn(r)).toBe(0);
    r[0] = 99;
    pool.flush();
    expect(pool.data[0][0]).toBe(4);
    expect(pool.data[0][12]).toBe(3);
    for (const attribute of pool.attributes) {
      expect(attribute.updateRanges).toEqual([
        { start: 12, count: 4 },
        { start: 0, count: 4 },
      ]);
      const version = attribute.version;
      pool.flush();
      expect(attribute.version).toBe(version);
    }
  });

  it('uploads the full ring after more than capacity births and preserves pending uploads', () => {
    const pool = new ParticlePool(4);
    for (let i = 0; i < 9; i++) pool.spawn(row(i));
    pool.flush();
    expect(pool.attributes[0].updateRanges).toEqual([{ start: 0, count: 16 }]);
    expect(pool.data[0][0]).toBe(8);
    pool.spawn(row(9));
    pool.flush();
    expect(pool.attributes[0].updateRanges).toEqual([{ start: 0, count: 16 }]);
  });

  it('a never-written slot has zero lifetime and draws nothing', () => {
    const pool = new ParticlePool(4);
    const fresh = new Float32Array(24);
    for (let i = 0; i < 6; i++) fresh.set(pool.data[i].subarray(0, 4), i * 4);
    const out = {
      position: { x: 0, y: 0, z: 0 },
      colour: { x: 0, y: 0, z: 0 },
      size: 99,
      alpha: 99,
      rotation: 0,
    };
    particleAt(fresh, 0, out);
    expect(out.size).toBe(0);
    expect(out.alpha).toBe(0);
    expect(pool.alive(0)).toBe(0);
    pool.spawn(row(1));
    expect(pool.alive(0)).toBe(0);
    expect(pool.alive(1)).toBe(1);
    expect(pool.alive(2)).toBe(1);
    expect(pool.alive(2.01)).toBe(0);
  });

  it('counts frame-end births with the same f32 clock as the shader', () => {
    const pool = new ParticlePool(4);
    pool.spawn(row(0.1));
    expect(pool.data[0][3]).toBeGreaterThan(0.1);
    expect(pool.alive(0.1)).toBe(1);
    expect(pool.alive(0.099)).toBe(0);
    expect(pool.alive(1.1)).toBe(1);
    expect(pool.alive(1.101)).toBe(0);
  });

  it('rejects invalid capacities', () => {
    expect(() => new ParticlePool(0)).toThrow(RangeError);
    expect(() => new ParticlePool(1.5)).toThrow(RangeError);
  });
});
