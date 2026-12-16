import { describeModule } from './moduleCatalog';
import type { GameContext } from '../defineGame';
import type { GameplayModule, MatchModule } from './match';
import { storage, type Sound } from './internal';
/**
 * HUD namespace and elapsed-time quantization.
 *
 * @example
 * ```ts
 * import type { MatchHudModuleOptions } from 'gameable';
 * const options: MatchHudModuleOptions = { namespace: 'race', secondsStep: 0.1 };
 * console.log(options.namespace);
 * ```
 */
export interface MatchHudModuleOptions {
  namespace: string;
  secondsStep: number;
}
interface Model {
  phase: string;
  round: number;
  revision: number;
  sequence: number;
  rosterRevision: number;
  seconds: number;
  me: number;
  grounded: boolean;
  roster: {
    seat: number;
    entity: number;
    name: string;
    ready: boolean;
    loaded: boolean;
    place: number;
    spectator: boolean;
  }[];
  sfx: { sequence: number; events: { sequence: number; sound: Sound }[] };
}
/**
 * Publish private event histories and shared roster semantics without array identity misses.
 *
 * @param match Shared match state.
 * @param options Immutable module configuration.
 * @returns The configured module with reusable state.
 * @example
 * ```ts
 * import { createMatchHudModule, type MatchModule } from 'gameable';
 * const configure = (match: MatchModule) => createMatchHudModule(match, { namespace: 'race', secondsStep: 0.1 });
 * console.log(configure);
 * ```
 */
export function createMatchHudModule(
  match: MatchModule,
  options: MatchHudModuleOptions,
): GameplayModule {
  if (!Number.isFinite(options.secondsStep) || options.secondsStep <= 0 || !options.namespace)
    throw new Error('Invalid HUD options');
  const race = match.state,
    MAX_PLAYERS = race.entity.length;
  const { sounds, emit } = storage(match);
  let rosterRevision = 0;
  const grounded = new Uint8Array(MAX_PLAYERS);
  const roster = Array.from({ length: MAX_PLAYERS }, (_, seat) => ({
    seat,
    entity: 0,
    name: '',
    ready: false,
    loaded: false,
    place: 0,
    spectator: false,
  }));
  // Keep one fixed-length view per possible population; never grow arrays in a system.
  const rosters = Array.from({ length: MAX_PLAYERS + 1 }, (_, count) =>
    Array.from({ length: count }, (_, seat) => roster[seat]),
  );
  const models: Model[] = sounds.map((sfx, me) => ({
    phase: 'lobby',
    round: 0,
    revision: 0,
    sequence: 0,
    rosterRevision: 0,
    seconds: 0,
    me,
    grounded: false,
    roster: rosters[0],
    sfx,
  }));
  const envelopes = models.map((race) => ({ [options.namespace]: race }));
  /**
   *
   */
  function init(): void {
    rosterRevision = 0;
    grounded.fill(0);
    for (const model of models) {
      model.sequence = 0;
      model.rosterRevision = 0;
    }
    for (const row of roster) {
      row.entity = 0;
      row.name = '';
      row.ready = false;
      row.loaded = false;
      row.place = 0;
      row.spectator = false;
    }
    for (const model of models) model.roster = rosters[0];
  }
  /**
   *
   * @param ctx The current guest context.
   */
  function system(ctx: GameContext): void {
    let count = 0;
    for (let id = 0; id < MAX_PLAYERS; id += 1) {
      const row = roster[id];
      const name = ctx.players.get(id)?.name ?? '';
      if (
        row.entity !== race.entity[id] ||
        row.name !== name ||
        row.ready !== (race.ready[id] === 1) ||
        row.loaded !== (race.loaded[id] === 1) ||
        row.place !== race.place[id] ||
        row.spectator !== (race.spectator[id] === 1)
      )
        rosterRevision += 1;
      row.entity = race.entity[id];
      row.name = ctx.players.get(id)?.name ?? '';
      row.ready = race.ready[id] === 1;
      row.loaded = race.loaded[id] === 1;
      row.place = race.place[id];
      row.spectator = race.spectator[id] === 1;
      if (row.entity !== 0) count += 1;
    }
    const visible = rosters[count];
    let index = 0;
    for (const row of roster) if (row.entity !== 0) visible[index++] = row;
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      if (race.entity[seat] === 0) continue;
      const player = ctx.players.get(seat);
      if (!player) continue;
      const model = models[seat];
      model.phase = race.phase;
      model.round = race.round;
      model.revision = race.revision;
      model.seconds =
        Math.floor((ctx.elapsed - race.since) * (1 / options.secondsStep)) /
        (1 / options.secondsStep);
      model.grounded = ctx.physics.isGrounded(race.entity[seat]);
      if (model.grounded && !grounded[seat]) emit(seat, 'land');
      grounded[seat] = model.grounded ? 1 : 0;
      model.roster = visible;
      model.sequence = sounds[seat].sequence;
      model.rosterRevision = rosterRevision;
      player.hud.set(envelopes[seat]);
    }
  }
  return { init, system };
}

describeModule({
  name: 'createMatchHudModule',
  category: 'ui',
  description:
    'Publish roster, local seat state, quantized elapsed seconds and sound history to player HUD data; no UI rendering. Uses shared match state; run after its system.',
  aliases: ['match HUD', 'roster', 'scoreboard', 'podium'],
  options: {
    namespace: {
      type: 'string',
      description: 'HUD namespace (nonempty).',
    },
    secondsStep: {
      type: 'number',
      description: 'Time quantum (positive seconds).',
    },
  },
  events: [
    { name: 'land', description: 'Per-seat semantic sound history when a seat becomes grounded.' },
  ],
  example:
    "import { createMatchHudModule, type MatchModule } from 'gameable';\nconst configure = (match: MatchModule) => createMatchHudModule(match, { namespace: 'race', secondsStep: 0.1 });\nconsole.log(configure);",
});
