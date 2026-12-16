import type { GameContext } from '../defineGame';
import { secondsToSteps, type GameplayPart } from './steps';

/**
 * Ascending seat order with phases and a fixed-step turn clock. A sole active
 * seat passes back to itself and increments the round; no active seats leaves
 * current() at -1. Reviving a seat does not start a stopped game: call start.
 * Events are synchronous: round (when crossed), turn, phase; timeout precedes
 * these. Skips are consumed once, in ascending traversal order. Eliminating
 * the current seat ends its turn immediately using the ctx supplied to
 * eliminate. No game context is retained between calls.
 *
 * @example
 * ```ts
 * import { createTurns, type Turns } from 'gameable';
 * const turns: Turns = createTurns({ seats: 2, phases: ['draw', 'act'] });
 * turns.reset();
 * ```
 */
export interface Turns extends GameplayPart {
  /** Begin round one, preserving eliminated seats and pending skips. */
  start(ctx: GameContext, firstSeat?: number): void;
  /** Current seat, or -1 when none is taking a turn. */
  current(): number;
  /** Current phase index, or -1 when no turn is active. */
  phase(): number;
  /** Current phase id, or the empty string when no turn is active. */
  phaseId(): string;
  /** Round number; zero before start. */
  round(): number;
  /** True if this active seat owns the current turn. */
  isTurn(seat: number): boolean;
  /** Whether this seat has not been eliminated. */
  active(seat: number): boolean;
  /** Remaining whole steps multiplied by the dt captured when this turn began. */
  remainingSeconds(): number;
  /** Advance phase, ending the turn after the final phase. */
  nextPhase(ctx: GameContext): void;
  /** Pass to the next eligible seat. */
  endTurn(ctx: GameContext): void;
  /** Skip the seat's next turn; repeated calls do not stack. */
  skipNext(seat: number): void;
  /** Eliminate a seat, immediately ending its current turn with callbacks using ctx. */
  eliminate(ctx: GameContext, seat: number): void;
  /** Make a seat eligible again. */
  revive(seat: number): void;
  /** Count one step; timeout, then endTurn when the clock reaches zero. */
  step(ctx: GameContext): void;
  /** Consume sleeping wall time as steps; at most seats * 1000 timeouts, then restart the clock in full. */
  elapse(ctx: GameContext, seconds: number): number;
}

/**
 * Create a turn controller. Reset in init; each event-producing call supplies ctx.
 * Time limits restart for each new turn, rather than each phase. Snapshot
 * includes the captured dt, integer countdown, eliminated seats and skips.
 *
 * @param options Seats, unique phase ids, duration and ordered event callbacks.
 * @param options.seats Number of seats, indexed from zero.
 * @param options.phases Unique phase ids; defaults to a single turn phase.
 * @param options.turnSeconds Turn duration in seconds; zero disables timeouts.
 * @param options.onTurn Called when an eligible seat begins its turn.
 * @param options.onPhase Called when a phase starts.
 * @param options.onRound Called before turn events when a round starts.
 * @param options.onTimeout Called before ending an expired turn.
 * @returns A preallocated controller with JSON-safe persistence.
 * @example
 * ```ts
 * import { createTurns, defineGame } from 'gameable';
 * const turns = createTurns({ seats: 2, turnSeconds: 30 });
 * export default defineGame({
 *   init: ctx => { turns.reset(); turns.start(ctx); },
 *   systems: [ctx => {
 *     if (ctx.frame === 60) turns.eliminate(ctx, 0);
 *     turns.step(ctx);
 *   }],
 * });
 * ```
 */
