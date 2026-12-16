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

import { waitForPanorama } from './placeLoad';
import { countingFetch } from './wait/bytes';

/** What the early asks hand on. */
export interface EarlyFiles {
  /** The fetch the character's loading goes through: an early answer for an address asked early, else `under`. */
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /** The addresses asked early, in order (the page's report). */
  readonly asked: readonly string[];
  /** The place's small picture, asked early: its bytes, or null (none was asked, or it could not be had). */
  readonly picture: Promise<Blob | null>;
  /** The bytes of the copy drawn first, from its descriptor (its points and the files it lists); 0 when it names none. */
  readonly total: Promise<number>;
}

/** What of a descriptor this reads. */
interface DescriptorLike {
  files?: Record<
    string,
    { src?: unknown; bytes?: unknown; parts?: { src?: unknown }[] } | undefined
  >;
  uvAttachment?: { src?: unknown; bytes?: unknown };
  sharedClips?: { src?: unknown; bytes?: unknown };
}

/** A descriptor's other files in the order they are asked: small first, the head's rig (the largest) last. The points
 * are asked already. */
export function restOf(read: DescriptorLike): string[] {
  const list: { src: string; bytes: number }[] = [];
  const add = (src: unknown, bytes: unknown): void => {
    if (typeof src === 'string' && src)
      list.push({ src, bytes: typeof bytes === 'number' ? bytes : 0 });
  };
  for (const [name, entry] of Object.entries(read.files ?? {})) {
    if (name === 'character.ply' || !entry) continue;
    if (entry.parts) for (const part of entry.parts) add(part.src, 0);
    else add(entry.src, entry.bytes);
  }
  add(read.uvAttachment?.src, read.uvAttachment?.bytes);
  add(read.sharedClips?.src, read.sharedClips?.bytes);
  return list.sort((a, b) => a.bytes - b.bytes).map((e) => e.src);
}

/**
 * The bytes a descriptor's files come to, as it lists them.
 *
 * @param read The descriptor.
 * @returns The bytes; 0 when it lists none.
 */
export function bytesOf(read: DescriptorLike): number {
  let sum = 0;
  const add = (bytes: unknown): void => {
    if (typeof bytes === 'number' && bytes > 0) sum += bytes;
  };
  for (const entry of Object.values(read.files ?? {})) add(entry?.bytes);
  add(read.uvAttachment?.bytes);
  add(read.sharedClips?.bytes);
  return sum;
}

const addressOf = (input: RequestInfo | URL, base: string): string => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(raw, base).href;
  } catch {
    return raw;
  }
};

