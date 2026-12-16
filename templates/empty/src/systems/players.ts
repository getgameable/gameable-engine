import type { GameContext } from 'gameable';

/** Visit each player with a hero, on the solo guest or a room authority. */
export function eachPlayer(
  ctx: GameContext,
  visit: (ctx: GameContext, entity: number, id: number) => void,
): void {
  if (ctx.net.role === 'solo') {
    if (ctx.player !== 0) visit(ctx, ctx.player, 0);
  } else if (ctx.net.role === 'authority') {
    const list = ctx.players.list;
    for (let i = 0; i < list.length; i += 1) {
      const player = list[i];
      if (player.entity !== 0) visit(ctx, player.entity, player.id);
    }
  }
}
