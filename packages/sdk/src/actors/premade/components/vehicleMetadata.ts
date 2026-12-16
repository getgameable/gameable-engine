import type { PropMeta } from '../../metadata';

/**
 * Shared vehicle authoring metadata, in SI units.
 *
 * @example const fields = vehicleOptionsMeta;
 */
export const vehicleOptionsMeta: Record<string, PropMeta> = {
  handling: {
    description: 'Base tuning; explicit fields override the preset.',
    type: 'enum',
    values: ['arcade', 'grippy', 'drift'],
  },
  collision: { description: 'Chassis collision profile.', type: 'enum', values: ['Vehicle'] },
  halfExtents: { description: 'Box chassis half sizes.', type: 'vec3', min: 0, unit: 'metres' },
  mass: { description: 'Dynamic chassis mass.', type: 'number', min: 0, unit: 'kilograms' },
  wheels: {
    description:
      'Exactly four wheels: local mount, radius/restLength/travel in metres, springHz, dampingRatio, steer/driven/handbrake flags.',
    type: 'array',
  },
  maxSpeed: { description: 'Forward speed cap.', type: 'number', min: 0, unit: 'metres/second' },
  reverseSpeed: {
    description: 'Reverse speed cap.',
    type: 'number',
    min: 0,
    unit: 'metres/second',
  },
  acceleration: {
    description: 'Drive acceleration.',
    type: 'number',
    min: 0,
    unit: 'metres/second²',
  },
  brakeDeceleration: {
    description: 'Braking acceleration.',
    type: 'number',
    min: 0,
    unit: 'metres/second²',
  },
  reverseAsBrake: { description: 'Opposite throttle brakes before reversing.', type: 'boolean' },
  steerAngle: { description: 'Maximum steering angle.', type: 'number', min: 0, unit: 'degrees' },
  steerRate: { description: 'Steering slew rate.', type: 'number', min: 0, unit: 'degrees/second' },
  steeringBySpeed: {
    description: 'Ascending [speed m/s, steering multiplier] points.',
    type: 'array',
  },
  gripBySlip: { description: 'Ascending [slip, grip multiplier] points.', type: 'array' },
  rearHandbrakeGrip: { description: 'Rear grip with handbrake.', type: 'number', min: 0, max: 1 },
  driftRecovery: { description: 'Grip recovery time.', type: 'number', min: 0, unit: 'seconds' },
  rollingDrag: {
    description: 'Coasting deceleration.',
    type: 'number',
    min: 0,
    unit: 'metres/second²',
  },
  downforce: {
    description: 'Speed squared downforce coefficient.',
    type: 'number',
    min: 0,
    unit: 'N/(m/s)²',
  },
  antiRoll: { description: 'Axle load transfer stiffness.', type: 'number', min: 0, unit: 'N/m' },
  uprightAssist: { description: 'Bounded upright torque.', type: 'number', min: 0, unit: 'N m' },
  airControl: { description: 'Airborne assist fraction.', type: 'number', min: 0, max: 1 },
};
