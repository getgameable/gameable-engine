/**
 * The world package on the authority: what a room server loads of a package with no three.js.
 *
 * @example
 * ```ts
 * import { openHeadlessWorld } from 'gameable/world/server';
 *
 * console.log(typeof openHeadlessWorld);
 * ```
 */
export {
  openHeadlessWorld,
  type HeadlessPhysics,
  type HeadlessWorld,
  type HeadlessWorldOptions,
  type HeadlessWorldState,
  type RiderWrite,
  type ThingAction,
} from './headlessWorld.js';
export { readWorld, type WorldRecord } from '../format.js';
export {
  HOLD_TURN,
  MachineDrive,
  STEERING,
  TURNING,
  type DrivePhysics,
  type DriveWorld,
  type MachineHandling,
} from '../driving.js';
export { DROP_BODY_BASE, WORLD_BODY_BASE } from '../ids.js';
