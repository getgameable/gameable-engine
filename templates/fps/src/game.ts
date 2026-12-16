/** The FPS rules; actor placements live in src/level.json. */
import { defineGame, Health, type GameContext } from 'gameable';

import { levels } from './levels';
import { resetHud, updateHud } from './hud';
import { EYE_OFFSET, PlayerPrefab } from './prefabs';
import { enemyAI, resetEnemyAI } from './systems/enemyAI';
import { pickups, resetPickups } from './systems/pickups';
import { resetWeapon, weapon } from './systems/weapon';

/**
 * Walk the player, in the direction the camera is facing.
 *
 * `moveCharacter` is a request, not a teleport: the host character controller
 * resolves it against the world and the result comes back next frame in
 * `Transform`.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
function movePlayer(ctx: GameContext): void {
  const player = ctx.player;
  if (player === 0) return;
  if ((Health.current[player] ?? 0) <= 0) {
    ctx.physics.moveCharacter(player, 0, 0, 0);
    return;
  }

  const speed = Number(ctx.rules.walkSpeed ?? 5);
  const move = ctx.input.axis2('A', 'D', 'S', 'W');
  const yaw = ctx.camera.look.yaw;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // Forward is -Z, so a yaw of 0 turns (0, 1) into (0, -speed).
  const vx = (move.x * cos - move.y * sin) * speed;
  const vz = (-move.x * sin - move.y * cos) * speed;
  ctx.physics.moveCharacter(player, vx, 0, vz, ctx.input.pressed('Space'));
}

export default defineGame({
  actions: {
    fire: { keys: ['LMB'], gamepad: [7], touch: 'button:FIRE' },
    reload: { keys: ['R'], gamepad: [2], touch: 'button:RELOAD' },
  },
  // Optional engine features this game opts into; the page resolves each by name.
  // `vfx` brings particles (`ctx.vfx.burst`) and the post look: a soft bloom, so hot sparks
  // glow, and a light vignette. Splats are never bright enough to bloom.
  features: { characters: true, vfx: { post: { bloom: 0.5, vignette: 0.2 } } },
  // Manifest ids, resolved once during init. Never a path, never a URL.
  assets: ['env.arena', 'char.enemy', 'sfx.shot', 'sfx.hit', 'sfx.pickup', 'sfx.step'],

  world: { gravity: -9.81, maxEntities: 512 },

  levels,
  startLevel: 'main',

  player: {
    prefab: PlayerPrefab,
    spawn: 'playerStart',
    camera: 'firstPerson',
    eyeHeight: EYE_OFFSET,
    sensitivity: 0.0022,
  },

  // Every number the systems read. This is the tuning surface.
  rules: {
    walkSpeed: 5,
    magazine: 12,
    damage: 20,
    range: 60,
    fireInterval: 0.18,
    reloadTime: 1.1,
    // Sight is deliberately shorter than the arena is wide: waking all six at
    // once is a swarm, not a fight. Raise it if you want a harder opening.
    enemySpeed: 2.2,
    enemySight: 14,
    enemyReach: 1.5,
    enemyDamage: 6,
    enemyAttackInterval: 1.4,
    medkitHeal: 35,
    pickupRadius: 1.2,
    winMessage: 'ARENA CLEARED',
    loseMessage: 'YOU DIED',
  },

  init: (ctx) => {
    resetWeapon(ctx);
    resetEnemyAI();
    resetPickups();
    resetHud();

    // The host grabs pointer lock on the first click; asking here makes the
    // very first frame consistent between the browser and the test harness.
    ctx.hud.invalidate();
    console.log('arena ready');
  },

  // Run in order, once per fixed step, after the built-ins.
  systems: [movePlayer, weapon, enemyAI, pickups, updateHud],
});
