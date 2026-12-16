import { describeModule } from './moduleCatalog';
import type { GameContext } from '../defineGame';
import { secondsToSteps, type GameplayPart } from './steps';

/**
 * Timed waves. A zero delay spawns on the first step; positive delays and
 * intervals count whole steps. Capacity holds the clock, including the delay.
 * Clear fires on the step observing no survivors after all attempts; the next
 * wave starts on the following step. Spawn indices ascend from zero, including
 * failed spawns. stop discards tracking without despawning entities or events.
 *
 * @example
 * ```ts
 * import { createWaves, type Waves } from 'gameable';
 * const waves: Waves = createWaves({ waves: [{ count: 3, every: 1 }], onSpawn: () => 0 });
 * waves.reset();
 * ```
 */
export interface Waves extends GameplayPart {
  /** Restart at wave zero, discarding previous tracking. Empty lists finish immediately. */
  start(ctx: GameContext): void;
  /** Advance one fixed step. */
  step(ctx: GameContext): void;
  /** Remove a tracked nonzero entity; returns whether found. */
  killed(entity: number): boolean;
  /** Current index, or -1 before start and after stop. */
  wave(): number;
  /** Number of tracked surviving entities. */
  alive(): number;
  /** Attempts in this wave. */
  spawned(): number;
  /** True only after the final clear, until reset/start/stop. */
  finished(): boolean;
  /** Halt and discard tracking without callbacks. */
  stop(): void;
}

/**
 * Create a wave spawner. Events run synchronously: wave-start, spawn attempts
 * in ascending index order, wave-clear, then all-clear for a nonlooping finale.
 * A looping finale omits all-clear. Call killed when an entity dies/despawns.
 *
 * @param options Wave durations in seconds, capacity and callbacks.
 * @param options.waves Spawn counts and durations in seconds.
 * @param options.loop Restart wave zero after the final clear.
 * @param options.maxAlive Optional positive limit on simultaneous survivors.
 * @param options.onSpawn Called for each attempt; return an entity or zero.
 * @param options.onWaveStart Called when a wave starts.
 * @param options.onWaveClear Called once all attempts and tracked entities are gone.
 * @param options.onAllClear Called after the final nonlooping clear.
 * @returns A preallocated spawner with JSON-safe persistence.
 * @example
 * ```ts
 * import { createWaves, defineGame } from 'gameable';
 * const waves = createWaves({ waves: [{ count: 2, every: 0.5 }], onSpawn: () => 0 });
 * export default defineGame({ init: ctx => { waves.reset(); waves.start(ctx); }, systems: [ctx => waves.step(ctx)] });
 * ```
 */
