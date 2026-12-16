import {
  PlayerController,
  addMovementInput,
  actors,
  actorContains,
  configureGameplayActors,
  defineGame,
  dropThroughPlatform,
  jump,
  launchCharacter,
  movementOf,
  possess,
  score,
  setSeat,
  sideScrollCamera,
  spawnActor,
  stopMovementImmediately,
  type GameContext,
} from 'gameable';
import './enemy';
import { levels } from './levels';
import { Hero } from './prefabs';
import { round } from './state';
import { hurt } from './rules';
export { PHYSICS_OPTIONS } from './physicsOptions';
const rig = sideScrollCamera({ minX: 3, maxX: 37, minY: 2, maxY: 7, distance: 16 });
const direction = { x: 0, y: 0, z: 0 };
const boost = { x: 0, y: 7, z: 0 };
const help =
  'A/D or arrows: run · Space: jump twice · S+Space: drop · E: lever | Pad: left stick, A jump, down+A drop, X lever | Touch: stick, double tap jump, down+double tap drop, tap lever';
let lastPickups = -1,
  lastLives = -1;
const hudModel = {
  crosshair: false,
  text: {
    pickups: '',
    lives: '',
    controls: help,
    objective: 'Collect sparks, pull the lever, reach the goal. Checkpoint at X=23.',
  },
  message: '',
};
/** Genre controller: horizontal input, two jumps and per-character soft-floor drop.
 * @example movementSystem(ctx);
 */
export function movementSystem(ctx: GameContext): void {
  if (!ctx.started) return;
  const e = ctx.player,
    motion = movementOf(e),
    hero = actors.of(e);
  if (!motion || !hero) return;
  if (round.won || round.lives <= 0) {
    stopMovementImmediately(e);
    return;
  }
  const axes = ctx.input.axis2('A', 'D', 'S', 'W');
  direction.x = axes.x;
  addMovementInput(e, direction);
  if (motion.isMovingOnGround) round.jumps = 0;
  if (ctx.input.action('platformJump').pressed) {
    if (axes.y < -0.4) dropThroughPlatform(e);
    else if (motion.isMovingOnGround) {
      jump(e);
      round.jumps = 1;
    } else if (round.jumps < 2) {
      launchCharacter(e, boost, false, true);
      round.jumps = 2;
    }
  }
  if (ctx.input.action('platformInteract').pressed) {
    const lever = actors.named('lever');
    if (
      lever &&
      Math.abs(lever.position.x - hero.position.x) <= 2 &&
      Math.abs(lever.position.y - hero.position.y) <= 2
    )
      lever.class.spec.onInteract?.(lever, e, ctx);
  }
  round.immune = Math.max(0, round.immune - ctx.dt);
  if (hero.position.y < -5) {
    round.immune = 0;
    hurt(ctx);
    rig.reset(hero.position);
  }
  const checkpoint = actors.named('checkpoint');
  if (checkpoint && actorContains(checkpoint, e)) round.checkpoint = checkpoint.position.x;
  if (hero.position.x >= 39 && hero.position.y > -1 && hero.position.y < 3) round.won = true;
  rig.update(ctx, hero.position, motion.velocity);
}
function hud(ctx: GameContext): void {
  const pickups = score.get(0),
    message = round.won
      ? 'You reached the goal!'
      : round.lives <= 0
        ? 'Out of lives — reload to retry'
        : '';
  if (pickups !== lastPickups) {
    hudModel.text.pickups = String(pickups);
    lastPickups = pickups;
  }
  if (round.lives !== lastLives) {
    hudModel.text.lives = String(round.lives);
    lastLives = round.lives;
  }
  hudModel.message = message;
  ctx.hud.set(hudModel);
}
export default defineGame({
  features: { characters: { motion: { responsiveness: 0.9 } } },
  assets: ['char.hero', 'char.guide', 'cube-dark', 'cube-mint', 'cube-white'],
  world: { gravity: -9.81, maxEntities: 256 },
  levels,
  startLevel: 'main',
  actions: {
    platformJump: { keys: ['Space'], gamepad: [0], touch: 'doubleTap' },
    platformInteract: { keys: ['E'], gamepad: [2], touch: 'tap' },
  },
  init(ctx) {
    configureGameplayActors(ctx);
    lastPickups = lastLives = -1;
    round.lives = 3;
    round.checkpoint = 0;
    round.won = false;
    round.jumps = 0;
    round.immune = 0;
    const hero = spawnActor(ctx, Hero, { name: 'hero', position: { x: 0, y: 0.922, z: 0 } });
    const controller = spawnActor(ctx, PlayerController, { position: { x: 0, y: 0, z: 0 } });
    setSeat(controller, 0);
    possess(ctx, controller, hero);
    rig.reset(hero.position);
  },
  systems: [movementSystem, hud],
});
