import type { GameContext } from '../../../../defineGame';
import { quatFromYawPitch } from '../../../../camera';
import { Transform as T } from '../../../../ecs';
import { pawnOf, seatOf } from '../../../framework/possession';
import { actorState } from '../../../state';
import type { ActorHandle } from '../../../types';
import type { Settings } from './state';
import { angles, fromAngles } from './math';

const rotation = { x: 0, y: 0, z: 0, w: 1 };
const identity = { x: 0, y: 0, z: 0, w: 1 };
const inherited = [0, 0, 0],
  local = [0, 0, 0];

/**
 * Resolve unconstrained and inherited orientations.
 *
 * @param self Owning actor.
 * @param ctx Fixed-step context.
 * @param e Arm component entity.
 * @param settings Declaration settings.
 * @param s Persisted arm storage.
 * @returns Nothing; desired and target rotations are written in place.
 *
 * @example resolveRotation(self, ctx, e, settings, socket);
 */
export function resolveRotation(
  self: ActorHandle,
  ctx: GameContext,
  e: number,
  settings: Settings,
  s: number[],
): void {
  rotation.x = s[24] = T.qx[e];
  rotation.y = s[25] = T.qy[e];
  rotation.z = s[26] = T.qz[e];
  rotation.w = s[27] = T.qw[e];
  let seat = -1;
  if (settings.usePawnControlRotation) {
    const controllers = actorState().list;
    for (let i = 0; i < controllers.length; i++) {
      const controller = controllers[i];
      if (controller.alive && pawnOf(controller) === self.entity) {
        seat = seatOf(controller);
        break;
      }
    }
  }
  const look =
    ctx.net.role === 'solo'
      ? seat === 0
        ? ctx.camera.look
        : null
      : ctx.players.get(seat)?.camera.look;
  if (look) quatFromYawPitch(rotation, look.yaw, look.pitch);
  if (!settings.inheritPitch || !settings.inheritYaw || !settings.inheritRoll) {
    angles(rotation, inherited);
    angles(settings.rotation ?? identity, local);
    fromAngles(
      rotation,
      settings.inheritPitch ? inherited[0] : local[0],
      settings.inheritYaw ? inherited[1] : local[1],
      settings.inheritRoll ? inherited[2] : local[2],
    );
  }
  s[28] = rotation.x;
  s[29] = rotation.y;
  s[30] = rotation.z;
  s[31] = rotation.w;
}