export function createTurns(options: {
  seats: number;
  phases?: readonly string[];
  turnSeconds?: number;
  onTurn?: (ctx: GameContext, seat: number, round: number) => void;
  onPhase?: (ctx: GameContext, seat: number, phase: number) => void;
  onRound?: (ctx: GameContext, round: number) => void;
  onTimeout?: (ctx: GameContext, seat: number) => void;
}): Turns {
  const seats = options.seats;
  const seconds = options.turnSeconds ?? 0;
  const phases = Array.from(options.phases ?? ['turn']);
  const phaseIds = new Map<string, number>();
  for (let i = 0; i < phases.length; i++) {
    if (phaseIds.has(phases[i])) throw new Error('Duplicate phase id');
    phaseIds.set(phases[i], i);
  }
  if (
    !Number.isInteger(seats) ||
    seats < 1 ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    phases.length === 0
  )
    throw new Error('Invalid turns options');
  const enabled = new Uint8Array(seats);
  enabled.fill(1);
  const skips = new Uint8Array(seats);
  const argumentError = new Error('Invalid seat, dt or elapsed seconds');
  const snapshotKeys = ['seat', 'phase', 'round', 'first', 'remaining', 'full'];
  let seat = -1,
    phase = -1,
    round = 0,
    first = 0,
    remaining = 0,
    full = 0,
    dt = 0;
  /**
   * Validate a seat before accessing storage.
   *
   * @param s Seat index.
   */
  function validateSeat(s: number): void {
    if (!Number.isInteger(s) || s < 0 || s >= seats) throw argumentError;
  }
  /**
   * Capture the timestep and restart the whole turn countdown.
   *
   * @param ctx Current game context.
   */
  function clock(ctx: GameContext): void {
    if (!Number.isFinite(ctx.dt) || ctx.dt <= 0) throw argumentError;
    dt = ctx.dt;
    full = seconds > 0 ? secondsToSteps(seconds, dt) : 0;
    if (!Number.isSafeInteger(full)) throw argumentError;
    remaining = full;
  }
  /**
   * Begin phase zero, restart the clock and emit turn events.
   *
   * @param ctx Current game context.
   */
  function announce(ctx: GameContext): void {
    phase = 0;
    clock(ctx);
    options.onTurn?.(ctx, seat, round);
    options.onPhase?.(ctx, seat, phase);
  }
  /**
   * Traverse eligible seats, consuming skips and emitting round events.
   *
   * @param ctx Current game context.
   */
  function endTurn(ctx: GameContext): void {
    if (seat < 0) return;
    let any = false;
    for (let i = 0; i < seats; i++)
      if (enabled[i]) {
        any = true;
        break;
      }
    if (!any) {
      seat = -1;
      phase = -1;
      remaining = 0;
      return;
    }
    for (let n = 0; n < seats * 2; n++) {
      seat = (seat + 1) % seats;
      if (seat === first) {
        round++;
        options.onRound?.(ctx, round);
      }
      if (!enabled[seat]) continue;
      if (skips[seat]) {
        skips[seat] = 0;
        continue;
      }
      announce(ctx);
      return;
    }
  }
  /**
   * Restore the initial factory state without events.
   */
  function reset(): void {
    enabled.fill(1);
    skips.fill(0);
    seat = -1;
    phase = -1;
    round = 0;
    first = 0;
    remaining = 0;
    full = 0;
    dt = 0;
  }
  return {
    start(ctx, firstSeat = 0) {
      validateSeat(firstSeat);
      first = firstSeat;
      round = 1;
      seat = firstSeat;
      options.onRound?.(ctx, round);
      if (!enabled[seat]) {
        // Search from the requested boundary without announcing an eliminated seat.
        let found = false;
        for (let i = 0; i < seats; i++)
          if (enabled[(firstSeat + i) % seats]) {
            seat = (firstSeat + i) % seats;
            found = true;
            break;
          }
        if (!found) {
          seat = -1;
          phase = -1;
          remaining = 0;
          return;
        }
      }
      announce(ctx);
    },
    current: () => seat,
    phase: () => phase,
    phaseId: () => (phase < 0 ? '' : phases[phase]),
    round: () => round,
    isTurn(s) {
      validateSeat(s);
      return seat === s && enabled[s] === 1;
    },
    active(s) {
      validateSeat(s);
      return enabled[s] === 1;
    },
    remainingSeconds: () => remaining * dt,
    nextPhase(ctx) {
      if (seat < 0) return;
      if (phase + 1 < phases.length) {
        phase++;
        options.onPhase?.(ctx, seat, phase);
      } else endTurn(ctx);
    },
    endTurn,
    skipNext(s) {
      validateSeat(s);
      skips[s] = 1;
    },
    eliminate(ctx, s) {
      validateSeat(s);
      enabled[s] = 0;
      if (seat === s) endTurn(ctx);
    },
    revive(s) {
      validateSeat(s);
      enabled[s] = 1;
    },
    step(ctx) {
      if (seat < 0 || seconds === 0) return;
      if (--remaining <= 0) {
        options.onTimeout?.(ctx, seat);
        endTurn(ctx);
      }
    },
    elapse(ctx, elapsed) {
      if (seconds === 0 || seat < 0) return 0;
      if (!Number.isFinite(elapsed) || elapsed < 0) throw argumentError;
      if (elapsed === 0) return 0;
      let steps = secondsToSteps(elapsed, dt);
      let turns = 0;
      while (seat >= 0 && steps >= remaining && turns < seats * 1000) {
        steps -= remaining;
        const previousDt = dt;
        options.onTimeout?.(ctx, seat);
        endTurn(ctx);
        turns++;
        if (steps > 0 && dt !== previousDt) steps = secondsToSteps(steps * previousDt, dt);
      }
      if (seat >= 0) {
        if (turns === seats * 1000) remaining = full;
        else remaining -= steps;
      }
      return turns;
    },
    reset,
    snapshot() {
      return {
        seat,
        phase,
        round,
        first,
        remaining,
        full,
        dt,
        enabled: Array.from(enabled),
        skips: Array.from(skips),
      };
    },
    restore(state) {
      const s = state as Record<string, unknown> | null;
      if (
        !s ||
        !Array.isArray(s.enabled) ||
        s.enabled.length !== seats ||
        !Array.isArray(s.skips) ||
        s.skips.length !== seats
      )
        throw new Error('Invalid turns snapshot');
      for (let i = 0; i < snapshotKeys.length; i++)
        if (!Number.isSafeInteger(s[snapshotKeys[i]])) throw new Error('Invalid turns counters');
      const nextSeat = s.seat as number,
        p = s.phase as number,
        r = s.round as number,
        f = s.first as number;
      const rem = s.remaining as number,
        total = s.full as number,
        timestep = s.dt;
      if (
        nextSeat < -1 ||
        nextSeat >= seats ||
        p < -1 ||
        p >= phases.length ||
        r < 0 ||
        f < 0 ||
        f >= seats ||
        rem < 0 ||
        total < 0 ||
        rem > total ||
        typeof timestep !== 'number' ||
        !Number.isFinite(timestep) ||
        timestep < 0 ||
        (nextSeat < 0
          ? p !== -1 || rem !== 0
          : p < 0 || r < 1 || timestep <= 0 || (seconds > 0 && rem < 1)) ||
        (seconds === 0 && total !== 0) ||
        (seconds > 0 && timestep > 0 && total !== secondsToSteps(seconds, timestep))
      )
        throw new Error('Inconsistent turns snapshot');
      for (let i = 0; i < seats; i++)
        if ((s.enabled[i] !== 0 && s.enabled[i] !== 1) || (s.skips[i] !== 0 && s.skips[i] !== 1))
          throw new Error('Invalid seat state');
      seat = nextSeat;
      phase = p;
      round = r;
      first = f;
      remaining = rem;
      full = total;
      dt = timestep;
      for (let i = 0; i < seats; i++) {
        enabled[i] = s.enabled[i] as number;
        skips[i] = s.skips[i] as number;
      }
    },
  };
}
