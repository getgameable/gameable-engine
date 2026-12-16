/**
 * lifeSetting — the character's Life setting, as the studio's package carries it.
 *
 * The studio keeps one Life setting per character (`host.life` on its record) and writes it
 * into the package's `character.json` as `life` (how the character looks at the player).
 *
 * This file reads the setting and turns its words into the numbers the life layer runs
 * with. The tables are the studio's (`webapp/src/viewer/attention.ts` `FOLLOW` and
 * `LOOK_UP`, `webapp/src/studio/lifeSettings.ts` `LIFE_GAIN`); the package doc says to
 * change both sides together. Pure: no three, no DOM.
 */

/** How much of every small motion: Calm, Natural or Lively. */
export type LifeLevel = 'calm' | 'natural' | 'lively';
/** How far a part turns after a look. */
export type FollowAmount = 'less' | 'default' | 'more';
/** How often the character looks at the person. */
export type LookUp = 'rarely' | 'sometimes' | 'often';

/** One part of "Looks at you": on or off, and how far. */
export interface FollowPart {
  on: boolean;
  amount: FollowAmount;
}

/** The setting as the studio keeps it. */
export interface LifeSetting {
  /** Off: the character still speaks and does what it is asked; the small unasked things rest. */
  on: boolean;
  level: LifeLevel;
  /** How uneven the talking gestures are, 0 to 100. */
  variation: number;
  /** "Looks at you": the eyes, the head and the body turning toward what the character looks at. */
  follow: { eyes: FollowPart; head: FollowPart; body: FollowPart };
  lookUp: LookUp;
  /** Pitch in degrees needed to level the face at rest, positive for a face tipped down. */
  restPitch?: number;
  /** The eyes move at all toward what the character looks at. */
  eyes: boolean;
  /** The character blinks by itself now and then. */
  blink: boolean;
  /** How often the blinks come, as a multiplier on the 2 to 6 s the eyes wait (0.25 to 3). */
  blinkRate: number;
}

/** How often the character looks at the person, as scales on the glances' waits and holds. */
export interface LookUpScale {
  awayCool: number;
  awayHold: number;
  atCool: number;
  atHold: number;
}

/** The shares the life layer runs with, from the setting's words. */
export interface LookShares {
  /** Of what is left for the eyes after the head and the body: 1 = all the way. */
  eyes: number;
  /** Of the look, where the face points (the body's turn included), at liveliness 1. */
  head: number;
  /** Of the look's turn to the side, the upper body's, at liveliness 1. */
  body: number;
  /** Calm 0.6, Natural 1, Lively 1.4; 0 when the setting is off. */
  liveliness: number;
  lookUp: LookUpScale;
}

/** The studio's default: on, Natural, the eyes all the way, the head as it was, the body slightly. */
export const LIFE_DEFAULT: Readonly<LifeSetting> = Object.freeze({
  on: true,
  level: 'natural',
  variation: 50,
  follow: Object.freeze({
    eyes: Object.freeze({ on: true, amount: 'default' as const }),
    head: Object.freeze({ on: true, amount: 'default' as const }),
    body: Object.freeze({ on: true, amount: 'default' as const }),
  }),
  lookUp: 'sometimes',
  eyes: false,
  blink: false,
  blinkRate: 1,
});

/** The studio's `FOLLOW` table: each part's share by its amount. */
export const FOLLOW: Readonly<
  Record<'eyes' | 'head' | 'body', Readonly<Record<FollowAmount, number>>>
> = Object.freeze({
  eyes: Object.freeze({ less: 0.5, default: 1, more: 1.25 }),
  head: Object.freeze({ less: 0.33, default: 0.55, more: 0.715 }),
  body: Object.freeze({ less: 0.05, default: 0.1, more: 0.2 }),
});

/** The studio's `LOOK_UP` table: Sometimes is the glance table as written. */
export const LOOK_UP: Readonly<Record<LookUp, Readonly<LookUpScale>>> = Object.freeze({
  rarely: Object.freeze({ awayCool: 0.35, awayHold: 2.5, atCool: 2, atHold: 0.7 }),
  sometimes: Object.freeze({ awayCool: 1, awayHold: 1, atCool: 1, atHold: 1 }),
  often: Object.freeze({ awayCool: 2, awayHold: 0.6, atCool: 0.5, atHold: 1.5 }),
});

/** The studio's `LIFE_GAIN`: how much of everything, by level. */
export const LIFE_GAIN: Readonly<Record<LifeLevel, number>> = Object.freeze({
  calm: 0.6,
  natural: 1,
  lively: 1.4,
});

/** The blink rate's ends, as the studio's slider has them. */
export const BLINK_RATE_RANGE: readonly [number, number] = [0.25, 3];

const LEVELS: readonly LifeLevel[] = ['calm', 'natural', 'lively'];
const AMOUNTS: readonly FollowAmount[] = ['less', 'default', 'more'];
const LOOK_UPS: readonly LookUp[] = ['rarely', 'sometimes', 'often'];

const isRecord = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);
const oneOf = <T extends string>(v: unknown, of: readonly T[], or: T): T =>
  typeof v === 'string' && (of as readonly string[]).includes(v) ? (v as T) : or;
