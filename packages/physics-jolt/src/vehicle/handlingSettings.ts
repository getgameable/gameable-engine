import { clamp, finite } from './handlingMath';
import type { Curve, VehicleInput, VehicleSettings, VehicleWheel } from './handlingTypes';

/**
 * Reject nonfinite or negative tuning.
 *
 * @param value - Number to inspect.
 */
function nonnegative(value: number): void {
  finite(value);
  if (value < 0) throw new RangeError('Vehicle settings must be non-negative');
}

/**
 * Validate nonnegative points with strictly ascending x.
 *
 * @param curve - Piecewise linear multiplier points.
 */
function validateCurve(curve: Curve): void {
  if (curve.length === 0) throw new RangeError('Vehicle curve must not be empty');
  let previous = -Infinity;
  for (const point of curve) {
    nonnegative(point[0]);
    nonnegative(point[1]);
    if (point[0] <= previous) throw new RangeError('Vehicle curve x must strictly ascend');
    previous = point[0];
  }
}

/**
 * Validate once before stepping; throws RangeError for invalid tuning.
 *
 * @param settings - Validated SI tuning.
 * @example
 * validateVehicleSettings(resolveVehicleSettings('grippy'));
 */
export function validateVehicleSettings(settings: VehicleSettings): void {
  for (const value of [
    settings.mass,
    settings.maxSpeed,
    settings.reverseSpeed,
    settings.acceleration,
    settings.brakeDeceleration,
    settings.steerAngle,
    settings.steerRate,
    settings.rearHandbrakeGrip,
    settings.driftRecovery,
    settings.rollingDrag,
    settings.downforce,
    settings.antiRoll,
    settings.uprightAssist,
    settings.airControl,
  ])
    nonnegative(value);
  if (settings.mass <= 0 || settings.maxSpeed <= 0 || settings.reverseSpeed <= 0)
    throw new RangeError('Vehicle mass and speed limits must be positive');
  const wheels: readonly VehicleWheel[] = settings.wheels;
  if (wheels.length !== 4) throw new RangeError('Vehicle needs exactly four wheels');
  for (const length of settings.halfExtents) nonnegative(length);
  for (const wheel of settings.wheels) {
    for (const value of wheel.mount) finite(value);
    nonnegative(wheel.radius);
    nonnegative(wheel.restLength);
    nonnegative(wheel.travel);
    nonnegative(wheel.springHz);
    nonnegative(wheel.dampingRatio);
    if (wheel.radius <= 0) throw new RangeError('Wheel radius must be positive');
  }
  validateCurve(settings.steeringBySpeed);
  validateCurve(settings.gripBySlip);
  if (settings.rearHandbrakeGrip > 1 || settings.airControl > 1)
    throw new RangeError('Grip and air control must be in [0,1]');
}

/**
 * Resolve and deeply freeze an owned settings copy. Defaults are tuning
 * candidates: 1200 kg, 40/12 m/s limits, 8 m/s² drive, 14 m/s² braking,
 * 2 Hz springs with 0.8 damping and 0.3 m travel. Presets vary tire grip and
 * recovery, not geometry. Override wheels/curves as complete arrays.
 *
 * @param preset - Base handling candidate.
 * @param overrides - Complete replacement fields, copied before freezing.
 * @returns An owned, deeply frozen settings object.
 * @example
 * const settings = resolveVehicleSettings('drift', { maxSpeed: 35 });
 */
export function resolveVehicleSettings(
  preset: 'arcade' | 'grippy' | 'drift',
  overrides: Partial<VehicleSettings> = {},
): Readonly<VehicleSettings> {
  const wheels: VehicleSettings['wheels'] = [0, 1, 2, 3].map((i) => ({
    mount: [i % 2 === 0 ? -0.8 : 0.8, 0, i < 2 ? 1.3 : -1.3],
    radius: 0.34,
    restLength: 0.4,
    travel: 0.3,
    springHz: 2,
    dampingRatio: 0.8,
    steer: i < 2,
    driven: true,
    handbrake: i >= 2,
  })) as unknown as VehicleSettings['wheels'];
  const grip = preset === 'grippy' ? 1.4 : preset === 'drift' ? 0.85 : 1.1;
  const settings: VehicleSettings = {
    halfExtents: [0.9, 0.4, 1.8],
    mass: 1200,
    wheels,
    maxSpeed: 40,
    reverseSpeed: 12,
    acceleration: 8,
    brakeDeceleration: 14,
    reverseAsBrake: true,
    steerAngle: 32,
    steerRate: 120,
    steeringBySpeed: [
      [0, 1],
      [15, 0.65],
      [40, 0.3],
    ],
    gripBySlip: [
      [0, grip],
      [0.2, grip],
      [1, grip * 0.7],
    ],
    rearHandbrakeGrip: 0.2,
    driftRecovery: preset === 'drift' ? 1.2 : 0.6,
    rollingDrag: 0.2,
    downforce: 2,
    antiRoll: 6000,
    uprightAssist: 1500,
    airControl: 0,
    ...overrides,
  };
  validateVehicleSettings(settings);
  // Copy before freezing: callers retain ownership of their override arrays.
  settings.halfExtents = Object.freeze([...settings.halfExtents]);
  settings.wheels = Object.freeze(
    settings.wheels.map((wheel) =>
      Object.freeze({
        ...wheel,
        mount: Object.freeze([...wheel.mount]),
      }),
    ),
  ) as unknown as VehicleSettings['wheels'];
  settings.steeringBySpeed = Object.freeze(
    settings.steeringBySpeed.map((p) => Object.freeze([p[0], p[1]] as const)),
  );
  settings.gripBySlip = Object.freeze(
    settings.gripBySlip.map((p) => Object.freeze([p[0], p[1]] as const)),
  );
  return Object.freeze(settings);
}

/**
 * Clamp finite controls into caller storage; rejects NaN and infinities.
 * Can sanitize in place. Validation precedes writes to avoid partial input.
 *
 * @param input - Control intent; finite values are clamped.
 * @param out - Caller-owned output storage.
 * @example
 * const input = { throttle: 2, steer: 0, brake: 0, handbrake: 0 };
 * sanitizeVehicleInput(input, input); // throttle becomes 1
 */
export function sanitizeVehicleInput(input: Readonly<VehicleInput>, out: VehicleInput): void {
  finite(input.throttle);
  finite(input.steer);
  finite(input.brake);
  finite(input.handbrake);
  out.throttle = clamp(input.throttle, -1, 1);
  out.steer = clamp(input.steer, -1, 1);
  out.brake = clamp(input.brake, 0, 1);
  out.handbrake = clamp(input.handbrake, 0, 1);
}
