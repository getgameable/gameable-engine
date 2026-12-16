/**
 * Piecewise linear [input, multiplier] points; x must strictly increase.
 *
 * @example
 * const curve: VehicleCurve = [[0, 1], [30, 0.5]];
 */
export type VehicleCurve = readonly (readonly [number, number])[];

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
 * antiRoll is the host axle load transfer stiffness in N/m.
 *
 * @example
 * import { physics, type VehicleSettings } from 'gameable';
 * function attach(body: number, settings: VehicleSettings): void {
 *   physics.vehicle.create(body, settings);
 * }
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
  steeringBySpeed: VehicleCurve;
  gripBySlip: VehicleCurve;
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
 * const state: VehicleState = { speed: 0, supportBits: 0, steer: 0,
 *   reversing: false, braking: false, wheels: Array.from({ length: 4 },
 *     () => ({ compression: 0, spin: 0, slip: 0, grip: 1 })) };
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
 * Vehicle attachment command; body must already be dynamic.
 *
 * @example
 * const command = { body: 1, settings, initialState };
 */
export interface AddVehicleCmd {
  body: number;
  settings: VehicleSettings;
  initialState: VehicleState;
}
/**
 * Normalized transient controls.
 *
 * @example
 * const command = { body: 1, controls, gripScale: 1 };
 */
export interface SetVehicleInputCmd {
  body: number;
  controls: VehicleInput;
  gripScale: number;
}
/**
 * Reset pose in world coordinates.
 *
 * @example
 * const command = { body: 1, position: {x:0,y:1,z:0}, rotation: {x:0,y:0,z:0,w:1} };
 */
export interface ResetVehicleCmd {
  body: number;
  position: import('./types').Vec3;
  rotation: import('./types').Quat;
}
/**
 * Allocate vehicle telemetry at attachment time.
 *
 * @example
 * const state = makeVehicleState();
 */
export function makeVehicleState(): VehicleState {
  return {
    speed: 0,
    supportBits: 0,
    steer: 0,
    reversing: false,
    braking: false,
    wheels: Array.from({ length: 4 }, () => ({ compression: 0, spin: 0, slip: 0, grip: 1 })),
  };
}
/**
 * Copy into retained state, rounding just as the Wasm boundary does. @example copyVehicleState(saved, state);
 *
 * @param to
 * @param from
 */
export function copyVehicleState(to: VehicleState, from: Readonly<VehicleState>): void {
  to.speed = Math.fround(from.speed);
  to.supportBits = from.supportBits;
  to.steer = Math.fround(from.steer);
  to.reversing = from.reversing;
  to.braking = from.braking;
  for (let i = 0; i < 4; i++) {
    const a = to.wheels[i],
      b = from.wheels[i];
    a.compression = Math.fround(b.compression);
    a.spin = Math.fround(b.spin);
    a.slip = Math.fround(b.slip);
    a.grip = Math.fround(b.grip);
  }
}