export function createWaves(options: {
  waves: readonly { count: number; every: number; delay?: number }[];
  loop?: boolean;
  maxAlive?: number;
  onSpawn: (ctx: GameContext, wave: number, index: number) => number;
  onWaveStart?: (ctx: GameContext, wave: number) => void;
  onWaveClear?: (ctx: GameContext, wave: number) => void;
  onAllClear?: (ctx: GameContext) => void;
}): Waves {
  const count = options.waves.length;
  const counts = new Uint32Array(count);
  const intervals = new Float64Array(count);
  const delays = new Float64Array(count);
  let capacity = 0;
  for (let i = 0; i < count; i++) {
    const w = options.waves[i];
    if (
      !Number.isInteger(w.count) ||
      w.count < 0 ||
      w.count > 0xffffffff ||
      !Number.isFinite(w.every) ||
      w.every < 0 ||
      !Number.isFinite(w.delay ?? 0) ||
      (w.delay ?? 0) < 0
    )
      throw new Error('Invalid wave definition');
    counts[i] = w.count;
    intervals[i] = w.every;
    delays[i] = w.delay ?? 0;
    capacity = Math.max(capacity, w.count);
  }
  if (
    options.maxAlive !== undefined &&
    (!Number.isInteger(options.maxAlive) || options.maxAlive < 1)
  )
    throw new Error('maxAlive must be positive');
  const entities = new Uint32Array(capacity);
  const entityError = new Error('Spawn must return a unique uint32 entity or zero');
  const dtError = new Error('dt must be finite and positive');
  let index = -1,
    attempts = 0,
    living = 0,
    remaining = 0,
    everySteps = 1;
  let running = false,
    pending = false,
    finished = false;
  /**
   * Capture a wave countdown and emit its start event.
   *
   * @param ctx Current game context.
   * @param wave Wave index.
   */
  function begin(ctx: GameContext, wave: number): void {
    if (!Number.isFinite(ctx.dt) || ctx.dt <= 0) throw dtError;
    index = wave;
    attempts = 0;
    living = 0;
    entities.fill(0);
    remaining = delays[index] > 0 ? secondsToSteps(delays[index], ctx.dt) : 0;
    everySteps = secondsToSteps(intervals[index], ctx.dt);
    if (!Number.isSafeInteger(remaining) || !Number.isSafeInteger(everySteps)) throw dtError;
    pending = false;
    options.onWaveStart?.(ctx, index);
  }
  /**
   * Restore the initial factory state without events.
   */
  function reset(): void {
    index = -1;
    attempts = 0;
    living = 0;
    remaining = 0;
    everySteps = 1;
    running = false;
    pending = false;
    finished = false;
    entities.fill(0);
  }
  return {
    start(ctx) {
      reset();
      if (count === 0) {
        finished = true;
        options.onAllClear?.(ctx);
        return;
      }
      running = true;
      begin(ctx, 0);
    },
    step(ctx) {
      if (!running) return;
      if (pending) {
        begin(ctx, (index + 1) % count);
        return;
      }
      if (
        attempts < counts[index] &&
        (options.maxAlive === undefined || living < options.maxAlive)
      ) {
        if (remaining > 0) remaining--;
        if (remaining === 0) {
          const entity = options.onSpawn(ctx, index, attempts);
          if (!Number.isInteger(entity) || entity < 0 || entity > 0xffffffff) throw entityError;
          if (entity !== 0) {
            for (let i = 0; i < capacity; i++) if (entities[i] === entity) throw entityError;
            for (let i = 0; i < capacity; i++)
              if (entities[i] === 0) {
                entities[i] = entity;
                living++;
                break;
              }
          }
          attempts++;
          remaining = everySteps;
        }
      }
      if (attempts === counts[index] && living === 0) {
        pending = true;
        if (index === count - 1 && !options.loop) {
          running = false;
          pending = false;
          finished = true;
        }
        options.onWaveClear?.(ctx, index);
        if (finished) options.onAllClear?.(ctx);
      }
    },
    killed(entity) {
      if (entity === 0) return false;
      for (let i = 0; i < capacity; i++)
        if (entities[i] === entity) {
          entities[i] = 0;
          living--;
          return true;
        }
      return false;
    },
    wave: () => index,
    alive: () => living,
    spawned: () => attempts,
    finished: () => finished,
    stop: reset,
    reset,
    snapshot() {
      return {
        index,
        attempts,
        living,
        remaining,
        everySteps,
        running,
        pending,
        finished,
        entities: Array.from(entities),
      };
    },
    restore(state) {
      const s = state as Record<string, unknown> | null;
      if (
        !s ||
        !Number.isInteger(s.index) ||
        (s.index as number) < -1 ||
        (s.index as number) >= count ||
        !Number.isSafeInteger(s.attempts) ||
        !Number.isSafeInteger(s.living) ||
        !Number.isSafeInteger(s.remaining) ||
        !Number.isSafeInteger(s.everySteps) ||
        typeof s.running !== 'boolean' ||
        typeof s.pending !== 'boolean' ||
        typeof s.finished !== 'boolean' ||
        !Array.isArray(s.entities) ||
        s.entities.length !== capacity
      )
        throw new Error('Invalid waves snapshot');
      const w = s.index as number,
        a = s.attempts as number,
        l = s.living as number,
        r = s.remaining as number,
        e = s.everySteps as number;
      if (
        a < 0 ||
        a > (w < 0 ? 0 : counts[w]) ||
        l < 0 ||
        l > a ||
        r < 0 ||
        e < 1 ||
        (s.pending && (!s.running || l !== 0 || a !== counts[w])) ||
        (s.finished && (s.running || l !== 0)) ||
        (w < 0 && (s.running || s.pending || a !== 0 || l !== 0))
      )
        throw new Error('Inconsistent waves snapshot');
      let alive = 0;
      for (let i = 0; i < capacity; i++) {
        const id: unknown = s.entities[i];
        if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 0xffffffff)
          throw new Error('Invalid entity');
        if (id !== 0) {
          alive++;
          for (let j = 0; j < i; j++) if (s.entities[j] === id) throw new Error('Duplicate entity');
        }
      }
      if (alive !== l) throw new Error('Inconsistent alive count');
      index = w;
      attempts = a;
      living = l;
      remaining = r;
      everySteps = e;
      running = s.running;
      pending = s.pending;
      finished = s.finished;
      for (let i = 0; i < capacity; i++) entities[i] = s.entities[i] as number;
    },
  };
}

