import type { GameContext } from '../../../../defineGame';
import { actorState } from '../../../state';
import type { ActorHandle } from '../../../types';
import type { Settings } from './state';

const origin = { x: 0, y: 0, z: 0 };
const direction = { x: 0, y: 0, z: 0 };

/**
 * Probe the complete offset endpoint after damping.
 *
 * @param self Owning actor.
 * @param ctx Fixed-step context.
 * @param settings Declaration settings.
 * @param s Persisted arm storage.
 * @param x Unlagged origin x.
 * @param y Unlagged origin y.
 * @param z Unlagged origin z.
 * @returns Nothing; the socket and collision flag are updated in place.
 *
 * @example retract(self, ctx, settings, socket, x, y, z);
 */
export function retract(
  self: ActorHandle,
  ctx: GameContext,
  settings: Settings,
  s: number[],
  x: number,
  y: number,
  z: number,
): void {
  direction.x = s[32] - x;
  direction.y = s[33] - y;
  direction.z = s[34] - z;
  const length = Math.hypot(direction.x, direction.y, direction.z);
  let distance = length;
  s[35] = 0;
  if (settings.collide && settings.length > 0 && length > 0) {
    direction.x /= length;
    direction.y /= length;
    direction.z /= length;
    let travelled = 0,
      ignore = self.entity;
    while (travelled < length) {
      origin.x = x + direction.x * travelled;
      origin.y = y + direction.y * travelled;
      origin.z = z + direction.z * travelled;
      const hit =
        settings.probeSize > 0
          ? ctx.physics.sphereCast(
              origin,
              settings.probeSize,
              direction,
              length - travelled,
              settings.probeMask,
              ignore,
            )
          : ctx.physics.raycast(origin, direction, length - travelled, settings.probeMask, ignore);
      if (!hit) break;
      if (actorState().byEntity.get(hit.entity) !== self) {
        distance = Math.min(length, Math.max(0, travelled + hit.distance - settings.probeMargin));
        break;
      }
      travelled += Math.max(0, hit.distance) + 0.0001;
      ignore = hit.entity;
    }
    s[35] = distance < length ? 1 : 0;
  }
  const fraction = length > 0 ? distance / length : 1;
  s[0] = x + (s[32] - x) * fraction;
  s[1] = y + (s[33] - y) * fraction;
  s[2] = z + (s[34] - z) * fraction;
}
