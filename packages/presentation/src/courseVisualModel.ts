import type { GameplaySettings, SceneSettings } from './settings.js';

/** Collision slab selected for decorative foam, retaining its entity index. */
export interface SlabSpec {
  readonly index: number;
  readonly box: readonly number[];
}
/**
 * Select renderable slabs without changing authored collision data.
 *
 * @param floors Authored collision boxes.
 * @returns Walkable slabs retaining original collision indices.
 *
 * @example
 * console.log(typeof slabSpecs);
 */
export function slabSpecs(floors: GameplaySettings['floors']): SlabSpec[] {
  return floors.flatMap((box, index) => (box[4] === 0.5 ? [{ index, box }] : []));
}
/**
 * Arrow centres whose entire footprint remains inside the collision slab.
 *
 * @param slab One unchanged collision slab.
 * @param arrow Inset arrow footprint.
 * @returns Inset arrow centre Z coordinates.
 *
 * @example
 * console.log(typeof arrowPositions);
 */
export function arrowPositions(slab: SlabSpec, arrow: SceneSettings['arrows']): number[] {
  const [, , z, , , halfLength] = slab.box;
  const inset = arrow.halfLength + arrow.margin + 0.01;
  const positions: number[] = [];
  for (let offset = -halfLength + inset; offset <= halfLength - inset; offset += 3)
    positions.push(z + offset);
  return positions;
}
/**
 * Highest static support below a character's feet; no scene or browser dependency.
 *
 * @param floors Authored collision boxes.
 * @param x World X coordinate.
 * @param y World Y coordinate.
 * @param z World Z coordinate.
 * @returns Highest support height, or negative infinity.
 *
 * @example
 * console.log(typeof contactFloor);
 */
export function contactFloor(
  floors: GameplaySettings['floors'],
  x: number,
  y: number,
  z: number,
): number {
  let floor = -Infinity;
  for (const p of floors)
    if (Math.abs(x - p[0]) < p[3] && Math.abs(z - p[2]) < p[5] && p[1] + p[4] <= y - 1.05)
      floor = Math.max(floor, p[1] + p[4]);
  return floor;
}
/**
 * Reference arrival bounce, bounded by the authored duration.
 *
 * @param age Milliseconds since the character arrived.
 * @param duration Authored bounce duration in milliseconds.
 * @returns Uniform arrival scale.
 *
 * @example
 * console.log(typeof arrivalScale);
 */
export function arrivalScale(age: number, duration: number): number {
  if (duration <= 0 || age < 0 || age >= duration) return 1;
  const t = age / duration;
  return t < 0.6 ? 0.8 + (t / 0.6) * 0.25 : 1.05 - ((t - 0.6) / 0.4) * 0.05;
}
