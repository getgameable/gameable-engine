/** Lantern Links: nine original holes, one human and three CPU golfers. */
import { defineGame, endPhase, type GameContext } from 'gameable';
import './actors';
import { levels } from './levels';
import { HeroPrefab } from './prefabs';
import { aimLine, bindCourse, buildCourse } from './course';
import { restart } from './mode';
import { golf } from './state';
import { aimingStep, rollingStep } from './shots';
import { golfCamera } from './camera';
import { updateHud } from './hud';
import { PHYSICS_OPTIONS } from './physicsOptions';
export { PHYSICS_OPTIONS } from './physicsOptions';

function play(ctx: GameContext): void {
  if (!ctx.started) return;
  if (ctx.input.pressed('R')) {
    restart(ctx);
    return;
  }
  if (golf.phase === 'scorecard' && ctx.input.pressed('Enter')) endPhase(ctx);
  if (golf.phase !== 'play') return;
  if (golf.rolling) rollingStep(ctx);
  else aimingStep(ctx);
}
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['env.arena', 'char.hero', 'char.guide', 'sfx.key', 'sfx.door', 'sfx.talk', 'sfx.step'],
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: 1024 },
  levels,
  startLevel: 'main',
  player: { prefab: HeroPrefab, spawn: 'playerStart' },
  init(ctx) {
    // The SDK generator was seeded from env.seed() immediately before init.
    golf.seed = ctx.rng.uint32();
    golf.hole = 0;
    golf.turn = 0;
    bindCourse(ctx);
    buildCourse(ctx);
    restart(ctx);
  },
  systems: [play, aimLine, golfCamera, updateHud],
});
