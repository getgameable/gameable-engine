/**
 * Shadow sources: hand-placed, hand-aimed points a place's shadows fall from.
 *
 * A capture already holds the light that lit it. A shadow source adds none: it only lets what
 * stands in the place (avatars' rig meshes, meshes given to `addCaster`) darken the place's own
 * gaussians, as if they blocked the light already there. The bake editor places them and writes
 * `<name>.shadows.json`; an `assets.json` splat entry names it (`"shadowSources"`), and the
 * splat module and the character shadows take it from there.
 */

/** A point or a direction, `[x, y, z]`. */
export type ShadowVec3 = readonly [number, number, number];

/**
 * One shadow source, in the splat's own (object) space, so a place moved in a game takes its
 * sources with it.
 */
export type SplatShadowSource =
  | {
      /** A cone from a point, as from a lamp with a shade. */
      readonly type: 'spot';
      readonly position: ShadowVec3;
      /** Where the cone points (normalised on read). */
      readonly direction: ShadowVec3;
      /**
       * The cone's half-angle, radians, above 0 and below π/2. A depth map covers at most 1.48
       * (about 85°), so a wider cone shades as one of 1.48.
       */
      readonly angle: number;
      /** How far it shades, object units. */
      readonly range: number;
      /** 0 a crisp edge, 1 the widest blur. */
      readonly softness: number;
      /** How dark full shadow is, 0 to 1. */
      readonly strength: number;
    }
  | {
      /** Parallel shadows along one direction, as from the sun, over what stands in the place. */
      readonly type: 'sun';
      /** The way the shadows fall: from the sky toward the ground (normalised on read). */
      readonly direction: ShadowVec3;
      readonly softness: number;
      readonly strength: number;
    }
  | {
      /** Every way from a point, as from a bare bulb. */
      readonly type: 'point';
      readonly position: ShadowVec3;
      readonly range: number;
      readonly softness: number;
      readonly strength: number;
    };

/** A `.shadows.json` file. */
export interface SplatShadowSources {
  readonly version: 1;
  readonly sources: readonly SplatShadowSource[];
}

/** At most this many sources in one file. */
export const MAX_SHADOW_SOURCES = 8;
/** At most this many depth-map tiles over all sources: a spot or a sun takes 1, a point 6. */
export const MAX_SHADOW_TILES = 16;

/**
 * How many depth-map tiles a source takes.
 *
 * @param source The source.
 * @returns 6 for a point, 1 otherwise.
 */
export function shadowSourceTiles(source: Pick<SplatShadowSource, 'type'>): number {
  return source.type === 'point' ? 6 : 1;
}

/**
 * A finite number in a range, or a `RangeError` naming where it was.
 *
 * @param path Where it is in the file.
 * @param value The value.
 * @param min Least.
 * @param max Most.
 * @param open Whether `min` itself is refused.
 * @returns The number.
 */
function numberIn(path: string, value: unknown, min: number, max: number, open = false): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value > max ||
    value < min ||
    (open && value === min)
  )
    throw new RangeError(
      `${path} must be a number ${open ? 'above' : 'from'} ${String(min)} to ${String(max)}`,
    );
  return value;
}

/**
 * A finite `[x, y, z]`, or a `RangeError`.
 *
 * @param path Where it is in the file.
 * @param value The value.
 * @param unit Normalise it, refusing a zero length.
 * @returns The triple.
 */
function vec3(path: string, value: unknown, unit = false): ShadowVec3 {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some((v) => typeof v !== 'number' || !Number.isFinite(v))
  )
    throw new RangeError(`${path} must be three finite numbers`);
  const [x, y, z] = value as number[];
  if (!unit) return [x, y, z];
  const length = Math.hypot(x, y, z);
  if (!(length > 1e-9)) throw new RangeError(`${path} must not be zero`);
  return [x / length, y / length, z / length];
}

/**
 * Check one source and return it in its plain form (directions normalised, unknown fields dropped).
 *
 * @param path Where it is in the file.
 * @param value The value.
 * @returns The source.
 */
function checkSource(path: string, value: unknown): SplatShadowSource {
  if (typeof value !== 'object' || value === null)
    throw new RangeError(`${path} must be an object`);
  const v = value as Record<string, unknown>;
  const softness = numberIn(`${path}.softness`, v.softness, 0, 1);
  const strength = numberIn(`${path}.strength`, v.strength, 0, 1);
  switch (v.type) {
    case 'spot':
      return {
        type: 'spot',
        position: vec3(`${path}.position`, v.position),
        direction: vec3(`${path}.direction`, v.direction, true),
        angle: numberIn(`${path}.angle`, v.angle, 0, Math.PI / 2 - 1e-3, true),
        range: numberIn(`${path}.range`, v.range, 0, Number.MAX_VALUE, true),
        softness,
        strength,
      };
    case 'sun':
      return {
        type: 'sun',
        direction: vec3(`${path}.direction`, v.direction, true),
        softness,
        strength,
      };
    case 'point':
      return {
        type: 'point',
        position: vec3(`${path}.position`, v.position),
        range: numberIn(`${path}.range`, v.range, 0, Number.MAX_VALUE, true),
        softness,
        strength,
      };
    default:
      throw new RangeError(`${path}.type must be "spot", "sun" or "point"`);
  }
}

