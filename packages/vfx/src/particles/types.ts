/**
 * A mutable vector compatible with the WIT vec3 record.
 *
 * @example
 * ```ts
 * import type { ParticleVector } from './types';
 * const point: ParticleVector = { x: 0, y: 1, z: 0 };
 * console.log(point.y); // 1
 * ```
 */
export interface ParticleVector {
  x: number;
  y: number;
  z: number;
}
/**
 * Structural copy of jco's effect-cmd; retained fields are copied on receipt.
 *
 * @example
 * ```ts
 * import type { EffectCommand } from 'gameable/vfx';
 * const command: EffectCommand = {
 *   action: 'play', effect: 0, preset: 'hit-sparks',
 *   position: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 1, z: 0 },
 *   scale: 1, intensity: 1,
 * };
 * console.log(command.preset);
 * ```
 */
export interface EffectCommand {
  action: 'play' | 'move' | 'stop';
  effect: number;
  preset: string;
  position: ParticleVector;
  direction: ParticleVector;
  entity?: number;
  scale: number;
  intensity: number;
  tint?: ParticleVector;
}
/**
 * Resolves a followed entity into caller-owned scratch storage.
 *
 * @param entity - Entity to look up.
 * @param out - Caller-owned world position to populate.
 * @returns Whether the entity still exists.
 * @example
 * ```ts
 * import type { ResolveEntity } from './types';
 * const resolve: ResolveEntity = (entity, out) => {
 *   out.x = entity; out.y = 0; out.z = 0;
 *   return true;
 * };
 * const point = { x: 0, y: 0, z: 0 };
 * console.log(resolve(7, point), point.x); // true, 7
 * ```
 */
export type ResolveEntity = (entity: number, out: ParticleVector) => boolean;
