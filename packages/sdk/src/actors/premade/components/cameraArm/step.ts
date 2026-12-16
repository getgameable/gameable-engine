import type { GameContext } from '../../../../defineGame';
import { Transform as T } from '../../../../ecs';
import type { ActorHandle } from '../../../types';
import { arms, STATE } from './state';
import { resolveRotation } from './rotation';
import { lag } from './lag';
import { retract } from './collision';

/**
 * Advance a boom after its origin's attachments have been composed.
 * Repeated refreshes in the same frame reuse the saved baseline, so lag advances once.
 *
 * @param self Owning actor.
 * @param ctx Fixed-step context.
 * @param name Component name.
 * @returns Whether this component advanced an arm socket.
 *
 * @example stepCameraArm(self, ctx, 'arm');
 */
export function stepCameraArm(self: ActorHandle, ctx: GameContext, name: string): boolean {
  const settings = arms.get(self.class.spec.components[name]);
  if (!settings) return false;
  const e = self.component(name);
  const s = (self.state[STATE] as Record<string, number[]>)[name];
  const x = T.x[e] + settings.targetOffset[0];
  const y = T.y[e] + settings.targetOffset[1];
  const z = T.z[e] + settings.targetOffset[2];
  resolveRotation(self, ctx, e, settings, s);
  lag(s, settings, ctx, x, y, z);
  const qx = s[16],
    qy = s[17],
    qz = s[18],
    qw = s[19];
  // Rotate the local socket offset together with the backwards (+Z-facing) boom.
  const ox = settings.socketOffset[0],
    oy = settings.socketOffset[1];
  const oz = settings.socketOffset[2] - settings.length;
  const ix = qw * ox + qy * oz - qz * oy;
  const iy = qw * oy + qz * ox - qx * oz;
  const iz = qw * oz + qx * oy - qy * ox;
  const iw = -qx * ox - qy * oy - qz * oz;
  s[32] = s[13] + ix * qw - iw * qx - iy * qz + iz * qy;
  s[33] = s[14] + iy * qw - iw * qy - iz * qx + ix * qz;
  s[34] = s[15] + iz * qw - iw * qz - ix * qy + iy * qx;
  retract(self, ctx, settings, s, x, y, z);
  s[3] = qx;
  s[4] = qy;
  s[5] = qz;
  s[6] = qw;
  s[7] = 1;
  s[50] = settings.length;
  return true;
}
