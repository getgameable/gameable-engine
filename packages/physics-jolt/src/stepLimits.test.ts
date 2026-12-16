import { expect, it, vi } from 'vitest';
import { StepLimits, MIN_PHYSICS_DT } from './stepLimits.js';
it('clamps every invalid edge and warns once per world', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const limits = new StepLimits();
    for (const [dt, substeps, expectedDt, expectedSteps] of [
      [NaN, NaN, 1 / 60, 1],
      [undefined as unknown as number, undefined as unknown as number, 1 / 60, 1],
      [1e-9, 0, 1e-9, 1],
      [Infinity, Infinity, 0.25, 16],
      [-Infinity, -Infinity, MIN_PHYSICS_DT, 1],
      [0, 0, MIN_PHYSICS_DT, 1],
      [-1, 1.6, MIN_PHYSICS_DT, 2],
      [100, 30, 0.25, 16],
      [1 / 60, 1, 1 / 60, 1],
    ]) {
      limits.validate(dt, substeps);
      expect([limits.dt, limits.substeps]).toEqual([expectedDt, expectedSteps]);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('GAMEABLE_BAD_PHYSICS_DT: NaN');
  } finally {
    warn.mockRestore();
  }
});
