import type { CameraState, Vec3 } from '../types';
import { basis as b, prepare, frustum as f } from './basis';
import { rayFromCamera } from './projection';
import type { Viewport } from './types';

/**
 * Write a column-major WebGPU projection matrix (NDC depth 0..1).
 * Returns false for invalid inputs or fewer than 16 output elements.
 *
 * @example camera.projectionMatrix(camera.state, viewport(), matrix);
 */
export function projectionMatrix(
  c: CameraState,
  viewport: Viewport,
  out: Float32Array | Float64Array,
): boolean {
  if (out.length < 16 || !prepare(c, viewport) || !(f.far > f.near)) return false;
  out.fill(0, 0, 16);
  if (c.projection === 'orthographic') {
    out[0] = 1 / f.halfWidth;
    out[5] = 1 / f.halfHeight;
    out[10] = -1 / (f.far - f.near);
    out[12] = -f.centerX;
    out[13] = -f.centerY;
    out[14] = -f.near / (f.far - f.near);
    out[15] = 1;
  } else {
    if (!(f.near > 0)) return false;
    out[0] = 1 / f.halfWidth;
    out[5] = 1 / f.halfHeight;
    out[8] = f.centerX;
    out[9] = f.centerY;
    out[10] = -f.far / (f.far - f.near);
    out[11] = -1;
    out[14] = (-f.far * f.near) / (f.far - f.near);
  }
  return true;
}

/**
 * Write the column-major world-to-view matrix without allocation.
 * Follow cameras use the existing unshortened-arm approximation.
 *
 * @example camera.viewMatrix(camera.state, viewport(), matrix);
 */
export function viewMatrix(
  c: CameraState,
  viewport: Viewport,
  out: Float32Array | Float64Array,
): boolean {
  if (out.length < 16 || !prepare(c, viewport)) return false;
  out[0] = b[3];
  out[1] = b[6];
  out[2] = -b[9];
  out[3] = 0;
  out[4] = b[4];
  out[5] = b[7];
  out[6] = -b[10];
  out[7] = 0;
  out[8] = b[5];
  out[9] = b[8];
  out[10] = -b[11];
  out[11] = 0;
  out[12] = -(b[0] * b[3] + b[1] * b[4] + b[2] * b[5]);
  out[13] = -(b[0] * b[6] + b[1] * b[7] + b[2] * b[8]);
  out[14] = b[0] * b[9] + b[1] * b[10] + b[2] * b[11];
  out[15] = 1;
  return true;
}
const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };

/**
 * Inverse of projectToScreen: pixel x/y and view-axis depth in metres to world.
 *
 * @example camera.unproject(camera.state, viewport(), pixel.x, pixel.y, pixel.depth, world);
 */
export function unproject(
  c: CameraState,
  viewport: Viewport,
  x: number,
  y: number,
  depth: number,
  out: Vec3,
): boolean {
  if (!Number.isFinite(depth) || !rayFromCamera(c, viewport, x, y, ray)) return false;
  const dot = ray.direction.x * b[9] + ray.direction.y * b[10] + ray.direction.z * b[11];
  if (dot === 0) return false;
  const distance = depth / dot;
  out.x = ray.origin.x + ray.direction.x * distance;
  out.y = ray.origin.y + ray.direction.y * distance;
  out.z = ray.origin.z + ray.direction.z * distance;
  return true;
}

/**
 * Convert CSS pixels to normalized screen x/y (y up), or back when inverse is true.
 * An optional rectangle origin supports constrained viewports; depth is untouched.
 *
 * @example camera.screenCoordinates({ width: 800, height: 600 }, 400, 300, point);
 */
export function screenCoordinates(
  view: Viewport & { x?: number; y?: number },
  x: number,
  y: number,
  out: { x: number; y: number },
  inverse = false,
  clamp = false,
): boolean {
  if (!(view.width > 0 && view.height > 0) || !Number.isFinite(x + y)) return false;
  const vx = view.x ?? 0,
    vy = view.y ?? 0;
  let sx = inverse ? x : (2 * (x - vx)) / view.width - 1;
  let sy = inverse ? y : 1 - (2 * (y - vy)) / view.height;
  if (clamp) {
    sx = Math.max(-1, Math.min(1, sx));
    sy = Math.max(-1, Math.min(1, sy));
  }
  out.x = inverse ? vx + ((sx + 1) * view.width) / 2 : sx;
  out.y = inverse ? vy + ((1 - sy) * view.height) / 2 : sy;
  return true;
}
