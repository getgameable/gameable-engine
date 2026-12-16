import { describeModule } from './moduleCatalog';
import type { GameContext } from '../defineGame';
import { Freeze, Ready, Loaded, internals, type MatchInternals, type Sound } from './internal';
/**
 * A headless module with snapshot-safe initialization and one fixed-step system.
 *
 * @example
 * ```ts
 * import type { GameplayModule } from 'gameable';
 * const module: GameplayModule = { init() {}, system() {} };
 * console.log(module.system);
 * ```
 */
export interface GameplayModule {
  init: (ctx: GameContext) => void;
  system: (ctx: GameContext) => void;
}
/**
 * All-ready match deadlines and seat policy.
 *
 * @example
 * ```ts
 * import type { MatchModuleOptions } from 'gameable';
 * const options: MatchModuleOptions = { maxPlayers: 1, history: 8, spawns: [[0,3,0]], start: 'all-ready', minPlayers: 2, soloMinPlayers: 1, lateJoin: 'spectate-after-loading', spectatorSpawnZ: 3, loadingSeconds: 20, cardSeconds: 1.5, countdownSeconds: 4.5, limitSeconds: 180, afterFirstSeconds: 90, resultsSeconds: 8 };
 * console.log(options.maxPlayers);
 * ```
 */
export interface MatchModuleOptions {
  maxPlayers: number;
  history: number;
  spawns: readonly (readonly number[])[];
  start: 'all-ready';
  minPlayers: number;
  soloMinPlayers: number;
  lateJoin: 'spectate-after-loading';
  spectatorSpawnZ: number;
  loadingSeconds: number;
  cardSeconds: number;
  countdownSeconds: number;
  limitSeconds: number;
  afterFirstSeconds: number;
  resultsSeconds: number;
}
/**
 * The match module and its shared seat state.
 *
 * @example
 * ```ts
 * import type { MatchModule } from 'gameable';
 * const inspect = (match: MatchModule) => match.state.phase;
 * console.log(inspect);
 * ```
 */
export interface MatchModule extends GameplayModule {
  readonly state: {
    phase: string;
    round: number;
    since: number;
    first: number;
    next: number;
    revision: number;
    loaded: Uint8Array;
    ready: Uint8Array;
    spectator: Uint8Array;
    entity: Uint32Array;
    checkpoint: Uint8Array;
    place: Uint8Array;
    knockUntil: Float64Array;
    hitAfter: Float64Array;
    knockX: Float32Array;
    knockZ: Float32Array;
  };
}
/**
 *
 * @param MAX_PLAYERS The fixed seat capacity.
 * @returns Preallocated shared lanes.
 */
function createState(MAX_PLAYERS: number): MatchModule['state'] {
  const race = {
    phase: 'lobby',
    round: 0,
    loaded: new Uint8Array(MAX_PLAYERS),
    ready: new Uint8Array(MAX_PLAYERS),
    spectator: new Uint8Array(MAX_PLAYERS),
    since: 0,
    first: -1,
    next: 1,
    revision: 0,
    entity: new Uint32Array(MAX_PLAYERS),
    checkpoint: new Uint8Array(MAX_PLAYERS),
    place: new Uint8Array(MAX_PLAYERS),
    knockUntil: new Float64Array(MAX_PLAYERS),
    hitAfter: new Float64Array(MAX_PLAYERS),
    knockX: new Float32Array(MAX_PLAYERS),
    knockZ: new Float32Array(MAX_PLAYERS),
  };
  return race;
}
/**
 * Construct independent match state; initialize it after guest snapshot restoration.
 *
 * @param options Immutable module configuration.
 * @returns The configured module with reusable state.
 * @example
 * ```ts
 * import { createMatchModule } from 'gameable';
 * const match = createMatchModule({ maxPlayers: 1, history: 8, spawns: [[0,3,0]], start: 'all-ready', minPlayers: 2, soloMinPlayers: 1, lateJoin: 'spectate-after-loading', spectatorSpawnZ: 3, loadingSeconds: 20, cardSeconds: 1.5, countdownSeconds: 4.5, limitSeconds: 180, afterFirstSeconds: 90, resultsSeconds: 8 });
 * console.log(match.state.phase);
 * ```
 */
