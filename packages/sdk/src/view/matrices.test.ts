import { expect, it } from 'vitest';
import { viewInfo } from '../camera/viewInfo';
import { projectToScreen, rayFromCamera } from './projection';
import { projectionMatrix, unproject, viewMatrix, screenCoordinates } from './matrices';
import { cameraFrustum, makeFrustum } from '../camera/frustum';

it.each(['perspective', 'orthographic'] as const)(
  'round trips constrained off-center %s projection',
  (projection) => {
    const camera = viewInfo.create({
      projection,
      orthoWidth: 20,
      aspectRatio: 1,
      constrainAspectRatio: true,
      offCenterProjectionOffset: { x: 0.2, y: -0.1 },
    });
    const view = { width: 800, height: 400 };
    const point = { x: 2, y: 1, z: -10 },
      out = { x: 0, y: 0, z: 0 };
    const pixel = { x: 0, y: 0, depth: 0, visible: false };
    expect(projectToScreen(camera, view, point, pixel)).toBe(true);
    expect(unproject(camera, view, pixel.x, pixel.y, pixel.depth, out)).toBe(true);
    expect(out.x).toBeCloseTo(point.x);
    expect(out.y).toBeCloseTo(point.y);
    expect(out.z).toBeCloseTo(point.z);
    const matrix = new Float64Array(16);
    expect(projectionMatrix(camera, view, matrix)).toBe(true);
    const clipW = matrix[11] * point.z + matrix[15];
    const clipX = (matrix[0] * point.x + matrix[8] * point.z + matrix[12]) / clipW;
    expect(200 + (clipX + 1) * 200).toBeCloseTo(pixel.x);
    expect(viewMatrix(camera, view, matrix)).toBe(true);
    expect(matrix[0]).toBe(1);
    expect(matrix[15]).toBe(1);
  },
);

it('uses horizontal orthographic width and automatic target-based clipping', () => {
  const camera = viewInfo.create({
    projection: 'orthographic',
    orthoWidth: 20,
    autoCalculateOrthoPlanes: true,
    viewTargetPosition: { x: 0, y: 0, z: -50 },
    autoPlaneShift: 2,
  });
  const frustum = makeFrustum();
  cameraFrustum(camera, 800, 400, frustum);
  expect(frustum.halfWidth).toBe(10);
  expect(frustum.halfHeight).toBe(5);
  expect(frustum.near).toBe(-48);
  expect(frustum.far).toBe(102);
  const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  rayFromCamera(camera, { width: 800, height: 400 }, 800, 200, ray);
  expect(ray.origin.x).toBe(10);
  expect(ray.direction.z).toBe(-1);
});

it('converts offset viewport pixels and clamps normalized screen coordinates', () => {
  const rectangle = { x: 100, y: 50, width: 400, height: 200 },
    out = { x: 0, y: 0 };
  screenCoordinates(rectangle, 300, 150, out);
  expect(out).toEqual({ x: 0, y: 0 });
  screenCoordinates(rectangle, 2, -2, out, true, true);
  expect(out).toEqual({ x: 500, y: 250 });
});

it('preserves the selected FOV axis and expands asymmetric margins consistently', () => {
  const camera = viewInfo.create({
    aspectRatio: 1,
    aspectRatioAxisConstraint: 'maintain-x',
    asymmetricOverscan: { x: 0, y: 1, z: 0, w: 0 },
  });
  const f = makeFrustum();
  cameraFrustum(camera, 800, 400, f);
  const original = Math.tan((70 * Math.PI) / 360);
  expect(f.halfWidth).toBeCloseTo(original * 1.5);
  expect(f.halfHeight).toBeCloseTo(original / 2);
  expect(f.centerX).toBeCloseTo(1 / 3);
  camera.overrideAspectRatioAxisConstraint = false;
  cameraFrustum(camera, 800, 400, f);
  expect(f.halfHeight).toBeCloseTo(original);
});
