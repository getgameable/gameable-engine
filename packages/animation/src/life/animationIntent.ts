/**
 * animationIntent — what the creator meant by the animations in a package.
 *
 * Characters are workshopped in the studio, animations included, so the export carries
 * the animation sets worked on there AND the intention:
 * "these are meant to be used; additional animations should keep their style", or no
 * animations included, and the game agent works on its own.
 *
 * The package says it in `character.json` as `animation` (proposed here; the studio's
 * export writes it):
 *
 * ```json
 * "animation": {
 *   "intent": "included",
 *   "clips": ["idle", "walk", "run", "wave", "Salute"],
 *   "style": "broad, slow, a soldier at ease",
 *   "life": { "idle": "idle", "glance": "Look about", "talk": "Talking, hands low" }
 * }
 * ```
 *
 * - `intent`: `included` = use these clips, they are the character's; `style` = the clips
 *   are the manner, new animations keep it; `none` = nothing is meant, the game is free.
 * - `clips`: which clips the intention covers, by name; absent, every clip of the
 *   package's own `clips.json`.
 * - `style`: one line about the manner, for a game agent making more.
 * - `life`: the package's own clips for the life's purposes, by name: the idle the
 *   character stands in (`idle` by default), a glance about, a talking manner. The core
 *   prefers a named clip to its own small motion for that purpose: a package's own idle
 *   is the idle; a package's glance clip is the glance.
 *
 * A package without `animation` says nothing (null): a game reads that as "no intention
 * carried", not as "none". Pure: no three.
 */

/** What the creator meant. */
export type AnimationIntentKind = 'included' | 'style' | 'none';

/** The intention, read. */
export interface AnimationIntent {
  intent: AnimationIntentKind;
  /** The clips the intention covers, by name. */
  clips: readonly string[];
  /** One line about the manner, or ''. */
  style: string;
  /** The package's own clips for the life's purposes, by purpose. */
  life: { idle: string; glance: string | null; talk: string | null };
}

const isRecord = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);
const KINDS: readonly AnimationIntentKind[] = ['included', 'style', 'none'];

/**
 * Read a package's `animation`. Absent, or without an `intent` the reader knows, null.
 *
 * @param raw `character.json`'s `animation`, or undefined.
 * @param ownClips The package's own clip names (`character.json`'s `clips`), the default cover.
 * @returns The intention, or null when the package carries none.
 *
 * @example
 * ```ts
 * import { readAnimationIntent } from 'gameable/animation';
 *
 * const a = readAnimationIntent({ intent: 'style', style: 'slow and broad' }, ['idle', 'walk']);
 * console.log(a?.intent, a?.clips, a?.life.idle); // 'style' ['idle', 'walk'] 'idle'
 * console.log(readAnimationIntent(undefined, [])); // null
 * ```
 */
export function readAnimationIntent(
  raw: unknown,
  ownClips: readonly string[],
): AnimationIntent | null {
  if (!isRecord(raw)) return null;
  const intent = raw.intent;
  if (typeof intent !== 'string' || !(KINDS as readonly string[]).includes(intent)) return null;
  const clips = Array.isArray(raw.clips)
    ? raw.clips.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : ownClips.slice();
  const life = isRecord(raw.life) ? raw.life : {};
  const name = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
  return {
    intent: intent as AnimationIntentKind,
    clips,
    style: typeof raw.style === 'string' ? raw.style.trim().slice(0, 400) : '',
    life: { idle: name(life.idle) ?? 'idle', glance: name(life.glance), talk: name(life.talk) },
  };
}
