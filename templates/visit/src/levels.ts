/**
 * The lighter levels of a published character and which device shows which: the lookup's `levels` map
 * read, read again the moment a view is entered (the 256 and 128 are made after Publish and arrive later; nothing
 * pushes them), and the device rule. Pure functions, tested in tests/visit.test.ts; `src/xr.ts` wires them.
 */
import { readLevels, type VisitConfig } from './visit';

/**
 * Read the lookup again, fresh (`cache: 'no-store'`), for the levels it names now: the 256 and 128
 * are made after Publish and arrive later; a page opened in that gap saw "512" alone. One small
 * request, at the moment a person enters a view; never before.
 *
 * @param lookup The lookup's address (`VisitConfig.lookup`), or null for a page with none.
 * @param fetcher The fetch to use (a test's stand-in).
 * @param href The page's address.
 * @param base Vite's BASE_URL.
 * @returns The levels named now, or null when there is no lookup or it did not answer (the page
 *   keeps the levels it has).
 */
export async function refreshLevels(
  lookup: string | null,
  fetcher: typeof fetch = fetch,
  href?: string,
  base?: string,
): Promise<Record<string, string> | null> {
  if (lookup === null) return null;
  try {
    const response = await fetcher(lookup, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return null;
    const doc = (await response.json()) as { levels?: unknown };
    return readLevels(doc.levels, new URL(href ?? location.href), base ?? import.meta.env.BASE_URL);
  } catch {
    return null;
  }
}

/** The kind of device a page runs on, as `gameable/xr/support`'s `deviceKind` names it. */
export type LevelDevice = 'computer' | 'phone' | 'headset';

/** Which level a device shows, decided from the lookup's map (never by rule from another address). */
export interface LevelPlan {
  /** The package to show, or null for a computer (which loads as it always did). */
  start: string | null;
  /** Its name (`"256"`), or `'package'` when the only package is the full one or `level`. */
  startName: string;
  /**
   * The level a headset steps up to once its frames hold steady (the 256 above a 128 start), or
   * null: never above 256 by itself.
   */
  stepUp: string | null;
  /** True when the device has one package alone (no lighter level): the lightest drawing settings. */
  single: boolean;
  /** The names present, lightest first. */
  names: string[];
}

/**
 * The device rule (the template's README has the last word): a computer as before; a phone
 * 256 when there, else `level`, else the full one (a Pixel spent 20 to 40 ms a pass sorting the 512's
 * 146,657 points); a headset the lightest level there and a step up to 256 after its frames hold,
 * never above 256 by itself.
 *
 * @param device The device kind.
 * @param config The addresses the page has: the full package, `level`, the `levels` map.
 * @returns The plan.
 */
export function levelPlan(
  device: LevelDevice,
  config: Pick<VisitConfig, 'character' | 'level' | 'levels'>,
): LevelPlan {
  const levels = config.levels;
  const names = Object.keys(levels)
    .filter((n) => /^\d+$/.test(n))
    .sort((a, b) => Number(a) - Number(b));
  const only = (): LevelPlan => {
    const start = config.level ?? levels['512'] ?? config.character;
    return { start, startName: 'package', stepUp: null, single: true, names };
  };
  if (device === 'computer')
    return { start: null, startName: 'package', stepUp: null, single: false, names };
  if (device === 'phone') {
    if (levels['256'] !== undefined)
      return { start: levels['256'], startName: '256', stepUp: null, single: false, names };
    return only();
  }
  // a headset: the lightest of 128 and 256, then up to 256; nothing lighter than 512 yet (a page
  // opened before the lighter levels were made, a small headset included): the one package it has
  const lightest = ['128', '256'].find((n) => levels[n] !== undefined);
  if (lightest === undefined) return only();
  return {
    start: levels[lightest],
    startName: lightest,
    stepUp: lightest === '128' && levels['256'] !== undefined ? levels['256'] : null,
    single: false,
    names,
  };
}

/**
 * The plan for a view about to start: the lookup read again now (`refreshLevels`), its levels
 * over the page's, then `levelPlan`. A lookup that does not answer leaves the page's levels.
 *
 * @param device The device kind.
 * @param config What the page has.
 * @param options The fetch to use, and the page's address and base.
 * @returns The plan, and the levels it was made from.
 */
export async function levelsAtEntry(
  device: LevelDevice,
  config: Pick<VisitConfig, 'character' | 'level' | 'levels' | 'lookup'>,
  options: { fetcher?: typeof fetch; href?: string; base?: string } = {},
): Promise<{ plan: LevelPlan; levels: Record<string, string>; refreshed: boolean }> {
  const fresh = await refreshLevels(config.lookup, options.fetcher, options.href, options.base);
  const levels = fresh ?? config.levels;
  return { plan: levelPlan(device, { ...config, levels }), levels, refreshed: fresh !== null };
}
