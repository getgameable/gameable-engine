import { describe, expect, it } from 'vitest';

import { lightFactorsFor } from './lights.js';

describe('the point lights under a scaled rig', () => {
  it('leaves life size alone', () => {
    expect(lightFactorsFor(1)).toEqual({ intensity: 1, distance: 1 });
  });

  it('dims a light by the size squared and shortens its reach by the size on a table', () => {
    // A twentieth: the view-space distances are twenty times shorter, so the inverse-square light would be 400 times
    // brighter and reach twenty times farther; the factors undo exactly that.
    const twentieth = lightFactorsFor(20);
    expect(twentieth.intensity).toBeCloseTo(1 / 400, 9);
    expect(twentieth.distance).toBeCloseTo(1 / 20, 9);
    const eighth = lightFactorsFor(1 / 0.12);
    expect(eighth.intensity).toBeCloseTo(0.12 * 0.12, 9);
    expect(eighth.distance).toBeCloseTo(0.12, 9);
  });

  it('refuses nonsense scales', () => {
    expect(lightFactorsFor(0)).toEqual({ intensity: 1, distance: 1 });
    expect(lightFactorsFor(Number.NaN)).toEqual({ intensity: 1, distance: 1 });
    expect(lightFactorsFor(-3)).toEqual({ intensity: 1, distance: 1 });
  });
});
