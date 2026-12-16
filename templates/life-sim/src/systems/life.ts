import { createThirdPersonController, hasTag, type GameContext } from 'gameable';
import { life, resident } from '../state';
import { activity, stand } from '../choices';
import { reply } from '../conversation';
import { drawLife, resetHud } from '../hud';
import { applyPendingSave } from '../persistence';
const controller = createThirdPersonController();
const replyKeys = ['1', '2', '3'];
export function resetLifeSystem(ctx: GameContext): void {
  controller.reset(ctx);
  resetHud(ctx);
}
export function lifeSystem(ctx: GameContext): void {
  applyPendingSave(ctx);
  const s = life(),
    actor = resident();
  if (!actor) return;
  if (s.ended && (ctx.input.pressed('R') || ctx.ui.clicked('restart'))) {
    ctx.levels.load(ctx, 'main');
    resetLifeSystem(ctx);
    return;
  }
  if (ctx.started && s.day > 0 && !s.ended) {
    const move = ctx.input.axis2('A', 'D', 'S', 'W');
    if (hasTag(actor, 'state.seated') && (move.x !== 0 || move.y !== 0)) {
      stand();
      s.revision++;
    }
    for (let i = 0; i < replyKeys.length; i++)
      if (ctx.input.pressed(replyKeys[i]) || ctx.ui.clicked(replyKeys[i])) {
        reply(ctx, i);
        break;
      }
    if (ctx.input.pressed('Q') || ctx.ui.clicked('sleep')) activity(ctx, 'sleep');
  }
  controller.update(
    ctx,
    !ctx.started || s.ended || s.talking >= 0 || hasTag(actor, 'state.seated'),
  );
  drawLife(ctx);
}
