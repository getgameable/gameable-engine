/**
 * The enemies of the first room: risen soldiers placed by the level's spawners when the
 * hero crosses the fight's line, chase, and strike; every blow on them and from them goes
 * through the hit hook (`hits.ts`). They stand on the physics walker like the hero.
 */
import {
  moveTo,
  stopMovement,
  getAttribute,
  character,
  Enemy,
  Health,
  physics,
  query,
  setYaw,
  actors,
  destroyActor,
  Transform,
  type GameContext,
} from 'gameable';

import { run } from '../run';
import { state } from '../state';
import { applyHit, blowDirection, fallen, hitSystemFor } from './hits';

const ENEMIES = [Enemy, Transform, Health];
const MAX_ENTITIES = 512;

/** A rule's word, or the fallback when the rule is not a string. */
function word(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/** Seconds until an enemy may strike again. */
const cooldown = new Float32Array(MAX_ENTITIES);
const blow = { dx: 0, dz: 0 };
const strike = { dx: 0, dz: 0, strength: 'small' as const, damage: 0, source: 0 };

/** Every enemy gone, the fight back to its start. */
export function resetEnemies(ctx: GameContext): void {
  const enemies = query(ctx.world, ENEMIES);
  for (let i = enemies.length - 1; i >= 0; i -= 1) {
    const e = enemies[i] ?? 0;
    const actor = actors.of(e);
    if (actor) destroyActor(ctx, actor);
  }
  for (const spawner of actors.withTag('encounter')) destroyActor(ctx, spawner);
  cooldown.fill(0);
  state.fightStarted = false;
  state.fightDone = false;
}

export function enemySystem(ctx: GameContext): void {
  if (state.phase !== 'play' || state.hero === 0) return;
  const hero = state.hero;
  if (run.shop) return;
  if (!state.fightStarted) return;

  const speed = Number(ctx.rules.enemySpeed ?? 1.8);
  const sight = Number(ctx.rules.enemySight ?? 16);
  const reach = Number(ctx.rules.enemyReach ?? 1.4);
  const damage = Number(ctx.rules.enemyDamage ?? 8);
  const interval = Number(ctx.rules.enemyAttackInterval ?? 1.6);
  const heroUp = (Health.current[hero] ?? 0) > 0;

  let standing = 0;
  const enemies = query(ctx.world, ENEMIES);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i] ?? 0;
    if (e === 0) continue;
    if (Health.current[e] <= 0) {
      hitSystemFor(ctx, e);
      physics.moveCharacter(e, 0, 0, 0);
      continue;
    }
    // Felled: the body lies where it fell (the core's physics has it); it is not standing.
    if (hitSystemFor(ctx, e)) {
      if (fallen[e] === 0) standing += 1;
      continue;
    }
    standing += 1;
    if (cooldown[e] > 0) cooldown[e] -= ctx.dt;
    const actor = actors.of(e);
    const controller = actor ? actors.of(Number(actor.state.controller)) : null;
    const d = blowDirection(e, hero, blow);
    if (!heroUp || d > sight) {
      physics.moveCharacter(e, 0, 0, 0);
      character.setState(e, 'idle', 0, 0, 0, true);
      continue;
    }
    if (d > reach) {
      const vx = blow.dx * speed;
      const vz = blow.dz * speed;
      if (controller) {
        (controller.props as { moveSpeed: number }).moveSpeed = actor
          ? getAttribute(actor, 'moveSpeed')
          : speed;
        moveTo(ctx, controller, actors.of(hero)!);
      }
      setYaw(e, Math.atan2(vx, vz));
      character.setState(e, 'walk', vx, 0, vz, true);
      continue;
    }
    if (controller) stopMovement(ctx, controller);
    physics.moveCharacter(e, 0, 0, 0);
    setYaw(e, Math.atan2(blow.dx, blow.dz));
    character.setState(e, 'idle', 0, 0, 0, true);
    if (cooldown[e] > 0) continue;
    cooldown[e] = interval;
    strike.dx = blow.dx;
    strike.dz = blow.dz;
    strike.damage = damage;
    strike.source = e;
    applyHit(ctx, hero, strike);
  }

  if (standing === 0 && !state.fightDone) {
    state.fightDone = true;
    state.moment = word(ctx.rules.momentFightWon, 'gate-cleared');
  }
}

/** How many enemies still stand, and how many have fallen. */
export function enemiesCount(ctx: GameContext, out: { standing: number; fallen: number }): void {
  out.standing = 0;
  out.fallen = 0;
  const enemies = query(ctx.world, ENEMIES);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i] ?? 0;
    if (e === 0) continue;
    if (Health.current[e] > 0) out.standing += 1;
    else out.fallen += 1;
  }
}
