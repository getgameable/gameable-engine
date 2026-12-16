import { describe, expect, it } from 'vitest';

import { computeSuspensionLoad } from './suspension';
import { setup } from './testHelpers';
import { computeTireForces } from './tires';

describe('tires', () => {
  it('bounds spring loads and saturates the combined tire force', () => {
    const t = setup();
    const force = t.output.wheels[0];
    computeSuspensionLoad(t.settings.wheels[0], t.settings.mass, true, 0.1, -100, force);
    expect(force.normal).toBe(0);
    computeSuspensionLoad(t.settings.wheels[0], t.settings.mass, true, 100, 1000, force);
    const maximum = (t.settings.mass / 4) * (4 * Math.PI) ** 2 * 0.3 * 3;
    expect(force.normal).toBeCloseTo(maximum);
    force.normal = 100;
    computeTireForces(t.settings, 5, 20, 10, 1e6, 1, force);
    expect(Math.hypot(force.forward, force.lateral)).toBeLessThanOrEqual(110);
    expect(force.lateral).toBeLessThan(0);
  });
});
