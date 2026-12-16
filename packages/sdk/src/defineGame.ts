/**
 * `defineGame` — the declaration a game module default-exports.
 *
 * The declarative fields (`world`, `player`, `spawns`) are sugar over built-in
 * systems that run in a fixed order before any user system, so two games that
 * declare the same thing behave identically. Anything the declarative layer
 * cannot express is a plain `System`.
 */
import './actors/save';
import type { ActionDecl } from './actions';
import type { LevelFile } from './actors/level';
import type { LevelsFacade } from './actors/levels';
import { gameplayParts } from './gameplay/registry';
import type { FeatureSpec } from './features';
import type { LightingSettings } from './lightingSettings';
import type { PrefabDef } from './prefab';
import type { Rng } from './rng';
import type { audio } from './audio';
import type { music } from './music';
import type { vfx } from './vfx';
import type { camera } from './camera';
import type { character } from './character';
import type { hud } from './hud';
import type { ui } from './ui/ui';
import type { input } from './input';
import type { physics } from './physics';
import type { DataFacade } from './data';
import type { NetFacade, PlayerHandle, Players, SidedSystem } from './net';
import type { Contact, GameConfig, GameEvent, Quat, Vec3 } from './types';

/**
 * Everything a system can reach.
 *
 * The same object is handed to every system on every frame — it is mutated in
 * place, never rebuilt, so never retain it or destructure `frame` outside the
 * call.
 */
export interface GameContext {
  /** The bitecs world, for `query` and `addComponent`. */
  readonly world: object;
  /** Monotonic fixed-step counter, starting at 0. */
  readonly frame: number;
  /** Fixed timestep in seconds. */
  readonly dt: number;
  /** Simulated seconds since `init`. */
  readonly elapsed: number;
  /** The seeded generator. Never `Math.random`. */
  readonly rng: Rng;
  /** Keyboard, mouse and gamepad. */
  readonly input: typeof input;
  /** Physics queries and body commands. */
  readonly physics: typeof physics;
  /** The camera record for this frame. */
  readonly camera: typeof camera;
  /** The HUD model. */
  readonly hud: typeof hud;
  /** The levels: `names()`, `current`, `load(ctx, name)`. */
  readonly levels: LevelsFacade;
  /** Named pause owners; release from the host page while simulation is stopped. */
  readonly pause: {
    push(reason: string): void;
    pop(reason: string): void;
    reasons(): readonly string[];
  };
  /** The game's UI. */
  readonly ui: typeof ui;
  /** Sound playback. */
  readonly audio: typeof audio;
  /** Music and the beat. */
  readonly music: typeof music;
  /** Effects and post. */
  readonly vfx: typeof vfx;
  /** Splat characters. */
  readonly character: typeof character;
  /** Contacts reported since the previous tick. */
  readonly contacts: readonly Contact[];
  /** Host-side occurrences since the previous tick, in order. */
  readonly events: readonly GameEvent[];
  /** True after the page's `start` event, until init; use to gate gameplay. */
  readonly started: boolean;
  /** Players by id; `host`, and `list` in id order. Solo uses seat 0. */
  readonly players: Players;
  /** This page's player on a client; `null` on the authority and in solo. */
  readonly localPlayer: PlayerHandle | null;
  /** Where this guest runs, game messages in and out, and local-only commands. */
  readonly net: NetFacade;
  /** Saved player/game documents and trades. Only the authority writes. */
  readonly data: DataFacade;
  /** The entity the `player` block spawned in a single-player game, or 0; in a room, `playerEntity(id)`. */
  readonly player: number;
  /** The `rules` object from `defineGame`, verbatim. */
  readonly rules: Readonly<Record<string, unknown>>;
  /** The `init` config. */
  readonly config: GameConfig;
  /** Instantiate a prefab. */
  spawn(def: PrefabDef, position: Vec3, rotation?: Quat): number;
  /** Destroy an entity and its body. */
  despawn(entity: number): void;
  /** Resolve a manifest string id to a handle, cached. */
  assetId(name: string): number;
  /** A room player's spawned entity, or 0. */
  playerEntity(id: number): number;
}

/**
 * A system: one plain function, run once per fixed step. In `systems` it may
 * also be a `SidedSystem`, `{ run, on }`, that says where it runs.
 */
export type System = (ctx: GameContext) => void;

/** World-level settings. */
export interface WorldSpec {
  /** Gravity (m/s²) for entities with `Velocity` but no `RigidBody`; bodies take the physics world's. */
  gravity?: number | readonly number[];
  /** Entity ceiling. Sizes the built-in arrays. Default 4096. */
  maxEntities?: number;
}

/**
 * Where `definition.player` spawns each seat: one point `[x, y, z]` for
 * everyone, a list of points (seat `i` takes `list[i % list.length]`), or a
 * function of the seat. A single-player game spawns seat 0.
 *
 * The function runs on the authority at the seat's join, inside the step, so
 * it must be deterministic: read only the seat, `ctx.rules`, `ctx.rng` and the
 * world, never the clock or `Math.random`. It runs before `ctx.players` is
 * updated for the step, so read the seat: the map still holds the previous
 * step's players.
 *
 * @example
 * ```ts
 * const corners: PlayerSpawn = [[-8, 0, -8], [8, 0, -8], [8, 0, 8], [-8, 0, 8]];
 * export default defineGame({ player: { prefab: Hero, spawn: corners } });
 * ```
 */
export type PlayerSpawn =
  readonly number[] | readonly (readonly number[])[] | ((seat: number, ctx: GameContext) => Vec3);

