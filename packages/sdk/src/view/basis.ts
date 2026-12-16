import { cameraFrustum, makeFrustum } from '../camera/frustum';
import type { CameraState } from '../types';
import type { Viewport } from './types';

// Eye, right, up, forward, half width/height. Shared scratch never escapes a call.
export const basis = new Float64Array(14);
export const frustum = makeFrustum();

/** Prepare a camera basis without allocating. Internal to the view helpers. */
export function prepare(camera: CameraState, viewport: Viewport): boolean {
  const { position: p, rotation: q, target: t } = camera;
  if (
    !(viewport.width > 0 && viewport.height > 0) ||
    !Number.isFinite(viewport.width + viewport.height + p.x + p.y + p.z)
  )
    return false;
  if (camera.projection !== 'orthographic' && !(camera.fovYDeg > 0 && camera.fovYDeg < 180))
    return false;
  let rx: number, ry: number, rz: number;
  let ux: number, uy: number, uz: number;
  let fx: number, fy: number, fz: number;
  if (t !== undefined) {
    fx = t.x - p.x;
    fy = t.y - p.y;
    fz = t.z - p.z;
    const length = Math.hypot(fx, fy, fz);
    if (!(length > 0) || !Number.isFinite(length)) return false;
    fx /= length;
    fy /= length;
    fz /= length;
    // Match three's Matrix4.lookAt perturbation for a view parallel to world up.
    if (fx === 0 && fz === 0) {
      fz = -0.0001;
      const adjusted = Math.hypot(fx, fy, fz);
      fx /= adjusted;
      fy /= adjusted;
      fz /= adjusted;
    }
    const horizontal = Math.hypot(fx, fz);
    rx = -fz / horizontal;
    ry = 0;
    rz = fx / horizontal;
    ux = ry * fz - rz * fy;
    uy = rz * fx - rx * fz;
    uz = rx * fy - ry * fx;
  } else {
    const length = Math.hypot(q.x, q.y, q.z, q.w);
    if (!(length > 0) || !Number.isFinite(length)) return false;
    const x = q.x / length,
      y = q.y / length,
      z = q.z / length,
      w = q.w / length;
    rx = 1 - 2 * (y * y + z * z);
    ry = 2 * (x * y + z * w);
    rz = 2 * (x * z - y * w);
    ux = 2 * (x * y - z * w);
    uy = 1 - 2 * (x * x + z * z);
    uz = 2 * (y * z + x * w);
    fx = -2 * (x * z + y * w);
    fy = -2 * (y * z - x * w);
    fz = -(1 - 2 * (x * x + y * y));
  }
  cameraFrustum(camera, viewport.width, viewport.height, frustum);
  const halfHeight = frustum.halfHeight,
    halfWidth = frustum.halfWidth;
  if (!(halfHeight > 0) || !Number.isFinite(halfHeight + halfWidth)) return false;
  const arm =
    camera.mode === 'third-person' && (camera.follow ?? 0) !== 0 && camera.armLength > 0
      ? camera.armLength
      : 0;
  if (!Number.isFinite(arm)) return false;
  basis[0] = p.x - fx * arm;
  basis[1] = p.y - fy * arm;
  basis[2] = p.z - fz * arm;
  basis[3] = rx;
  basis[4] = ry;
  basis[5] = rz;
  basis[6] = ux;
  basis[7] = uy;
  basis[8] = uz;
  basis[9] = fx;
  basis[10] = fy;
  basis[11] = fz;
  basis[12] = halfWidth;
  basis[13] = halfHeight;
  return true;
}
