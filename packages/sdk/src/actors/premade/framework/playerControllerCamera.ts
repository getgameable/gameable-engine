import type { ActorHandle } from '../../types';
import { seatOf } from '../../framework/possession';
import { cameraManager } from '../../../cameraManager';
import type { CameraManager } from '../../../cameraManager';

/**
 * Camera calls for a player controller, routed to its seat's manager.
 * Returns null for AI controllers and stale controller handles.
 *
 * @param controller
 * @example
 * ```ts
 * const camera = playerControllerCamera(self);
 * camera?.setViewTarget(ctx, target, { blendTime: 0.5 });
 * camera?.startCameraShake(ctx, { amplitude: 0.1, duration: 0.3 });
 * ```
 */
export function playerControllerCamera(controller: ActorHandle): CameraManager | null {
  if (!controller.alive) return null;
  const manager = cameraManager.forSeat(seatOf(controller));
  return manager?.controller === controller ? manager : null;
}
