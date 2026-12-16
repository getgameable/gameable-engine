/** One character, destination orders, melee targets, treasure and an exit. No player.camera. */
import {
  actors,
  defineGame,
  PlayerController,
  playtest,
  possess,
  setSeat,
  simpleMoveTo,
  spawnActor,
  stepMoves,
  stopMove,
} from 'gameable';
import { Hero } from './actors/Dungeon';
import './actors/Dungeon';
import { initCamera } from './camera';
import { combat } from './combat';
import { presentation, resetHud } from './hudModel';
import { levels } from './levels';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { controls, resetPointer } from './pointer';
import { resetRun } from './state';
export { PHYSICS_OPTIONS } from './physicsOptions';
export { run } from './state';

export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: [
    'char.hero',
    'char.enemy',
    'cube-muted',
    'cube-dark',
    'cube-mint',
    'cube-pink',
    'cube-white',
  ],
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: 256 },
  levels,
  startLevel: 'main',
  rules: { attackCooldown: 0.45, enemyDamage: 8, enemyCooldown: 1.2 },
  init(ctx) {
    resetRun();
    resetHud();
    resetPointer();
    const start = actors.named('playerStart')!;
    const hero = spawnActor(ctx, Hero, { name: 'hero', position: start.position });
    const controller = spawnActor(ctx, PlayerController, { position: start.position });
    setSeat(controller, 0);
    possess(ctx, controller, hero);
    playtest.player(hero.entity);
    // Warm command storage in init; subsequent click orders reuse it.
    simpleMoveTo(ctx, hero.entity, start.position);
    stopMove(ctx, hero.entity);
    initCamera(hero.entity);
  },
  systems: [controls, combat, stepMoves, presentation],
});
