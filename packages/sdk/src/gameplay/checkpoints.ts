import { describeModule } from './moduleCatalog';
import { Transform } from '../ecs';
import type { GameContext } from '../defineGame';
import type { GameplayModule, MatchModule } from './match';
import { storage } from './internal';
/**
 * Negative-Z checkpoint thresholds and fall recovery.
 *
 * @example
 * ```ts
 * import type { CheckpointModuleOptions } from 'gameable';
 * const options: CheckpointModuleOptions = { axis: 'z', direction: 'decreasing', thresholds: [-22], points: [[0,3,-23]], spawns: [[0,3,0]], maxAbsX: 4, minY: 2, fallY: -5, lobbyRespawn: 'seat-start', resetKnock: true };
 * console.log(options.thresholds);
 * ```
 */
export interface CheckpointModuleOptions {
  axis: 'z';
  direction: 'decreasing';
  thresholds: readonly number[];
  points: readonly (readonly number[])[];
  spawns: readonly (readonly number[])[];
  maxAbsX: number;
  minY: number;
  fallY: number;
  lobbyRespawn: 'seat-start';
  resetKnock: boolean;
}
/**
 * Register checkpoint recovery before running the match.
 *
 * @param match Shared match state.
 * @param options Immutable module configuration.
 * @returns The configured module with reusable state.
 * @example
 * ```ts
 * import { createCheckpointModule, type MatchModule } from 'gameable';
 * const configure = (match: MatchModule) => createCheckpointModule(match, { axis: 'z', direction: 'decreasing', thresholds: [], points: [], spawns: [[0,3,0]], maxAbsX: 4, minY: 2, fallY: -5, lobbyRespawn: 'seat-start', resetKnock: true });
 * console.log(configure);
 * ```
 */
export function createCheckpointModule(
  match: MatchModule,
  options: CheckpointModuleOptions,
): GameplayModule {
  const race = match.state,
    MAX_PLAYERS = race.entity.length;
  const privateState = storage(match),
    emit = privateState.emit;
  /**
   *
   * @param ctx The current guest context.
   * @param seat The seat index.
   * @param start Whether to return to the seat start.
   */
  function respawn(ctx: GameContext, seat: number, start = false): void {
    const at =
      start || race.checkpoint[seat] === 0
        ? options.spawns[seat]
        : options.points[race.checkpoint[seat] - 1];
    ctx.physics.teleport(race.entity[seat], at[0], at[1], at[2]);
    if (options.resetKnock) race.knockUntil[seat] = race.hitAfter[seat] = 0;
  }
  /**
   *
   * @param ctx The current guest context.
   */
  function system(ctx: GameContext): void {
    if (race.phase !== 'racing' && race.phase !== 'lobby') return;
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      const e = race.entity[seat];
      if (e === 0 || race.place[seat] > 0 || race.spectator[seat]) continue;
      if (Transform.y[e] < options.fallY) {
        emit(seat, 'fall');
        respawn(ctx, seat, race.phase === 'lobby');
        emit(seat, 'respawn');
        continue;
      }
      if (race.phase === 'lobby') continue;
      const previous = race.checkpoint[seat];
      if (Math.abs(Transform.x[e]) > options.maxAbsX || Transform.y[e] < options.minY) continue;
      for (let i = 0; i < options.thresholds.length; i += 1)
        if (Transform.z[e] <= options.thresholds[i])
          race.checkpoint[seat] = Math.max(race.checkpoint[seat], i + 1);
      if (race.checkpoint[seat] !== previous) emit(seat, 'checkpoint');
    }
  }
  privateState.respawn = respawn;
  return { init() {}, system };
}

describeModule({
  name: 'createCheckpointModule',
  category: 'race',
  description:
    'Checkpoints and fall recovery for straight decreasing-Z courses. Uses shared match state; no circuit or lap tracking. Run before the match system.',
  aliases: ['checkpoint', 'respawn', 'fall recovery', 'course'],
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
    thresholds: {
      type: 'array',
      description: 'Decreasing-Z thresholds.',
      items: {
        type: 'number',
        description: 'Checkpoint Z.',
      },
    },
    points: {
      type: 'array',
      description: 'Respawn XYZ per threshold.',
      items: {
        type: 'array',
        description: 'XYZ tuple.',
        items: {
          type: 'number',
          description: 'Coordinate.',
        },
      },
    },
    spawns: {
      type: 'array',
      description: 'Lobby/start XYZ per seat.',
      items: {
        type: 'array',
        description: 'XYZ tuple.',
        items: {
          type: 'number',
          description: 'Coordinate.',
        },
      },
    },
    maxAbsX: {
      type: 'number',
      description: 'Checkpoint X bound.',
    },
    minY: {
      type: 'number',
      description: 'Checkpoint minimum Y.',
    },
    fallY: {
      type: 'number',
      description: 'Fall/respawn Y threshold.',
    },
    lobbyRespawn: {
      type: 'enum',
      description: 'Lobby respawn policy.',
      values: ['seat-start'],
    },
    resetKnock: {
      type: 'boolean',
      description: 'Clear knock/hit deadlines.',
    },
  },
  events: [
    {
      name: 'fall',
      description: 'Per-seat semantic sound history on falling.',
    },
    {
      name: 'respawn',
      description: 'Per-seat semantic sound history after recovery.',
    },
    {
      name: 'checkpoint',
      description: 'Per-seat semantic sound history when checkpoint progress advances.',
    },
  ],
  example:
    "import { createCheckpointModule, type MatchModule, type CheckpointModuleOptions } from 'gameable';\nconst configure = (match: MatchModule, options: CheckpointModuleOptions) => createCheckpointModule(match, options);\nconsole.log(configure);",
});
