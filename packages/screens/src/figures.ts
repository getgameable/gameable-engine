/**
 * The fighters' figures (their 3D characters, tens of megabytes each on the
 * wire): one loads the moment its fighter is picked, in the background; at
 * most `limit` stay in memory, the least recently picked let go; the ones a
 * screen needs now are never let go; and a fight starts only when every one
 * of its figures is in. (Always a loading screen while anything a screen
 * needs is still coming; never a stand-in; as fast as possible.)
 */

/** What the cache holds: anything that can be let go. */
export interface Figure {
  /** Let the figure go (its memory, its place in the scene). */
  dispose(): void;
}

/**
 * How a figure is loaded, by its key, with its bytes reported as they come.
 *
 * @example
 * ```ts
 * import type { LoadFigure } from 'gameable/screens';
 *
 * const load: LoadFigure<{ dispose(): void }> = async (key, onProgress) => {
 *   onProgress(1, 1);
 *   return { dispose: () => console.log('let go', key) };
 * };
 * console.log(typeof load); // 'function'
 * ```
 */
export type LoadFigure<V extends Figure> = (
  key: string,
  onProgress: (done: number, all: number) => void,
) => Promise<V>;

/** Figures kept in memory at most, unless a screen needs more at once (a rumble of eight). */
export const FIGURE_LIMIT = 4;

/** The versus screen shows at least this long (ms), and until every figure in the fight is in. */
export const VERSUS_MIN_MS = 1500;

interface Entry<V> {
  view: V | null;
  failed: boolean;
  done: number;
  all: number;
  /** when it was last needed (a counter) */
  used: number;
  promise: Promise<V | null>;
}

/** The figure cache. */
export interface Figures<V extends Figure> {
  /**
   * The figures a screen needs now: each loads at once if it is not in (a
   * failed one tries again), none of them is let go while needed, and they
   * are the most recently used.
   *
   * @param keys The figures' keys.
   */
  need(keys: readonly string[]): void;
  /**
   * A figure, loading it if it is not in or on its way.
   *
   * @param key The figure's key.
   * @returns The figure, or null when it did not load.
   */
  load(key: string): Promise<V | null>;
  /**
   * The figure, if it is in.
   *
   * @param key The figure's key.
   * @returns The figure, or null.
   */
  get(key: string): V | null;
  /**
   * Whether a figure failed to load.
   *
   * @param key The figure's key.
   * @returns True after a failed load.
   */
  failed(key: string): boolean;
  /**
   * In, or failed: nothing more is coming for it.
   *
   * @param key The figure's key.
   * @returns True when the load is over, either way.
   */
  settled(key: string): boolean;
  /**
   * How much of these figures is in (by bytes where known) and whether every one is in.
   *
   * @param keys The figures' keys.
   * @returns The share 0..1 and whether all are in.
   */
  progress(keys: readonly string[]): { frac: number; allIn: boolean };
  /** The figures in memory now. */
  readonly loaded: string[];
  /** The figures loading now. */
  readonly loading: string[];
  /**
   * Room for a figure about to load: figures not needed now let go, the least
   * recently used first, until `fits` says there is room, or none is left to let go.
   *
   * @param fits Whether there is room now.
   */
  makeRoom(fits: () => boolean): void;
  /** How many are kept at most. */
  readonly limit: number;
}

/**
 * Make the figure cache.
 *
 * @param loadFn How a figure is loaded.
 * @param limit Figures kept in memory at most.
 * @returns The cache.
 *
 * @example
 * ```ts
 * import { createFigures } from 'gameable/screens';
 *
 * const figures = createFigures(async (key) => ({ key, dispose: () => undefined }));
 * figures.need(['rex', 'max']);
 * console.log(figures.loading); // ['rex', 'max']
 * ```
 */
