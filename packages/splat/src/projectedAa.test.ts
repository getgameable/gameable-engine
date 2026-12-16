import type { Node } from 'three/webgpu';
import { expect, it } from 'vitest';
import { projectedAaFactor } from './three-fork/projectedAa.js';
import { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

/** Scalar adapter executes the same chained operations as the shader, without a GPU. */
class Scalar {
  constructor(readonly value: number) {}
  mul(x: Scalar | number) {
    return new Scalar(this.value * value(x));
  }
  sub(x: Scalar | number) {
    return new Scalar(this.value - value(x));
  }
  add(x: Scalar | number) {
    return new Scalar(this.value + value(x));
  }
  div(x: Scalar | number) {
    return new Scalar(this.value / value(x));
  }
  max(x: number) {
    return new Scalar(Math.max(this.value, x));
  }
  sqrt() {
    return new Scalar(Math.sqrt(this.value));
  }
}
const value = (x: Scalar | number) => (typeof x === 'number' ? x : x.value);
const factor = (a: number, b: number, c: number) =>
  (
    projectedAaFactor(
      ...([a, b, c].map((x) => new Scalar(x) as unknown as Node) as [Node, Node, Node]),
    ) as unknown as Scalar
  ).value;

it('matches the known covariance and PlayCanvas pixel convention, including singular/negative determinants', () => {
  expect(factor(0.2, 0.1, 0.4)).toBeCloseTo(Math.sqrt(0.07 / 0.120625), 14);
  expect(factor(0.2, 0.1, 0.4)).toBeCloseTo(
    Math.sqrt((0.8 * 1.6 - 0.4 ** 2) / ((0.8 + 0.3) * (1.6 + 0.3) - 0.4 ** 2)),
    14,
  );
  expect(factor(0, 0, 0)).toBe(0);
  expect(factor(1, 1, 1)).toBe(0);
  expect(factor(1, 2, 1)).toBe(0);
  expect(factor(0.02, 0.01, 0.04)).toBeLessThan(factor(0.2, 0.1, 0.4));
});

it('keeps AA off by default, stores only flags, and isolates neighboring slots', () => {
  const splat = new AnimatedGaussianSplat({ capacity: 8, pointShape: 'studio' });
  const buffers = (
    splat as unknown as { _buffers: { antialiasedAttribute?: { array: Uint32Array } } }
  )._buffers;
  expect(buffers.antialiasedAttribute).toBeUndefined();
  splat.setAntialiased(false);
  expect(buffers.antialiasedAttribute).toBeUndefined();
  splat.setAntialiased(true, 2, 3);
  expect(Array.from(buffers.antialiasedAttribute!.array.subarray(0, 8))).toEqual([
    0, 0, 1, 1, 1, 0, 0, 0,
  ]);
  splat.setAntialiased(false, 2, 3);
  expect(buffers.antialiasedAttribute!.array.every((x) => x === 0)).toBe(true);
  expect(() => {
    splat.setAntialiased(true, -1, 2);
  }).toThrow(RangeError);
  splat.dispose();
});
