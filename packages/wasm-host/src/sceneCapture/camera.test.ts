import { expect, it } from 'vitest';
import { Object3D } from 'three/webgpu';
import { CaptureCamera } from './camera';
import { CaptureParameters } from './parameters';

it('uses shared automatic ortho planes, shift and live capture height', () => {
  const lens = new CaptureCamera();
  const parameters = new CaptureParameters();
  const c = parameters.config;
  const root = new Object3D();
  c.projection = 'orthographic';
  c.orthoWidth = 20;
  c.autoCalculateOrthoPlanes = true;
  c.autoPlaneShift = 2;
  root.position.y = 50;
  lens.update(parameters, root, 800, 400);
  expect(lens.orthographic.left).toBe(-10);
  expect(lens.orthographic.top).toBe(5);
  expect(lens.camera.near).toBe(-18);
  expect(lens.camera.far).toBe(22);

  c.autoCalculateOrthoPlanes = false;
  c.updateOrthoPlanes = true;
  c.useCameraHeightAsViewTarget = true;
  lens.update(parameters, root, 800, 400);
  expect(lens.camera.near).toBe(-48);
  expect(lens.camera.far).toBe(102);
  root.position.y = 80;
  lens.update(parameters, root, 800, 400);
  expect(lens.camera.near).toBe(-78);
  expect(lens.camera.far).toBe(162);

  parameters.explicitPose = true;
  parameters.position.y = 60;
  c.maxViewDistance = 90;
  lens.update(parameters, root, 800, 400);
  expect(lens.camera.near).toBe(-58);
  expect(lens.camera.far).toBe(90);

  c.updateOrthoPlanes = false;
  c.overrideNear = true;
  c.near = 3;
  lens.update(parameters, root, 800, 400);
  expect(lens.camera.near).toBe(3);
  expect(lens.camera.far).toBe(90);
});
