import { describe, expect, it } from 'vitest';
import { Bone, Matrix4, MeshBasicMaterial, Skeleton, SkinnedMesh, Vector3 } from 'three/webgpu';
import { bodyOfPoints, pointsStep } from './pointsBody';

/** A filled box of points, 1 m tall: the lower half on joint 0, the upper half on joint 1, and one stray point. */
function post(): { count: number; centers: Float32Array; joint: Uint32Array } {
  const centers: number[] = [];
  const joint: number[] = [];
  for (let x = 0; x < 20; x++)
    for (let y = 0; y < 100; y++)
      for (let z = 0; z < 20; z++) {
        centers.push(x * 0.01, y * 0.01, z * 0.01);
        joint.push(y < 50 ? 0 : 1);
      }
  centers.push(0.9, 0.5, 0.1);
  joint.push(1);
  return {
    count: joint.length,
    centers: new Float32Array(centers),
    joint: new Uint32Array(joint),
  };
}

const body = () => {
  const geometry = bodyOfPoints(post());
  if (!geometry) throw new Error('no body');
  return geometry;
};

describe('the body made of a creature’s points', () => {
  it('has the points’ shape, and a stray point makes nothing', () => {
    const geometry = body();
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    const cube = 0.99 / 64;
    expect(box?.min.y).toBeCloseTo(0, 5);
    expect(box?.max.y).toBeGreaterThan(0.98);
    expect(box?.max.y).toBeLessThan(0.99 + 2 * cube);
    expect(box?.max.x).toBeLessThan(0.19 + 2 * cube);
  });

  it('is closed, its faces turned outward: the faces add up to the volume it fills', () => {
    const geometry = body();
    const p = geometry.getAttribute('position');
    const index = geometry.getIndex();
    if (!index) throw new Error('no index');
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    let volume = 0;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(p, index.getX(i));
      b.fromBufferAttribute(p, index.getX(i + 1));
      c.fromBufferAttribute(p, index.getX(i + 2));
      volume += a.dot(b.cross(c)) / 6;
    }
    // 0.19 x 0.99 x 0.19 m of points, and up to a cube more on each side
    expect(volume).toBeGreaterThan(0.19 * 0.99 * 0.19);
    expect(volume).toBeLessThan(0.23 * 1.03 * 0.23);
  });

  it('moves with the joints its points move with, and the corners between two joints with both', () => {
    const geometry = body();
    const weight = geometry.getAttribute('skinWeight');
    const p = geometry.getAttribute('position');
    for (let i = 0; i < weight.count; i++)
      expect(weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i)).toBeCloseTo(1, 5);
    const low = new Bone();
    const high = new Bone();
    const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
    mesh.bind(new Skeleton([low, high], [new Matrix4(), new Matrix4()]), new Matrix4());
    high.position.x = 1;
    low.updateMatrixWorld(true);
    high.updateMatrixWorld(true);
    const v = new Vector3();
    let between = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const { x, y } = v;
      mesh.applyBoneTransform(i, v);
      const moved = v.x - x;
      if (y < 0.45) expect(moved).toBeCloseTo(0, 5);
      else if (y > 0.55) expect(moved).toBeCloseTo(1, 5);
      else if (moved > 0.05 && moved < 0.95) between++;
    }
    expect(between).toBeGreaterThan(0);
  });

  it('is nothing without points', () => {
    expect(
      bodyOfPoints({ count: 0, centers: new Float32Array(0), joint: new Uint32Array(0) }),
    ).toBeNull();
  });

  it('reads one point in a few of a dense creature, every point of a small one', () => {
    expect(pointsStep(60_000)).toBe(1);
    expect(pointsStep(897_401)).toBe(3);
  });
});
