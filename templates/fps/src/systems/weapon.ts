/**
 * The weapon: a hitscan rifle on the left mouse button.
 *
 * One ray per shot, a fire-rate cooldown, a magazine and a reload. Everything
 * it needs is hoisted to module scope, because this runs sixty times a second
 * and a `{ x, y, z }` literal inside the loop is a frame spike later.
 */
import {
  createAbilities,
  Health,
  MOUSE_BUTTONS,
  playtest,
  Transform,
  type BurstOptions,
  type CollisionLayers,
  type GameContext,
} from 'gameable';

import { EYE_OFFSET } from '../prefabs';
import { damage } from './combat';

/** One owner: the player. The system applies rules.fireInterval each step. */
const firing = createAbilities({
  owners: 1,
  abilities: [{ id: 'fire', cooldown: 0.18 }],
});

/** Mutable weapon state. `resetWeapon` puts it back, because `init` must. */
export const weaponState = {
  /** Rounds in the magazine. */
  ammo: 0,
  /** Seconds left of a reload, or 0. */
  reloading: 0,
  /** Shots that have landed, for the HUD and for the tests. */
  hits: 0,
};

/** Reused audio options. */
const shotSound = { entity: 0, volume: 0.7 };
const hitSound = { entity: 0, volume: 0.8 };

/** Reused ray origin. A system must not allocate. */
const eye = { x: 0, y: 0, z: 0 };

/** Reused ray direction. */
const forward = { x: 0, y: 0, z: -1 };

/** Reused surface normal and the sparks' options that point along it. */
const normal = { x: 0, y: 1, z: 0 };
const sparkOptions: BurstOptions = { direction: normal };

/**
 * What the shot may hit.
 *
 * The player's own capsule is on the `player` layer and is deliberately not in
 * this set, which is cheaper and more reliable than asking the host to ignore
 * the shooter after the fact.
 */
const HIT_LAYERS: CollisionLayers = Object.freeze({ enemy: true, staticGeometry: true });

/**
 * Put the weapon back to its starting state. Call from `defineGame({ init })`.
 *
 * Module-level state survives a `restore` and, in a wasm build, is frozen into
 * the component by Wizer; resetting it in `init` is what makes two runs of the
 * same seed identical.
 *
 * @param ctx The frame context, for `ctx.rules`.
 * @returns Nothing.
 */
export function resetWeapon(ctx: GameContext): void {
  weaponState.ammo = Number(ctx.rules.magazine ?? 12);
  firing.reset();
  damage.reset();
  weaponState.reloading = 0;
  weaponState.hits = 0;
}

/**
 * Aim, fire, reload.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
export function weapon(ctx: GameContext): void {
  firing.setCooldown('fire', Number(ctx.rules.fireInterval ?? 0.18));
  firing.step(ctx);
  damage.step(ctx);
  const player = ctx.player;
  if (player === 0 || (Health.current[player] ?? 0) <= 0) return;

  const magazine = Number(ctx.rules.magazine ?? 12);
  const amount = Number(ctx.rules.damage ?? 20);
  const range = Number(ctx.rules.range ?? 60);
  const reloadTime = Number(ctx.rules.reloadTime ?? 1.1);

  if (weaponState.reloading > 0) {
    weaponState.reloading -= ctx.dt;
    if (weaponState.reloading <= 0) weaponState.ammo = magazine;
    return;
  }

  // On a touch screen the right thumb is the look, so the trigger is a hold
  // there (and a double tap reloads); with a mouse the left button is both.
  const touching = ctx.input.touch.active;
  const trigger = ctx.input.action('fire').down || (touching && ctx.input.isDown('Hold'));
  const wantsReload =
    ctx.input.action('reload').pressed ||
    ctx.input.pressed('DoubleTap') ||
    (weaponState.ammo === 0 && !touching && ctx.input.mousePressed(MOUSE_BUTTONS.LEFT));
  if (wantsReload && weaponState.ammo < magazine) {
    weaponState.reloading = reloadTime;
    return;
  }

  if (!trigger) return;
  if (weaponState.ammo <= 0 || !firing.use(ctx, 0, 'fire')) return;

  weaponState.ammo -= 1;
  shotSound.entity = player;
  ctx.audio.play('sfx.shot', shotSound);

  // The eye, and the direction it is looking, from the built-in look
  // accumulator the SDK integrates from the mouse.
  const yaw = ctx.camera.look.yaw;
  const pitch = ctx.camera.look.pitch;
  const cosPitch = Math.cos(pitch);
  eye.x = Transform.x[player] ?? 0;
  eye.y = (Transform.y[player] ?? 0) + EYE_OFFSET;
  eye.z = Transform.z[player] ?? 0;
  forward.x = -Math.sin(yaw) * cosPitch;
  forward.y = Math.sin(pitch);
  forward.z = -Math.cos(yaw) * cosPitch;

  const hit = ctx.physics.raycast(eye, forward, range, HIT_LAYERS, player);
  if (!hit) return;
  // Sparks where the shot lands, thrown off the surface it struck.
  normal.x = hit.normal.x;
  normal.y = hit.normal.y;
  normal.z = hit.normal.z;
  ctx.vfx.burst('hit-sparks', hit.point, sparkOptions);
  const target = hit.entity;
  if (target === 0 || (Health.max[target] ?? 0) <= 0) return;

  const removed = damage.damage(ctx, target, amount, player);
  weaponState.hits += 1;
  if (removed > 0 && Health.current[target] === 0) playtest.reward(1, 'enemy down');
  hitSound.entity = target;
  ctx.audio.play('sfx.hit', hitSound);
}
