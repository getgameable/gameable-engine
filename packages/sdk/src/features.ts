/**
 * `features` — what optional engine modules a game declares it needs.
 *
 * The host reads this before the guest exists and loads exactly those
 * modules (see `resolveFeatures` in `gameable/core`). A feature that is
 * absent or `false` is not loaded and not downloaded.
 */
import type { PostSettings } from './vfx';
import type { GameDefinition } from './defineGame';

/** Options for the `multiplayer` feature. */
export interface MultiplayerOptions {
  /**
   * Seats in a room, ids `0..maxPlayers - 1`. Default 8. `roomSeats` reads
   * it, for the guest's player slots and for the room's door alike.
   */
  maxPlayers?: number;
  /** Transform rows per second sent to each player. Default 20. */
  sendHz?: number;
  /**
   * Predict each page's own character body: the page steps its own Jolt
   * world (the level's static colliders and the body its client guest adds
   * for its player) so the player moves on key-down, and the authority's
   * rows correct it. Default false. See the multiplayer concept page.
   */
  predict?: boolean;
}

/** Options for the `characters` feature. */
export interface CharactersOptions {
  /**
   * The movement system (exported characters moved by whole takes of a performer, their
   * feet held where they land): on by default. `false` turns it off for the game: every
   * character walks by the clips' blend, as before. An object keeps it on and sets how it
   * moves every character: whether the take carries the walker (`carry`, default true),
   * and the two dials, each 0 to 1, default 0.6 (`responsiveness`: how hard a character
   * follows what is asked; `naturalness`: how far it may leave its place to move as the
   * take does), what it stands on at rest (`standing`: `'own'`, the character's own captured
   * stance, the default; `'set'`, the takes' own standing) and whether the feet are held
   * (`footPlant`).
   */
  motion?:
    | false
    | {
        carry?: boolean;
        responsiveness?: number;
        naturalness?: number;
        standing?: 'set' | 'own';
        /**
         * How a walk is stood on the floor: `'middle'` (the default: by the middle of the
         * joints of the feet marked down), `'sole'` (on the character's own lowest sole
         * point of those feet) or `'bearing'` (on her lowest sole point, the toe's end too,
         * of every foot from the frame its sole is down to the frame its toes leave). Only
         * the height the hips are drawn at changes; left out, nothing does.
         */
        stand?: 'middle' | 'sole' | 'bearing';
        /**
         * How a move's ankle and toe turns are laid on a character's feet: `'performed'` (the
         * default: the performer's joint turns as they stand) or `'own'` (laid on the
         * character's own stand's sole, so a character made on a raised heel or in a shoe
         * rolls over its own sole as the performer does over his). Left out, nothing changes.
         */
        feet?: 'performed' | 'own';
        /**
         * How straight a leg the foot hold moves may be: `'bent'` (the default: never over
         * 0.995 of its length, which dips the hips about 4 mm once a walking step) or
         * `'performed'` (as straight as the move has the leg, and no straighter). Left out,
         * nothing changes.
         */
        legs?: 'bent' | 'performed';
        footPlant?: boolean;
        /**
         * The set every character starts on: `'shared'` (the engine's shared set alone: a
         * character's own takes are not laid over it), `'own'`, or a name the page gave a
         * set. Absent: a character's own takes laid over the shared set, part by part.
         */
        set?: string;
        /**
         * The pace of a turn on the spot, where the set marks its turns by pace: `'quick'`
         * (the default) or `'easy'` (unhurried: a character in a room).
         */
        turn?: 'quick' | 'easy';
        /**
         * Actions of the character's set (a hurdle, a jump: `character.do`). Off by default:
         * the default is standing, walking, running, starts, stops, turns and the foot hold.
         */
        actions?: boolean;
      };
}

/**
 * Options for particle effects and the page's base look.
 *
 * @example
 * ```ts
 * import type { VfxOptions } from 'gameable';
 * const options: VfxOptions = { post: { bloom: 0.5 } };
 * ```
 */
export interface VfxOptions {
  /** Base look applied before the guest runs, also received by late joiners. */
  post?: PostSettings;
}

/** The features a game may declare. A key that is `false` is the same as absent. */
export interface FeatureSpec {
  /** Particle effects and post processing, optionally with a declared base look. */
  vfx?: boolean | VfxOptions;
  /** The splat character bridge (`spawn-character` and friends). */
  characters?: boolean | CharactersOptions;
  /** Rooms, players and replication. */
  multiplayer?: boolean | MultiplayerOptions;
}

/** Declared features, normalised: every present feature has an options object. */
export type FeatureOptions = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/**
 * Normalise a game's `features` block.
 *
 * @param definition The `defineGame` result.
 * @returns A frozen table: feature name to its options; `true` becomes `{}`, `false` is dropped.
 *
 * @example
 * ```ts
 * import { defineGame, featuresOf } from 'gameable';
 *
 * const game = defineGame({ features: { characters: true, multiplayer: { maxPlayers: 6 } } });
 * console.log(featuresOf(game)); // { characters: {}, multiplayer: { maxPlayers: 6 } }
 * ```
 */
export function featuresOf(definition: GameDefinition): FeatureOptions {
  const out: Record<string, Readonly<Record<string, unknown>>> = {};
  const spec = (definition.features ?? {}) as Record<string, unknown>;
  for (const [name, value] of Object.entries(spec)) {
    if (value === false || value === undefined || value === null) continue;
    out[name] = Object.freeze(value === true ? {} : { ...(value as Record<string, unknown>) });
  }
  return Object.freeze(out);
}
