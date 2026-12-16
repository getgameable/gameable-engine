/**
 * What a character's package is: a level of its ladder (`<stem>_ogs512`, `_ogs256`, `_ogs128` beside the
 * build) or the build itself, and what a device may take. A game loads levels, never builds (Fight Lab on a
 * phone: two Full builds of 1.6 to 2.0 million points took 5.7 to 7.9 GB and the phone dropped
 * the page). The loader says the level in its first line and, on a phone or a headset, refuses a package
 * that is not a level it can hold; no option turns that off.
 */
import { deviceHere, type DeviceKind } from '@gameable/core';

/**
 * The level names a character's ladder has, heaviest first; `_phone` is the kit's phone copy (the 512 level
 * packed for a phone: Hollow Reign's `ari_phone`, 130,993 points), which the kit's pages load by that name.
 */
export const LEVEL_NAMES = ['_ogs512', '_ogs256', '_ogs128', '_phone'] as const;

/** One of the ladder's level names. */
export type LevelName = (typeof LEVEL_NAMES)[number];

/** The most points a phone or a headset takes in one character's package: four characters at the 256 level. */
export const HANDHELD_POINTS_CAP = 262_144;

/** The level a phone or a headset is told to load instead. */
const HANDHELD_LEVEL: LevelName = '_ogs256';

/** What a loaded package is: its folder's name, its level name (null for a build), its points. */
export interface CharacterLevel {
  /** The package folder's name as addressed (`F22Elio_ogs256`; a hash for a published character). */
  readonly package: string;
  /** The level name the folder ends in, or null: a build, not a level. */
  readonly name: LevelName | null;
  /** The package's points (`character.json`'s `splatCount`). */
  readonly points: number;
}

/** What the loader does with a package on this device: a warning or a refusal, each with its line. */
export interface LevelVerdict {
  /** The reason in words, the same on every device. */
  readonly line: string;
  /** True on a phone or a headset: the package is not loaded. A computer loads it and says the line. */
  readonly refuse: boolean;
}

const withCommas = (n: number): string => n.toLocaleString('en-US');

/**
 * The package folder's name from the address of its `character.json` (the address where the fetch ended,
 * so a stable address that redirects names the version's folder).
 *
 * @param url The `character.json`'s address.
 * @returns The folder's name, or the file's own when there is none.
 */
function packageNameOf(url: string): string {
  let path: string;
  try {
    path = new URL(url, 'http://localhost/').pathname;
  } catch {
    path = url;
  }
  const parts = path.split('/').filter((p) => p !== '');
  if (parts.length === 0) return 'character';
  const last = parts[parts.length - 1];
  const folder = /\.json$/i.test(last) && parts.length > 1 ? parts[parts.length - 2] : last;
  try {
    return decodeURIComponent(folder);
  } catch {
    return folder;
  }
}

/**
 * What a package is, from where its `character.json` sits and how many points it declares.
 *
 * @param url The `character.json`'s address (where the fetch ended).
 * @param points The package's points (`splatCount`).
 * @returns The folder's name, its level name (null for a build) and the points.
 * @example
 * ```ts
 * import { levelOfPackage } from 'gameable/character';
 *
 * const level = levelOfPackage('https://play.test/chars/F22Elio_ogs256/character.json', 128_699);
 * console.log(level.name, level.points); // '_ogs256' 128699
 * ```
 */
export function levelOfPackage(url: string, points: number): CharacterLevel {
  const name = packageNameOf(url);
  const found = LEVEL_NAMES.find((level) => name.endsWith(level)) ?? null;
  return { package: name, name: found, points };
}

/**
 * The loader's first line for a character: who, how many points, which level (or that it is a build).
 *
 * @param who What the page calls the character (its manifest id), or the package folder's name.
 * @param level The package as read.
 * @returns The line.
 * @example
 * ```ts
 * import { levelLine, levelOfPackage } from 'gameable/character';
 *
 * console.log(levelLine('Elio', levelOfPackage('/c/F22Elio_ogs256/character.json', 128_699)));
 * // 'Elio: 128,699 points, the _ogs256 level'
 * ```
 */