export function createMatchModule(options: MatchModuleOptions): MatchModule {
  if (
    !Number.isInteger(options.maxPlayers) ||
    options.maxPlayers < 1 ||
    options.maxPlayers > 255 ||
    options.spawns.length < options.maxPlayers ||
    !Number.isInteger(options.history) ||
    options.history < 1
  )
    throw new Error('Invalid match capacity or history');
  const MAX_PLAYERS = options.maxPlayers;
  const race = createState(MAX_PLAYERS);
  const frozen = new Uint8Array(MAX_PLAYERS);
  const sent = new Int8Array(MAX_PLAYERS);
  const targets = Array.from({ length: MAX_PLAYERS }, (_, to) => ({ to }));
  const payload = { frozen: true };
  const sounds = Array.from({ length: MAX_PLAYERS }, () => ({
    sequence: 0,
    events: Array.from({ length: options.history }, (): { sequence: number; sound: Sound } => ({
      sequence: 0,
      sound: 'click',
    })),
  }));
  /**
   *
   * @param seat The seat index.
   * @param sound The semantic cue.
   */
  function emit(seat: number, sound: Sound): void {
    const history = sounds[seat];
    history.sequence += 1;
    const event = history.events[(history.sequence - 1) % history.events.length];
    event.sequence = history.sequence;
    event.sound = sound;
  }
  /**
   *
   * @param seat The seat index.
   */
  function clearEvents(seat: number): void {
    for (const event of sounds[seat].events) event.sequence = 0;
  }
  const privateState: MatchInternals = {
    frozen,
    sounds,
    emit,
    freezeFinishers: true,
    respawn(ctx, seat) {
      const at = options.spawns[seat];
      ctx.physics.teleport(race.entity[seat], at[0], at[1], at[2]);
      race.knockUntil[seat] = race.hitAfter[seat] = 0;
    },
  };
  let lastTick = -1;
  /**
   *
   * @param ctx The current guest context.
   * @param name The next public room phase.
   */
  function phase(ctx: GameContext, name: string): void {
    race.phase = name;
    race.since = ctx.elapsed;
    race.revision += 1;
    lastTick = -1;
    ctx.net.setPhase(name);
  }
  /**
   *
   * @param ctx The current guest context.
   */
  function system(ctx: GameContext): void {
    let count = 0;
    let ready = 0;
    let unfinished = 0;
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      const p = ctx.players.get(seat);
      const e = p?.connected === true ? p.entity : 0;
      if (e !== race.entity[seat]) {
        forgetFreeze(seat);
        clearEvents(seat);
        race.entity[seat] = e;
        race.ready[seat] = 0;
        race.loaded[seat] = 0;
        race.spectator[seat] = race.phase === 'lobby' || race.phase === 'loading' ? 0 : 1;
        race.checkpoint[seat] = race.place[seat] = 0;
        race.knockUntil[seat] = race.hitAfter[seat] = 0;
        race.revision += 1;
        if (e !== 0 && race.spectator[seat])
          ctx.physics.teleport(
            e,
            options.spawns[seat][0],
            options.spawns[seat][1],
            options.spectatorSpawnZ,
          );
      }
      if (e !== 0) {
        count += 1;
        ready += race.ready[seat];
        if (!race.spectator[seat] && race.place[seat] === 0) unfinished += 1;
      }
    }
    const requests = ctx.net.messages(Ready);
    for (const request of requests) {
      const seat = request.player;
      if (
        seat < 0 ||
        seat >= MAX_PLAYERS ||
        race.entity[seat] === 0 ||
        (race.phase !== 'lobby' && race.phase !== 'loading')
      )
        continue;
      ready -= race.ready[seat];
      race.ready[seat] = race.ready[seat] ? 0 : 1;
      ready += race.ready[seat];
      emit(seat, race.ready[seat] ? 'readyOn' : 'readyOff');
      race.revision += 1;
    }
    let loaded = 0;
    for (const request of ctx.net.messages(Loaded)) {
      const seat = request.player;
      if (
        race.phase !== 'loading' ||
        request.payload.round !== race.round ||
        seat < 0 ||
        seat >= MAX_PLAYERS ||
        race.entity[seat] === 0 ||
        race.spectator[seat] ||
        !race.ready[seat] ||
        race.loaded[seat]
      )
        continue;
      race.loaded[seat] = 1;
      race.revision += 1;
    }
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1)
      if (race.entity[seat] !== 0 && !race.spectator[seat] && race.ready[seat])
        loaded += race.loaded[seat];
    const allReady =
      count > 0 &&
      ready === count &&
      count >= (ctx.net.soloRoom ? options.soloMinPlayers : options.minPlayers);
    if (race.phase === 'loading' && !allReady) phase(ctx, 'lobby');
    else if (race.phase === 'lobby' && allReady) {
      race.round += 1;
      race.loaded.fill(0);
      phase(ctx, 'loading');
    } else if (
      race.phase === 'loading' &&
      (loaded === count || ctx.elapsed - race.since >= options.loadingSeconds)
    )
      phase(ctx, 'countdown');
    else if (race.phase === 'countdown' && ctx.elapsed - race.since >= options.countdownSeconds) {
      for (let seat = 0; seat < MAX_PLAYERS; seat += 1)
        if (race.entity[seat] !== 0) emit(seat, 'go');
      phase(ctx, 'racing');
    } else if (
      race.phase === 'racing' &&
      (unfinished === 0 ||
        ctx.elapsed - race.since >= options.limitSeconds ||
        (race.first >= 0 && ctx.elapsed - race.first >= options.afterFirstSeconds))
    )
      phase(ctx, 'results');
    else if (race.phase === 'results' && ctx.elapsed - race.since >= options.resultsSeconds) {
      race.place.fill(0);
      race.checkpoint.fill(0);
      race.ready.fill(0);
      race.loaded.fill(0);
      race.spectator.fill(0);
      race.next = 1;
      race.first = -1;
      for (let seat = 0; seat < MAX_PLAYERS; seat += 1)
        if (race.entity[seat] !== 0) privateState.respawn(ctx, seat, true);
      phase(ctx, 'lobby');
    }
    if (race.phase === 'countdown') {
      const tick = Math.floor(ctx.elapsed - race.since - options.cardSeconds);
      if (tick >= 0 && tick !== lastTick) {
        lastTick = tick;
        for (let seat = 0; seat < MAX_PLAYERS; seat += 1)
          if (race.entity[seat] !== 0) emit(seat, 'tick');
      }
    }
    ctx.net.setPhase(race.phase);
    syncFreeze(ctx);
  }
  /**
   *
   */
  function init(): void {
    race.phase = 'lobby';
    race.round = 0;
    race.loaded.fill(0);
    race.ready.fill(0);
    race.spectator.fill(0);
    race.since = 0;
    race.first = -1;
    race.next = 1;
    race.revision = 0;
    race.entity.fill(0);
    race.checkpoint.fill(0);
    race.place.fill(0);
    race.knockUntil.fill(0);
    race.hitAfter.fill(0);
    race.knockX.fill(0);
    race.knockZ.fill(0);
    frozen.fill(1);
    sent.fill(-1);
    lastTick = -1;
    for (const history of sounds) {
      history.sequence = 0;
      for (const event of history.events) {
        event.sequence = 0;
        event.sound = 'click';
      }
    }
  }
  /**
   *
   * @param seat The seat index.
   */
  function forgetFreeze(seat: number): void {
    sent[seat] = -1;
  }
  /**
   * Send only changes, including a new seat's initial freeze.
   *
   * @param ctx The current guest context.
   */
  function syncFreeze(ctx: GameContext): void {
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1) {
      if (race.entity[seat] === 0) {
        sent[seat] = -1;
        continue;
      }
      frozen[seat] =
        race.spectator[seat] ||
        (race.phase !== 'lobby' && race.phase !== 'racing') ||
        (privateState.freezeFinishers && race.place[seat] > 0)
          ? 1
          : 0;
      if (sent[seat] === frozen[seat]) continue;
      sent[seat] = frozen[seat];
      payload.frozen = frozen[seat] === 1;
      ctx.net.send(Freeze, payload, targets[seat]);
    }
  }

  const module = { init, system, state: race };
  internals.set(module, privateState);
  return module;
}