export function createFigures<V extends Figure>(
  loadFn: LoadFigure<V>,
  limit = FIGURE_LIMIT,
): Figures<V> {
  const entries = new Map<string, Entry<V>>();
  let needed = new Set<string>();
  let clock = 0;

  /** the figures in memory held to the limit (or to what is needed now, if more): the least recently used let go */
  const trim = (): void => {
    const max = Math.max(limit, needed.size);
    const loaded = [...entries].filter(([, e]) => e.view).sort((a, b) => a[1].used - b[1].used);
    let count = loaded.length;
    for (const [k, e] of loaded) {
      if (count <= max) break;
      if (needed.has(k)) continue;
      e.view?.dispose();
      entries.delete(k);
      count--;
    }
  };

  const load = (key: string): Promise<V | null> => {
    let e = entries.get(key);
    if (!e) {
      const entry: Entry<V> = {
        view: null,
        failed: false,
        done: 0,
        all: 0,
        used: 0,
        promise: Promise.resolve(null),
      };
      entry.promise = loadFn(key, (done, all) => {
        entry.done = done;
        entry.all = all;
      }).then(
        (v) => {
          // let go while it loaded (a newer one needed its place): not kept
          if (entries.get(key) !== entry) {
            v.dispose();
            return null;
          }
          entry.view = v;
          trim();
          return entries.get(key) === entry ? v : null;
        },
        (err: unknown) => {
          console.error(`${key} did not load`, err);
          entry.failed = true;
          return null;
        },
      );
      e = entry;
      entries.set(key, e);
    }
    e.used = ++clock;
    return e.promise;
  };

  return {
    limit,
    need(keys) {
      needed = new Set(keys);
      for (const k of keys) {
        if (entries.get(k)?.failed) entries.delete(k);
        void load(k);
      }
      trim();
    },
    load,
    get: (key) => entries.get(key)?.view ?? null,
    failed: (key) => entries.get(key)?.failed ?? false,
    settled(key) {
      const e = entries.get(key);
      return !!e && (!!e.view || e.failed);
    },
    progress(keys) {
      let done = 0;
      let all = 0;
      let inCount = 0;
      for (const k of keys) {
        const e = entries.get(k);
        if (e?.view) {
          inCount++;
          done += Math.max(1, e.all);
          all += Math.max(1, e.all);
        } else if (e && e.all > 0) {
          done += e.done;
          all += e.all;
        } else all += 1;
      }
      const allIn = inCount === keys.length;
      return { frac: allIn ? 1 : all ? Math.min(0.99, done / all) : 0, allIn };
    },
    get loaded() {
      return [...entries].filter(([, e]) => e.view).map(([k]) => k);
    },
    get loading() {
      return [...entries].filter(([, e]) => !e.view && !e.failed).map(([k]) => k);
    },
    makeRoom(fits) {
      const loaded = [...entries]
        .filter(([k, e]) => e.view && !needed.has(k))
        .sort((a, b) => a[1].used - b[1].used);
      for (const [k, e] of loaded) {
        if (fits()) return;
        e.view?.dispose();
        entries.delete(k);
      }
    },
  };
}

/**
 * A figure's key in a fight: its fighter's, and `#1`, `#2`... for a second and third of the same one.
 *
 * @param real The fighters in the fight (a placeholder already resolved to the fighter it copies).
 * @returns One key per place.
 *
 * @example
 * ```ts
 * import { figureKeys } from 'gameable/screens';
 *
 * console.log(figureKeys(['rex', 'rex', 'max'])); // ['rex', 'rex#1', 'max']
 * ```
 */
export function figureKeys(real: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return real.map((id) => {
    const k = seen.get(id) ?? 0;
    seen.set(id, k + 1);
    return k ? `${id}#${String(k)}` : id;
  });
}

/**
 * The versus screen is done (the fight may start): it has shown at least
 * {@link VERSUS_MIN_MS}, everything else the fight needs is in, and every
 * figure of the fight is in. A fight never starts with a fighter not in.
 *
 * @param shownMs How long the versus screen has shown.
 * @param keys The fight's figures.
 * @param figures The cache.
 * @param restIn Everything else the fight needs is in (the moves, the hall).
 * @returns True when the fight may start.
 *
 * @example
 * ```ts
 * import { createFigures, versusDone } from 'gameable/screens';
 *
 * const figures = createFigures(async () => ({ dispose: () => undefined }));
 * console.log(versusDone(2000, ['rex'], figures, true)); // false (rex is not in yet)
 * ```
 */
export function versusDone(
  shownMs: number,
  keys: readonly string[],
  figures: Pick<Figures<Figure>, 'get'>,
  restIn: boolean,
): boolean {
  return (
    shownMs >= VERSUS_MIN_MS && restIn && keys.length > 0 && keys.every((k) => !!figures.get(k))
  );
}
