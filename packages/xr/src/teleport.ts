import type { Vec3 } from './views.js';

/**
 * Walkable floor rectangle in scene metres; clearance keeps feet off edges.
 *
 * @example const floor: TeleportFloor = { minX: -3, maxX: 3, minZ: -3, maxZ: 3, y: 0, clearance: 0.3 };
 */
export interface TeleportFloor {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  clearance: number;
}
/**
 * Validate a landing, including authored obstacles and head clearance via the callback.
 *
 * @param at Proposed scene-floor point.
 * @param floor Authored floor and edge clearance.
 * @param clear Obstacle and head-clearance validator.
 * @returns Whether the landing is safe.
 * @example teleportValid([0, 0, 0], floor, () => true);
 */
export function teleportValid(
  at: Vec3,
  floor: TeleportFloor,
  clear: (at: Vec3) => boolean,
): boolean {
  const m = floor.clearance;
  return (
    Number.isFinite(at[0]) &&
    Number.isFinite(at[1]) &&
    Number.isFinite(at[2]) &&
    Math.abs(at[1] - floor.y) < 0.02 &&
    at[0] >= floor.minX + m &&
    at[0] <= floor.maxX - m &&
    at[2] >= floor.minZ + m &&
    at[2] <= floor.maxZ - m &&
    clear(at)
  );
}
/**
 * Sample a ballistic arc into caller-owned xyz points; returns landing index, or -1.
 * The first downward crossing stops the arc even when the landing is invalid.
 *
 * @param out Reusable packed xyz preview points.
 * @param origin Controller ray origin in scene metres.
 * @param direction Controller ray direction, normalized internally.
 * @param floorY Authored floor height.
 * @returns First floor crossing index, or -1 when none exists.
 * @example const landing = teleportArc(new Float32Array(99), [0, 1.5, 0], [0, 0, -1], 0);
 */
export function teleportArc(
  out: Float32Array,
  origin: Vec3,
  direction: Vec3,
  floorY: number,
): number {
  const n = Math.floor(out.length / 3);
  const length = Math.hypot(...direction);
  if (n < 2 || !Number.isFinite(length) || length < 1e-6 || origin[1] < floorY) return -1;
  let lastY = origin[1];
  for (let i = 0; i < n; i++) {
    const t = i * 0.05;
    const x = origin[0] + (direction[0] / length) * 6 * t;
    const y = origin[1] + (direction[1] / length) * 6 * t - 4.905 * t * t;
    const z = origin[2] + (direction[2] / length) * 6 * t;
    if (i > 0 && y <= floorY && lastY >= floorY) {
      const k = (lastY - floorY) / (lastY - y);
      out[i * 3] = out[(i - 1) * 3] + (x - out[(i - 1) * 3]) * k;
      out[i * 3 + 1] = floorY;
      out[i * 3 + 2] = out[(i - 1) * 3 + 2] + (z - out[(i - 1) * 3 + 2]) * k;
      return i;
    }
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
    lastY = y;
  }
  return -1;
}