/**
 * Check a list of shadow sources: each one's fields, and that they fit the depth map (at most
 * {@link MAX_SHADOW_SOURCES} sources and {@link MAX_SHADOW_TILES} tiles).
 *
 * @param sources The sources.
 * @param path Where they are, for the error.
 * @returns The sources in their plain form (directions normalised).
 * @throws {RangeError} When one is out of range, or there are too many.
 */
export function checkShadowSources(sources: unknown, path = 'sources'): SplatShadowSource[] {
  if (!Array.isArray(sources)) throw new RangeError(`${path} must be an array`);
  if (sources.length > MAX_SHADOW_SOURCES)
    throw new RangeError(
      `${path} has ${String(sources.length)} shadow sources; at most ${String(MAX_SHADOW_SOURCES)}`,
    );
  const checked = sources.map((source, i) => checkSource(`${path}[${String(i)}]`, source));
  const tiles = checked.reduce((sum, source) => sum + shadowSourceTiles(source), 0);
  if (tiles > MAX_SHADOW_TILES)
    throw new RangeError(
      `${path} needs ${String(tiles)} depth-map tiles (a point takes 6, a spot or sun 1); at most ${String(MAX_SHADOW_TILES)}`,
    );
  return checked;
}

/**
 * Read a `.shadows.json` file.
 *
 * @param json The file's text (a string), or its parsed value.
 * @returns The sources.
 * @throws {RangeError} When it is not a version 1 shadow-sources file, or a source is out of range.
 *
 * @example
 * ```ts
 * import { readShadowSources } from 'gameable/splat';
 *
 * const file = readShadowSources(await (await fetch('assets/basement.shadows.json')).text());
 * console.log(`${file.sources.length} shadow sources`);
 * ```
 */
export function readShadowSources(json: unknown): SplatShadowSources {
  let value: unknown = json;
  if (typeof json === 'string') {
    try {
      value = JSON.parse(json);
    } catch (cause) {
      throw new RangeError(`not JSON: ${String(cause)}`, { cause });
    }
  }
  if (typeof value !== 'object' || value === null)
    throw new RangeError('a shadow-sources file is an object');
  const file = value as Record<string, unknown>;
  if (file.version !== 1) throw new RangeError('version must be 1');
  return { version: 1, sources: checkShadowSources(file.sources) };
}

/**
 * Write a `.shadows.json` file.
 *
 * @param sources The sources, checked as {@link readShadowSources} checks them.
 * @returns The file's text.
 * @throws {RangeError} When a source is out of range, or there are too many.
 *
 * @example
 * ```ts
 * import { writeShadowSources } from 'gameable/splat';
 *
 * const text = writeShadowSources([
 *   { type: 'spot', position: [0, 3, 0], direction: [0, -1, 0], angle: 0.6, range: 8, softness: 0.3, strength: 0.6 },
 * ]);
 * ```
 */
export function writeShadowSources(sources: readonly SplatShadowSource[]): string {
  const file: SplatShadowSources = { version: 1, sources: checkShadowSources(sources) };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Where `createSplatObject` keeps an object's sources. */
const SOURCES_KEY = 'gameableShadowSources';

/**
 * The shadow sources a splat object came with (its `assets.json` entry's `shadowSources`), or
 * none.
 *
 * @param object A splat object.
 * @returns The sources, in its object space; empty when it has none.
 *
 * @example
 * ```ts
 * import { shadowSourcesOf } from 'gameable/splat';
 *
 * const place = engine.get('splat').add(engine.assets.get('basement'));
 * shadows.addPlace(place, { sources: shadowSourcesOf(place) });
 * ```
 */
export function shadowSourcesOf(object: {
  userData: Record<string, unknown>;
}): readonly SplatShadowSource[] {
  const sources = object.userData[SOURCES_KEY];
  return Array.isArray(sources) ? (sources as SplatShadowSource[]) : [];
}

/**
 * Keep shadow sources on a splat object, for {@link shadowSourcesOf}.
 *
 * @param object A splat object.
 * @param sources The sources, or empty for none.
 */
export function setShadowSourcesOf(
  object: { userData: Record<string, unknown> },
  sources: readonly SplatShadowSource[],
): void {
  object.userData[SOURCES_KEY] = sources.length === 0 ? undefined : sources;
}
