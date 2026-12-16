import type { CameraPOV, ViewTargetBlendFunction } from './types';

/**
 * Evaluate a clamped transition curve.
 *
 * @param t
 * @param curve
 * @param exponent
 * @example const alpha = blendAlpha(0.5, 'cubic');
 */
export function blendAlpha(
  t: number,
  curve: ViewTargetBlendFunction = 'linear',
  exponent = 2,
): number {
  t = Math.max(0, Math.min(1, t));
  const exp = Math.max(0.0001, exponent);
  switch (curve) {
    case 'cubic':
      return t * t * (3 - 2 * t);
    case 'easeIn':
      return t ** exp;
    case 'easeOut':
      return 1 - (1 - t) ** exp;
    case 'easeInOut':
      return t < 0.5 ? (2 * t) ** exp / 2 : 1 - (2 * (1 - t)) ** exp / 2;
    case 'preBlended':
      return 1;
    default:
      return t;
  }
}
/**
 * Create a reusable eye record outside a frame step.
 *
 * @example const view = makePOV();
 */
export function makePOV(): CameraPOV {
  return { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, fovYDeg: 75 };
}
/**
 * Copy a pose without retaining its borrowed vectors.
 *
 * @param out
 * @param source
 * @example copyPOV(saved, current);
 */
export function copyPOV(out: CameraPOV, source: CameraPOV): void {
  out.position.x = source.position.x;
  out.position.y = source.position.y;
  out.position.z = source.position.z;
  out.rotation.x = source.rotation.x;
  out.rotation.y = source.rotation.y;
  out.rotation.z = source.rotation.z;
  out.rotation.w = source.rotation.w;
  out.fovYDeg = source.fovYDeg;
}
/**
 * Interpolate position/FOV and shortest-arc spherical quaternion rotation, in place.
 *
 * @param out
 * @param a
 * @param b
 * @param t
 * @example blendPOV(result, outgoing, incoming, 0.5);
 */
export function blendPOV(out: CameraPOV, a: CameraPOV, b: CameraPOV, t: number): void {
  let dot =
    a.rotation.x * b.rotation.x +
    a.rotation.y * b.rotation.y +
    a.rotation.z * b.rotation.z +
    a.rotation.w * b.rotation.w;
  const sign = dot < 0 ? -1 : 1;
  dot = Math.min(1, Math.abs(dot));
  const angle = Math.acos(dot),
    sin = Math.sin(angle);
  const u = sin > 0.00001 ? Math.sin((1 - t) * angle) / sin : 1 - t;
  const v = (sin > 0.00001 ? Math.sin(t * angle) / sin : t) * sign;
  out.rotation.x = u * a.rotation.x + v * b.rotation.x;
  out.rotation.y = u * a.rotation.y + v * b.rotation.y;
  out.rotation.z = u * a.rotation.z + v * b.rotation.z;
  out.rotation.w = u * a.rotation.w + v * b.rotation.w;
  const length = Math.hypot(out.rotation.x, out.rotation.y, out.rotation.z, out.rotation.w) || 1;
  out.rotation.x /= length;
  out.rotation.y /= length;
  out.rotation.z /= length;
  out.rotation.w /= length;
  out.position.x = a.position.x + (b.position.x - a.position.x) * t;
  out.position.y = a.position.y + (b.position.y - a.position.y) * t;
  out.position.z = a.position.z + (b.position.z - a.position.z) * t;
  out.fovYDeg = a.fovYDeg + (b.fovYDeg - a.fovYDeg) * t;
}
