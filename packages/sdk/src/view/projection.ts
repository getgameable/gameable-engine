import type { CameraState, Vec3 } from '../types';
import { basis as b, prepare, frustum } from './basis';
import type { ScreenPoint, ScreenRay, Viewport } from './types';

/**
 * Ray through a top-left-origin screen point (y down), without allocation.
 * Third-person follow uses the unshortened arm; host collision can move the real eye.
 * Orthographic width is orthoWidth, with legacy armLength half-height fallback. Invalid cameras/coordinates leave out unchanged.
 *
 * @example rayFromCamera(camera.state, { width: 800, height: 600 }, 400, 300, ray);
 */
export function rayFromCamera(
  camera: CameraState,
  viewport: Viewport,
  x: number,
  y: number,
  out: ScreenRay,
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !prepare(camera, viewport)) return false;
  const sx = ((2 * (x - frustum.x)) / frustum.width - 1 + frustum.centerX) * b[12];
  const sy = (1 - (2 * (y - frustum.y)) / frustum.height + frustum.centerY) * b[13];
  const orthographic = camera.projection === 'orthographic';
  const dx = b[9] + (orthographic ? 0 : b[3] * sx + b[6] * sy);
  const dy = b[10] + (orthographic ? 0 : b[4] * sx + b[7] * sy);
  const dz = b[11] + (orthographic ? 0 : b[5] * sx + b[8] * sy);
  const length = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(length) || length === 0) return false;
  out.origin.x = b[0] + (orthographic ? b[3] * sx + b[6] * sy : 0);
  out.origin.y = b[1] + (orthographic ? b[4] * sx + b[7] * sy : 0);
  out.origin.z = b[2] + (orthographic ? b[5] * sx + b[8] * sy : 0);
  out.direction.x = dx / length;
  out.direction.y = dy / length;
  out.direction.z = dz / length;
  return true;
}

/**
 * Project a world point without allocation. Depth is distance along the view axis.
 * Returns false for an unusable camera/point or a perspective point on the eye plane;
 * visible is false on failure, behind the camera, or outside the viewport.
 * Uses the same arm approximation and orthographic size as rayFromCamera.
 *
 * @example projectToScreen(camera.state, view, worldPoint, screenPoint);
 */
export function projectToScreen(
  camera: CameraState,
  viewport: Viewport,
  point: Vec3,
  out: ScreenPoint,
): boolean {
  out.visible = false;
  if (!Number.isFinite(point.x + point.y + point.z) || !prepare(camera, viewport)) return false;
  const x = point.x - b[0],
    y = point.y - b[1],
    z = point.z - b[2];
  const depth = x * b[9] + y * b[10] + z * b[11];
  const divisor = camera.projection === 'orthographic' ? 1 : depth;
  if (divisor === 0) return false;
  const sx = (x * b[3] + y * b[4] + z * b[5]) / (b[12] * divisor);
  const sy = (x * b[6] + y * b[7] + z * b[8]) / (b[13] * divisor);
  if (!Number.isFinite(sx + sy + depth)) return false;
  out.x = frustum.x + ((sx - frustum.centerX + 1) * frustum.width) / 2;
  out.y = frustum.y + ((1 - sy + frustum.centerY) * frustum.height) / 2;
  out.depth = depth;
  out.visible =
    (camera.projection === 'orthographic' || depth > 0) &&
    depth >= frustum.near &&
    depth <= frustum.far &&
    Math.abs(sx - frustum.centerX) <= 1 &&
    Math.abs(sy - frustum.centerY) <= 1;
  return true;
}

/**
 * Intersect a forward ray with y = planeY. Parallel rays and intersections behind
 * the origin return false and leave out unchanged.
 *
 * @example if (rayToGround(ray, 0, destination)) console.log(destination);
 */
export function rayToGround(ray: ScreenRay, planeY: number, out: Vec3): boolean {
  const { origin: o, direction: d } = ray;
  if (d.y === 0 || !Number.isFinite(planeY + o.x + o.y + o.z + d.x + d.y + d.z)) return false;
  const distance = (planeY - o.y) / d.y;
  if (distance < 0 || !Number.isFinite(distance)) return false;
  const x = o.x + d.x * distance,
    z = o.z + d.z * distance;
  if (!Number.isFinite(x + z)) return false;
  out.x = x;
  out.y = planeY;
  out.z = z;
  return true;
}
