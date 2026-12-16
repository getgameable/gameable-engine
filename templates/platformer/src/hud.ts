/** Flat HUD values with a mirror to avoid rebuilding unchanged models. */
import type { GameContext } from 'gameable';
import { controller, course } from './course';
const mirror = { stars: -1, tenth: -1, best: -1, cooldown: -1, finished: false, checkpoint: false };
/** Forget the last HUD at guest init. */
export function resetHud(): void {
  mirror.stars = mirror.tenth = mirror.best = mirror.cooldown = -1;
}
/** Draw course progress and help for all three input families. */
export function drawHud(ctx: GameContext): void {
  const tenth = Math.floor(course.time * 10);
  const cooldown = Math.ceil(controller.state.platforming.cooldown * 10);
  if (
    mirror.stars === course.stars &&
    mirror.tenth === tenth &&
    mirror.best === course.best &&
    mirror.cooldown === cooldown &&
    mirror.finished === course.finished &&
    mirror.checkpoint === course.checkpoint
  )
    return;
  mirror.stars = course.stars;
  mirror.tenth = tenth;
  mirror.best = course.best;
  mirror.cooldown = cooldown;
  mirror.finished = course.finished;
  mirror.checkpoint = course.checkpoint;
  ctx.hud.set({
    text: {
      stars: `★ ${course.stars} / ${course.total}`,
      timer: `${(tenth / 10).toFixed(1)} s`,
      best: course.best ? `${course.best.toFixed(1)} s (session)` : '—',
      dash: cooldown ? `${(cooldown / 10).toFixed(1)} s` : 'ready',
      checkpoint: course.checkpoint ? 'Checkpoint saved' : 'Reach the mint checkpoint',
      goal: 'Collect every star, then reach the flag',
      keyboard:
        'WASD / arrows move · mouse orbit · Space jump twice / wall jump · Q air dash · R retry',
      gamepad:
        'Left stick move · right stick orbit · A jump twice / wall jump · B air dash · Y retry',
      touch: 'Left stick move · right stick orbit · Jump twice / at wall · Dash in air · Retry',
    },
    crosshair: false,
    message: course.finished ? 'Course complete! Retry to beat your best.' : '',
  });
}