describeModule({
  name: 'createMatchModule',
  category: 'match',
  description:
    'All-ready lobby/loading/countdown/racing/results match flow, fixed seats, late-join spectators and freeze messages. No movement or checkpoint/finish detection.',
  aliases: ['round', 'countdown', 'match flow', 'ready', 'lobby'],
  options: {
    maxPlayers: {
      type: 'number',
      description: 'Fixed seat capacity.',
      min: 1,
      max: 255,
    },
    history: {
      type: 'number',
      description: 'Per-seat sound history capacity.',
      min: 1,
    },
    spawns: {
      type: 'array',
      description: 'Seat-start XYZ; at least maxPlayers.',
      items: {
        type: 'array',
        description: 'XYZ tuple.',
        items: {
          type: 'number',
          description: 'Coordinate.',
        },
      },
    },
    start: {
      type: 'enum',
      description: 'Only all-ready.',
      values: ['all-ready'],
    },
    minPlayers: {
      type: 'number',
      description: 'Network player minimum.',
    },
    soloMinPlayers: {
      type: 'number',
      description: 'Solo player minimum.',
    },
    lateJoin: {
      type: 'enum',
      description: 'Late-join policy.',
      values: ['spectate-after-loading'],
    },
    spectatorSpawnZ: {
      type: 'number',
      description: 'Spectator Z; seat-spawn X/Y.',
    },
    loadingSeconds: {
      type: 'number',
      description: 'Loading timeout (seconds).',
    },
    cardSeconds: {
      type: 'number',
      description: 'Delay before tick cues (seconds).',
    },
    countdownSeconds: {
      type: 'number',
      description: 'Countdown seconds.',
    },
    limitSeconds: {
      type: 'number',
      description: 'Racing time limit (seconds).',
    },
    afterFirstSeconds: {
      type: 'number',
      description: 'Time after first finish (seconds).',
    },
    resultsSeconds: {
      type: 'number',
      description: 'Results seconds.',
    },
  },
  events: [
    {
      name: 'readyOn',
      description: 'Per-seat sound when ready is enabled.',
    },
    {
      name: 'readyOff',
      description: 'Per-seat sound when ready is disabled.',
    },
    {
      name: 'tick',
      description: 'Per-seat countdown tick sound.',
    },
    {
      name: 'go',
      description: 'Per-seat racing-start sound.',
    },
  ],
  example:
    "import { createMatchModule, type MatchModuleOptions } from 'gameable';\nconst configure = (options: MatchModuleOptions) => createMatchModule(options);\nconsole.log(configure);",
});
