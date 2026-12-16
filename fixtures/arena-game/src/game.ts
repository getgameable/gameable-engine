import {
  defineGame,
  markMoved,
  Player,
  Transform,
  prefab,
  type GameContext,
  type PlayerHandle,
} from 'gameable';

const player = prefab({ name: 'arena-player', components: [Player] });
let frame: GameContext | null = null;

/** Move each player's entity with their own input, without allocating per tick. */
function move(player: PlayerHandle): void {
  if (frame === null || player.entity === 0) return;
  const axis = player.input.axis2('A', 'D', 'S', 'W');
  Transform.x[player.entity] += axis.x * frame.dt * 4;
  Transform.z[player.entity] -= axis.y * frame.dt * 4;
  markMoved(player.entity);
}

export default defineGame({
  features: { multiplayer: { maxPlayers: 4, sendHz: 20 } },
  world: { gravity: 0, maxEntities: 64 },
  player: { prefab: player, spawn: [0, 0, 0], camera: 'firstPerson' },
  systems: [
    {
      on: 'authority',
      run(ctx) {
        frame = ctx;
        ctx.players.forEach(move);
        frame = null;
      },
    },
  ],
});
