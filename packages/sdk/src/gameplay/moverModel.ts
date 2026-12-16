import type { MoverModuleOptions } from './movers';

/** Compute an authority mover pose into reusable storage.
 *
 * @param mover Authored motion and base position.
 * @param time Authority elapsed seconds.
 * @param out Caller-owned pose storage.
 * @example
 * import { moverPose, type MoverModuleOptions } from 'gameable';
 * const sample = (mover: MoverModuleOptions['movers'][number]) => {
 *   const pose = { x: 0, y: 0, z: 0, yaw: 0 };
 *   moverPose(mover, 1, pose);
 *   return pose;
 * };
 * console.log(sample);
 */
export function moverPose(
  mover: MoverModuleOptions['movers'][number],
  time: number,
  out: { x: number; y: number; z: number; yaw: number },
): void {
  const motion = mover.motion;
  out.x =
    mover.position[0] +
    (motion.kind === 'sine-x'
      ? Math.sin(time * motion.angularRate + motion.phase) * motion.amplitude
      : 0);
  out.y = mover.position[1];
  out.z = mover.position[2];
  out.yaw = motion.kind === 'rotate-y' ? time * motion.angularRate : 0;
}

/** Return supported X displacement using the authority's strict foot bounds.
 *
 * @param mover Authored platform bounds and base position.
 * @param contact Foot offset and support tolerance.
 * @param previousX Last consumed replicated or authority X.
 * @param currentX Current platform X.
 * @param x Player centre X.
 * @param y Player centre Y.
 * @param z Player centre Z.
 * @param grounded Whether the character has walkable ground contact.
 * @returns X displacement, or undefined for unsupported feet.
 * @example
 * import { moverCarry, type MoverModuleOptions } from 'gameable';
 * const supported = (mover: MoverModuleOptions['movers'][number], contact: MoverModuleOptions['contact']) =>
 *   moverCarry(mover, contact, 0, 0.1, 0, 3.15, -34.5, true);
 * console.log(supported);
 */
export function moverCarry(
  mover: MoverModuleOptions['movers'][number],
  contact: MoverModuleOptions['contact'],
  previousX: number,
  currentX: number,
  x: number,
  y: number,
  z: number,
  grounded: boolean,
): number | undefined {
  if (
    grounded &&
    Math.abs(x - previousX) < mover.bounds[0] &&
    Math.abs(z - mover.position[2]) < mover.bounds[2] &&
    Math.abs(y - contact.foot - (mover.position[1] + mover.bounds[1])) < contact.carryTolerance
  )
    return currentX - previousX;
  return undefined;
}
