/**
 * The character's first files asked for the moment the page knows them, so a published link loads on a phone as fast
 * as the studio's page does.
 *
 * The studio's stage asks for a character's points as soon as it knows the character. Asking for them only once the
 * engine, the guest's code (three WebAssembly modules) and the game's first tick are up is slow: on a phone's line
 * (20 Mbit/s, the processor four times slower) the points went out 3.1 s after the page's own start, the line idle
 * for much of it (the link-speed lab, LK-1). So the package the page draws first (the level a phone gets; the light
 * copy a computer draws first, `loadPlan`) and its points file go out right after the lookup, beside the engine's
 * boot, and the loading order is handed those answers when it asks for the same addresses: each answer once, the
 * bytes and their hashes checked by the package's loader as before; anything else goes out as it always has.
 *
 * @module
 */

/** What the early asks hand on. */
export interface EarlyFiles {
  /** The fetch the character's loading goes through: an early answer for an address asked early, else `under`. */
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /** The addresses asked early, in order (the page's report). */
  readonly asked: readonly string[];
}

const addressOf = (input: RequestInfo | URL, base: string): string => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(raw, base).href;
  } catch {
    return raw;
  }
};

/**
 * Ask for a package's descriptor now, the first part of its points with it (when the lookup names one), and its whole
 * points file the moment the descriptor names it.
 *
 * @param descriptor The package's `character.json` (the lookup's level, else its character); null asks nothing.
 * @param base The page's address, which a relative address is read against.
 * @param first The first part of its points (the lookup's `packages.<level>.first.src`), or null.
 * @param under The fetch the asks go out through (the browser's).
 * @returns The fetch to hand the character's loading.
 *
 * @example
 * ```ts
 * const early = askEarly(config.level ?? config.character, location.href);
 * // ... later, the characters feature's options: { fetch: early.fetch }
 * ```
 */
export function askEarly(
  descriptor: string | null,
  base: string,
  first: string | null = null,
  under: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = (input, init) =>
    fetch(input, init),
): EarlyFiles {
  const kept = new Map<string, Promise<Response>>();
  /** Addresses the loading has asked for itself: never asked a second time here. */
  const taken = new Set<string>();
  const asked: string[] = [];
  const ask = (url: string): Promise<Response> | null => {
    if (taken.has(url) || kept.has(url)) return null;
    const answer = under(url);
    // An early ask that fails is the loading's own ask again (the `fetch` below), never an unhandled rejection.
    answer.catch(() => undefined);
    kept.set(url, answer);
    asked.push(url);
    return answer;
  };
  if (descriptor !== null) {
    const url = addressOf(descriptor, base);
    const asking = ask(url);
    if (first !== null) void ask(addressOf(first, base));
    void asking
      ?.then(async (response) => {
        if (!response.ok) return;
        const read = (await response.clone().json()) as {
          files?: Record<string, { src?: unknown } | undefined>;
        };
        const src = read.files?.['character.ply']?.src;
        if (typeof src === 'string') void ask(addressOf(src, response.url || url));
      })
      .catch(() => undefined);
  }
  return {
    asked,
    fetch: (input, init) => {
      const url = addressOf(input, base);
      const early = kept.get(url);
      if (early !== undefined && (init?.method ?? 'GET').toUpperCase() === 'GET') {
        kept.delete(url);
        taken.add(url);
        return early.catch(() => under(input, init));
      }
      taken.add(url);
      return under(input, init);
    },
  };
}
