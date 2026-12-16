import type { GameContext } from '../defineGame';
import { getMaxEntities, hasComponent, Health } from '../ecs';
import { secondsToSteps, type GameplayPart } from './steps';

/**
 * Health operations and fixed-step invulnerability. Write Health through this part:
 * step does not infer deaths from external writes. Positive hp clears stale death flags.
 * Snapshot contains only sparse [entity, dead, iframes] rows; the engine saves Health.
 *
 * @example
 * ```ts
 * import { createDamage, defineGame, type Damage } from 'gameable';
 * const hits: Damage = createDamage();
 * hits.reset();
 * export default defineGame({ systems: [ctx => { hits.fraction(ctx, 0); }] });
 * ```
 */
export interface Damage extends GameplayPart {
  /** Remove hp; onDamage precedes onDeath synchronously for this entity. */
  damage(ctx: GameContext, entity: number, amount: number, source?: number): number;
  /** Restore living hp, capped at max; onHeal receives the actual amount. */
  heal(ctx: GameContext, entity: number, amount: number): number;
  /** Kill regardless of i-frames; onDamage precedes onDeath when hp was removed. */
  kill(ctx: GameContext, entity: number, source?: number): void;
  /** Revive a flagged death, clamping fraction to [1 hp, max]; fires onRevive. */
  revive(ctx: GameContext, entity: number, hpFraction?: number): void;
  /** Read the death flag while current hp is nonpositive; clear stale flags and i-frames. */
  isDead(entity: number): boolean;
  /** Clear the death flag and i-frames; call when you despawn an entity. */
  forget(entity: number): void;
  /** Whether any i-frames remain. */
  isInvulnerable(entity: number): boolean;
  /** Replace i-frames; nonpositive seconds clears them. */
  setInvulnerable(ctx: GameContext, entity: number, seconds: number): void;
  /**
   * Current / max clamped to [0, 1], or zero outside the entity range,
   * without Health in ctx.world, or without positive maximum health.
   */
  fraction(ctx: GameContext, entity: number): number;
  /** Count down i-frames in ascending entity order; does not infer deaths. */
  step(ctx: GameContext): void;
}

/**
 * Create preallocated health bookkeeping. Call reset from game init.
 * Callbacks run synchronously for the entity being mutated, damage before death.
 *
 * @param options Entity ceiling (default current ECS ceiling), i-frame duration and callbacks.
 * @param options.capacity Fixed entity ceiling; defaults to getMaxEntities().
 * @param options.invulnerableSeconds Seconds of protection after a nonfatal hit; defaults to zero.
 * @param options.onDamage Called with the hp actually removed, before onDeath.
 * @param options.onHeal Called with the hp actually restored.
 * @param options.onDeath Called once per death, after onDamage.
 * @param options.onRevive Called after a dead entity is revived.
 * @returns A health part; its snapshot excludes the Health component itself.
 * @example
 * ```ts
 * import { createDamage, defineGame } from 'gameable';
 * const hits = createDamage({ invulnerableSeconds: 0.2 });
 * export default defineGame({ init: () => hits.reset(), systems: [ctx => hits.step(ctx)] });
 * ```
 */
