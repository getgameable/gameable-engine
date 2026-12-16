/**
 * Piecewise linear [input, multiplier] points; x must strictly increase.
 *
 * @example
 * const curve: Curve = [[0, 1], [30, 0.5]];
 */
export type Curve = readonly (readonly [number, number])[];

/**
 * Wheel geometry in metres, frequency in Hz, and dimensionless damping.
 * Mount coordinates use chassis-local axes; handbrake marks the rear axle.
 *
 * @example
 * const wheel: VehicleWheel = { mount: [-0.8, 0, 1.3], radius: 0.34,
 *   restLength: 0.4, travel: 0.3, springHz: 2, dampingRatio: 0.8,
 *   steer: true, driven: true, handbrake: false };
 */
export interface VehicleWheel {
  mount: readonly [number, number, number];
  radius: number;
  restLength: number;
  travel: number;
  springHz: number;
  dampingRatio: number;
  steer: boolean;
  driven: boolean;
  handbrake: boolean;
}

/**
 * SI settings; steerAngle is degrees and steerRate degrees/second.
 * Curves map absolute speed (m/s) and dimensionless slip to multipliers.
 * downforce is N/(m/s)^2; uprightAssist is maximum N m; airControl is [0,1].
 * antiRoll is N/m, reserved for the host's axle load transfer.
 *
 * @example
 * const settings: VehicleSettings = resolveVehicleSettings('arcade');
 */
export interface VehicleSettings {
  halfExtents: readonly [number, number, number];
  mass: number;
  wheels: readonly [VehicleWheel, VehicleWheel, VehicleWheel, VehicleWheel];
  maxSpeed: number;
  reverseSpeed: number;
  acceleration: number;
  brakeDeceleration: number;
  reverseAsBrake: boolean;
  steerAngle: number;
  steerRate: number;
  steeringBySpeed: Curve;
  gripBySlip: Curve;
  rearHandbrakeGrip: number;
  driftRecovery: number;
  rollingDrag: number;
  downforce: number;
  antiRoll: number;
  uprightAssist: number;
  airControl: number;
}

/**
 * Normalized control intent; throttle/steer [-1,1], brakes [0,1].
 *
 * @example
 * const input: VehicleInput = { throttle: 1, steer: 0, brake: 0, handbrake: 0 };
 */
export interface VehicleInput {
  throttle: number;
  steer: number;
  brake: number;
  handbrake: number;
}

/**
 * Persistent wheel telemetry and grip recovery history; spin is radians.
 *
 * @example
 * const wheel: VehicleWheelState = { compression: 0, spin: 0, slip: 0, grip: 1 };
 */
export interface VehicleWheelState {
  compression: number;
  spin: number;
  slip: number;
  grip: number;
}

/**
 * Borrowed mutable state; speed is signed m/s, steer is radians.
 * supportBits uses bits 0..3 in settings wheel order.
 *
 * @example
 * const state: VehicleState = createVehicleStepOutput().state;
 */
export interface VehicleState {
  speed: number;
  supportBits: number;
  steer: number;
  reversing: boolean;
  braking: boolean;
  wheels: VehicleWheelState[];
}

/**
 * Host-provided wheel-frame contact data; velocities are relative to support.
 * compressionVelocity is positive when the spring compresses (m/s).
 * forwardSlip is wheel rim speed minus ground speed (m/s).
 *
 * @example
 * const contact: VehicleContact = { supported: true, compression: 0.1,
 *   compressionVelocity: 0, forwardSpeed: 5, lateralSpeed: 0, forwardSlip: 0 };
 */
export interface VehicleContact {
  supported: boolean;
  compression: number;
  compressionVelocity: number;
  forwardSpeed: number;
  lateralSpeed: number;
  forwardSlip: number;
}

/**
 * Per-wheel forces in newtons in contact-tangent forward/lateral axes.
 *
 * @example
 * const force: VehicleWheelForce = { normal: 0, forward: 0, lateral: 0 };
 */
export interface VehicleWheelForce {
  normal: number;
  forward: number;
  lateral: number;
}

/**
 * Reusable outputs. Downforce is N along chassis-down, uprightTorque is N m
 * about the host-supplied correction axis. No transform/velocity is overwritten.
 *
 * @example
 * const output: VehicleStepOutput = createVehicleStepOutput();
 */
export interface VehicleStepOutput {
  state: VehicleState;
  wheels: VehicleWheelForce[];
  downforce: number;
  uprightTorque: number;
}

/**
 * Allocate once at attachment/reset setup, never in a simulation loop.
 *
 * @returns Independent initialized state and force storage.
 * @example
 * const output = createVehicleStepOutput();
 */
export function createVehicleStepOutput(): VehicleStepOutput {
  return {
    state: {
      speed: 0,
      supportBits: 0,
      steer: 0,
      reversing: false,
      braking: false,
      wheels: Array.from({ length: 4 }, () => ({ compression: 0, spin: 0, slip: 0, grip: 1 })),
    },
    wheels: Array.from({ length: 4 }, () => ({ normal: 0, forward: 0, lateral: 0 })),
    downforce: 0,
    uprightTorque: 0,
  };
}
