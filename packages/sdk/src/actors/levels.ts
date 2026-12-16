/**
 * A game's levels: the level files it declares (`defineGame({ levels })`),
 * which one is loaded, and loading another during play.
 *
 * One level is loaded at a time. Loading the next destroys the current one's
 * actors with reason `levelUnload`, keeping players and session actors, then places the next
 * level's actors. A level's `place` says which world it plays in; the page
 * hears of a change through the `levels` part of the snapshot, and a sandbox
 * reloads the game on the level it asks for (`{"level": name}` in
 * `game-config.options`).
 */
import { afterLevelLoad } from '../gameplay/hooks';
import type { GameContext, GameDefinition } from '../defineGame';
import { registerGameplayPart } from '../gameplay/registry';
import { loadLevel, validateLevel, type LevelFile } from './level';
import { levelActorNames } from './levelNames';
import { entityExists, hasComponent, Player } from '../ecs';
import { destroyActor } from './lifecycle';
import { getActiveRuntime, requireRuntime } from '../state';
import { actorState, type ActorState } from './state';
import type { ActorHandle } from './types';

/** The name a bare `defineGame({ level })` is declared under. */
export const MAIN_LEVEL = 'main';

/**
 * `ctx.levels`: which levels the game has and which is loaded.
 *
 * @example
 * ```ts
 * import { levels, type LevelsFacade } from 'gameable';
 *
 * const facade: LevelsFacade = levels;
 * console.log(facade.names(), facade.current);
 * ```
 */
export interface LevelsFacade {
  /** The loaded level's name, or null when none is. */
  readonly current: string | null;
  /** Every declared level, in declaration order. */
  names(): readonly string[];
  /**
   * The world a level plays in.
   *
   * @param name A level; the loaded one when left out.
   * @returns Its `place`, or null when it has none.
   */
  place(name?: string): string | null;
  /**
   * Unload the loaded level, then place `name`'s actors.
   *
   * @param ctx The game context.
   * @param name A declared level.
   * @param options Require the first PlayerStart or a named arrival marker before teardown.
   * @returns The placed actors, as `loadLevel` returns them.
   * @throws {Error} When the destination or requested arrival is invalid.
   */
  load(
    ctx: GameContext,
    name: string,
    options?: { arrival?: string | true },
  ): { actors: ActorHandle[]; named: Record<string, ActorHandle> };
  /**
   * Destroy the loaded level's actors with reason `levelUnload`. Actors from
   * code are removed unless marked session.
   *
   * @param ctx The game context.
   */
  unload(ctx: GameContext): void;
}

/**
 * The levels a definition declares, `level` first as `main`, in declaration order.
 *
 * @param definition The game.
 * @returns Name to level file.
 * @example const declared = declaredLevels(definition);
 */
export function declaredLevels(definition: GameDefinition): Map<string, LevelFile> {
  const declared = new Map<string, LevelFile>();
  if (definition.level) declared.set(MAIN_LEVEL, definition.level);
  for (const [name, level] of Object.entries(definition.levels ?? {})) declared.set(name, level);
  return declared;
}

/**
 * How the page lights a run: its start level's `lighting` block, else the game's own
 * (`defineGame({ lighting })`), else none. The page reads it once, as it boots, as it reads the
 * start level's `place`.
 *
 * @param definition The game.
 * @param level The level the run starts on, when the page was told one (`?level=`); else
 *   `startLevel`, else the first declared.
 * @returns The block, or undefined for a page that adds no lights.
 * @example
 * ```ts
 * import { lightingOf } from 'gameable';
 * import game from './game';
 *
 * const lit = lightingOf(game, new URLSearchParams(location.search).get('level') ?? undefined);
 * ```
 */
export function lightingOf(definition: GameDefinition, level?: string): GameDefinition['lighting'] {
  const declared = declaredLevels(definition);
  let start: string | null = null;
  try {
    start = startLevelOf(level ? JSON.stringify({ level }) : undefined, definition, declared);
  } catch {
    // A level the game does not declare: the guest says so when it starts; light as the game.
  }
  return (start === null ? undefined : declared.get(start)?.lighting) ?? definition.lighting;
}

/**
 * The level a run starts on: `{"level": name}` in the init options, else
 * `startLevel`, else the first declared.
 *
 * @param options `game-config.options`, JSON or undefined.
 * @param definition The game.
 * @param declared What {@link declaredLevels} found.
 * @returns A declared level's name, or null when none is declared.
 * @throws {Error} When the options or `startLevel` name a level that is not declared.
 * @example const start = startLevelOf(config.options, definition, declaredLevels(definition));
 */
export function startLevelOf(
  options: string | undefined,
  definition: GameDefinition,
  declared: ReadonlyMap<string, LevelFile>,
): string | null {
  const asked = levelOption(options) ?? definition.startLevel;
  if (asked !== undefined) {
    if (!declared.has(asked))
      throw new Error(
        `level "${asked}" is not declared; the game has ${[...declared.keys()].map((n) => `"${n}"`).join(', ') || 'none'}`,
      );
    return asked;
  }
  const first = declared.keys().next();
  return first.done ? null : first.value;
}

