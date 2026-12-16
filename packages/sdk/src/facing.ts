/**
 * Turning things to face a way or a point, about `+Y`: the engine's convention, so a game never writes rotation math.
 *
 * Yaw is radians about `+Y`, and **yaw `0` faces `+Z`** (three's own `rotation.y`, the way a character is modelled
 * looking). `setYaw` and `faceToward` write an entity's rotation in place and mark it moved, without allocating, so a
 * system can call them every step. `yawRotation` is for declarations (a spawn's `rotation`), made once.
 */
import { Transform } from './ecs';
import { markMoved, TRANSFORM_FLAGS } from './packing';

/** A point on the ground plane; `y` is ignored. */
export interface FlatPoint {
  readonly x: number;
  readonly z: number;
}

/**
 * The yaw that faces from one place to another on the ground plane.
 *
 * @param from Where it stands: an entity, or a point.
 * @param to What it faces: an entity, or a point.
 * @returns Radians about `+Y`; `0` faces `+Z`. `0` when the two are on top of each other.
 * @example
 * ```ts
 * import { yawToward } from 'gameable';
 *
 * yawToward({ x: 0, z: 0 }, { x: 1, z: 0 }); // Math.PI / 2: facing +X
 * ```
 */
export function yawToward(from: number | FlatPoint, to: number | FlatPoint): number {
  const dx = xOf(to) - xOf(from);
  const dz = zOf(to) - zOf(from);
  return dx === 0 && dz === 0 ? 0 : Math.atan2(dx, dz);
}

/**
 * Turn an entity to a yaw: its whole rotation becomes that turn about `+Y` (upright), and it is marked moved.
 *
 * @param entity The entity.
 * @param yaw Radians about `+Y`; `0` faces `+Z`.
 * @example
 * ```ts
 * import { setYaw } from 'gameable';
 *
 * declare const guard: number;
 * setYaw(guard, Math.PI); // facing -Z
 * ```
 */
export function setYaw(entity: number, yaw: number): void {
  const half = yaw * 0.5;
  Transform.qx[entity] = 0;
  Transform.qy[entity] = Math.sin(half);
  Transform.qz[entity] = 0;
  Transform.qw[entity] = Math.cos(half);
  markMoved(entity, TRANSFORM_FLAGS.ROTATION);
}

/**
 * Turn an entity, upright, to face another entity or a point on the ground plane.
 *
 * @param entity The entity to turn.
 * @param target What it should face: an entity, or a point.
 * @returns The yaw it now has.
 * @example
 * ```ts
 * import { faceToward } from 'gameable';
 *
 * declare const npc: number;
 * declare const hero: number;
 * faceToward(npc, hero); // the NPC turns to the hero
 * ```
 */
export function faceToward(entity: number, target: number | FlatPoint): number {
  const yaw = yawToward(entity, target);
  setYaw(entity, yaw);
  return yaw;
}

/**
 * A yaw as a rotation quaternion `[x, y, z, w]`, for declarations: a spawn's `rotation`, a prefab placed at a
 * heading. Allocates: make it once, not every step.
 *
 * @param yaw Radians about `+Y`; `0` faces `+Z`.
 * @returns The quaternion.
 * @example
 * ```ts
 * import { yawRotation } from 'gameable';
 *
 * const spawn = { position: [0, 1, 4] as const, rotation: yawRotation(Math.PI) }; // facing -Z
 * ```
 */
export function yawRotation(yaw: number): [number, number, number, number] {
  const half = yaw * 0.5;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * An entity's or a point's x.
 *
 * @param p The entity or point.
 * @returns Its x.
 */
function xOf(p: number | FlatPoint): number {
  return typeof p === 'number' ? (Transform.x[p] ?? 0) : p.x;
}

/**
 * An entity's or a point's z.
 *
 * @param p The entity or point.
 * @returns Its z.
 */
function zOf(p: number | FlatPoint): number {
  return typeof p === 'number' ? (Transform.z[p] ?? 0) : p.z;
}
