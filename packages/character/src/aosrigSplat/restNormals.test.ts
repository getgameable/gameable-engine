import { describe, expect, it } from 'vitest';

import { evenOutPoints, restNormalField, vertexNormalsOf } from './restNormals';

/**
 * A sphere of vertices with their outward normals.
 *
 * @param radius The sphere's radius, metres.
 * @param centre Its centre.
 * @param rings Rings of latitude.
 * @returns Positions and normals.
 */
function sphere(
  radius: number,
  centre: [number, number, number],
  rings = 48,
): { positions: Float32Array; normals: Float32Array } {
  const positions: number[] = [];
  const normals: number[] = [];
  for (let i = 1; i < rings; i += 1) {
    const theta = (Math.PI * i) / rings;
    const around = Math.max(6, Math.round(2 * rings * Math.sin(theta)));
    for (let j = 0; j < around; j += 1) {
      const phi = (2 * Math.PI * j) / around;
      const n = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
      normals.push(n[0], n[1], n[2]);
      positions.push(
        centre[0] + n[0] * radius,
        centre[1] + n[1] * radius,
        centre[2] + n[2] * radius,
      );
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

describe('vertexNormalsOf', () => {
  it('gives each vertex of a flat square the square own normal', () => {
    const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
    const normals = vertexNormalsOf(positions, [0, 1, 2, 0, 2, 3]);
    for (let v = 0; v < 4; v += 1)
      expect([...normals.subarray(v * 3, v * 3 + 3)]).toEqual([0, 0, 1]);
  });
});

describe('evenOutPoints', () => {
  it('evens a noisy patch out, and never mixes the two sides of a thin part', () => {
    // A thin slab: its front faces +z, its back -z, 6 mm apart; every third front point is off.
    const centres: number[] = [];
    const normals: number[] = [];
    for (let i = 0; i < 20; i += 1)
      for (let j = 0; j < 20; j += 1) {
        centres.push(i * 0.002, j * 0.002, 0.003);
        const off = (i + j) % 3 === 0;
        normals.push(off ? 0.6 : 0, 0, off ? 0.8 : 1);
        centres.push(i * 0.002, j * 0.002, -0.003);
        normals.push(0, 0, -1);
      }
    const out = evenOutPoints(centres, 3, centres.length / 3, new Float32Array(normals));
    for (let k = 0; k < out.length; k += 6) {
      // Front points agree with each other now (the stray tilt is shared out, under 20 degrees)...
      expect(out[k + 2]).toBeGreaterThan(0.94);
      expect(Math.abs(out[k] - out[0])).toBeLessThan(0.12);
      // ...and the back still faces straight back.
      expect(out[k + 5]).toBeCloseTo(-1, 5);
    }
  });
});

describe('restNormalField', () => {
  const body = sphere(0.12, [0, 1, 0]);

  it('gives a point near the rig the way out of the rig there', () => {
    const field = restNormalField(body);
    // Points a little off the surface, outside and inside: both face out.
    const centres = new Float32Array([0.13, 1, 0, 0, 1.11, 0, 0, 1, -0.125, 0.07, 1.07, 0.07]);
    const normals = field.normalsOf(centres, 3, 4);
    const expected = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
      [0.577, 0.577, 0.577],
    ];
    expected.forEach((e, i) => {
      for (let k = 0; k < 3; k += 1) expect(normals[i * 3 + k]).toBeCloseTo(e[k], 1);
    });
  });

  it('gives a point far from every mesh the way out from the upright axis', () => {
    const field = restNormalField(body);
    const normals = field.normalsOf(new Float32Array([2, 1, 0]), 3, 1);
    expect([...normals]).toEqual([1, 0, 0]);
  });

  it('gives two points on one line out from the head the same normal, whatever their depth', () => {
    const head = sphere(0.1, [0, 1.6, 0]);
    const field = restNormalField(body, head);
    // On the skin and three centimetres under it, on the same line out from the middle of the
    // skull (the middle of the skin's box, three fifths of the way up: y = 1.62 here).
    const direction = [0.3, 0.2, 0.93];
    const l = Math.hypot(direction[0], direction[1], direction[2]);
    const at = (r: number): number[] => direction.map((d, k) => (k === 1 ? 1.62 : 0) + (d / l) * r);
    const centres = new Float32Array([...at(0.1), ...at(0.07)]);
    const normals = field.normalsOf(centres, 3, 2, () => true);
    let facing = 0;
    for (let k = 0; k < 3; k += 1) {
      expect(Math.abs(normals[3 + k] - normals[k])).toBeLessThan(0.02);
      facing += normals[k] * (direction[k] / l);
    }
    expect(facing).toBeGreaterThan(0.95);
  });

  it('gives a face point under the skin the normal of the skin in front of it', () => {
    const head = sphere(0.1, [0, 1.6, 0]);
    // A second, smaller shell inside the head stands for the mouth: never a source of normals.
    const inner = sphere(0.04, [0, 1.6, 0.03], 12);
    const skinCount = head.positions.length / 3;
    const positions = new Float32Array([...head.positions, ...inner.positions]);
    // The inner shell faces inward, as the inside of a mouth does.
    const normals = new Float32Array([...head.normals, ...inner.normals.map((n) => -n)]);
    const inside = Uint32Array.from(
      { length: inner.positions.length / 3 },
      (_, i) => skinCount + i,
    );
    const field = restNormalField(body, { positions, normals }, [inside]);
    // Three centimetres under the skin, in front of the middle of the head, a little to one side.
    const centres = new Float32Array([0.02, 1.61, 0.06]);
    const normal = field.normalsOf(centres, 3, 1, () => true);
    // It faces out the front, as the skin there does, never in as the mouth's own shell does.
    const out = [0.02, 0.01, 0.06];
    const l = Math.hypot(out[0], out[1], out[2]);
    let facing = 0;
    for (let k = 0; k < 3; k += 1) facing += normal[k] * (out[k] / l);
    expect(facing).toBeGreaterThan(0.95);
  });
});