describeModule({
  name: 'createWaves',
  category: 'spawning',
  description:
    'Timed spawn attempts with survivor tracking and persistence. onSpawn returns a unique entity id or zero; report death/despawn with killed. Capacity pauses clocks; stop forgets tracking without despawning.',
  aliases: ['waves', 'spawner', 'wave spawner', 'enemy waves'],
  options: {
    waves: {
      type: 'array',
      description: 'Wave definitions.',
      items: {
        type: 'object',
        description: 'Wave definition.',
        fields: {
          count: {
            type: 'number',
            description: 'Integer attempt count, including failed spawns.',
            min: 0,
            max: 4294967295,
          },
          every: {
            type: 'number',
            description: 'Finite nonnegative interval seconds; at least one step.',
            min: 0,
          },
          delay: {
            type: 'number',
            description: 'Finite nonnegative initial delay seconds; defaults to 0.',
            default: 0,
            min: 0,
            optional: true,
          },
        },
      },
    },
    loop: {
      type: 'boolean',
      description: 'Loop after last clear.',
      optional: true,
      default: false,
    },
    maxAlive: {
      type: 'number',
      description: 'Survivor limit; omitted = unlimited.',
      min: 1,
      optional: true,
    },
    onSpawn: {
      type: 'function',
      description:
        '(ctx: GameContext, wave: number, index: number) => number. Return entity id or zero.',
    },
    onWaveStart: {
      type: 'function',
      description: '(ctx: GameContext, wave: number) => void. Wave starts.',
      optional: true,
    },
    onWaveClear: {
      type: 'function',
      description: '(ctx: GameContext, wave: number) => void. Wave clears.',
      optional: true,
    },
    onAllClear: {
      type: 'function',
      description: '(ctx: GameContext) => void. Final nonlooping clear.',
      optional: true,
    },
  },
  events: [
    {
      name: 'onWaveStart',
      description: 'Runs when a wave starts.',
    },
    {
      name: 'onSpawn',
      description: 'Spawn attempts run in ascending index order, including failed spawns.',
    },
    {
      name: 'onWaveClear',
      description: 'Runs after all attempts and tracked survivors are gone.',
    },
    {
      name: 'onAllClear',
      description: 'Runs after the final nonlooping clear; empty lists clear at start.',
    },
  ],
  example:
    "import { createWaves, defineGame } from 'gameable';\nconst waves = createWaves({ waves: [{ count: 2, every: 0.5 }], onSpawn: () => 0 });\nexport default defineGame({ init: ctx => { waves.reset(); waves.start(ctx); }, systems: [ctx => waves.step(ctx)] });",
});
