import { describe, expect, it } from 'vitest';
import { fitBox, fitSphere, fitCapsule, fitKDop } from './bodySetup';

const cube = new Float32Array([
  -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5,
  0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
]);
const cloud: number[] = [];
for (const y of [-3, 0, 3])
  for (let i = 0; i < 32; i++)
    cloud.push(Math.cos((i * Math.PI) / 16), y, Math.sin((i * Math.PI) / 16));
const cylinder = new Float32Array(cloud);

describe('Simple collision fits', () => {
  it('fits a unit cube by its AABB, with no padding', () => {
    expect(fitBox(cube)).toMatchObject({
      shape: 'box',
      dims: [0.5, 0.5, 0.5],
      center: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    expect(fitSphere(cube).dims[0]).toBeCloseTo(Math.sqrt(3) / 2);
  });
  it.each([cube, cylinder])('box and sphere contain every vertex', (points) => {
    const box = fitBox(points),
      sphere = fitSphere(points);
    for (let i = 0; i < points.length; i += 3) {
      expect(Math.abs(points[i] - box.center.x)).toBeLessThanOrEqual(box.dims[0] + 1e-7);
      expect(Math.abs(points[i + 1] - box.center.y)).toBeLessThanOrEqual(box.dims[1] + 1e-7);
      expect(Math.abs(points[i + 2] - box.center.z)).toBeLessThanOrEqual(box.dims[2] + 1e-7);
      expect(
        Math.hypot(
          points[i] - sphere.center.x,
          points[i + 1] - sphere.center.y,
          points[i + 2] - sphere.center.z,
        ),
      ).toBeLessThanOrEqual(sphere.dims[0] + 1e-7);
    }
  });
  it('fits a tall cylinder along Y and encloses the rim inside its caps', () => {
    const cap = fitCapsule(cylinder);
    expect(cap.dims[0]).toBeCloseTo(1, 6);
    expect(cap.dims[1]).toBeCloseTo(3, 3);
    expect(cap.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    for (let i = 0; i < cylinder.length; i += 3)
      expect(
        Math.hypot(
          cylinder[i],
          Math.max(0, Math.abs(cylinder[i + 1]) - cap.dims[1]),
          cylinder[i + 2],
        ),
      ).toBeLessThanOrEqual(cap.dims[0] + 1e-7);
  });
  it('chooses X on equal longest extents, and rotates engine Y onto Z', () => {
    const x = fitCapsule(new Float32Array([-2, 0, 0, 2, 0, 0, 0, -1, 0, 0, 1, 0]));
    expect(x.rotation.z).toBeCloseTo(-Math.SQRT1_2);
    const z = fitCapsule(new Float32Array([0, 0, -2, 0, 0, 2, -1, 0, 0, 1, 0, 0]));
    expect(z.rotation.x).toBeCloseTo(Math.SQRT1_2);
    const tie = fitCapsule(new Float32Array([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0]));
    expect(tie.rotation.z).toBeCloseTo(-Math.SQRT1_2);
  });
  it.each([cube, cube.map((v, i) => (i % 3 === 1 ? v * 8 : v))])(
    'expands the radius to contain box corners',
    (points) => {
      const cap = fitCapsule(points);
      expect(cap.dims[0]).toBeCloseTo(Math.SQRT1_2);
      const axis = cap.rotation.z === 0 ? 1 : 0;
      if (points[1] === -4) {
        expect(cap.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
        expect(cap.dims[1]).toBeCloseTo(4);
      }
      for (let i = 0; i < points.length; i += 3) {
        let distance2 = 0;
        for (let a = 0; a < 3; a++) {
          const offset = Math.abs(points[i + a] - [cap.center.x, cap.center.y, cap.center.z][a]);
          distance2 += (a === axis ? Math.max(0, offset - cap.dims[1]) : offset) ** 2;
        }
        expect(Math.sqrt(distance2)).toBeLessThanOrEqual(cap.dims[0] + 1e-7);
      }
    },
  );
  it('handles off-origin sphere and box centers', () => {
    const translated = cube.map((v, i) => v + [4, 2, -3][i % 3]);
    expect(fitBox(translated).center).toEqual({ x: 4, y: 2, z: -3 });
    expect(fitSphere(translated).center).toEqual({ x: 4, y: 2, z: -3 });
  });
  it('validates empty, incomplete, nonfinite and zero-radius inputs', () => {
    for (const fit of [fitBox, fitSphere, fitCapsule]) {
      expect(() => fit(new Float32Array())).toThrow();
      expect(() => fit(new Float32Array([1, 2]))).toThrow();
      expect(() => fit(new Float32Array([NaN, 0, 0]))).toThrow();
    }
    expect(() => fitSphere(new Float32Array([1, 1, 1]))).toThrow('zero-radius');
  });
  it.each([10, 18, 26] as const)('k-DOP %i retains cube hull corners', (count) => {
    const hull = fitKDop(cube, count);
    expect(hull).toHaveLength(24);
    for (let i = 0; i < cube.length; i += 3) {
      let found = false;
      for (let j = 0; j < hull.length; j += 3)
        if (
          Math.hypot(cube[i] - hull[j], cube[i + 1] - hull[j + 1], cube[i + 2] - hull[j + 2]) < 1e-6
        )
          found = true;
      expect(found).toBe(true);
    }
  });
  it.each([10, 18, 26] as const)(
    'k-DOP %i contains a tall cylinder in every support direction',
    (count) => {
      const hull = fitKDop(cylinder, count);
      for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++)
          for (let z = -1; z <= 1; z++) {
            const size = Math.abs(x) + Math.abs(y) + Math.abs(z);
            if (!size || (size === 3 && count !== 26) || (size === 2 && count === 10 && x !== 0))
              continue;
            let original = -Infinity,
              fitted = -Infinity;
            for (let i = 0; i < cylinder.length; i += 3)
              original = Math.max(
                original,
                x * cylinder[i] + y * cylinder[i + 1] + z * cylinder[i + 2],
              );
            for (let i = 0; i < hull.length; i += 3)
              fitted = Math.max(fitted, x * hull[i] + y * hull[i + 1] + z * hull[i + 2]);
            expect(fitted).toBeCloseTo(original, 5);
          }
    },
  );
});
