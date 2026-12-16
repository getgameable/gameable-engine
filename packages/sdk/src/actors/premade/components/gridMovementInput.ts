import type { GameContext } from '../../../defineGame';
import type { KeyName } from '../../../keycodes';
import type { GridDirection } from './gridMovementTypes';

const keys: readonly KeyName[] = [
  'W',
  'ArrowUp',
  'S',
  'ArrowDown',
  'D',
  'ArrowRight',
  'A',
  'ArrowLeft',
];
const dirs: readonly GridDirection[] = [
  'north',
  'north',
  'south',
  'south',
  'east',
  'east',
  'west',
  'west',
];
const histories = new WeakMap<object, { frames: Float64Array; frame: number }>();
/**
 * Read WASD/arrows, with the newest pressed key winning. Simultaneous presses use
 * W/up, S/down, D/right, A/left order. Call once in init to preallocate key history.
 * Eight-way mode combines the newest horizontal and vertical keys.
 *
 * @param ctx Input context.
 * @param directions Four by default; pass the component's direction count.
 * @returns A compass direction, or undefined when no movement key is held.
 * @example const dir = gridInputFromKeys(ctx); if (dir) requestGridMove(hero.entity, dir);
 */
export function gridInputFromKeys(
  ctx: GameContext,
  directions: 4 | 8 = 4,
): GridDirection | undefined {
  let history = histories.get(ctx.world);
  if (!history) {
    history = { frames: new Float64Array(8).fill(-1), frame: -1 };
    histories.set(ctx.world, history);
  }
  let best = -1,
    horizontal = -1,
    vertical = -1;
  for (let i = 0; i < keys.length; i++) {
    if (ctx.input.pressed(keys[i])) history.frames[i] = ctx.frame;
    if (!ctx.input.isDown(keys[i])) continue;
    if (best < 0 || history.frames[i] > history.frames[best]) best = i;
    if (i < 4 && (vertical < 0 || history.frames[i] > history.frames[vertical])) vertical = i;
    if (i >= 4 && (horizontal < 0 || history.frames[i] > history.frames[horizontal]))
      horizontal = i;
  }
  history.frame = ctx.frame;
  if (directions === 8 && horizontal >= 0 && vertical >= 0) {
    if (vertical < 2) return horizontal < 6 ? 'northeast' : 'northwest';
    return horizontal < 6 ? 'southeast' : 'southwest';
  }
  return best < 0 ? undefined : dirs[best];
}
