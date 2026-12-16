import { describeModule } from './moduleCatalog';
import type { GameContext } from '../defineGame';
import { secondsToSteps, type GameplayPart } from './steps';

/**
 * Rechargeable abilities indexed by owner (0..owners-1, not entity ids).
 * Every ability starts full. Call step once per fixed tick; one charge returns
 * per cooldown. onReady runs synchronously for every returned charge, in ascending
 * owner then ability order, with ctx first. Refill, reset and restore emit no events.
 *
 * @example
 * ```ts
 * import { createAbilities, type Abilities } from 'gameable';
 * const skills: Abilities = createAbilities({ owners: 1, abilities: [{ id: 'dash', cooldown: 1 }] });
 * console.log(skills.ready(0, 'dash')); // true
 * ```
 */
export interface Abilities extends GameplayPart {
  /** Resolve an id; unknown ids throw with the known ids. */
  ability(id: string): number;
  /** Resolve an index to its id. */
  abilityId(index: number): string;
  /** Whether at least one charge is available. */
  ready(owner: number, ability: string | number): boolean;
  /** Available charge count. */
  charges(owner: number, ability: string | number): number;
  /** Spend one charge; start an idle recharge clock using ctx.dt. */
  use(ctx: GameContext, owner: number, ability: string | number): boolean;
  /** Seconds until the next charge, using the timestep captured by use. */
  remaining(owner: number, ability: string | number): number;
  /** Current recharge fraction in 0..1; 1 when full. */
  progress(owner: number, ability: string | number): number;
  /** Fill one ability, or all abilities for this owner, and stop their clocks. */
  refill(owner: number, ability?: string | number): void;
  /**
   * Change an ability's cooldown for every owner, for example from `ctx.rules`.
   * It applies from the next recharge clock that starts; a running clock keeps
   * its duration. `reset()` goes back to the cooldown given at creation.
   */
  setCooldown(ability: string | number, seconds: number): void;
  /** Advance active clocks by one integer step. */
  step(ctx: GameContext): void;
}

/**
 * Create preallocated charge counters. Cooldowns must be finite nonnegative seconds;
 * zero still takes one step. Charges default to 1 and must be positive safe integers.
 * Ids must be unique. Invalid indices and options throw. A running clock keeps the
 * duration and dt captured when use started it, including subsequent charge cycles;
 * spending another charge while it runs does not restart it. Queries allocate nothing.
 *
 * @param options Owner capacity, ability definitions and optional recharge callback.
 * @param options.owners Number of owner indices, not entity ids.
 * @param options.abilities Unique ids, cooldown seconds and charge limits.
 * @param options.onReady Synchronous notifications in owner then ability order.
 * @returns Full abilities implementing the gameplay lifecycle.
 * @example
 * ```ts
 * import { createAbilities, defineGame } from 'gameable';
 * const skills = createAbilities({ owners: 1, abilities: [{ id: 'dash', cooldown: 0.5 }] });
 * export default defineGame({
 *   init: () => skills.reset(),
 *   systems: [(ctx) => {
 *     if (ctx.frame % 60 === 0) skills.use(ctx, 0, 'dash');
 *     skills.step(ctx);
 *   }],
 * });
 * ```
 */