export function createDamage(
  options: {
    capacity?: number;
    invulnerableSeconds?: number;
    onDamage?: (ctx: GameContext, entity: number, amount: number, source: number) => void;
    onHeal?: (ctx: GameContext, entity: number, amount: number) => void;
    onDeath?: (ctx: GameContext, entity: number, source: number) => void;
    onRevive?: (ctx: GameContext, entity: number) => void;
  } = {},
): Damage {
  const capacity = options.capacity ?? getMaxEntities();
  const duration = options.invulnerableSeconds ?? 0;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || !Number.isFinite(duration)) {
    throw new Error('Invalid damage capacity or invulnerableSeconds');
  }
  const dead = new Uint8Array(capacity);
  const frames = new Float64Array(capacity);
  const invalid = new Error('Invalid damage entity or duration');
  /**
   * Check the preallocated entity range.
   *
   * @param entity Entity index.
   * @returns Whether the index fits the part.
   */
  function valid(entity: number): boolean {
    return Number.isInteger(entity) && entity >= 0 && entity < capacity;
  }
  /**
   * Check Health membership in the current world.
   *
   * @param ctx Current game context.
   * @param entity Entity index.
   * @returns Whether the entity has Health.
   */
  function present(ctx: GameContext, entity: number): boolean {
    return valid(entity) && hasComponent(ctx.world, entity, Health);
  }
  /**
   * Read a death flag, clearing stale bookkeeping after entity reuse.
   *
   * @param entity Entity index.
   * @returns Whether the entity is flagged with nonpositive hp.
   */
  function isDead(entity: number): boolean {
    if (!valid(entity)) return false;
    if (dead[entity] && Health.current[entity] > 0) {
      dead[entity] = 0;
      frames[entity] = 0;
    }
    return dead[entity] === 1 && Health.current[entity] <= 0;
  }
  /**
   * Convert a duration once, rejecting unsafe counters.
   *
   * @param ctx Current game context.
   * @param seconds Duration in simulated seconds.
   * @returns A safe integer step count.
   */
  function durationSteps(ctx: GameContext, seconds: number): number {
    const steps = secondsToSteps(seconds, ctx.dt);
    if (!Number.isSafeInteger(steps)) throw invalid;
    return steps;
  }
  /**
   * Clear all part bookkeeping.
   */
  function reset(): void {
    dead.fill(0);
    frames.fill(0);
  }
  return {
    reset,
    damage(ctx, entity, amount, source = 0) {
      if (
        !present(ctx, entity) ||
        isDead(entity) ||
        frames[entity] > 0 ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !(Health.current[entity] > 0)
      )
        return 0;
      const before = Health.current[entity];
      const current = Math.fround(Math.max(0, before - amount));
      const removed = before - current;
      if (!(removed > 0)) return 0;
      const killed = current === 0;
      const protection = !killed && duration > 0 ? durationSteps(ctx, duration) : 0;
      Health.current[entity] = current;
      if (killed) {
        dead[entity] = 1;
        frames[entity] = 0;
      } else frames[entity] = protection;
      options.onDamage?.(ctx, entity, removed, source);
      if (killed) options.onDeath?.(ctx, entity, source);
      return removed;
    },
    heal(ctx, entity, amount) {
      if (
        !present(ctx, entity) ||
        isDead(entity) ||
        !(Health.current[entity] > 0) ||
        !Number.isFinite(amount) ||
        amount <= 0
      )
        return 0;
      const before = Health.current[entity];
      if (before >= Health.max[entity]) return 0;
      Health.current[entity] = Math.min(Health.max[entity], before + amount);
      const healed = Health.current[entity] - before;
      if (healed > 0) options.onHeal?.(ctx, entity, healed);
      return healed;
    },
    kill(ctx, entity, source = 0) {
      if (!present(ctx, entity) || isDead(entity)) return;
      const removed = Math.max(0, Health.current[entity]);
      Health.current[entity] = 0;
      dead[entity] = 1;
      frames[entity] = 0;
      if (removed > 0) options.onDamage?.(ctx, entity, removed, source);
      options.onDeath?.(ctx, entity, source);
    },
    revive(ctx, entity, hpFraction = 1) {
      if (
        !present(ctx, entity) ||
        !isDead(entity) ||
        Number.isNaN(hpFraction) ||
        !(Health.max[entity] > 0)
      )
        return;
      Health.current[entity] = Math.min(
        Health.max[entity],
        Math.max(1, Health.max[entity] * hpFraction),
      );
      dead[entity] = 0;
      frames[entity] = 0;
      options.onRevive?.(ctx, entity);
    },
    isDead,
    forget(entity) {
      if (!valid(entity)) return;
      dead[entity] = 0;
      frames[entity] = 0;
    },
    isInvulnerable(entity) {
      return valid(entity) && frames[entity] > 0;
    },
    setInvulnerable(ctx, entity, seconds) {
      if (!valid(entity) || !Number.isFinite(seconds)) throw invalid;
      frames[entity] = seconds > 0 ? durationSteps(ctx, seconds) : 0;
    },
    fraction(ctx, entity) {
      return present(ctx, entity) && Health.max[entity] > 0
        ? Math.min(1, Math.max(0, Health.current[entity] / Health.max[entity]))
        : 0;
    },
    step() {
      for (let i = 0; i < capacity; i++) {
        isDead(i);
        if (frames[i] > 0) frames[i]--;
      }
    },
    snapshot() {
      const rows: number[][] = [];
      for (let i = 0; i < capacity; i++)
        if (dead[i] || frames[i]) rows.push([i, dead[i], frames[i]]);
      return rows;
    },
    restore(state) {
      if (!Array.isArray(state)) throw new Error('Invalid damage snapshot');
      let previous = -1;
      for (let i = 0; i < state.length; i++) {
        const row: unknown = state[i];
        if (
          !Array.isArray(row) ||
          row.length !== 3 ||
          !valid(row[0] as number) ||
          row[0] <= previous ||
          (row[1] !== 0 && row[1] !== 1) ||
          !Number.isSafeInteger(row[2]) ||
          row[2] < 0 ||
          (!row[1] && !row[2])
        )
          throw new Error('Invalid damage snapshot row');
        previous = row[0] as number;
      }
      reset();
      for (let i = 0; i < state.length; i++) {
        const row = state[i] as number[];
        dead[row[0]] = row[1];
        frames[row[0]] = row[2];
      }
    },
  };
}
