import type { Vec3 } from '../types.js';
import type { CharacterMovement } from './types.js';

/**
 * Input-driven velocity integration, including braking substeps and analog speed.
 *
 * @param cm Mover state and preallocated scratch.
 * @param input Normalized world-space acceleration and optional jump.
 * @param dt Simulation duration in seconds.
 * @param falling Whether to use falling acceleration and friction.
 * @param velocity Optional preallocated velocity for no-air-control integration.
 * @example calcVelocity(cm, input.acceleration, 1 / 60, false);
 */
export function calcVelocity(
  cm: CharacterMovement,
  input: Vec3,
  dt: number,
  falling: boolean,
  velocity: Vec3 = cm.velocity,
): void {
  const s = cm.settings,
    v = velocity;
  const analog = Math.min(1, Math.hypot(input.x, input.z));
  let control = 1;
  if (falling) {
    control = s.airControl;
    if (Math.hypot(v.x, v.z) < s.airControlBoostVelocityThreshold)
      control = Math.min(1, control * s.airControlBoostMultiplier);
  }
  const scale = (s.maxAcceleration * control) / Math.max(1, Math.hypot(input.x, input.z));
  const ax = input.x * scale,
    az = input.z * scale,
    a = Math.hypot(ax, az);
  const friction = Math.max(0, falling ? s.fallingLateralFriction : s.groundFriction);
  const decel = Math.max(0, falling ? s.brakingDecelerationFalling : s.brakingDecelerationWalking);
  const max = Math.max(s.maxWalkSpeed * analog, s.minAnalogWalkSpeed);
  const oldX = v.x,
    oldZ = v.z,
    oldSpeed = Math.hypot(oldX, oldZ);
  const over = oldSpeed > s.maxWalkSpeed + 1e-6;
  if (a === 0 || over) {
    const drag =
      Math.max(0, s.useSeparateBrakingFriction ? s.brakingFriction : friction) *
      Math.max(0, s.brakingFrictionFactor);
    const rx = oldSpeed > 0 ? (-decel * oldX) / oldSpeed : 0,
      rz = oldSpeed > 0 ? (-decel * oldZ) / oldSpeed : 0;
    let left = dt;
    const cap = Math.max(1 / 75, Math.min(1 / 20, s.brakingSubStepTime));
    while (left > 1e-6) {
      const h = left > cap && drag > 0 ? Math.min(cap, left / 2) : left;
      left -= h;
      v.x += (-drag * v.x + rx) * h;
      v.z += (-drag * v.z + rz) * h;
      if (v.x * oldX + v.z * oldZ <= 0) {
        v.x = 0;
        v.z = 0;
        break;
      }
    }
    const speed = Math.hypot(v.x, v.z);
    if (speed < 1e-6 || (decel > 0 && speed <= s.brakeToStopVelocity)) {
      v.x = 0;
      v.z = 0;
    }
    if (over && Math.hypot(v.x, v.z) < s.maxWalkSpeed && ax * oldX + az * oldZ > 0) {
      v.x = (oldX * s.maxWalkSpeed) / oldSpeed;
      v.z = (oldZ * s.maxWalkSpeed) / oldSpeed;
    }
  } else if (a > 0) {
    const turn = Math.min(dt * friction, 1);
    v.x -= (v.x - (ax / a) * oldSpeed) * turn;
    v.z -= (v.z - (az / a) * oldSpeed) * turn;
  }
  if (a === 0) return;
  const limit = Math.max(over ? Math.hypot(v.x, v.z) : 0, max);
  v.x += ax * dt;
  v.z += az * dt;
  const speed = Math.hypot(v.x, v.z);
  if (speed > limit && speed > 0) {
    v.x *= limit / speed;
    v.z *= limit / speed;
  }
}