export function createAbilities(options: {
  owners: number;
  abilities: readonly { id: string; cooldown: number; charges?: number }[];
  onReady?: (ctx: GameContext, owner: number, ability: number) => void;
}): Abilities {
  const { owners, onReady } = options;
  const size = options.abilities.length;
  if (!Number.isSafeInteger(owners) || owners < 1 || !Number.isSafeInteger(owners * size)) {
    throw new Error('Invalid ability owner capacity');
  }
  const ids: string[] = [];
  const indices = new Map<string, number>();
  const cooldowns = new Float64Array(size);
  const initialCooldowns = new Float64Array(size);
  const maximum = new Float64Array(size);
  for (let i = 0; i < size; i += 1) {
    const definition = options.abilities[i];
    const charges = definition.charges ?? 1;
    if (
      typeof definition.id !== 'string' ||
      indices.has(definition.id) ||
      !Number.isFinite(definition.cooldown) ||
      definition.cooldown < 0 ||
      !Number.isSafeInteger(charges) ||
      charges < 1
    )
      throw new Error('Invalid ability definition');
    ids.push(definition.id);
    indices.set(definition.id, i);
    cooldowns[i] = definition.cooldown;
    initialCooldowns[i] = definition.cooldown;
    maximum[i] = charges;
  }
  const invalidId = new Error(`Unknown ability; known ids: ${ids.join(', ')}`);
  const invalidArgument = new Error('Invalid ability owner, index or timestep');
  const invalidState = new Error('Malformed abilities snapshot');
  const available = new Float64Array(owners * size);
  const remaining = new Float64Array(available.length);
  const durations = new Float64Array(available.length);
  const timesteps = new Float64Array(available.length);
  /**
   * Resolve and validate an ability index.
   *
   * @param value Ability id or index.
   * @returns The ability index.
   */
  function resolve(value: string | number): number {
    if (typeof value === 'string') {
      const index = indices.get(value);
      if (index === undefined) throw invalidId;
      return index;
    }
    if (!Number.isInteger(value) || value < 0 || value >= size) throw invalidArgument;
    return value;
  }
  /**
   * Validate an owner and find its storage range.
   *
   * @param owner Owner index.
   * @returns The first storage offset.
   */
  function base(owner: number): number {
    if (!Number.isInteger(owner) || owner < 0 || owner >= owners) throw invalidArgument;
    return owner * size;
  }
  /**
   * Fill charges and stop one clock.
   *
   * @param index Storage offset.
   * @param ability Ability index.
   */
  function fill(index: number, ability: number): void {
    available[index] = maximum[ability];
    remaining[index] = 0;
    durations[index] = 0;
    timesteps[index] = 0;
  }
  /**
   * Fill all owners and discard recharge clocks.
   */
  function reset(): void {
    cooldowns.set(initialCooldowns);
    for (let owner = 0; owner < owners; owner += 1) {
      for (let ability = 0; ability < size; ability += 1) fill(owner * size + ability, ability);
    }
  }
  reset();
  return {
    ability: resolve,
    abilityId(index) {
      return ids[resolve(index)];
    },
    ready(owner, value) {
      return available[base(owner) + resolve(value)] > 0;
    },
    charges(owner, value) {
      return available[base(owner) + resolve(value)];
    },
    use(ctx, owner, value) {
      const ability = resolve(value);
      const index = base(owner) + ability;
      if (available[index] === 0) return false;
      if (remaining[index] === 0) {
        if (!Number.isFinite(ctx.dt) || ctx.dt <= 0) throw invalidArgument;
        const steps = secondsToSteps(cooldowns[ability], ctx.dt);
        if (!Number.isSafeInteger(steps) || !Number.isFinite(steps * ctx.dt)) throw invalidArgument;
        durations[index] = steps;
        remaining[index] = steps;
        timesteps[index] = ctx.dt;
      }
      available[index] -= 1;
      return true;
    },
    remaining(owner, value) {
      const index = base(owner) + resolve(value);
      return remaining[index] * timesteps[index];
    },
    progress(owner, value) {
      const index = base(owner) + resolve(value);
      return remaining[index] === 0 ? 1 : 1 - remaining[index] / durations[index];
    },
    refill(owner, value) {
      const offset = base(owner);
      if (value !== undefined) {
        const ability = resolve(value);
        fill(offset + ability, ability);
      } else {
        for (let ability = 0; ability < size; ability += 1) fill(offset + ability, ability);
      }
    },
    setCooldown(value, seconds) {
      const ability = resolve(value);
      if (!Number.isFinite(seconds) || seconds < 0) throw invalidArgument;
      cooldowns[ability] = seconds;
    },
    step(ctx) {
      for (let owner = 0; owner < owners; owner += 1) {
        for (let ability = 0; ability < size; ability += 1) {
          const index = owner * size + ability;
          if (remaining[index] === 0) continue;
          remaining[index] -= 1;
          if (remaining[index] !== 0) continue;
          available[index] += 1;
          if (available[index] < maximum[ability]) remaining[index] = durations[index];
          else fill(index, ability);
          onReady?.(ctx, owner, ability);
        }
      }
    },
    reset,
    snapshot() {
      return {
        charges: Array.from(available),
        remaining: Array.from(remaining),
        durations: Array.from(durations),
        timesteps: Array.from(timesteps),
        cooldowns: Array.from(cooldowns),
      };
    },
    restore(state) {
      if (typeof state !== 'object' || state === null) throw invalidState;
      const data = state as {
        charges?: unknown;
        remaining?: unknown;
        durations?: unknown;
        timesteps?: unknown;
        cooldowns?: unknown;
      };
      if (
        !Array.isArray(data.charges) ||
        !Array.isArray(data.remaining) ||
        !Array.isArray(data.durations) ||
        !Array.isArray(data.timesteps) ||
        data.charges.length !== available.length ||
        data.remaining.length !== available.length ||
        data.durations.length !== available.length ||
        data.timesteps.length !== available.length ||
        !Array.isArray(data.cooldowns) ||
        data.cooldowns.length !== size
      )
        throw invalidState;
      for (let i = 0; i < size; i += 1) {
        const seconds: unknown = data.cooldowns[i];
        if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0)
          throw invalidState;
      }
      for (let i = 0; i < available.length; i += 1) {
        const charge: unknown = data.charges[i];
        const left: unknown = data.remaining[i];
        const duration: unknown = data.durations[i];
        const dt: unknown = data.timesteps[i];
        if (
          typeof charge !== 'number' ||
          !Number.isSafeInteger(charge) ||
          charge < 0 ||
          charge > maximum[i % size] ||
          typeof left !== 'number' ||
          !Number.isSafeInteger(left) ||
          left < 0 ||
          typeof duration !== 'number' ||
          !Number.isSafeInteger(duration) ||
          duration < 0 ||
          typeof dt !== 'number' ||
          !Number.isFinite(dt) ||
          dt < 0
        )
          throw invalidState;
        if (charge === maximum[i % size]) {
          if (left !== 0 || duration !== 0 || dt !== 0) throw invalidState;
        } else if (left < 1 || duration < left || dt <= 0 || !Number.isFinite(duration * dt))
          throw invalidState;
      }
      available.set(data.charges as number[]);
      remaining.set(data.remaining as number[]);
      durations.set(data.durations as number[]);
      timesteps.set(data.timesteps as number[]);
      cooldowns.set(data.cooldowns as number[]);
    },
  };
}

