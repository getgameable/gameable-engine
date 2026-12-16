import type { CharacterStepMotion } from '@gameable/physics-jolt';

export interface CollisionBounds {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly minY: number;
  readonly maxY: number;
}

type SweptMotion = Omit<CharacterStepMotion, 'id' | 'vx' | 'vz' | 'dt'>;

// Enclose Jolt's predictive contact, padding, and forward stair test beyond the capsule.
export const CHARACTER_COLLISION_MARGIN = 0.27;

/**
 * Conservatively intersect a tile or piece with the space a character can reach in one step.
 *
 * @param bounds World-space extent of collision whose physics is pending.
 * @param motion Character position and displacement for the upcoming step.
 * @returns Whether to wait for the collision before stepping.
 */
export function intersectsCharacterStep(bounds: CollisionBounds, motion: SweptMotion): boolean {
  const half = motion.halfHeight + motion.radius;
  if (
    bounds.maxY < Math.min(motion.y, motion.y + motion.dy) - half - motion.extraDown ||
    bounds.minY > Math.max(motion.y, motion.y + motion.dy) + half + motion.extraUp
  ) {
    return false;
  }
  const radius = motion.radius + CHARACTER_COLLISION_MARGIN;
  const x0 = bounds.x0 - radius - Math.abs(motion.dz);
  const x1 = bounds.x1 + radius + Math.abs(motion.dz);
  const z0 = bounds.z0 - radius - Math.abs(motion.dx);
  const z1 = bounds.z1 + radius + Math.abs(motion.dx);
  // Allow sliding across either horizontal axis without missing a neighbouring piece.
  let enter = 0;
  let exit = 1;
  if (motion.dx === 0) {
    if (motion.x < x0 || motion.x > x1) return false;
  } else {
    const from = (x0 - motion.x) / motion.dx;
    const to = (x1 - motion.x) / motion.dx;
    enter = Math.max(enter, Math.min(from, to));
    exit = Math.min(exit, Math.max(from, to));
    if (enter > exit) return false;
  }
  if (motion.dz === 0) return motion.z >= z0 && motion.z <= z1;
  const from = (z0 - motion.z) / motion.dz;
  const to = (z1 - motion.z) / motion.dz;
  return Math.max(enter, Math.min(from, to)) <= Math.min(exit, Math.max(from, to));
}