export function levelLine(who: string, level: CharacterLevel): string {
  const points = `${withCommas(level.points)} points`;
  if (level.name === null) return `${who}: ${points}, a build (no level name on its folder ${level.package})`;
  if (level.name === '_phone') return `${who}: ${points}, the kit's phone copy (${level.package})`;
  return `${who}: ${points}, the ${level.name} level`;
}

/**
 * Whether a device may take a package: a phone or a headset refuses a package with more than
 * {@link HANDHELD_POINTS_CAP} points, a computer takes it and says the same line as a warning; a package with
 * no level name on its folder but within the cap is taken by every device and said (the kit's own games
 * name no level on some folders: a name is said, the points decide).
 *
 * @param who What the page calls the character.
 * @param level The package as read.
 * @param device The device the page runs on; the page's own when omitted.
 * @param insteadPoints The points of the `_ogs256` level beside the package, when known, for the line.
 * @returns Null when the package is a level any device takes; else the line and whether it is refused.
 * @example
 * ```ts
 * import { levelVerdict, levelOfPackage } from 'gameable/character';
 *
 * const build = levelOfPackage('/c/F22Elio/character.json', 1_735_813);
 * console.log(levelVerdict('Elio', build, 'phone', 128_699)?.line);
 * // 'Elio: 1,735,813 points is a build, not a level; on a phone load _ogs256 (128,699 points)'
 * console.log(levelVerdict('Elio', levelOfPackage('/c/F22Elio_ogs256/character.json', 128_699), 'phone')); // null
 * console.log(levelVerdict('Ari', levelOfPackage('/c/ari_phone/character.json', 130_993), 'phone')); // null
 * console.log(levelVerdict('Kael', levelOfPackage('/c/kael/character.json', 200_000), 'phone')?.refuse); // false
 * ```
 */
export function levelVerdict(
  who: string,
  level: CharacterLevel,
  device: DeviceKind = deviceHere(),
  insteadPoints: number | null = null,
): LevelVerdict | null {
  const build = level.name === null;
  const over = level.points > HANDHELD_POINTS_CAP;
  if (!build && !over) return null;
  if (!over) {
    // a build within the cap: every device takes it, and says what it is
    return {
      line:
        `${who}: ${withCommas(level.points)} points, a build (no level name on its folder ${level.package}), ` +
        `within ${withCommas(HANDHELD_POINTS_CAP)}, loaded`,
      refuse: false,
    };
  }
  const where = device === 'computer' ? 'a phone' : `a ${device}`;
  const instead = `on ${where} load ${HANDHELD_LEVEL}${
    insteadPoints === null ? '' : ` (${withCommas(insteadPoints)} points)`
  }`;
  const line =
    level.name === null
      ? `${who}: ${withCommas(level.points)} points is a build, not a level; ${instead}`
      : `${who}: ${withCommas(level.points)} points at ${level.name} is over ${where}'s ` +
        `${withCommas(HANDHELD_POINTS_CAP)}; ${instead}`;
  return { line, refuse: device !== 'computer' };
}

/**
 * Where the `_ogs256` level beside a package would sit: the package's folder with its level name swapped
 * (or added, for a build), `character.json` inside it.
 *
 * @param url The package's `character.json` address (where the fetch ended).
 * @param level The package as read.
 * @returns The sibling's `character.json` address, or null when the package is that level already.
 * @example
 * ```ts
 * import { levelOfPackage, siblingLevelUrl } from 'gameable/character';
 *
 * const build = levelOfPackage('https://play.test/c/F22Elio/character.json', 1_735_813);
 * console.log(siblingLevelUrl('https://play.test/c/F22Elio/character.json', build));
 * // 'https://play.test/c/F22Elio_ogs256/character.json'
 * ```
 */
export function siblingLevelUrl(url: string, level: CharacterLevel): string | null {
  if (level.name === HANDHELD_LEVEL) return null;
  let parsed: URL;
  try {
    parsed = new URL(url, 'http://localhost/');
  } catch {
    return null;
  }
  const parts = parsed.pathname.split('/');
  // the folder is the segment before the file
  const at = parts.length - 2;
  if (at < 0) return null;
  const stem = level.name === null ? level.package : level.package.slice(0, -level.name.length);
  parts[at] = encodeURIComponent(`${stem}${HANDHELD_LEVEL}`);
  parsed.pathname = parts.join('/');
  parsed.search = '';
  return parsed.href;
}
