import type { Vec3 } from '../../types';
import type { TopDownCameraState } from './types';

/**
 * Compute the eye from focus, yaw, downward pitch and boom distance without allocating.
 *
 * @param state Camera pose.
 * @param out Caller-owned result.
 * @returns out.
 * @example topDownEye(createTopDownCamera().state, { x: 0, y: 0, z: 0 });
 */
export function topDownEye(state: TopDownCameraState, out: Vec3): Vec3 {
  const horizontal = state.distance * Math.cos(state.pitch);
  out.x = state.focus.x + Math.sin(state.yaw) * horizontal;
  out.y = state.focus.y + state.distance * Math.sin(state.pitch);
  out.z = state.focus.z + Math.cos(state.yaw) * horizontal;
  return out;
}

/**
 * Compute unit ground-plane pan forward; yaw zero points toward -Z.
 *
 * @param yaw Radians about +Y.
 * @param out Caller-owned result.
 * @returns out.
 * @example topDownForward(0, { x: 0, y: 0, z: 0 });
 */
export function topDownForward(yaw: number, out: Vec3): Vec3 {
  const sin = Math.sin(yaw);
  out.x = sin === 0 ? 0 : -sin;
  out.y = 0;
  out.z = -Math.cos(yaw);
  return out;
}
