/** Hero capsule radius, metres. */
export const HERO_RADIUS = 0.35;
/** Half-height of the hero capsule's cylindrical section, metres. */
export const HERO_HALF_HEIGHT = 0.8;
/**
 * Height of the hero capsule's centre above its feet.
 *
 * A Jolt capsule's origin is its centre, so a spawn point on the floor has to
 * be lifted by this much or the hero starts buried.
 */
export const HERO_CENTRE = HERO_RADIUS + HERO_HALF_HEIGHT;

/** A small gap gives the capsule room to settle after a teleport. */
export function spawnCentreY(groundY: number): number {
  return groundY + HERO_CENTRE + 0.05;
}
