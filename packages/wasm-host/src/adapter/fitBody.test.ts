import { BoxGeometry, Group, Mesh } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  boundsCorners,
  fitShape,
  MAX_HULL_POINTS,
  MIN_FIT_THICKNESS,
  modelGeometry,
} from './fitBody';

describe('modelGeometry', () => {
  it("puts every mesh in the model's frame, the entity's scale on top", () => {
    const model = new Group();
    model.position.set(0, 1, 0);
    const child = new Group();
    child.rotation.y = Math.PI / 2;
    const mesh = new Mesh(new BoxGeometry(2, 2, 4));
    child.add(mesh);
    model.add(child);
    const geometry = modelGeometry(model, 2, 1, 1);
    expect(geometry).not.toBeNull();
    const corners = boundsCorners(geometry!.positions);
    // Turned a right angle, the 4 m depth runs along x, then doubled.
    expect(corners[0]).toBeCloseTo(-4);
    expect(corners[1]).toBeCloseTo(0);
    expect(corners[21]).toBeCloseTo(4);
    expect(corners[22]).toBeCloseTo(2);
    expect(geometry!.indices).toHaveLength(36);
  });

  it('returns null for a model with no mesh', () => {
    expect(modelGeometry(new Group(), 1, 1, 1)).toBeNull();
  });
});

describe('fitShape', () => {
  it('gives a flat model a box with some thickness', () => {
    const flat = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1]);
    const shape = fitShape('box', { positions: flat, indices: new Uint32Array(0) });
    expect(shape.shape).toBe('convex');
    const ys = [...shape.points].filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(MIN_FIT_THICKNESS);
  });

  it('samples a dense hull and keeps its furthest points', () => {
    const count = MAX_HULL_POINTS * 3;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = Math.sin(i) * 0.5;
      positions[i * 3 + 1] = Math.cos(i * 1.3) * 0.5;
      positions[i * 3 + 2] = Math.sin(i * 0.7) * 0.5;
    }
    positions[7 * 3 + 1] = 9; // one spire, which a plain sample would skip
    const shape = fitShape('convex', { positions, indices: new Uint32Array(0) });
    expect(shape.points.length / 3).toBe(MAX_HULL_POINTS + 26);
    expect(Math.max(...[...shape.points].filter((_, i) => i % 3 === 1))).toBe(9);
  });

  it('falls back to the bounds when there is too little for what was asked', () => {
    const line = new Float32Array([0, 0, 0, 1, 1, 1]);
    expect(
      fitShape('convex', { positions: line, indices: new Uint32Array(0) }).points,
    ).toHaveLength(24);
    expect(fitShape('mesh', { positions: line, indices: new Uint32Array(0) }).shape).toBe('convex');
  });
});
