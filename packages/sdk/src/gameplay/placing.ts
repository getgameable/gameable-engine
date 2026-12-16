import { describeModule } from './moduleCatalog';
import { Transform } from '../ecs';
import type { GameContext } from '../defineGame';
import type { GameplayModule, MatchModule } from './match';
import { storage } from './internal';
/**
 * Bounded finish plane, with ascending-seat ties.
 *
 * @example
 * ```ts
 * import type { PlacingModuleOptions } from 'gameable';
 * const options: PlacingModuleOptions = { axis: 'z', direction: 'decreasing', at: -68, maxAbsX: 5, minY: 2, maxY: 6, tieBreak: 'seat', requiresAllCheckpoints: false, freezeFinishers: true };
 * console.log(options.at);
 * ```
 */
export interface PlacingModuleOptions {
  axis: 'z';
  direction: 'decreasing';
  at: number;
  maxAbsX: number;
  minY: number;
  maxY: number;
  tieBreak: 'seat';
  requiresAllCheckpoints: false;
  freezeFinishers: boolean;
}
/**
 * Award places before the match system decides whether racing has ended.
 *
 * @param match Shared match state.
 * @param options Immutable module configuration.
 * @returns The configured module with reusable state.
 * @example
 * ```ts
 * import { createPlacingModule, type MatchModule } from 'gameable';
 * const configure = (match: MatchModule) => createPlacingModule(match, { axis: 'z', direction: 'decreasing', at: -68, maxAbsX: 5, minY: 2, maxY: 6, tieBreak: 'seat', requiresAllCheckpoints: false, freezeFinishers: true });
 * console.log(configure);
 * ```
 */
export function createPlacingModule(
  match: MatchModule,
  options: PlacingModuleOptions,
): GameplayModule {
  const race = match.state,
    MAX_PLAYERS = race.entity.length;
  const privateState = storage(match),
    emit = privateState.emit;
  privateState.freezeFinishers = options.freezeFinishers;
  /**
   *
   * @param ctx The current guest context.
   */
  function system(ctx: GameContext): void {
    if (race.phase !== 'racing') return;
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      const e = race.entity[seat];
      if (
        e === 0 ||
        race.spectator[seat] !== 0 ||
        race.place[seat] !== 0 ||
        Transform.z[e] > options.at ||
        Math.abs(Transform.x[e]) > options.maxAbsX ||
        Transform.y[e] < options.minY ||
        Transform.y[e] > options.maxY
      )
        continue;
      race.place[seat] = race.next++;
      emit(seat, 'finish');
      if (race.first < 0) race.first = ctx.elapsed;
      race.revision += 1;
    }
  }
  return { init() {}, system };
}

describeModule({
  name: 'createPlacingModule',
  category: 'race',
  description:
    'Finish order at one bounded decreasing-Z plane; no laps or checkpoint enforcement. Tie policy. Uses shared match state; run before its system.',
  aliases: ['finish order', 'places', 'podium', 'finish plane'],
  options: {
    axis: {
      type: 'enum',
      description: 'Only Z.',
      values: ['z'],
    },
    direction: {
      type: 'enum',
      description: 'Only decreasing Z.',
      values: ['decreasing'],
    },
    at: {
      type: 'number',
      description: 'Finish plane Z.',
    },
    maxAbsX: {
      type: 'number',
      description: 'Maximum absolute X at finish.',
    },
    minY: {
      type: 'number',
      description: 'Minimum Y at finish.',
    },
    maxY: {
      type: 'number',
      description: 'Maximum Y at finish.',
    },
    tieBreak: {
      type: 'enum',
      description: 'Tie policy.',
      values: ['seat'],
    },
    requiresAllCheckpoints: {
      type: 'boolean',
      description: 'Only false is supported.',
    },
    freezeFinishers: {
      type: 'boolean',
      description: 'Freeze placed seats.',
    },
  },
  events: [
    {
      name: 'finish',
      description: 'Per-seat semantic sound history when a place is awarded.',
    },
  ],
  example:
    "import { createPlacingModule, type MatchModule, type PlacingModuleOptions } from 'gameable';\nconst configure = (match: MatchModule, options: PlacingModuleOptions) => createPlacingModule(match, options);\nconsole.log(configure);",
});
