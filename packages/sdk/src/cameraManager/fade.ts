import type { Vec3 } from '../types';

/**
 * Serializable fade envelope.
 *
 * @example const fade = makeFade();
 */
export function makeFade() {
  return {
    color: { x: 0, y: 0, z: 0 },
    amount: 0,
    from: 0,
    to: 0,
    elapsed: 0,
    duration: 0,
    hold: true,
    active: false,
    enabled: false,
  };
}
/**
 * Start an RGB fade; channels and amounts use 0..1.
 *
 * @param fade
 * @param from
 * @param to
 * @param duration
 * @param color
 * @param hold
 * @example startFade(fade, 0, 1, 0.5, { x: 0, y: 0, z: 0 });
 */
export function startFade(
  fade: ReturnType<typeof makeFade>,
  from: number,
  to: number,
  duration: number,
  color: Vec3,
  hold = false,
): void {
  if (!Number.isFinite(from + to + duration + color.x + color.y + color.z))
    throw new Error('Invalid camera fade');
  fade.from = clamp(from);
  fade.to = clamp(to);
  fade.amount = fade.from;
  fade.color.x = clamp(color.x);
  fade.color.y = clamp(color.y);
  fade.color.z = clamp(color.z);
  fade.elapsed = 0;
  fade.duration = Math.max(0, duration);
  fade.hold = hold;
  fade.active = true;
  fade.enabled = true;
  if (fade.duration === 0) fade.amount = fade.to;
}
/**
 * Advance a fade; hold=false clears it on the step after reaching its endpoint.
 *
 * @param fade
 * @param dt
 * @example stepFade(fade, 1 / 60);
 */
export function stepFade(fade: ReturnType<typeof makeFade>, dt: number): void {
  if (!fade.active) return;
  if (fade.elapsed >= fade.duration) {
    fade.active = false;
    if (!fade.hold) fade.amount = 0;
    return;
  }
  fade.elapsed = Math.min(fade.duration, fade.elapsed + dt);
  fade.amount =
    fade.from + (fade.to - fade.from) * (fade.duration > 0 ? fade.elapsed / fade.duration : 1);
}
/**
 *
 * @param value
 */
function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}
