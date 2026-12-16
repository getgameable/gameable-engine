/**
 * Characters on a room's authority: what a room server holds of a character with no three.js. Today the riders'
 * thrown bodies (the physics' own ragdoll from an exported character's skeleton, by the page's own plan).
 *
 * @example
 * ```ts
 * import { createRiderBodies, riderPlanOf } from 'gameable/characters/server';
 *
 * console.log(typeof createRiderBodies, typeof riderPlanOf);
 * ```
 */
export {
  createRiderBodies,
  createRiderDoor,
  riderPlanOf,
  RIDER_BODY_LAYER,
  RIDER_BODY_MASK,
  somaRestJoints,
  type RiderBlow,
  type RiderBodies,
  type RiderBodiesOptions,
  type RiderDoor,
  type RiderDoorOptions,
  type RiderFrame,
  type RiderMotion,
  type RiderSeats,
  type ThrownWrite,
} from './riders';
export {
  createSeatedMoveTimer,
  readRidingHeader,
  readRidingTakes,
  type RidingHeader,
  type RidingTake,
  type SeatedMoveAsk,
  type SeatedMoveSaid,
  type SeatedMoveSeats,
  type SeatedMoveTimer,
  type SeatedMoveTimerOptions,
} from './seatedMoves';
export {
  ragdollPlanOfJoints,
  SOMA_RAGDOLL_JOINTS,
  GNM_RAGDOLL_JOINTS,
  partsInWorld,
  type RagdollJointNames,
  type RagdollPlan,
  type RestJoint,
} from '../ragdoll/parts';
