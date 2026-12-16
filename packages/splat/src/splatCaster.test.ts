/**
 * The mesh a splat casts through: which gaussians fill a cube, and which cube faces are kept.
 */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';

import { CasterTooLargeError, casterGeometryFromGaussians } from './splatCaster.js';

/**
 * Gaussians with a given opacity.
 *
 * @param points Each gaussian's centre.
 * @param alpha Opacity, 0 to 255.
 * @returns The cloud.
 */
function cloud(
  points: readonly (readonly [number, number, number])[],
  alpha = 255,
): { positions: Float32Array; colors: Uint8Array } {
  return {
    positions: new Float32Array(points.flat()),
    colors: new Uint8Array(points.flatMap(() => [200, 200, 200, alpha])),
  };
}

/** Two gaussians, enough to fill one cube at the given place. */
const pair = (x: number, y: number, z: number): [number, number, number][] => [
  [x + 0.01, y + 0.01, z + 0.01],
  [x + 0.02, y + 0.02, z + 0.02],
];

describe('casterGeometryFromGaussians', () => {
  it('makes a closed cube of one filled cell, its faces wound outward', () => {
    const geometry = casterGeometryFromGaussians(cloud(pair(1, 2, 3)), { voxelSize: 0.1 });
    if (geometry === null) throw new Error('no geometry');
    const index = geometry.index;
    if (index === null) throw new Error('no index');
    expect(index.count / 3).toBe(12);
    const position = geometry.getAttribute('position');
    const at = (i: number): Vector3 => new Vector3().fromBufferAttribute(position, index.getX(i));
    const centre = new Vector3(1.06, 2.06, 3.06);
    for (let t = 0; t < index.count; t += 3) {
      const a = at(t);
      const normal = at(t + 1)
        .sub(a)
        .cross(at(t + 2).sub(a));
      expect(normal.dot(a.clone().sub(centre))).toBeGreaterThan(0);
    }
    expect(geometry.boundingSphere?.radius).toBeGreaterThan(0);
  });

  it('keeps only the outer faces of cubes side by side', () => {
    const geometry = casterGeometryFromGaussians(cloud([...pair(0, 0, 0), ...pair(0.15, 0, 0)]), {
      voxelSize: 0.1,
    });
    // Two cubes, twelve faces, less the two they share.
    expect((geometry?.index?.count ?? 0) / 3).toBe(20);
  });

  it('leaves out faint gaussians and a stray one', () => {
    expect(casterGeometryFromGaussians(cloud(pair(0, 0, 0), 60))).toBeNull();
    // A lone gaussian beside a filled cube adds nothing.
    const geometry = casterGeometryFromGaussians(cloud([...pair(0, 0, 0), [5, 5, 5]]), {
      voxelSize: 0.1,
    });
    expect((geometry?.index?.count ?? 0) / 3).toBe(12);
  });

  it('refuses a cube of no size', () => {
    expect(() => casterGeometryFromGaussians(cloud(pair(0, 0, 0)), { voxelSize: 0 })).toThrow(
      RangeError,
    );
  });

  it('refuses a mesh over maxTriangles before building it', () => {
    // Two cubes apart, each well inside its cell: 24 triangles.
    const apart = cloud([
      [0.01, 0.01, 0.01],
      [0.02, 0.02, 0.02],
      [0.53, 0.01, 0.01],
      [0.54, 0.02, 0.02],
    ]);
    expect(() => casterGeometryFromGaussians(apart, { maxTriangles: 23 })).toThrow(
      CasterTooLargeError,
    );
    expect(casterGeometryFromGaussians(apart, { maxTriangles: 24 })?.index?.count).toBe(72);
  });
});
