import type { makeManagerState } from '../../../cameraManager/state';
import { afterAttachmentSteps } from '../../stepHooks';
import { actorState } from '../../state';
import { pawnOf, seatOf } from '../../framework/possession';
import { calcActorCamera, hasActiveCameraComponent } from '../../../cameraManager/actorView';
import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';
import { cameraManager } from '../../../cameraManager';
import type { ViewTargetTransitionParams } from '../../../cameraManager/types';
import './cameraArm';

/**
 * Select a seated controller's view target; null restores its pawn's camera.
 * Optional transition parameters blend from the outgoing view.
 *
 * @param ctx Current context.
 * @param seat Player seat.
 * @param target Actor to view through, or null.
 * @param params Duration, curve, exponent and outgoing lock.
 * @example setViewTarget(ctx, 0, securityCamera, { blendTime: 1 });
 */
export function setViewTarget(
  ctx: GameContext,
  seat: number,
  target: ActorHandle | null,
  params?: ViewTargetTransitionParams,
): void {
  if (ctx.net.role === 'client' || seat < 0) return;
  cameraManager.forSeat(seat)?.setViewTarget(ctx, target, params);
}
/**
 * Select a view target with an optional timed transition.
 *
 * @param ctx
 * @param seat
 * @param target
 * @param params
 * @example setViewTargetWithBlend(ctx, 0, securityCamera, { blendTime: 1, lockOutgoing: true });
 */
export function setViewTargetWithBlend(
  ctx: GameContext,
  seat: number,
  target: ActorHandle | null,
  params: ViewTargetTransitionParams,
): void {
  setViewTarget(ctx, seat, target, params);
}
/**
 * Find the explicit living view target for a seat (null means use its pawn).
 *
 * @param seat Player seat.
 * @returns Explicit target, or null if unset or destroyed.
 * @example const target = viewTargetOf(0);
 */
export function viewTargetOf(seat: number): ActorHandle | null {
  return cameraManager.forSeat(seat)?.viewTarget ?? null;
}
/**
 * Preview component views after attachment composition without advancing manager effects.
 *
 * @param ctx Fixed-step context.
 * @example stepActorViews(ctx);
 */
export function stepActorViews(ctx: GameContext): void {
  if (ctx.net.role === 'client') return;
  const state = actorState(false);
  if (!state) return;
  for (const controller of state.list) {
    const seat = seatOf(controller);
    if (!controller.alive || controller.pending || seat < 0) continue;
    const managed = controller.state['camera:manager'] as
      ReturnType<typeof makeManagerState> | undefined;
    if (
      managed?.initialized &&
      (managed.enabled || managed.projection.enabled || managed.post.enabled)
    )
      continue;
    let target = state.byEntity.get(pawnOf(controller));
    const id = controller.state['camera:view-target'];
    if (typeof id === 'number')
      for (const actor of state.list)
        if (actor.alive && !actor.pending && actor.id === id) {
          target = actor;
          break;
        }
    if (!target?.alive || target.pending) continue;
    if (
      !hasActiveCameraComponent(target, ctx) &&
      !target.class.spec.calcCamera &&
      !target.class.spec.getEyesViewPoint
    )
      continue;
    const view =
      ctx.net.role === 'solo'
        ? seat === 0
          ? ctx.camera
          : undefined
        : ctx.players.get(seat)?.camera;
    if (!view) continue;
    calcActorCamera(target, ctx, view.state);
  }
}
// Keep legacy component views visible to gameplay, but advance manager effects only after it.
afterAttachmentSteps.push(stepActorViews);