describeModule({
  name: 'createAbilities',
  category: 'abilities',
  description:
    'Per-owner ability charges and fixed-step cooldowns with persistence; no ability effects. Owners are indices, not entity ids. Running recharges retain their duration/timestep.',
  aliases: ['ability', 'cooldown', 'charges', 'skills'],
  options: {
    owners: {
      type: 'number',
      description: 'Owner capacity (safe integer).',
      min: 1,
    },
    abilities: {
      type: 'array',
      description: 'Unique ability definitions.',
      items: {
        type: 'object',
        description: 'Ability definition.',
        fields: {
          id: {
            type: 'string',
            description: 'Unique ability id.',
          },
          cooldown: {
            type: 'number',
            description: 'Finite nonnegative cooldown seconds; zero still takes one step.',
            min: 0,
          },
          charges: {
            type: 'number',
            description: 'Positive safe integer charge limit; defaults to 1.',
            default: 1,
            min: 1,
            optional: true,
          },
        },
      },
    },
    onReady: {
      type: 'function',
      description:
        '(ctx: GameContext, owner: number, ability: number) => void. Restored-charge callback.',
      optional: true,
    },
  },
  events: [
    {
      name: 'onReady',
      description: 'Runs in owner then ability index order when a charge returns.',
    },
  ],
  example:
    "import { createAbilities, defineGame } from 'gameable';\nconst skills = createAbilities({ owners: 1, abilities: [{ id: 'dash', cooldown: 0.5 }] });\nexport default defineGame({ init: () => skills.reset(), systems: [ctx => skills.step(ctx)] });",
});
