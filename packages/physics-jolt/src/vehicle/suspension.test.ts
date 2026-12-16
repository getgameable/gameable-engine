import { describe, expect, it } from 'vitest';

import { computeSuspensionLoad } from './suspension';
import { DT, setup } from './testHelpers';

describe('suspension', () => {
  it('settles a static sprung mass within travel after ten seconds', () => {
    const { settings } = setup();
    const wheel = settings.wheels[0];
    const force = { normal: 0, forward: 0, lateral: 0 };
    let compression = 0;
    let velocity = 0;
    for (let step = 0; step < 10 / DT; step++) {
      computeSuspensionLoad(wheel, settings.mass, true, compression, velocity, force);
      velocity += (9.81 - force.normal / (settings.mass / 4)) * DT;
      compression += velocity * DT;
    }
    expect(compression).toBeCloseTo(9.81 / (2 * Math.PI * wheel.springHz) ** 2, 5);
    expect(compression).toBeLessThan(wheel.travel);
    expect(Math.abs(velocity)).toBeLessThan(1e-5);
    expect(force.normal).toBeCloseTo((settings.mass * 9.81) / 4, 3);
  });
});
