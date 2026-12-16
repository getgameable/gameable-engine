import type { ActorHandle } from '../actors/types';
import type { GameContext } from '../defineGame';
import { cameraDeclaration } from '../actors/premade/components/camera';
import { CameraActor, cameraActorComponent } from '../actors/premade/scene/CameraActor';
import { makeCameraState, resetCameraState } from '../camera';
import { copyPOV } from './blend';
import { copyViewSettings } from './viewSettings';
import type { CameraState } from '../types';
import type { CameraPOV } from './types';

const scratch = makeCameraState();

/**
 * Test declared camera components, permitting a class override.
 *
 * @param actor
 * @param ctx
 * @example const active = hasActiveCameraComponent(actor, ctx);
 */
export function hasActiveCameraComponent(actor: ActorHandle, ctx: GameContext): boolean {
  if (actor.class.spec.hasActiveCameraComponent)
    return actor.class.spec.hasActiveCameraComponent(actor, ctx);
  for (const name of actor.class.order)
    if (cameraDeclaration(actor.class.spec.components[name]) !== undefined) return true;
  return actor.class === CameraActor;
}
/**
 * Resolve custom camera, first camera component, or actor eye hook, without allocation.
 * Return false for an ordinary actor with no camera to preserve existing rig behavior.
 *
 * @param actor
 * @param ctx
 * @param out
 * @example const resolved = calcActorCamera(actor, ctx, view);
 */
export function calcActorCamera(actor: ActorHandle, ctx: GameContext, out: CameraPOV): boolean {
  if (actor.class.spec.calcCamera?.(actor, ctx, out)) return true;
  if (actor.class.spec.hasActiveCameraComponent?.(actor, ctx) !== false) {
    for (const name of actor.class.order) {
      const component = cameraDeclaration(actor.class.spec.components[name]);
      if (!component) continue;
      // Public pose-only callers use reusable full view storage; normal routing writes directly.
      const view = 'offset' in out ? (out as CameraState) : scratch;
      if (view === scratch) resetCameraState(view);
      component.getView(actor, view, name);
      if (actor.class === CameraActor) {
        const delta = (actor.props as { fov: number }).fov - cameraActorComponent.fov;
        view.fovYDeg += delta;
        if (view.desiredFOV !== undefined) view.desiredFOV += delta;
      }
      if (view !== out) {
        copyPOV(out, view);
        copyViewSettings(out, view);
      }
      return true;
    }
  }
  if (actor.class.spec.getEyesViewPoint) {
    copyEyes(actor, out);
    actor.class.spec.getEyesViewPoint(actor, ctx, out);
    return true;
  }
  return false;
}
/**
 * Read an actor's eye override, defaulting to its root pose.
 *
 * @param actor
 * @param ctx
 * @param out
 * @example getActorEyesViewPoint(actor, ctx, view);
 */
export function getActorEyesViewPoint(actor: ActorHandle, ctx: GameContext, out: CameraPOV): void {
  copyEyes(actor, out);
  actor.class.spec.getEyesViewPoint?.(actor, ctx, out);
}
/**
 *
 * @param actor
 * @param out
 */
function copyEyes(actor: ActorHandle, out: CameraPOV): void {
  out.position.x = actor.position.x;
  out.position.y = actor.position.y;
  out.position.z = actor.position.z;
  out.rotation.x = actor.rotation.x;
  out.rotation.y = actor.rotation.y;
  out.rotation.z = actor.rotation.z;
  out.rotation.w = actor.rotation.w;
}
