/**
 * The `lighting` block of a game's `settings.json`: how the place, the characters and the meshes
 * are lit. It is read by the page (the play page, a template's `main.ts`), never by the guest;
 * the types live here so game code, the settings validator and the page agree on one shape.
 *
 * Everything is optional. A style sets the look; anything written beside it overrides the style's
 * own value.
 */

/**
 * A named look. Each sets the sun, the sky, the characters' fill and how much of the place's
 * captured light stays:
 *
 * - `captured`: the place as it was captured, no light added (the default).
 * - `daylight`: a high warm sun and a blue sky over most of the captured light.
 * - `golden-hour`: a low orange sun and a violet sky; long shadows.
 * - `overcast`: no sun, a bright grey sky; soft, flat light.
 * - `night`: a dim blue moon and a dark sky; lamps carry the scene.
 * - `studio`: a white key from the front-side and an even grey fill.
 * - `noir`: one hard white key and almost no fill; deep shadows.
 * - `neon`: no sun; a magenta and a cyan light from either side over a dark sky.
 */
export type LightingStyle =
  'captured' | 'daylight' | 'golden-hour' | 'overcast' | 'night' | 'studio' | 'noir' | 'neon';

/**
 * How much the lighting may cost: `high` turns everything on at its best, `low` keeps the frame
 * fast at lower fidelity, and `auto` (the default) decides each option from the player's device.
 */
export type LightingQuality = 'high' | 'auto' | 'low';

/**
 * A colour: `#rrggbb`, or one of the names `white`, `warm`, `cool`, `candle`, `moon`, `red`,
 * `orange`, `yellow`, `green`, `cyan`, `blue`, `purple`, `pink`, `magenta`.
 */
export type LightingColor = string;

/** A point in the world, metres: `[x, y, z]`. */
export type LightingPoint = readonly [number, number, number];

/** The far light. */
export interface LightingSunSettings {
  /** Its colour. */
  readonly color?: LightingColor;
  /** Its strength; the daylight style's is 2.1. */
  readonly intensity?: number;
  /** Degrees above the horizon, 0 to 90. */
  readonly elevation?: number;
  /** Degrees round from -z (the way the default camera looks), clockwise seen from above. */
  readonly azimuth?: number;
}

/** The light from all round: the sky above, the ground's bounce below. */
export interface LightingSkySettings {
  /** The colour from above. */
  readonly color?: LightingColor;
  /** The colour from below. */
  readonly ground?: LightingColor;
  /** Its strength; the daylight style's is 1.4. */
  readonly intensity?: number;
}

/**
 * A lamp: a bulb lights every way, a spot lights a cone. It stands at `at`, or `height` metres
 * above the thing `near` names.
 */
export interface LightingLampSettings {
  /** `bulb` (the default) or `spot`. */
  readonly kind?: 'bulb' | 'spot';
  /** Where it stands, world metres. */
  readonly at?: LightingPoint;
  /**
   * A thing of the world it stands over ("door", "the lamp"), as `world.find` reads words, or
   * `centre` for the middle of the place. Used when `at` is left out.
   */
  readonly near?: string;
  /** Metres above `near`'s point. Defaults to 1. */
  readonly height?: number;
  /** Where a spot points: a point, or a thing's name. Defaults to straight down. */
  readonly aim?: LightingPoint | string;
  /** Its colour. Defaults to the style's lamp colour. */
  readonly color?: LightingColor;
  /** Its strength: 1 (the default) is a room lamp's at half its range. */
  readonly intensity?: number;
  /** Metres it reaches. Defaults to 4. */
  readonly range?: number;
  /** A spot's cone, degrees from its middle to its edge, 1 to 85. Defaults to 30. */
  readonly cone?: number;
  /** It casts shadows: what stands near it darkens the place beyond. Defaults to false. */
  readonly shadows?: boolean;
  /** It flickers as a flame does. Defaults to false. */
  readonly flicker?: boolean;
}

/** How the place's own light is mixed with the light added. */
export interface LightingPlaceSettings {
  /** The share of the captured light kept, 0 to 1. */
  readonly captured?: number;
  /** How strongly the added lights (sun, sky, lamps) light the place, 0 to 2. */
  readonly relight?: number;
}

/** How exported splat characters take the light. */
export interface LightingCharacterSettings {
  /** How far light wraps past a surface's edge, 0 to 1. */
  readonly wrap?: number;
  /** The share of each character's stored colours kept unlit, 0 to 1. */
  readonly stored?: number;
  /**
   * Take the surrounding light from the place's light probe grid. The grid holds the captured
   * light at full strength, so this defaults to true only where the place keeps at least half of
   * it (`place.captured` 0.5 or more: captured, daylight, overcast, studio).
   */
  readonly probes?: boolean;
}

/** The shadows of characters and props. */
export interface LightingShadowSettings {
  /** A level, or `auto` for the lighting's quality. */
  readonly quality?: 'off' | 'contact' | 'simple' | 'soft' | 'auto';
  /** Splat props (asset ids from `assets.json`) that cast shadows too. */
  readonly casters?: readonly string[];
}

/**
 * The savings `quality: 'auto'` makes, each on unless set to false here. `high` makes none of
 * them and `low` makes them all; this block counts under `auto` only.
 */
export interface LightingAutoSettings {
  /**
   * Bake the lights into the place's gaussians once, and again only when the lights change,
   * instead of lighting every gaussian every frame. A place lit by a lamp that flickers stays live.
   * Defaults to true.
   */
  readonly bakePlace?: boolean;
  /**
   * Keep a fixed set of lamps in the scene (four bulbs and two spots, more in steps when a game
   * names more), the unused ones dark, so adding or taking away a lamp rebuilds no mesh's or
   * character's drawing. Each lamp costs every lit mesh a little each frame, used or not.
   * Defaults to true.
   */
  readonly lampSlots?: boolean;
}

/**
 * The `lighting` block of `settings.json`.
 *
 * @example
 * ```ts
 * import type { LightingSettings } from 'gameable';
 *
 * const lighting: LightingSettings = {
 *   style: 'night',
 *   quality: 'auto',
 *   lamps: [{ near: 'door', color: 'warm', shadows: true }],
 * };
 * console.log(lighting.style);
 * ```
 */
export interface LightingSettings {
  /** The look. Defaults to `captured`. */
  readonly style?: LightingStyle;
  /** What the lighting may cost. Defaults to `auto`. */
  readonly quality?: LightingQuality;
  /** The savings `auto` makes, each one taken away with false. */
  readonly auto?: LightingAutoSettings;
  /** The far light, or false for none. */
  readonly sun?: LightingSunSettings | false;
  /** The light from all round, or false for none. */
  readonly sky?: LightingSkySettings | false;
  /** Up to sixteen lamps, at most four of them spots. */
  readonly lamps?: readonly LightingLampSettings[];
  /** The place's mix of captured and added light. */
  readonly place?: LightingPlaceSettings;
  /** The exported characters' light, or false to draw them as stored. */
  readonly characters?: LightingCharacterSettings | false;
  /** The shadows. */
  readonly shadows?: LightingShadowSettings;
  /** Light triangle meshes from the place's light probe grid. Defaults to true. */
  readonly meshProbes?: boolean;
}
