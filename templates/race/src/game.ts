/** A twelve-player obstacle race. Change the course and tuning in course.ts. */
import { defineGame } from 'gameable';
import { MAX_ENTITIES, MAX_PLAYERS, RULES } from './course';
import { match, checkpoints, placing, movers, walk, hud, characters } from './modules';
import { PHYSICS_OPTIONS } from './physicsOptions';
export { PHYSICS_OPTIONS } from './physicsOptions';

export default defineGame({
  features: { characters: true, multiplayer: { maxPlayers: MAX_PLAYERS, predict: true } },
  assets: characters,
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: MAX_ENTITIES },
  player: walk.player,
  spawns: movers.spawns,
  rules: RULES,
  init(ctx) {
    match.init(ctx);
    checkpoints.init(ctx);
    placing.init(ctx);
    movers.init(ctx);
    walk.init(ctx);
    hud.init(ctx);
  },
  systems: [
    { run: placing.system, on: 'authority' },
    { run: match.system, on: 'authority' },
    { run: checkpoints.system, on: 'authority' },
    { run: movers.system, on: 'authority' },
    { run: walk.system, on: 'both' },
    { run: hud.system, on: 'authority' },
  ],
});
