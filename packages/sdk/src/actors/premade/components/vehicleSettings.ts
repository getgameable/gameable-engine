import type { VehicleSettings } from '../../../vehicleTypes';

/**
 * Vehicle tuning with preset defaults.
 *
 * @example const options: VehicleOptions = { handling: 'drift', maxSpeed: 30 };
 */
export type VehicleOptions = {
  [K in keyof VehicleSettings]?: VehicleSettings[K] | null;
} & {
  handling?: 'arcade' | 'grippy' | 'drift';
  collision?: 'Vehicle' | null;
};

/**
 * Resolve once at spawn; arrays replace complete wheel/curve layouts.
 *
 * @param options Tuning overrides.
 * @returns Complete validated tuning.
 * @example const settings = vehicleSettings({ handling: 'grippy' });
 */
export function vehicleSettings(options: VehicleOptions = {}): VehicleSettings {
  const preset = options.handling ?? 'arcade';
  if (!['arcade', 'grippy', 'drift'].includes(preset)) throw new Error('Invalid vehicle handling');
  const grip = preset === 'grippy' ? 1.4 : preset === 'drift' ? 0.85 : 1.1;
  const settings: VehicleSettings = {
    halfExtents: [0.9, 0.4, 1.8],
    mass: 1200,
    wheels: [0, 1, 2, 3].map((i) => ({
      mount: [i % 2 === 0 ? -0.8 : 0.8, 0, i < 2 ? 1.3 : -1.3],
      radius: 0.34,
      restLength: 0.4,
      travel: 0.3,
      springHz: 2,
      dampingRatio: 0.8,
      steer: i < 2,
      driven: true,
      handbrake: i >= 2,
    })) as unknown as VehicleSettings['wheels'],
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
    ...Object.fromEntries(
      Object.entries(options).filter(
        ([key, value]) =>
          key !== 'handling' &&
          key !== 'collision' &&
          key !== 'asset' &&
          key !== 'wheelAsset' &&
          value != null,
      ),
    ),
  };
  for (const [key, value] of Object.entries(settings))
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
      throw new Error(`Invalid vehicle setting: ${key}`);
  if (
    settings.mass <= 0 ||
    settings.maxSpeed <= 0 ||
    settings.reverseSpeed <= 0 ||
    (settings.halfExtents as readonly number[]).length !== 3 ||
    settings.halfExtents.some((v) => !Number.isFinite(v) || v <= 0) ||
    (settings.wheels as readonly unknown[]).length !== 4 ||
    settings.rearHandbrakeGrip > 1 ||
    settings.airControl > 1
  )
    throw new Error('Invalid vehicle geometry or limits');
  for (const wheel of settings.wheels) {
    if (
      (wheel.mount as readonly number[]).length !== 3 ||
      wheel.mount.some((v) => !Number.isFinite(v)) ||
      ![wheel.radius, wheel.restLength, wheel.travel, wheel.springHz, wheel.dampingRatio].every(
        (v) => Number.isFinite(v) && v >= 0,
      ) ||
      wheel.radius <= 0
    )
      throw new Error('Invalid vehicle wheel');
  }
  for (const curve of [settings.steeringBySpeed, settings.gripBySlip]) {
    let previous = -Infinity;
    if (!curve.length) throw new Error('Empty vehicle curve');
    for (const [x, y] of curve) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x <= previous)
        throw new Error('Invalid vehicle curve');
      previous = x;
    }
  }
  return settings;
}
