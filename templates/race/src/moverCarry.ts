/** Supported feet follow a platform's explicit x displacement. */
import { CONTACT } from './course';

/**
 * Return the carry delta, or undefined when the feet are not supported.
 * A supported, stationary platform returns zero (the authority still writes its pose).
 * @example moverCarry(0, 0.1, MOVERS[1], 0, 3.15, -34.5, true);
 */
export function moverCarry(
  previousX: number,
  currentX: number,
  platform: readonly number[],
  playerX: number,
  playerY: number,
  playerZ: number,
  grounded: boolean,
): number | undefined {
  const feet = playerY - CONTACT.foot;
  if (
    Math.abs(playerX - previousX) < platform[3] &&
    Math.abs(playerZ - platform[2]) < platform[5] &&
    Math.abs(feet - (platform[1] + platform[4])) < CONTACT.carryTolerance &&
    grounded
  )
    return currentX - previousX;
  return undefined;
}
