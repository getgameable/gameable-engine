import type { GameContext } from '../../../../defineGame';
import { requireRuntime } from '../../../../state';
import type { Settings } from './state';
import { slerp } from './math';

const current = { x: 0, y: 0, z: 0, w: 1 };
const target = { x: 0, y: 0, z: 0, w: 1 };
const previous = { x: 0, y: 0, z: 0, w: 1 };
const interpolated = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Damp origin and rotation from a frame-stable baseline.
 *
 * @param s Persisted arm storage.
 * @param settings Declaration settings.
 * @param ctx Fixed-step context.
 * @param x Target origin x.
 * @param y Target origin y.
 * @param z Target origin z.
 * @returns Nothing; damping history is updated in place.
 *
 * @example lag(socket, settings, ctx, x, y, z);
 */
export function lag(
  s: number[],
  settings: Settings,
  ctx: GameContext,
  x: number,
  y: number,
  z: number,
): void {
  if (s[11] !== ctx.frame) {
    for (let i = 0; i < 3; i++) {
      s[8 + i] = s[13 + i];
      s[39 + i] = s[36 + i];
    }
    for (let i = 0; i < 4; i++) {
      s[20 + i] = s[16 + i];
      s[42 + i] = s[46 + i];
    }
    s[11] = ctx.frame;
    s[12] = s[7];
  }
  const dt = Math.max(
    0,
    settings.clampToPhysicsStep ? Math.min(ctx.dt, requireRuntime().dt) : ctx.dt,
  );
  const initialized = s[12] === 1;
  let px = initialized ? s[8] : x,
    py = initialized ? s[9] : y,
    pz = initialized ? s[10] : z;
  current.x = initialized ? s[20] : s[28];
  current.y = initialized ? s[21] : s[29];
  current.z = initialized ? s[22] : s[30];
  current.w = initialized ? s[23] : s[31];
  target.x = s[28];
  target.y = s[29];
  target.z = s[30];
  target.w = s[31];
  previous.x = initialized ? s[42] : target.x;
  previous.y = initialized ? s[43] : target.y;
  previous.z = initialized ? s[44] : target.z;
  previous.w = initialized ? s[45] : target.w;
  const substep = settings.lagSubstepping && initialized && dt > settings.lagMaxTimeStep;
  // Equal subdivisions bound each dt and avoid a tiny residual step from rounding.
  const count = substep ? Math.ceil(dt / settings.lagMaxTimeStep) : 1;
  const step = dt / count;
  const positionAlpha = settings.lagSpeed > 0 ? 1 - Math.exp(-settings.lagSpeed * step) : 1;
  const rotationAlpha =
    settings.rotationLag && settings.rotationLagSpeed > 0
      ? 1 - Math.exp(-settings.rotationLagSpeed * step)
      : 1;
  for (let i = 1; i <= count; i++) {
    const fraction = i / count;
    const tx = substep ? s[39] + (x - s[39]) * fraction : x;
    const ty = substep ? s[40] + (y - s[40]) * fraction : y;
    const tz = substep ? s[41] + (z - s[41]) * fraction : z;
    px += (tx - px) * positionAlpha;
    py += (ty - py) * positionAlpha;
    pz += (tz - pz) * positionAlpha;
    if (substep && settings.rotationLag) slerp(interpolated, previous, target, fraction);
    else {
      interpolated.x = target.x;
      interpolated.y = target.y;
      interpolated.z = target.z;
      interpolated.w = target.w;
    }
    slerp(current, current, interpolated, rotationAlpha);
  }
  const distance = Math.hypot(px - x, py - y, pz - z);
  if (settings.lagMaxDistance > 0 && distance > settings.lagMaxDistance) {
    const scale = settings.lagMaxDistance / distance;
    px = x + (px - x) * scale;
    py = y + (py - y) * scale;
    pz = z + (pz - z) * scale;
  }
  s[13] = px;
  s[14] = py;
  s[15] = pz;
  s[16] = current.x;
  s[17] = current.y;
  s[18] = current.z;
  s[19] = current.w;
  s[36] = x;
  s[37] = y;
  s[38] = z;
  for (let i = 0; i < 4; i++) s[46 + i] = s[28 + i];
}
