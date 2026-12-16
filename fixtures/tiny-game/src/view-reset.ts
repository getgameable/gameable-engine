/** Exercises acknowledged view resets across the component boundary. */
import { defineGame, type GameContext } from 'gameable';

const view = { yaw: 0, pitch: 0, spawn: 0 };

/** @param ctx The current frame. */
function showView(ctx: GameContext): void {
  const player = ctx.players.get(1);
  if (player === undefined) return;
  if (ctx.net.role === 'authority') {
    if (ctx.frame === 0) player.possess(9);
    if (ctx.frame === 2) player.possess(17);
    if (ctx.frame === 4) player.resetView();
  }
  view.yaw = player.camera.look.yaw;
  view.pitch = player.camera.look.pitch;
  view.spawn = player.spawn;
  ctx.hud.set(view);
}

export default defineGame({
  features: { multiplayer: { maxPlayers: 2 } },
  init: (ctx) => {
    ctx.camera.look.pitch = -0.3;
  },
  systems: [{ on: 'both', run: showView }],
});
