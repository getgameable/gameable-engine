import { clamp, finite, sample } from './handlingMath';
import type {
  VehicleContact,
  VehicleInput,
  VehicleSettings,
  VehicleState,
  VehicleStepOutput,
} from './handlingTypes';
import { computeSuspensionLoad } from './suspension';
import { computeTireForces } from './tires';

/**
 * Advance pure handling using four contacts in settings order and dt seconds.
 * speed is signed chassis-forward m/s; uprightError is signed radians about
 * the host's correction axis. Previous may be out.state. Inputs are sanitized
 * by scalar clamps here without temporary objects. Validated settings and finite
 * contact/kinematic data are required; dt must be positive. No per-call allocation.
 * Braking/drag cannot cross zero in a simple force integration. Propulsion eases
 * over the final 10% of each speed limit; overspeed braking is bounded, retaining
 * external impact momentum. Airborne tires exert no forces; airControl scales
 * bounded upright assistance only. Host integrates forces and wheel spin visuals.
 *
 * @param settings - Validated SI tuning.
 * @param input - Control intent; finite values are clamped.
 * @param contacts - Four contacts in settings wheel order.
 * @param speed - Signed chassis-forward speed in m/s.
 * @param uprightError - Signed correction angle in radians.
 * @param dt - Positive step duration in seconds.
 * @param previous - Previous state; may alias out.state.
 * @param out - Caller-owned output storage.
 * @example
 * const settings = resolveVehicleSettings('arcade');
 * const output = createVehicleStepOutput();
 * const contacts = Array.from({ length: 4 }, () => ({ supported: false,
 *   compression: 0, compressionVelocity: 0, forwardSpeed: 0, lateralSpeed: 0, forwardSlip: 0 }));
 * stepVehicleHandling(settings, { throttle: 1, steer: 0, brake: 0, handbrake: 0 },
 *   contacts, 0, 0, 1 / 60, output.state, output);
 */
export function stepVehicleHandling(
  settings: Readonly<VehicleSettings>,
  input: Readonly<VehicleInput>,
  contacts: readonly VehicleContact[],
  speed: number,
  uprightError: number,
  dt: number,
  previous: Readonly<VehicleState>,
  out: VehicleStepOutput,
): void {
  finite(dt);
  finite(speed);
  finite(uprightError);
  finite(input.throttle);
  finite(input.steer);
  finite(input.brake);
  finite(input.handbrake);
  if (dt <= 0 || contacts.length !== 4)
    throw new RangeError('Positive dt and four contacts required');
  const throttle = clamp(input.throttle, -1, 1);
  const handbrake = clamp(input.handbrake, 0, 1);
  let brake = clamp(input.brake, 0, 1);
  let drive = throttle;
  if (settings.reverseAsBrake && throttle * speed < 0 && Math.abs(speed) >= 0.5) {
    brake = Math.max(brake, Math.abs(throttle));
    drive = 0;
  }
  const target =
    ((clamp(input.steer, -1, 1) * settings.steerAngle * Math.PI) / 180) *
    sample(settings.steeringBySpeed, Math.abs(speed));
  const change = ((settings.steerRate * Math.PI) / 180) * dt;
  out.state.steer = previous.steer + clamp(target - previous.steer, -change, change);
  out.state.speed = speed;
  out.state.reversing = drive < 0 || (drive === 0 && speed < -0.001);
  out.state.braking = brake > 0 || handbrake > 0;
  let supported = 0;
  let driven = 0;
  for (let i = 0; i < 4; i++) {
    if (contacts[i].supported) {
      supported |= 1 << i;
      if (settings.wheels[i].driven) driven++;
    }
  }
  out.state.supportBits = supported;
  const cap = drive < 0 ? settings.reverseSpeed : settings.maxSpeed;
  const directionalSpeed = speed * Math.sign(drive);
  const propulsion =
    drive *
    settings.mass *
    settings.acceleration *
    clamp((cap - directionalSpeed) / (cap * 0.1), 0, 1);
  const overspeed = Math.max(
    0,
    speed >= 0 ? speed - settings.maxSpeed : -speed - settings.reverseSpeed,
  );
  for (let i = 0; i < 4; i++) {
    const wheel = settings.wheels[i];
    const contact = contacts[i];
    const state = out.state.wheels[i];
    const old = previous.wheels[i];
    const force = out.wheels[i];
    const gripTarget = 1 - (wheel.handbrake ? handbrake : 0) * (1 - settings.rearHandbrakeGrip);
    state.grip =
      gripTarget < old.grip
        ? gripTarget
        : Math.min(
            gripTarget,
            old.grip + (settings.driftRecovery === 0 ? 1 : dt / settings.driftRecovery),
          );
    state.compression = contact.supported ? clamp(contact.compression, 0, wheel.travel) : 0;
    state.spin = (old.spin + (contact.forwardSpeed / wheel.radius) * dt) % (2 * Math.PI);
    state.slip =
      Math.hypot(contact.lateralSpeed, contact.forwardSlip) /
      Math.max(1, Math.abs(contact.forwardSpeed));
    computeSuspensionLoad(
      wheel,
      settings.mass,
      contact.supported,
      contact.compression,
      contact.compressionVelocity,
      force,
    );
    const braking = Math.max(brake, wheel.handbrake ? handbrake : 0);
    // Per wheel stopping budget prevents braking/drag overshooting zero.
    const resistance = Math.min(
      (settings.mass * 0.25 * Math.abs(contact.forwardSpeed)) / dt,
      settings.mass *
        0.25 *
        (settings.brakeDeceleration * braking +
          settings.rollingDrag +
          Math.min(settings.brakeDeceleration, overspeed)),
    );
    const demand =
      (wheel.driven && driven > 0 ? propulsion / driven : 0) -
      Math.sign(contact.forwardSpeed) * resistance;
    computeTireForces(
      settings,
      contact.forwardSpeed,
      contact.lateralSpeed,
      contact.forwardSlip,
      demand,
      state.grip,
      force,
    );
  }
  const supportFraction =
    ((supported & 1) + ((supported >> 1) & 1) + ((supported >> 2) & 1) + ((supported >> 3) & 1)) /
    4;
  out.downforce =
    Math.min(settings.mass * 9.81 * 2, settings.downforce * speed * speed) * supportFraction;
  out.uprightTorque =
    clamp(uprightError, -1, 1) *
    settings.uprightAssist *
    (supportFraction + (1 - supportFraction) * settings.airControl);
}
