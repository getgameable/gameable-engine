import type { GameContext } from '../defineGame';
import type { CameraPOV, CameraShakeOptions } from './types';
import { anglesRotation, rotationAngles } from './limits';
import type { Vec3 } from '../types';

/**
 * Allocate a fixed shake pool outside stepping.
 *
 * @example const shakes = makeShakes();
 */
export function makeShakes() {
  return Array.from({ length: 16 }, () => ({
    id: 0,
    name: '',
    active: false,
    elapsed: 0,
    phase: 0,
    amplitude: 0,
    rotationAmplitude: 0,
    fovAmplitude: 0,
    frequency: 8,
    duration: 1,
    blendIn: 0,
    blendOut: 0,
    stopTime: -1,
    stopDuration: 0,
    source: 0,
    x: 0,
    y: 0,
    z: 0,
    inner: 0,
    outer: 0,
    falloff: 1,
  }));
}
type Shake = ReturnType<typeof makeShakes>[number];
/**
 * Start one identifiable shake; a full pool rejects the request with zero.
 *
 * @param pool
 * @param ctx
 * @param options
 * @param id
 * @example const id = startShake(pool, ctx, options, 1);
 */
export function startShake(
  pool: Shake[],
  ctx: GameContext,
  options: CameraShakeOptions,
  id: number,
): number {
  if (
    !Number.isFinite(
      options.amplitude +
        (options.rotationAmplitude ?? 0) +
        (options.fovAmplitude ?? 0) +
        (options.frequency ?? 8) +
        (options.duration ?? 1) +
        (options.blendIn ?? 0) +
        (options.blendOut ?? 0),
    ) ||
    (options.duration ?? 1) <= 0
  )
    return 0;
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (s.active) continue;
    s.active = true;
    s.id = id;
    s.name = options.name ?? '';
    s.elapsed = 0;
    s.phase = ctx.rng.float() * Math.PI * 2;
    s.amplitude = options.amplitude;
    s.rotationAmplitude = options.rotationAmplitude ?? 0;
    s.fovAmplitude = options.fovAmplitude ?? 0;
    s.frequency = Math.max(0, options.frequency ?? 8);
    s.duration = options.duration ?? 1;
    s.blendIn = Math.max(0, options.blendIn ?? 0);
    s.blendOut = Math.max(0, options.blendOut ?? 0);
    s.stopTime = -1;
    s.source = 0;
    return id;
  }
  return 0;
}
/**
 * Stop immediately or begin a stop envelope.
 *
 * @param s
 * @param immediate
 * @example stopShake(shake, false);
 */
export function stopShake(s: Shake, immediate = true): void {
  if (immediate || s.blendOut === 0) s.active = false;
  else if (s.stopTime < 0) {
    s.stopTime = s.elapsed;
    s.stopDuration = s.blendOut;
  }
}
/**
 * Add deterministic oscillation, retaining unmodified source view in the caller.
 *
 * @param pool
 * @param view
 * @param dt
 * @param angles
 * @example stepShakes(pool, view, dt, angles);
 */
export function stepShakes(pool: Shake[], view: CameraPOV, dt: number, angles: Vec3): void {
  rotationAngles(view.rotation, angles);
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (!s.active) continue;
    s.elapsed += dt;
    if (s.elapsed >= s.duration || (s.stopTime >= 0 && s.elapsed - s.stopTime >= s.stopDuration)) {
      s.active = false;
      continue;
    }
    let gain = Math.min(
      1,
      s.blendIn > 0 ? s.elapsed / s.blendIn : 1,
      s.blendOut > 0 ? (s.duration - s.elapsed) / s.blendOut : 1,
    );
    if (s.stopTime >= 0) gain *= 1 - (s.elapsed - s.stopTime) / s.stopDuration;
    if (s.outer > 0 && s.source !== 0) {
      const d = Math.hypot(view.position.x - s.x, view.position.y - s.y, view.position.z - s.z);
      gain *=
        d <= s.inner ? 1 : d >= s.outer ? 0 : ((s.outer - d) / (s.outer - s.inner)) ** s.falloff;
    }
    const phase = s.phase + s.elapsed * s.frequency * Math.PI * 2;
    const x = Math.sin(phase) * gain,
      y = Math.sin(phase * 1.17 + 1) * gain,
      z = Math.sin(phase * 0.83 + 2) * gain;
    view.position.x += x * s.amplitude;
    view.position.y += y * s.amplitude;
    view.position.z += z * s.amplitude;
    angles.x += x * s.rotationAmplitude;
    angles.y += y * s.rotationAmplitude;
    angles.z += z * s.rotationAmplitude;
    view.fovYDeg += x * s.fovAmplitude;
  }
  anglesRotation(angles, view.rotation);
}
