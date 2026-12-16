import { expect, it, vi } from 'vitest';
import { viewInfo } from '@gameable/sdk';
import type { LensBlur } from '@gameable/core';
import { createCameraDof } from './dof';

it('uses the existing optional perspective DOF pass, weights strength and releases it', () => {
  const setLensBlur = vi.fn<(lens: LensBlur | null) => void>();
  const apply = createCameraDof({ setLensBlur });
  const view = viewInfo.create({
    postProcessBlendWeight: 0.5,
    postProcessSettings: { depthOfField: { focus: 4, strength: 0.8 } },
  });
  apply(view);
  expect(setLensBlur).toHaveBeenLastCalledWith({
    focus: 4,
    fStop: 1.4,
    strength: 0.4,
    maxRadius: 24,
  });
  apply(view);
  expect(setLensBlur).toHaveBeenCalledTimes(1);
  view.projection = 'orthographic';
  apply(view);
  expect(setLensBlur).toHaveBeenLastCalledWith(null);
  expect(() => {
    createCameraDof(undefined)(view);
  }).not.toThrow();
});
