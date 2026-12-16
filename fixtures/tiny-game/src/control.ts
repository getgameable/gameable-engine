/** Reports the received control to prove the client-to-guest contract. */
import { defineGame, type GameContext } from 'gameable';

import game from './game';

const view = { yaw: 0, pitch: 0, moveX: 0, moveY: 0, spawn: 0 };

/** @param ctx The current frame. */
function showControl(ctx: GameContext): void {
  const control = ctx.players.get(1)?.input.control;
  if (control === undefined) return;
  view.yaw = control.yaw;
  view.pitch = control.pitch;
  view.moveX = control.moveX;
  view.moveY = control.moveY;
  view.spawn = control.spawn;
  ctx.hud.set(view);
}

export default defineGame({
  ...game,
  features: { multiplayer: { maxPlayers: 2 } },
  systems: [...(game.systems ?? []), showControl],
});
