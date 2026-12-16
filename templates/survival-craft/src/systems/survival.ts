import { getAttribute, type GameContext } from 'gameable';
import { build } from '../building';
import { craft, eat, refuel } from '../crafting';
import { recipeIds } from '../content';
import { camp, named } from '../state';
import { publishHud } from '../hud';
const craftKeys = ['1', '2', '3', '4'] as const;
export function survivalSystem(ctx: GameContext): void {
  const c = camp();
  if (ctx.started && !c.state.downed && !c.state.won) {
    for (let i = 0; i < recipeIds.length; i++)
      if (ctx.input.pressed(craftKeys[i])) craft(ctx, recipeIds[i]);
    if (ctx.input.pressed('F')) refuel(ctx);
    if (ctx.input.pressed('Q')) eat();
    if (ctx.input.pressed('B')) build(ctx, 'wall');
    if (ctx.input.pressed('C')) build(ctx, 'campfire');
  }
  // Keep the same attribute source for HUD, damage, and save state.
  if (getAttribute(c, 'health') === 0)
    c.state.notice = 'Downed — next morning restores your stats.';
  publishHud(ctx, named('survival')!.props.rounds as number);
}
