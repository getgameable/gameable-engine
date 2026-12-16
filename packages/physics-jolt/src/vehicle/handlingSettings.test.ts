import { describe, expect, it } from 'vitest';

import {
  resolveVehicleSettings,
  sanitizeVehicleInput,
  validateVehicleSettings,
} from './handlingSettings';
import { stepVehicleHandling } from './handlingStep';
import type { VehicleSettings } from './handlingTypes';
import { DT, setup } from './testHelpers';

describe('vehicle settings', () => {
  it.each(['arcade', 'grippy', 'drift'] as const)('validates and deeply freezes %s', (preset) => {
    const settings = resolveVehicleSettings(preset);
    expect(() => {
      validateVehicleSettings(settings);
    }).not.toThrow();
    expect(Object.isFrozen(settings)).toBe(true);
    expect(Object.isFrozen(settings.wheels)).toBe(true);
    expect(Object.isFrozen(settings.wheels[0])).toBe(true);
    expect(Object.isFrozen(settings.wheels[0].mount)).toBe(true);
    expect(Object.isFrozen(settings.halfExtents)).toBe(true);
    expect(Object.isFrozen(settings.gripBySlip[0])).toBe(true);
    expect(Object.isFrozen(settings.steeringBySpeed)).toBe(true);
  });

  it('copies overrides before freezing', () => {
    const curve: [number, number][] = [
      [0, 1],
      [10, 0.5],
    ];
    const wheel = { ...resolveVehicleSettings('arcade').wheels[0] };
    const settings = resolveVehicleSettings('arcade', {
      mass: 1000,
      steeringBySpeed: curve,
      wheels: [wheel, wheel, wheel, wheel],
    });
    curve[0][1] = 7;
    wheel.radius = 5;
    expect(settings.mass).toBe(1000);
    expect(settings.steeringBySpeed[0][1]).toBe(1);
    expect(settings.wheels[0].radius).toBe(0.34);
    expect(Object.isFrozen(curve)).toBe(false);
  });

  it.each([
    { mass: NaN },
    { mass: 0 },
    { acceleration: Infinity },
    { acceleration: undefined },
    { mass: -1 },
    { halfExtents: [-1, 1, 1] },
    { maxSpeed: 0 },
    { driftRecovery: -1 },
    { rearHandbrakeGrip: 2 },
    { airControl: 2 },
    { steeringBySpeed: [] },
    {
      steeringBySpeed: [
        [0, 1],
        [0, 0.5],
      ],
    },
    {
      gripBySlip: [
        [1, 1],
        [0, 1],
      ],
    },
    { gripBySlip: [[0, NaN]] },
    { gripBySlip: [[0, -1]] },
  ] as Partial<VehicleSettings>[])('rejects invalid tuning %j', (overrides) => {
    expect(() => resolveVehicleSettings('arcade', overrides)).toThrow(RangeError);
  });

  it('rejects wheel count, nonfinite mounts and negative wheel lengths', () => {
    const settings = resolveVehicleSettings('arcade');
    expect(() => {
      validateVehicleSettings({ ...settings, wheels: [] } as unknown as VehicleSettings);
    }).toThrow();
    for (const override of [
      { radius: -1 },
      { restLength: -1 },
      { travel: -1 },
      { springHz: NaN },
      { dampingRatio: Infinity },
      { mount: [0, NaN, 0] },
    ]) {
      const wheel = { ...settings.wheels[0], ...override };
      expect(() => {
        validateVehicleSettings({
          ...settings,
          wheels: [wheel, ...settings.wheels.slice(1)],
        } as unknown as VehicleSettings);
      }).toThrow();
    }
  });

  it('clamps finite controls in place and rejects nonfinite controls atomically', () => {
    const input = { throttle: 2, steer: -3, brake: -1, handbrake: 4 };
    sanitizeVehicleInput(input, input);
    expect(input).toEqual({ throttle: 1, steer: -1, brake: 0, handbrake: 1 });
    for (const key of ['throttle', 'steer', 'brake', 'handbrake'] as const) {
      for (const value of [NaN, Infinity, -Infinity]) {
        const invalid = { ...input, [key]: value };
        expect(() => {
          sanitizeVehicleInput(invalid, input);
        }).toThrow(RangeError);
        const t = setup();
        expect(() => {
          stepVehicleHandling(t.settings, invalid, t.contacts, 0, 0, DT, t.output.state, t.output);
        }).toThrow();
      }
    }
    expect(input.throttle).toBe(1);
  });
});