const bool = (v: unknown, or: boolean): boolean => (typeof v === 'boolean' ? v : or);

/**
 * Clamp a blink rate to the slider's range.
 *
 * @param r The candidate.
 * @returns A rate in `[0.25, 3]`, or 1 when the candidate is not a number.
 */
export function clampBlinkRate(r: unknown): number {
  const n = typeof r === 'number' && Number.isFinite(r) ? r : LIFE_DEFAULT.blinkRate;
  return Math.min(BLINK_RATE_RANGE[1], Math.max(BLINK_RATE_RANGE[0], n));
}

/**
 * Read a part of "Looks at you".
 *
 * @param raw The part as written.
 * @param base The default.
 * @returns The part.
 */
function readPart(raw: unknown, base: FollowPart): FollowPart {
  const p = isRecord(raw) ? raw : {};
  return { on: bool(p.on, base.on), amount: oneOf(p.amount, AMOUNTS, base.amount) };
}

/**
 * Read a package's `life` (or anything shaped like it) into a setting; what is missing or
 * not understood is the default's. A package with no `life` at all reads as the default:
 * the studio's package doc says a record without one gives the defaults.
 *
 * @param raw `character.json`'s `life`, or undefined.
 * @returns The setting.
 *
 * @example
 * ```ts
 * import { readLifeSetting } from 'gameable/animation';
 *
 * const life = readLifeSetting({ level: 'lively', blink: true, blinkRate: 2 });
 * console.log(life.level, life.blink, life.on); // 'lively' true true
 * ```
 */
export function readLifeSetting(raw: unknown): LifeSetting {
  const r = isRecord(raw) ? raw : {};
  const follow = isRecord(r.follow) ? r.follow : {};
  const variation =
    typeof r.variation === 'number' && Number.isFinite(r.variation)
      ? Math.round(Math.min(100, Math.max(0, r.variation)))
      : LIFE_DEFAULT.variation;
  return {
    on: bool(r.on, LIFE_DEFAULT.on),
    level: oneOf(r.level, LEVELS, LIFE_DEFAULT.level),
    variation,
    follow: {
      eyes: readPart(follow.eyes, LIFE_DEFAULT.follow.eyes),
      head: readPart(follow.head, LIFE_DEFAULT.follow.head),
      body: readPart(follow.body, LIFE_DEFAULT.follow.body),
    },
    lookUp: oneOf(r.lookUp, LOOK_UPS, LIFE_DEFAULT.lookUp),
    ...(typeof r.restPitch === 'number' && Number.isFinite(r.restPitch)
      ? { restPitch: Math.min(30, Math.max(-30, r.restPitch)) }
      : {}),
    eyes: bool(r.eyes, LIFE_DEFAULT.eyes),
    blink: bool(r.blink, LIFE_DEFAULT.blink),
    blinkRate: r.blinkRate === undefined ? LIFE_DEFAULT.blinkRate : clampBlinkRate(r.blinkRate),
  };
}

/**
 * The setting's words as the shares the life layer runs with (the studio's
 * `lookSharesOf`): a part switched off never turns toward anything, the eyes' share is 0
 * while the eyes' own switch is off, and liveliness is the level's gain (0 when off).
 *
 * @param s The setting.
 * @returns The shares.
 *
 * @example
 * ```ts
 * import { lookSharesOf, readLifeSetting } from 'gameable/animation';
 *
 * const shares = lookSharesOf(readLifeSetting(undefined));
 * console.log(shares.head, shares.body, shares.eyes); // 0.55 0.1 0
 * ```
 */
export function lookSharesOf(s: LifeSetting): LookShares {
  const f = s.follow;
  return {
    eyes: s.eyes && f.eyes.on ? FOLLOW.eyes[f.eyes.amount] : 0,
    head: f.head.on ? FOLLOW.head[f.head.amount] : 0,
    body: f.body.on ? FOLLOW.body[f.body.amount] : 0,
    liveliness: s.on ? LIFE_GAIN[s.level] : 0,
    lookUp: LOOK_UP[s.lookUp],
  };
}

/**
 * The blink runtime's timings for a setting: null when the setting says the character does
 * not blink (then there is no blink of its own at all), else the studio's 2 to 6 s divided
 * by the rate.
 *
 * @param s The setting.
 * @returns `{ minInterval, maxInterval }` in seconds, or null for no blinks.
 *
 * @example
 * ```ts
 * import { blinkIntervalsOf, readLifeSetting } from 'gameable/animation';
 *
 * console.log(blinkIntervalsOf(readLifeSetting({ blink: true, blinkRate: 2 }))); // { minInterval: 1, maxInterval: 3 }
 * console.log(blinkIntervalsOf(readLifeSetting({ blink: false }))); // null
 * ```
 */
export function blinkIntervalsOf(
  s: LifeSetting,
): { minInterval: number; maxInterval: number } | null {
  if (!s.on || !s.blink) return null;
  const rate = clampBlinkRate(s.blinkRate);
  return { minInterval: 2 / rate, maxInterval: 6 / rate };
}
