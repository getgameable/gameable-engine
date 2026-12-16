/**
 * The enemies: idle until they see you, chase you, then hit you.
 *
 * Three states and one attack ability each, held in flat typed arrays indexed by entity
 * id. That is what a component is in this ECS — the arrays do not have to be
 * registered with bitecs to be written, they only have to be long enough.
 *
 * Each enemy publishes two things a body needs and a capsule did not: a
 * `character.setState` with its velocity, which the host's animator blends
 * idle, walk and run from, and a yaw written straight into `Transform`, so an
 * enemy walks forwards and swings at you face on.
 */
import {
  actors,
  destroyActor,
  character,
  createAbilities,
  Enemy,
  Health,
  playtest,
  query,
  setYaw,
  Transform,
  type GameContext,
} from 'gameable';

import { ENEMY_CENTRE, PLAYER_CENTRE } from '../prefabs';
import { damage } from './combat';

/** Entity ceiling; must match `world.maxEntities` in `src/game.ts`. */
const MAX_ENTITIES = 512;

/** What an enemy is doing. */
export const AI_IDLE = 0;
/** Walking towards the player. */
export const AI_CHASE = 1;
/** Close enough to swing. */
export const AI_ATTACK = 2;

/** One lane per enemy: the state it is in. */
export const aiMode = new Uint8Array(MAX_ENTITIES);

/** Entity ids are stable owner slots until despawn; the system tunes the interval. */
const attacks = createAbilities({
  owners: MAX_ENTITIES,
  abilities: [{ id: 'attack', cooldown: 1.4 }],
});

/** Reused melee sound options. */
const hitSound = { entity: 0, volume: 0.5 };

/** Query terms, hoisted: a fresh array every frame is a per-frame allocation. */
const ENEMIES = [Enemy, Transform, Health];

/** The state name each `AI_*` mode reports, indexed by the mode. */
const AI_STATE_NAMES = ['idle', 'chase', 'attack'] as const;

/**
 * Clear every enemy's state. Call from `defineGame({ init })`.
 *
 * @returns Nothing.
 */
export function resetEnemyAI(): void {
  aiMode.fill(0);
  attacks.reset();
}

/**
 * Run every enemy for one fixed step.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
export function enemyAI(ctx: GameContext): void {
  attacks.setCooldown('attack', Number(ctx.rules.enemyAttackInterval ?? 1.4));
  attacks.step(ctx);
  const player = ctx.player;
  if (player === 0) return;

  const speed = Number(ctx.rules.enemySpeed ?? 2.2);
  const sight = Number(ctx.rules.enemySight ?? 14);
  const reach = Number(ctx.rules.enemyReach ?? 1.5);
  const amount = Number(ctx.rules.enemyDamage ?? 6);
  const playerAlive = (Health.current[player] ?? 0) > 0;

  const px = Transform.x[player] ?? 0;
  const pz = Transform.z[player] ?? 0;

  const entities = query(ctx.world, ENEMIES);
  for (let i = 0; i < entities.length; i += 1) {
    const e = entities[i] ?? 0;
    if (e === 0) continue;

    if (damage.isDead(e)) {
      // Dead: the host drops the body and the mesh with the entity.
      damage.forget(e);
      attacks.refill(e);
      const actor = actors.of(e);
      if (actor) destroyActor(ctx, actor);
      continue;
    }

    const dx = px - (Transform.x[e] ?? 0);
    const dz = pz - (Transform.z[e] ?? 0);
    const distance = Math.sqrt(dx * dx + dz * dz);

    if (!playerAlive || distance > sight) {
      aiMode[e] = AI_IDLE;
      ctx.physics.moveCharacter(e, 0, 0, 0);
      character.setState(e, AI_STATE_NAMES[AI_IDLE], 0, 0, 0, true);
      continue;
    }

    if (distance > reach) {
      aiMode[e] = AI_CHASE;
      const inverse = distance > 0 ? speed / distance : 0;
      const vx = dx * inverse;
      const vz = dz * inverse;
      ctx.physics.moveCharacter(e, vx, 0, vz);
      // Walk forwards, not sideways. The animator picks the clip from the same
      // velocity, so the two cannot disagree.
      setYaw(e, Math.atan2(vx, vz));
      character.setState(e, AI_STATE_NAMES[AI_CHASE], vx, 0, vz, true);
      continue;
    }

    aiMode[e] = AI_ATTACK;
    ctx.physics.moveCharacter(e, 0, 0, 0);
    // Standing still, but still looking at you.
    setYaw(e, Math.atan2(dx, dz));
    character.setState(e, AI_STATE_NAMES[AI_ATTACK], 0, 0, 0, true);
    if (!attacks.ready(e, 'attack')) continue;
    // Only swing at something roughly at your own height, so an enemy on the
    // ramp does not punch through the floor.
    const dy = (Transform.y[player] ?? 0) + PLAYER_CENTRE - ((Transform.y[e] ?? 0) + ENEMY_CENTRE);
    if (Math.abs(dy) > 2) continue;
    if (!attacks.use(ctx, e, 'attack')) continue;
    const removed = damage.damage(ctx, player, amount, e);
    hitSound.entity = player;
    ctx.audio.play('sfx.hit', hitSound);
    if (removed > 0) playtest.damage(removed, 'enemy swing');
    if (removed > 0 && Health.current[player] === 0) playtest.death('enemy swing');
  }
}