/**
 * @param options The options JSON, if any.
 * @returns Its `level`, when it is a string.
 */
function levelOption(options: string | undefined): string | undefined {
  if (options === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(options) as unknown;
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const level = (parsed as { level?: unknown }).level;
  return typeof level === 'string' && level ? level : undefined;
}

/**
 * Tell the runtime which levels the game declares. `initGuest` does this
 * before loading the first.
 *
 * @param declared Name to level file, in order.
 * @example declareLevels(declaredLevels(definition));
 */
export function declareLevels(declared: ReadonlyMap<string, LevelFile>): void {
  const state = actorState().levels;
  state.declared.clear();
  for (const [name, level] of declared) state.declared.set(name, level);
  state.current = null;
}

/**
 * @returns The levels tables, or undefined outside a running guest.
 */
function tables(): ActorState['levels'] | undefined {
  return getActiveRuntime() === null ? undefined : actorState(false)?.levels;
}

/**
 * @param name A level's name.
 * @returns Its file.
 * @throws {Error} When it is not declared.
 */
function declared(name: string): LevelFile {
  const state = actorState().levels;
  const level = state.declared.get(name);
  if (!level)
    throw new Error(
      `level "${name}" is not declared; the game has ${[...state.declared.keys()].map((n) => `"${n}"`).join(', ') || 'none'}`,
    );
  return level;
}

/**
 * The levels facade, `ctx.levels`.
 *
 * @example
 * ```ts
 * import { defineGame, levels } from 'gameable';
 *
 * export default defineGame({
 *   levels: { start: startLevel, cave: caveLevel },
 *   systems: [(ctx) => { if (ctx.input.pressed('KeyN')) levels.load(ctx, 'cave'); }],
 * });
 * ```
 */
export const levels: LevelsFacade = {
  get current(): string | null {
    return tables()?.current ?? null;
  },
  names(): readonly string[] {
    return [...(tables()?.declared.keys() ?? [])];
  },
  place(name?: string): string | null {
    const state = tables();
    const which = name ?? state?.current ?? null;
    if (which === null) return null;
    return state?.declared.get(which)?.place ?? null;
  },
  load(ctx, name, options) {
    const level = validateLevel(declared(name));
    if (options?.arrival) {
      const names = levelActorNames(level);
      const entry =
        options.arrival === true
          ? level.actors.find((actor) => actor.class === 'PlayerStart')
          : level.actors[names.indexOf(options.arrival)];
      if (!entry || (entry.class !== 'PlayerStart' && entry.class !== 'TargetPoint'))
        throw new Error(`LevelDoor destination has no arrival start: ${String(options.arrival)}`);
    }
    const runtime = requireRuntime();
    const player = ctx.player;
    const seats = ctx.players.list;
    const entities = seats.map((seat) => seat.entity);
    this.unload(ctx);
    // Ending the old mode releases its controllers, but the kept pawns still
    // belong to their players when the new mode logs them in.
    if (player && entityExists(ctx.world, player)) runtime.player = player;
    for (let i = 0; i < seats.length; i++)
      if (entities[i] && seats[i].entity !== entities[i] && entityExists(ctx.world, entities[i]))
        seats[i].possess(entities[i]);
    const placed = loadLevel(ctx, level, { name });
    actorState().levels.current = name;
    for (const hook of afterLevelLoad) hook(ctx);
    return placed;
  },
  unload(ctx) {
    const state = actorState();
    const current = state.levels.current;
    if (current === null) return;
    // Reverse spawn order, so a child goes before what it was attached to.
    const placed = state.list.filter(
      (actor) =>
        actor.persist !== 'session' &&
        actor.entity !== ctx.player &&
        !hasComponent(ctx.world, actor.entity, Player) &&
        !ctx.players.list.some((player) => player.entity === actor.entity),
    );
    for (let i = placed.length - 1; i >= 0; i -= 1) destroyActor(ctx, placed[i], 'levelUnload');
    state.levels.current = null;
  },
};

/** What the snapshot's `levels` part carries. */
interface LevelsSnapshot {
  current: string | null;
  names: string[];
  place: string | null;
}

registerGameplayPart('levels', {
  reset() {
    const state = tables();
    if (state) state.current = null;
  },
  snapshot(): LevelsSnapshot | null {
    const state = tables();
    if (!state || state.declared.size === 0) return null;
    return {
      current: state.current,
      names: [...state.declared.keys()],
      place: state.current === null ? null : (state.declared.get(state.current)?.place ?? null),
    };
  },
  restore(value) {
    const state = actorState().levels;
    if (value === null || value === undefined) {
      state.current = null;
      return;
    }
    if (typeof value !== 'object') throw new Error('Invalid levels snapshot');
    const s = value as Partial<LevelsSnapshot>;
    if (s.current !== null && s.current !== undefined && typeof s.current !== 'string')
      throw new Error('Invalid levels snapshot');
    // The build declares the levels; the snapshot only says which was loaded.
    state.current = s.current ?? null;
  },
});
