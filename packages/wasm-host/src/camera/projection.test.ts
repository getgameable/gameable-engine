import { expect, it } from 'vitest';
import { PerspectiveCamera, WebGPUCoordinateSystem } from 'three/webgpu';
import { viewInfo } from '@gameable/sdk';
import { createCameraProjection } from './projection';
import { cameraMatrices } from './matrices';

it('reconfigures the stable host camera for orthographic and legacy perspective records', () => {
  const camera = new PerspectiveCamera();
  camera.coordinateSystem = WebGPUCoordinateSystem;
  camera.aspect = 2;
  const apply = createCameraProjection(camera);
  apply(viewInfo.create({ projection: 'orthographic', orthoWidth: 20, near: -10, far: 100 }));
  expect(camera.isPerspectiveCamera).toBe(false);
  expect(camera.projectionMatrix.elements[0]).toBeCloseTo(0.1);
  expect(camera.projectionMatrix.elements[5]).toBeCloseTo(0.2);
  camera.aspect = 1;
  camera.updateProjectionMatrix();
  expect(camera.projectionMatrix.elements[0]).toBeCloseTo(0.1);
  expect(camera.projectionMatrix.elements[5]).toBeCloseTo(0.1);
  apply(viewInfo.create());
  expect(camera.isPerspectiveCamera).toBe(true);
  expect(camera.projectionMatrix.elements[15]).toBe(0);
});

it('matches guest matrices for constrained aspect, offsets and automatic ortho clips', () => {
  const camera = new PerspectiveCamera();
  camera.coordinateSystem = WebGPUCoordinateSystem;
  camera.aspect = 2;
  const apply = createCameraProjection(camera);
  const state = viewInfo.create({
    projection: 'orthographic',
    orthoWidth: 20,
    autoCalculateOrthoPlanes: true,
    useCameraHeightAsViewTarget: true,
    position: { x: 0, y: 50, z: 0 },
    aspectRatio: 1,
    constrainAspectRatio: true,
    offCenterProjectionOffset: { x: 0.2, y: -0.1 },
  });
  apply(state);
  expect(camera.near).toBe(-50);
  expect(camera.far).toBe(100);
  expect(camera.userData['constrainedAspectRatio']).toBe(1);
  expect(camera.projectionMatrix.elements[12]).toBeCloseTo(-0.2);
  const first = cameraMatrices(camera);
  first.projection[0] = 999;
  expect(cameraMatrices(camera).projection[0]).toBeCloseTo(0.1);
  state.offCenterProjectionOffset!.x = 0.8;
  camera.updateProjectionMatrix();
  expect(camera.projectionMatrix.elements[12]).toBeCloseTo(-0.2);
});

it('releases projection overrides for the existing fight camera', () => {
  const camera = new PerspectiveCamera();
  const apply = createCameraProjection(camera);
  apply(viewInfo.create({ projection: 'orthographic', orthoWidth: 20 }));
  camera.fov = 40;
  apply();
  expect(camera.isPerspectiveCamera).toBe(true);
  expect(camera.fov).toBe(40);
  expect(camera.projectionMatrix.elements[15]).toBe(0);
});