/** The declarative player block. */
export interface PlayerSpec {
  /** Prefab to spawn for the player. */
  prefab?: PrefabDef;
  /** Character asset id for a seat, overriding the prefab's character. */
  character?: (seat: number) => string;
  /** Where each seat spawns; see {@link PlayerSpawn}. Default `[0, 0, 0]`. */
  spawn?: PlayerSpawn | MarkerSpawn;
  /** Which built-in camera rig to drive. */
  camera?: 'firstPerson' | 'thirdPerson';
  /** First-person eye height, metres. Default 1.7. */
  eyeHeight?: number;
  /** Third-person boom length, metres. Default 4. */
  distance?: number;
  /** Third-person height offset, metres. Default 1.6. */
  height?: number;
  /** Radians of look per pixel of mouse movement. Default 0.0025. */
  sensitivity?: number;
}

/** One entry of the declarative `spawns` list. */
export interface SpawnSpec {
  /** What to spawn. */
  prefab: PrefabDef;
  /** Where, `[x, y, z]`. */
  position: readonly number[];
  /** Rotation, `[x, y, z, w]`. Defaults to identity. */
  rotation?: readonly number[];
}

/** Everything a game declares. */
export interface GameSpec {
  /** Named device bindings, compiled at guest creation. */
  actions?: Record<string, ActionDecl>;
  /** Opt in to default match actors, an origin start and match HUD. */
  framework?: 'default';
  /** Save schema; migrate[n] upgrades version n - 1 to n. Omit for legacy JSON. */
  save?: { version: number; migrate?: Record<number, (data: unknown) => unknown> };
  /** Spawn caps; default 64 per step, 2048 live. */
  limits?: { spawnsPerStep?: number; actors?: number };
  /** Manifest string ids to resolve during `init` and cache. */
  assets?: readonly string[];
  /** Engine modules this game needs (`featuresOf`). */
  features?: FeatureSpec;
  /** World settings. */
  world?: WorldSpec;
  /** settings.json's `lighting` block. */
  lighting?: LightingSettings;
  /** Player and camera: spawned at solo init, or per room join on the authority. */
  player?: PlayerSpec;
  /** Level actors: the level `main`. */
  level?: LevelFile;
  /** Named levels, one at a time; `ctx.levels.load` switches. */
  levels?: Record<string, LevelFile>;
  /** Level `init` loads: options' `level`, else `main`, else the first. */
  startLevel?: string;
  /** Entities to create during `init`. */
  spawns?: readonly SpawnSpec[];
  /** Arbitrary tuning values, handed back as `ctx.rules`. */
  rules?: Record<string, unknown>;
  /** User systems, after the built-ins; `{ run, on }` picks where (default: authority when multiplayer). */
  systems?: readonly (System | SidedSystem)[];
  /** Extra setup, run after the declarative spawns. */
  init?: (ctx: GameContext) => void;
  /** One more system, after `systems`. */
  update?: (ctx: GameContext) => void;
  /** Called once before the guest is torn down. */
  shutdown?: (ctx: GameContext) => void;
  /** JSON state folded into `snapshot()`. */
  snapshot?: () => unknown;
  /** Read back what `snapshot` returned. */
  restore?: (state: unknown, options?: { crossBuild?: boolean }) => void;
}

/** A validated game declaration. */
export type GameDefinition = Readonly<GameSpec>;

/**
 * Declare a game.
 *
 * @param spec The declaration.
 * @returns The frozen definition, ready for `createGuest` or a build.
 *
 * @example
 * ```ts
 * import { defineGame, prefab } from 'gameable';
 *
 * const Player = prefab({
 *   body: { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' },
 * });
 *
 * export default defineGame({
 *   assets: ['arena'],
 *   world: { gravity: -9.81 },
 *   player: { prefab: Player, spawn: [0, 1, 0], camera: 'firstPerson' },
 *   systems: [(ctx) => { ctx.hud.set({ frame: ctx.frame }); }],
 * });
 * ```
 */
export function defineGame(spec: GameSpec): GameDefinition {
  if (spec.save && (!Number.isSafeInteger(spec.save.version) || spec.save.version < 1))
    throw new Error('save.version must be a positive integer');
  return Object.freeze({
    ...spec,
    snapshot() {
      const saved: Record<string, unknown> = {};
      let populated = false;
      for (const [name, part] of gameplayParts) {
        const value = part.snapshot();
        saved[name] = value;
        if (value !== null && value !== undefined) populated = true;
      }
      const user = spec.snapshot?.();
      return populated ? { __gameableActors: 1, ...saved, user } : user;
    },
    restore(state: unknown, options?: { crossBuild?: boolean }) {
      if (
        state &&
        typeof state === 'object' &&
        '__gameableActors' in state &&
        state.__gameableActors === 1 &&
        'actors' in state
      ) {
        const saved = state as Record<string, unknown>;
        for (const [name, part] of gameplayParts) part.restore(saved[name], options);
        spec.restore?.(saved.user);
      } else {
        for (const part of gameplayParts.values()) part.reset();
        spec.restore?.(state);
      }
    },
  });
}

/**
 * Spawn at a PlayerStart actor: `'playerStart'`, or `{ playerStart: tag }` to
 * prefer starts with that tag. Solo spawning then runs after `init`, so `init`
 * can place the starts; `ctx.player` is 0 during that `init`.
 */
export type MarkerSpawn = 'playerStart' | { playerStart: string };
