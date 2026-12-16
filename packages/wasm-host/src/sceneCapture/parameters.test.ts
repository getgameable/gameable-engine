import { expect, it } from 'vitest';
import { CaptureParameters } from './parameters';

it('preserves full 32-bit masks and priorities through the existing f32 material transport', () => {
  const capture = new CaptureParameters();
  const scalar = (name: string, value: number): void => {
    capture.apply(name, { tag: 'scalar', val: Math.fround(value) });
  };
  scalar('lightingLayers.low', 1);
  scalar('lightingLayers.high', 0x8000);
  expect(capture.config.lightingLayers).toBe(0x80000001);
  scalar('priority.low', 1);
  scalar('priority.high', 0x8000);
  expect(capture.config.priority).toBe(-2147483647);
  scalar('priority.low', 0xffff);
  scalar('priority.high', 0x7fff);
  expect(capture.config.priority).toBe(2147483647);
});

it('preserves partial grading fields for inheritance and replaces blendables by numeric identity', () => {
  const capture = new CaptureParameters();
  capture.apply('post.exposure', { tag: 'scalar', val: 3 });
  capture.apply('post.exposure.enabled', { tag: 'boolean', val: false });
  expect(capture.config.postProcessSettings.exposure).toBeUndefined();
  capture.apply('blend.7.weight', { tag: 'scalar', val: 0.5 });
  capture.apply('blend.7.exposure', { tag: 'scalar', val: 2 });
  capture.apply('blend.7.weight', { tag: 'scalar', val: 0.25 });
  expect(capture.config.blendables).toHaveLength(1);
  expect(capture.config.blendables[0].weight).toBe(0.25);
  capture.apply('blend.7.weight', { tag: 'scalar', val: 0 });
  expect(capture.config.blendables[0].weight).toBe(0);
});

it('accepts automatic orthographic settings through the existing parameter wire', () => {
  const capture = new CaptureParameters();
  for (const name of [
    'autoCalculateOrthoPlanes',
    'updateOrthoPlanes',
    'useCameraHeightAsViewTarget',
  ]) {
    capture.apply(name, { tag: 'boolean', val: true });
  }
  capture.apply('autoPlaneShift', { tag: 'scalar', val: -4 });
  expect(capture.config).toMatchObject({
    autoCalculateOrthoPlanes: true,
    autoPlaneShift: -4,
    updateOrthoPlanes: true,
    useCameraHeightAsViewTarget: true,
  });
});
