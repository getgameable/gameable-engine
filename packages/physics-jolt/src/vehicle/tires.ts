import { clamp, sample } from './handlingMath';
import type { VehicleSettings, VehicleWheelForce } from './handlingTypes';

/**
 * Combined-slip friction circle in wheel tangent axes. Slip velocities are
 * m/s; requestedForward is drive/brake demand in N. Normal load and curve
 * bound total tire force. Slip relaxation uses an arcade 8/s gain on quarter
 * chassis mass. Writes forward/lateral, preserves out.normal.
 *
 * @param settings - Validated SI tuning.
 * @param forwardSpeed - Contact-relative forward velocity in m/s.
 * @param lateralSpeed - Contact-relative lateral velocity in m/s.
 * @param forwardSlip - Rim speed minus forward speed, in m/s.
 * @param requestedForward - Drive and brake demand in N.
 * @param gripScale - Grip multiplier clamped to [0,1].
 * @param out - Caller-owned output storage.
 * @example
 * const force = { normal: 3000, forward: 0, lateral: 0 };
 * computeTireForces(resolveVehicleSettings('arcade'), 5, 1, 0, 100, 1, force);
 */
export function computeTireForces(
  settings: Readonly<VehicleSettings>,
  forwardSpeed: number,
  lateralSpeed: number,
  forwardSlip: number,
  requestedForward: number,
  gripScale: number,
  out: VehicleWheelForce,
): void {
  const slip = Math.hypot(lateralSpeed, forwardSlip) / Math.max(1, Math.abs(forwardSpeed));
  const limit =
    Math.max(0, out.normal) * sample(settings.gripBySlip, slip) * clamp(gripScale, 0, 1);
  const forward = requestedForward + forwardSlip * settings.mass * 0.25 * 8;
  const lateral = -lateralSpeed * settings.mass * 0.25 * 8;
  const scale = Math.min(1, limit / Math.max(1e-9, Math.hypot(forward, lateral)));
  out.forward = forward * scale;
  out.lateral = lateral * scale;
}
