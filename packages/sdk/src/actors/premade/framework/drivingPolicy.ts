import type { Vec3 } from '../../../types';
import type { VehicleInput } from '../../../vehicleTypes';

/**
 * Driving gains in SI units; steerGain converts pursuit curvature to normalized steer.
 *
 * @example const tuning: DriveTuning = { ...defaultDriveTuning, maxSpeed: 20 };
 */
export interface DriveTuning {
  lookAheadMin: number;
  lookAheadTime: number;
  steerGain: number;
  speedGain: number;
  brakeGain: number;
  maxSpeed: number;
  stuckSeconds: number;
  reverseSeconds: number;
}
/**
 * Default arcade pursuit tuning. Recovery stops after three reverse attempts.
 *
 * @example const tuning = { ...defaultDriveTuning, stuckSeconds: 4 };
 */
export const defaultDriveTuning: Readonly<DriveTuning> = Object.freeze({
  lookAheadMin: 5,
  lookAheadTime: 0.45,
  steerGain: 9,
  speedGain: 0.5,
  brakeGain: 0.3,
  maxSpeed: 30,
  stuckSeconds: 3,
  reverseSeconds: 1.5,
});
/**
 * Borrowed chassis pose and signed longitudinal speed.
 *
 * @example const state: DriveState = { position: car.position, yaw: 0, speed: 0 };
 */
export interface DriveState {
  position: Vec3;
  yaw: number;
  speed: number;
}
/**
 * Pure driver settings; negative speed requests reverse travel.
 *
 * @example const settings: DriveSettings = { ...defaultDriveTuning, speed: 12, acceptanceRadius: 1, stopAtTarget: true };
 */
export interface DriveSettings extends DriveTuning {
  speed: number;
  acceptanceRadius: number;
  stopAtTarget: boolean;
}
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
/**
 * Write pursuit steering and longitudinal control into caller-owned storage. No transforms or allocation.
 * tangent is the desired path direction; null uses the target heading alone.
 *
 * @param state Borrowed pose and signed speed.
 * @param target World target.
 * @param tangent Path direction, if available.
 * @param settings Speed, stopping distance and gains.
 * @param out Caller-owned normalized input.
 * @example computeDrive(state, target, null, settings, input);
 */
export function computeDrive(
  state: Readonly<DriveState>,
  target: Readonly<Vec3>,
  tangent: Readonly<Vec3> | null,
  settings: Readonly<DriveSettings>,
  out: VehicleInput,
): void {
  const dx = target.x - state.position.x,
    dz = target.z - state.position.z;
  const distance = Math.hypot(dx, dz);
  const direction = settings.speed < 0 ? -1 : 1;
  const sin = Math.sin(state.yaw),
    cos = Math.cos(state.yaw);
  const lateral = (dx * cos - dz * sin) * direction;
  const forward = (dx * sin + dz * cos) * direction;
  let heading = Math.atan2(lateral, forward);
  if (distance < 0.01 && tangent)
    heading = Math.atan2(
      (tangent.x * cos - tangent.z * sin) * direction,
      (tangent.x * sin + tangent.z * cos) * direction,
    );
  out.steer = clamp(
    (-direction *
      settings.steerGain *
      (Math.abs(heading) > Math.PI / 2 ? Math.sign(heading) : Math.sin(heading))) /
      Math.max(2, distance),
    -1,
    1,
  );
  let wanted = Math.min(Math.abs(settings.speed), settings.maxSpeed);
  if (settings.stopAtTarget)
    wanted = Math.min(wanted, Math.sqrt(2 * 5 * Math.max(0, distance - settings.acceptanceRadius)));
  const along = state.speed * direction;
  const error = wanted - along;
  out.throttle = error > 0 ? direction * clamp(error * settings.speedGain, 0, 1) : 0;
  out.brake = error < 0 ? clamp(-error * settings.brakeGain, 0, 1) : 0;
  out.handbrake = 0;
  if (along < -0.5) {
    out.throttle = 0;
    out.brake = 1;
  }
  if (settings.stopAtTarget && distance <= settings.acceptanceRadius) {
    out.throttle = out.steer = 0;
    out.brake = 1;
  }
}
