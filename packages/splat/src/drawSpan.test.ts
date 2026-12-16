/** A part of a cloud's sorted order (the fork's edit 49): what the core's splat layer draws a place in two parts with. */
import { PerspectiveCamera } from 'three/webgpu';
import { createGaussianSplatGeometry } from 'three/addons/utils/GaussianSplatUtils.js';
import { describe, expect, it } from 'vitest';

import { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

/**
 * A row of points a centimetre apart, from the origin away from the camera.
 *
 * @param count How many.
 * @returns The cloud.
 */
function row(count: number): AnimatedGaussianSplat {
  const centers = new Float32Array(count * 3);
  const covariances = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) {
    centers[i * 3 + 2] = -i / 100;
    covariances.set([1e-4, 0, 0, 1e-4, 0, 1e-4], i * 6);
  }
  return new AnimatedGaussianSplat(
    createGaussianSplatGeometry(centers, covariances, new Uint8Array(count * 4).fill(255)),
  );
}

/** A camera 2 m before the first point, looking along the row. */
function camera(): PerspectiveCamera {
  const eye = new PerspectiveCamera();
  eye.position.z = 2;
  eye.updateMatrixWorld(true);
  return eye;
}

const instances = (splat: AnimatedGaussianSplat): number =>
  (splat.geometry as unknown as { instanceCount: number }).instanceCount;

describe('a part of the sorted order', () => {
  it('says how many points are further than a distance, where the cloud stands', () => {
    const splat = row(1000);
    const eye = camera();
    // the row runs from 2 m to 11.99 m: 5 m falls 300 points in
    expect(splat.pointsBeyond(eye, 5.005)).toBe(699);
    splat.position.z = -1;
    splat.updateMatrixWorld(true);
    expect(splat.pointsBeyond(eye, 5.005)).toBe(799);
    expect(splat.pointsBeyond(eye, 1)).toBe(Infinity);
    expect(splat.pointsBeyond(eye, 100)).toBe(0);
  });

  it('counts a large cloud on a sample, right to a few in a thousand', () => {
    const splat = row(100_000);
    const beyond = splat.pointsBeyond(camera(), 252);
    expect(Math.abs((beyond ?? 0) - 75_000)).toBeLessThan(300);
  });

  it('draws the part asked for, inside the cloud, and all of it again', () => {
    const splat = row(1000);
    splat.setDrawSpan(0, 699);
    expect(instances(splat)).toBe(699);
    splat.setDrawSpan(699);
    expect(instances(splat)).toBe(301);
    splat.setDrawSpan(5000);
    expect(instances(splat)).toBe(0);
    splat.setDrawSpan();
    expect(instances(splat)).toBe(1000);
  });

  it('has no parts for a cloud whose points move on the graphics card', () => {
    expect(new AnimatedGaussianSplat({ capacity: 4 }).pointsBeyond(camera(), 1)).toBeNull();
  });
});