/** An answer's body read to its end (a clone, so the answer itself is whole for its reader); never rejects. */
const bodyIn = async (answer: Promise<Response> | null): Promise<void> => {
  try {
    const r = answer ? (await answer).clone() : null;
    await r?.arrayBuffer();
  } catch {
    // (the loader's own ask says what is wrong)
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
 * @param picture The place's small picture (`smallPicture`), asked right after the first part of the points, or null.
 * @param onProgress The first copy's prefetched bytes and the total named by its descriptor.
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
  picture: string | null = null,
  onProgress?: (loaded: number, total: number) => void,
): EarlyFiles {
  let pictureIn: (blob: Blob | null) => void = () => undefined;
  const pictureBlob = new Promise<Blob | null>((resolve) => {
    pictureIn = resolve;
  });
  let pictureStarted = false;
  let totalIn: (bytes: number) => void = () => undefined;
  const total = new Promise<number>((resolve) => {
    totalIn = resolve;
  });
  let expectedBytes = 0;
  let firstBytes = 0;
  let pointsBytes = 0;
  let otherBytes = 0;
  const report = (): void => {
    // The first slice and the full points file both represent the same points in the descriptor's total.
    if (expectedBytes > 0)
      onProgress?.(Math.max(firstBytes, pointsBytes) + otherBytes, expectedBytes);
  };
  const fetchFirst = countingFetch(under, (bytes) => {
    firstBytes += bytes;
    report();
  });
  const fetchPoints = countingFetch(under, (bytes) => {
    pointsBytes += bytes;
    report();
  });
  const fetchOther = countingFetch(under, (bytes) => {
    otherBytes += bytes;
    report();
  });
  /** Ask for the small picture and pass on its bytes even if the head start expires. */
  const askPicture = async (address: string): Promise<void> => {
    pictureStarted = true;
    const url = addressOf(address, base);
    asked.push(url);
    try {
      const answer = await under(url);
      pictureIn(answer.ok ? await answer.blob() : null);
    } catch {
      // (the place's own ask says what is wrong)
      pictureIn(null);
    }
  };
  const kept = new Map<string, Promise<Response>>();
  /** Addresses the loading has asked for itself: never asked a second time here. */
  const taken = new Set<string>();
  /** An address this will ask after the picture's head start. The loader waits to share the same request. */
  const coming = new Map<string, { asked: Promise<void>; go: () => void }>();
  const asked: string[] = [];
  /** Ask now and read the answer to its end, so the line never waits on a reader who comes later. The answer kept is
   * the whole file, as a blob (a head's rig is 42 MB; kept on disk by a browser that can). */
  const askWhole = (url: string): Promise<Response> | null => {
    if (taken.has(url) || kept.has(url)) return null;
    const answer = fetchOther(url).then(async (response) => {
      if (!response.ok || !response.body) return response;
      const headers = new Headers(response.headers);
      // (the body is read already, so what the line said of it does not hold for this one)
      headers.delete('content-encoding');
      headers.delete('content-length');
      const whole = new Response(await response.blob(), {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
      // (a new answer has no address of its own; the loader reads where its file came from)
      Object.defineProperty(whole, 'url', { value: response.url || url });
      return whole;
    });
    answer.catch(() => undefined);
    kept.set(url, answer);
    asked.push(url);
    return answer;
  };
  const ask = (url: string, load = under): Promise<Response> | null => {
    if (taken.has(url) || kept.has(url)) return null;
    const answer = load(url);
    // An early ask that fails is the loading's own ask again (the `fetch` below), never an unhandled rejection.
    answer.catch(() => undefined);
    kept.set(url, answer);
    asked.push(url);
    return answer;
  };
  if (descriptor !== null) {
    const url = addressOf(descriptor, base);
    const asking = ask(url);
    const firstAsk = first !== null ? ask(addressOf(first, base), fetchFirst) : null;
    void asking
      ?.then(async (response) => {
        if (!response.ok) return;
        const read = (await response.clone().json()) as DescriptorLike;
        expectedBytes = bytesOf(read);
        totalIn(expectedBytes);
        report();
        const at = response.url || url;
        const src = read.files?.['character.ply']?.src;
        // The first picture is the first part's, where there is one: the line is its own (and the code's that draws it,
        // src/code.ts) until it is in, then the place's small picture has it (the page is dark behind the character until
        // the place is seen), and the whole points come then.
        const pointsAt = typeof src === 'string' ? addressOf(src, at) : null;
        if (pointsAt !== null && firstAsk !== null && picture !== null) {
          let go = (): void => undefined;
          const asked = new Promise<void>((resolve) => {
            go = resolve;
          });
          coming.set(pointsAt, { asked, go });
        }
        await bodyIn(firstAsk);
        if (firstAsk !== null && picture !== null) await waitForPanorama(askPicture(picture));
        const points = pointsAt !== null ? ask(pointsAt, fetchPoints) : null;
        if (pointsAt !== null) {
          coming.get(pointsAt)?.go();
          coming.delete(pointsAt);
        }
        // THE REST OF THE COPY DRAWN FIRST, asked now too, once its points are in (before, the head's rig, its
        // binding and the rest were asked only once the game's first step had begun the character, 9 s after the
        // points on a 3.3 MB/s line). Points first: the first picture is theirs.
        await bodyIn(points);
        // (no first part: the points are the first picture, the place's small picture comes right after them)
        if (firstAsk === null && picture !== null) await waitForPanorama(askPicture(picture));
        for (const other of restOf(read)) void askWhole(addressOf(other, at));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!pictureStarted) pictureIn(null);
        totalIn(0);
        for (const { go } of coming.values()) go();
      });
  } else {
    pictureIn(null);
    totalIn(0);
  }
  /** An address answered: from the early ask where there is one, else asked now. */
  const answered = (
    url: string,
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const early = kept.get(url);
    if (early !== undefined && (init?.method ?? 'GET').toUpperCase() === 'GET') {
      kept.delete(url);
      taken.add(url);
      return early.catch(() => under(input, init));
    }
    taken.add(url);
    return under(input, init);
  };
  return {
    asked,
    picture: pictureBlob,
    total,
    fetch: (input, init) => {
      const url = addressOf(input, base);
      const soon = coming.get(url);
      return soon !== undefined && (init?.method ?? 'GET').toUpperCase() === 'GET'
        ? soon.asked.then(() => answered(url, input, init))
        : answered(url, input, init);
    },
  };
}
