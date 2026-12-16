import { clamp } from './handlingMath';
import type { VehicleWheel, VehicleWheelForce } from './handlingTypes';

/**
 * Spring/damper normal load, clamped to [0, static spring at full travel * 3].
 * Caller supplies relative compression velocity, including support/angular motion.
 * Only writes out.normal; unsupported wheels have zero load.
 *
 * @param wheel - Wheel geometry and suspension tuning.
 * @param mass - Total chassis mass in kg.
 * @param supported - Whether the wheel has a support contact.
 * @param compression - Spring compression in metres.
 * @param compressionVelocity - Relative compression velocity in m/s, positive on compression.
 * @param out - Caller-owned output storage.
 * @example
 * const force = { normal: 0, forward: 0, lateral: 0 };
 * const settings = resolveVehicleSettings('arcade');
 * computeSuspensionLoad(settings.wheels[0], settings.mass, true, 0.1, 0, force);
 */
export function computeSuspensionLoad(
  wheel: VehicleWheel,
  mass: number,
  supported: boolean,
  compression: number,
  compressionVelocity: number,
  out: VehicleWheelForce,
): void {
  const omega = 2 * Math.PI * wheel.springHz;
  const stiffness = mass * 0.25 * omega * omega;
  const damping = 2 * wheel.dampingRatio * mass * 0.25 * omega;
  out.normal = supported
    ? clamp(
        stiffness * clamp(compression, 0, wheel.travel) + damping * compressionVelocity,
        0,
        stiffness * wheel.travel * 3,
      )
    : 0;
}
