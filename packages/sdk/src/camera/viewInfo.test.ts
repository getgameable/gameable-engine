import { expect, it } from 'vitest';
import { viewInfo } from './viewInfo';
import { roundCameraState } from './round';

it('creates independent views and compares optional projection and post settings', () => {
  const overrides = { postProcessSettings: { tint: { x: 1, y: 0.5, z: 1 } } };
  const a = viewInfo.create(overrides),
    b = viewInfo.create(overrides);
  expect(viewInfo.equals(a, b)).toBe(true);
  if (a.postProcessSettings?.tint) a.postProcessSettings.tint.y = 0;
  expect(overrides.postProcessSettings.tint.y).toBe(0.5);
  expect(viewInfo.equals(a, b)).toBe(false);
  a.orthoWidth = 40;
  expect(viewInfo.equals(a, b)).toBe(false);
});

it('blends numeric view fields and shortest-arc rotation and selects discrete fields', () => {
  const a = viewInfo.create({ orthoWidth: 10 });
  const b = viewInfo.create({
    position: { x: 8, y: 0, z: 0 },
    orthoWidth: 30,
    projection: 'orthographic',
    rotation: { x: 0, y: 0, z: 0, w: -1 },
    fovYDeg: 90,
  });
  viewInfo.blendViewInfo(a, b, 0.5);
  expect(a.position.x).toBe(4);
  expect(a.orthoWidth).toBe(20);
  expect(a.fovYDeg).toBe(80);
  expect(a.rotation.w).toBeCloseTo(1);
  expect(a.projection).toBe('orthographic');
});

it('scales and accumulates weighted view contributions and manages overscan', () => {
  const a = viewInfo.create({ position: { x: 4, y: 0, z: 0 }, orthoWidth: 10 });
  const b = viewInfo.create({ position: { x: 8, y: 0, z: 0 }, orthoWidth: 20 });
  viewInfo.applyBlendWeight(a, 0.25);
  viewInfo.addWeightedViewInfo(a, b, 0.75);
  expect(a.position.x).toBe(7);
  expect(a.orthoWidth).toBe(17.5);
  viewInfo.applyOverscan(a, 0.2);
  expect(viewInfo.getOverscan(a)).toBe(0.2);
  viewInfo.clearOverscan(a);
  expect(viewInfo.getOverscan(a)).toBe(0);
});

it('rounds added wire fields and nested settings to f32 without changing entity ids', () => {
  const a = viewInfo.create({
    orthoWidth: 0.1,
    follow: 16777217,
    postProcessSettings: { exposure: 0.2, tint: { x: 0.1, y: 1, z: 1 } },
  });
  roundCameraState(a);
  expect(a.orthoWidth).toBe(Math.fround(0.1));
  expect(a.postProcessSettings?.tint?.x).toBe(Math.fround(0.1));
  expect(a.follow).toBe(16777217);
});
