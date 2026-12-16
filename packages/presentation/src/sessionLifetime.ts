import type { MatchModel, MatchSeat } from './models.js';
import type { CharacterLoad } from './controlsModel.js';

/**
 * Track loading and round acknowledgements without depending on HUD emission cadence.
 * Missing entries wait locally but do not block the round, matching the reference policy.
 *
 * @param options Replaceable clock, load lookup and transport bindings.
 * @param options.character Read visual readiness; missing entries are allowed at the round barrier.
 * @param options.send Send an existing match protocol message; false retries.
 * @param options.timeoutSeconds Maximum visual loading time before using a stand-in.
 * @param options.now Clock in milliseconds.
 * @returns A per-session frame reader and action binding.
 */
export function createSessionLifetime(options: {
  character: (entity: number) => CharacterLoad | 'missing';
  send: (name: string, payload: unknown) => boolean;
  timeoutSeconds: number;
  now?: () => number;
}) {
  const now = options.now ?? (() => performance.now());
  const pending = new Map<number, number>();
  let sentRound = -1;
  let latest: MatchModel | null = null;
  let disposed = false;
  const payload = { round: 0 };
  /**
   * Read readiness with a bounded pending interval.
   *
   * @returns Visual readiness or a failed stand-in after timeout.
   * @param entity Character entity ID.
   * @param round Whether the reader is checking the shared round barrier.
   */
  function load(entity: number, round = false): CharacterLoad {
    const read = options.character(entity);
    if (read === 'missing' && round) return 'ready';
    const state = read === 'missing' ? 'loading' : read;
    if (state !== 'loading') {
      pending.delete(entity);
      return state;
    }
    const since = pending.get(entity);
    if (since === undefined) pending.set(entity, now());
    return since !== undefined && now() - since >= options.timeoutSeconds * 1000
      ? 'failed'
      : 'loading';
  }
  /**
   * Locate the local seat without constructing a callback on every frame.
   *
   * @param model Latest authority snapshot.
   * @returns Local seat, when occupied.
   */
  function ownSeat(model: MatchModel | null): MatchSeat | undefined {
    if (!model) return undefined;
    for (let index = 0; index < model.roster.length; index += 1) {
      const row = model.roster[index];
      if (row.seat === model.me) return row;
    }
    return undefined;
  }
  return {
    reset(entity: number) {
      pending.set(entity, now());
    },
    character(model: MatchModel | null): CharacterLoad {
      const own = ownSeat(model);
      return own ? load(own.entity) : 'loading';
    },
    frame(model: MatchModel | null) {
      if (disposed) return;
      latest = model;
      if (!model || model.phase !== 'loading' || model.round <= sentRound) return;
      const own = ownSeat(model);
      if (!own || own.spectator || !own.ready) return;
      for (let index = 0; index < model.roster.length; index += 1) {
        const row = model.roster[index];
        if (!row.spectator && load(row.entity, true) === 'loading') return;
      }
      payload.round = model.round;
      if (options.send('race-loaded', payload)) sentRound = model.round;
    },
    ready() {
      if (disposed || !latest) return;
      const model = latest;
      const own = ownSeat(model);
      if (
        own &&
        !own.spectator &&
        (latest.phase === 'lobby' || latest.phase === 'loading') &&
        load(own.entity) !== 'loading'
      )
        options.send('race-ready', null);
    },
    dispose() {
      disposed = true;
      latest = null;
      pending.clear();
    },
  };
}
