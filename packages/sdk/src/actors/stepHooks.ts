/**
 * Points in the actor step that premade parts register into, so the actor core never imports
 * them (`premade/*` depends on the core, never the other way round).
 */
import type { ActorHandle } from './types';
import type { GameContext } from '../defineGame';

/** A hook the actor step calls on the authority and in solo. */
export type ActorStepHook = (ctx: GameContext) => void;

/**
 * Collect controller intent before any pawn component steps, on authority/solo.
 *
 * @example beforeActorSteps.push(collectVehicleInput);
 */
export const beforeActorSteps: ActorStepHook[] = [];

/**
 * Run right after attached components get their world transforms, before overlaps. A view
 * (spring arm, camera) reads current world transforms here.
 *
 * @example afterAttachmentSteps.push((ctx) => stepViews(ctx));
 */
export const afterAttachmentSteps: ActorStepHook[] = [];

/**
 * Run at the end of the actor step, after every hook and destroy. A game mode publishes its
 * HUD here.
 *
 * @example afterActorSteps.push((ctx) => flushMatchHud(ctx));
 */
export const afterActorSteps: ActorStepHook[] = [];

/**
 * A parent's frame for its attached children when it is not the parent's own transform: a
 * spring arm's end. Fill `out` with `[x, y, z, qx, qy, qz, qw]` in world space and return true,
 * or return false to keep the parent's transform.
 *
 * @example attachmentSockets.push((parent, out) => armEnd(parent, out));
 */
export const attachmentSockets: ((parent: number, out: Float64Array) => boolean)[] = [];

const socket = new Float64Array(7);

/**
 * @param parent The parent entity.
 * @returns The registered socket frame (borrowed), or null for the parent's own transform.
 */
export function socketOf(parent: number): Float64Array | null {
  for (let i = 0; i < attachmentSockets.length; i++)
    if (attachmentSockets[i](parent, socket)) return socket;
  return null;
}

/** Allocate optional per-seat parts when a controller is seated, outside frame evaluation.
 *
 * @example seatAssignedHooks.push(initializeCameraManager);
 */
export const seatAssignedHooks: ((controller: ActorHandle) => void)[] = [];
