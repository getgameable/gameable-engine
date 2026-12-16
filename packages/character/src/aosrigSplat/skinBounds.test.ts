import { describe, expect, it } from 'vitest';
import { Group, Matrix4, PerspectiveCamera, Vector2, Vector3 } from 'three/webgpu';
import { AnimatedGaussianSplat } from '@gameable/splat';
import { createFakeSplatSink } from '../splatSink.js';
import { SkinBounds } from './skinBounds.js';

it('keeps a walked mouth inside the sort volume after root translation and rotation', () => {
  const sink = createFakeSplatSink(1, new Group());
  const rest = { center: [0, 1.5, 0] as [number, number, number], radius: 0.1 };
  sink.setBoundingSphere(rest.center, rest.radius);
  const bounds = new SkinBounds(sink, rest, 1);
  const matrices = new Float32Array(32);
  new Matrix4().toArray(matrices);
  const root = new Matrix4().makeRotationY(Math.PI / 2).setPosition(1, 0, 0.5);
  root.toArray(matrices, 16);
  bounds.update(matrices);
  const mouth = new Vector3(0, 1.5, 0.02).applyMatrix4(root);
  const center = new Vector3(...sink.bounds!.center);
  expect(center.distanceTo(new Vector3(...rest.center).applyMatrix4(root))).toBeLessThan(0.0001);
  expect(mouth.distanceTo(center)).toBeLessThan(sink.bounds!.radius);
});

describe('skin bounds', () => {
  it('preserves the original volume at rest and follows root scale', () => {
    const sink = createFakeSplatSink(1, new Group());
    const rest = { center: [0, 1, 0] as [number, number, number], radius: 0.5 };
    const bounds = new SkinBounds(sink, rest, 0);
    const matrices = Float32Array.from(new Matrix4().elements);
    bounds.update(matrices);
    expect(sink.bounds).toEqual(rest);
    new Matrix4().makeScale(2, 2, 2).toArray(matrices);
    bounds.update(matrices);
    expect(sink.bounds).toEqual({ center: [0, 2, 0], radius: 1 });
  });
});

it('keeps distinct mouth depths inside the native sorter range after a walk', () => {
  const splat = new AnimatedGaussianSplat({ capacity: 2 });
  const sink = {
    ...createFakeSplatSink(2, splat),
    setBoundingSphere(center: [number, number, number], radius: number) {
      splat.setBoundingSphere(new Vector3(...center), radius);
    },
  };
  const rest = { center: [0, 1.5, 0] as [number, number, number], radius: 0.1 };
  sink.setBoundingSphere(rest.center, rest.radius);
  const camera = new PerspectiveCamera(45, 1, 0.01, 100);
  camera.position.set(0, 1.5, 2);
  camera.updateMatrixWorld(true);
  const root = new Matrix4().makeRotationY(Math.PI / 2).setPosition(1, 0, 0.5);
  const matrices = Float32Array.from(root.elements);
  const sorter = splat as unknown as {
    _updateSortUniforms(camera: PerspectiveCamera): void;
    _sortDepthRange: { value: Vector2 };
  };
  const depths = [-0.01, 0.01].map(
    (x) => -new Vector3(x, 1.5, 0).applyMatrix4(root).applyMatrix4(camera.matrixWorldInverse).z,
  );
  try {
    sorter._updateSortUniforms(camera);
    // Before the fix, both walked points lie beyond the rest sphere and clamp to bin zero.
    expect(depths.every((depth) => depth < sorter._sortDepthRange.value.x)).toBe(true);
    new SkinBounds(sink, rest, 0).update(matrices);
    sorter._updateSortUniforms(camera);
    const range = sorter._sortDepthRange.value;
    for (const depth of depths) {
      expect(depth).toBeGreaterThan(range.x);
      expect(depth).toBeLessThan(range.y);
    }
  } finally {
    splat.dispose();
  }
});
