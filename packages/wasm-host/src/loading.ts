/**
 * Loading by order, with progress.
 *
 * A game that spawns four characters at once used to start every file of all
 * four together, and the first hero stood only when the line had carried all
 * of them (191 s on a 40 Mbit/s line for Hollow Reign's four; in order, 26 s).
 * Here every package file goes through one `fetch` that lets the first thing
 * through first: the characters in the order the game gives (the hero in
 * front, the player's own), each one's files by kind in their own lanes (a
 * splat, a head, a bindings file may download together; two characters'
 * splats never do), a character's light copy before its full one, and the
 * place after the first character stands, unless the game says otherwise.
 * Nothing patches the browser's `fetch`: the bridge hands this one to the
 * package loader, and a host that fetches something of its own can hand it
 * the same way.
 *
 * As the bytes come the loader counts them (the body streams through a
 * counting stream) against the sizes the package descriptor names, and tells
 * the page: bytes and files, per character and in all, on every step.
 */

import { pageAssetCache } from '@gameable/core';

/** The file kinds, each a lane of its own. */
export type LoadKind =
  'descriptor' | 'splat' | 'bindings' | 'head' | 'mesh' | 'clips' | 'mouth' | 'other';

/** How far one character's package has come. */
export interface CharacterLoadProgress {
  /** The character's manifest id. */
  readonly id: string;
  /** The entity the character belongs to. */
  readonly entity: number;
  /** `'light'` for a lighter copy drawn first, `'full'` for the whole package. */
  readonly copy: 'light' | 'full';
  /** Where it is: waiting its turn, downloading, built and drawn, or given up. */
  state: 'waiting' | 'loading' | 'ready' | 'failed';
  /** Bytes that have come. */
  loaded: number;
  /** Bytes in all, as the descriptor names them, or 0 until it is read. */
  total: number;
  /** Files finished, and files in all (0 until the descriptor is read). */
  filesDone: number;
  files: number;
  /** When the first request went out and when the character stood, `performance.now()`. */
  startedAt: number;
  readyAt: number;
  /**
   * When the character's points were first drawn still, before it stood (`stillFirst`), `performance.now()`; 0 until
   * then, and 0 for a character drawn posed at once.
   */
  stillAt: number;
}

/** How far everything has come. */
export interface LoadProgress {
  /** Bytes that have come, over every character. */
  readonly loaded: number;
  /** Bytes in all, over every character whose descriptor has been read. */
  readonly total: number;
  /** Files finished and files in all. */
  readonly filesDone: number;
  readonly files: number;
  /** Each character's own count, in the order they load. */
  readonly characters: readonly CharacterLoadProgress[];
}

/** Options for {@link createLoadOrder}. */
export interface LoadOrderOptions {
  /** The `fetch` the requests go out through; the global one by default. */
  fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /**
   * Whether the files go through the page's asset cache (core's `pageAssetCache`) over that `fetch`, so a reload
   * takes a package's files from the browser instead of the line. Default true; the page turns the cache off for
   * everything with `globalThis.__gameableAssetCache = false`.
   */
  cache?: boolean;
  /**
   * The characters' order by manifest id, the first first. A character not
   * named comes after the named ones, in the order it was spawned.
   */
  order?: readonly string[];
  /** Told on every step; `progress` holds the same. */
  onProgress?: (progress: LoadProgress) => void;
  /**
   * When the place may load: after the first character stands (the default),
   * at once (`'first'`), or never held (`'any'`, the same as `'first'`).
   */
  place?: 'after-first' | 'first';
  /** Milliseconds between two progress reports while bytes stream. Default 100. */
  reportEveryMs?: number;
  /**
   * Milliseconds a place asked for before any character began waits at most, for a host that never
   * says the game's first step ({@link LoadOrder.firstStep}). Default 10000.
   */
  beginWaitMs?: number;
  /** The clock, `performance.now()` by default. */
  now?: () => number;
}

/** One character's place in the order, as the bridge holds it while the character loads. */
export interface LoadTicket {
  /** The character's own progress. */
  readonly progress: CharacterLoadProgress;
  /** The character's points are drawn still: on screen, its other parts still coming. */
  still(): void;
  /** The character stood: its files are done as far as the order is concerned. */
  ready(): void;
  /** The load ended without the character (failed, or despawned). */
  failed(): void;
}

/** The loading order. */
export interface LoadOrder {
  /** The `fetch` to load a package through: it waits its turn and counts its bytes. */
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /** Everything's progress, the same object every time. */
  readonly progress: LoadProgress;
  /**
   * A character's load begins: its files, under `directory`, take their turn
   * by the order.
   *
   * @param entity The character's entity.
   * @param id Its manifest id.
   * @param descriptorUrl Its `character.json`, whose folder holds its files.
   * @param copy Which copy this is.
   * @returns The ticket; `ready()` or `failed()` when the load ends.
   */
  begin(entity: number, id: string, descriptorUrl: string, copy?: 'light' | 'full'): LoadTicket;
  /**
   * The game's order, first first. May be given before or after the spawns;
   * a request already waiting is re-sorted.
   *
   * @param ids Manifest ids.
   */
  setOrder(ids: readonly string[]): void;
  /**
   * Hear every step.
   *
   * @param listener What to tell.
   * @returns A function that stops telling it.
   */
  onProgress(listener: (progress: LoadProgress) => void): () => void;
  /**
   * The place's turn: resolves once the first character stands (or has
   * failed), at once when the option says `'first'`.
   *
   * Asked while nothing has begun, the turn waits: a page asks for it as it builds
   * itself, before the game's first step has spawned the character, and "nothing is
   * loading" was then read as "nothing is coming" (a published page's 82 MB place went
   * out beside everything its character needed to stand). Once the game has taken its
   * first step ({@link LoadOrder.firstStep}) and no character's load has begun, the place
   * goes; a page whose host never says so waits at most `beginWaitMs`.
   *
   * @returns Resolves when the place may load.
   */
  placeTurn(): Promise<void>;
  /**
   * The game has taken its first step: a place asked for before any character's load began may
   * go if none has begun by now. Said by the engine adapter, through the character bridge, once a
   * fixed step has run and what it spawned has been spawned; every call after the first does
   * nothing. Never said by a frame drawn before that step (a page draws its first frames before
   * its game has stepped).
   */
  firstStep(): void;
  /** Release every waiter (a shutdown). */
  dispose(): void;
}

/** A request waiting for its turn. */
interface Waiter {
  entry: Entry;
  kind: LoadKind;
  arrived: number;
  go: () => void;
}

/** Everything the order keeps per ticket. */
interface Entry {
  readonly progress: CharacterLoadProgress;
  /** Where the package's files live, ending in a slash. */
  readonly directory: string;
  /** Sizes by file name from the descriptor's `package.files`, once read. */
  sizes: Map<string, number> | null;
  /** The character's rank: the order's index times two, plus one for the full copy. */
  rank: number;
  /** Spawn order, for characters the order does not name. */
  readonly spawnIndex: number;
  done: boolean;
}

/** How long a place asked for before any character began waits, for a host that never says the first step, ms. */
const BEGIN_WAIT_MS = 10_000;

/** A large enough rank for a character the order does not name. */
const UNORDERED = 1_000_000;

/**
 * The file kind of a package file, by its name.
 *
 * @param url The file's URL.
 * @returns Its lane.
 */
export function loadKindOf(url: string): LoadKind {
  const path = url.split('?')[0].split('#')[0];
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (name === 'character.json' || name === 'scene.json') return 'descriptor';
  // A packed package's points (`.psp`) and bindings (`.pbn`) are the same parts as the plain files: in their own
  // lanes, not one behind the other in 'other' (a test character on a phone: the bindings waited 7 s for the
  // points to finish).
  if (
    name.endsWith('.ply') ||
    name.endsWith('.spz') ||
    name.endsWith('.splat') ||
    name.endsWith('.psp')
  )
    return 'splat';
  if (
    name === 'bindings.bin' ||
    name === 'skin_rows.bin' ||
    name === 'neck_ready.bin' ||
    name.endsWith('.pbn')
  )
    return 'bindings';
  // The head's file (the face model, the package's largest: 9 MB on the wire of a phone's 20) has its lane to itself:
  // behind the skeleton in one lane it was asked for only once the skeleton was in AND the page's thread was free
  // again, which on a phone is after the still picture is built (the link-speed lab: asked 3.5 s late,
  // so the character stood 3.5 s later). The skeleton, a small file, goes with the other small ones.
  if (name.endsWith('.aosrig')) return 'head';
  if (name.endsWith('.glb') || name.endsWith('.gltf')) return 'mesh';
  if (name.includes('clips')) return 'clips';
  if (name.startsWith('mouth') || name.startsWith('teeth')) return 'mouth';
  return 'other';
}

/**
 * The URL of a request, absolute.
 *
 * @param input What was asked for.
 * @returns The URL as a string.
 */
function urlOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const base = typeof location === 'undefined' ? 'http://localhost/' : location.href;
  try {
    return new URL(raw, base).href;
  } catch {
    return raw;
  }
}

/**
 * Create the loading order.
 *
 * @param options See {@link LoadOrderOptions}.
 *
 * @returns The order; hand `order.fetch` to whatever loads packages.
 *
 * @example
 * ```ts
 * import { createLoadOrder } from 'gameable/host';
 *
 * const order = createLoadOrder({ order: ['char.hero', 'char.player'] });
 * const ticket = order.begin(1, 'char.hero', 'characters/hero/character.json');
 * console.log(ticket.progress.state, order.progress.characters.length); // 'waiting' 1
 * ```
 */
export function createLoadOrder(options: LoadOrderOptions = {}): LoadOrder {
  const network =
    options.fetch ??
    ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => fetch(input, init));
  const cache = options.cache === false ? null : pageAssetCache();
  const under = cache ? cache.over(network) : network;
  const now = options.now ?? ((): number => performance.now());
  const reportEvery = options.reportEveryMs ?? 100;
  let order: readonly string[] = options.order ?? [];
  const entries: Entry[] = [];
  const characters: CharacterLoadProgress[] = [];
  /** Which lanes (file kinds) hold a download right now. */
  const busy = new Set<LoadKind>();
  /** Requests waiting for their turn, over every lane. */
  const waiters: Waiter[] = [];
  let pumpScheduled = false;
  const listeners: ((progress: LoadProgress) => void)[] = [];
  if (options.onProgress) listeners.push(options.onProgress);
  let arrivals = 0;
  let lastReport = -Infinity;
  let reportPending = false;
  let firstReady: (() => void) | null = null;
  const firstStood = new Promise<void>((resolve) => {
    firstReady = resolve;
  });
  let anyBegun = false;
  let stepped = false;
  /** Whether something has begun, or the game's first step said nothing is coming. */
  let decide: (() => void) | null = null;
  const decided = new Promise<void>((resolve) => {
    decide = resolve;
  });
  /** The same, or after `beginWaitMs`; its timer starts at the first ask. */
  let deciding: Promise<void> | null = null;

  const progress: LoadProgress = {
    get loaded(): number {
      let sum = 0;
      for (let i = 0; i < characters.length; i += 1) sum += characters[i].loaded;
      return sum;
    },
    get total(): number {
      let sum = 0;
      for (let i = 0; i < characters.length; i += 1) sum += characters[i].total;
      return sum;
    },
    get filesDone(): number {
      let sum = 0;
      for (let i = 0; i < characters.length; i += 1) sum += characters[i].filesDone;
      return sum;
    },
    get files(): number {
      let sum = 0;
      for (let i = 0; i < characters.length; i += 1) sum += characters[i].files;
      return sum;
    },
    characters,
  };

  /**
   * Tell the listeners, at most once per `reportEvery` while bytes stream;
   * `force` for a file's end or a state change.
   *
   * @param force Report now whatever the clock says.
   */
  function report(force: boolean): void {
    if (listeners.length === 0) return;
    const at = now();
    if (!force && at - lastReport < reportEvery) {
      if (!reportPending) {
        reportPending = true;
        setTimeout(() => {
          reportPending = false;
          report(true);
        }, reportEvery);
      }
      return;
    }
    lastReport = at;
    for (let i = 0; i < listeners.length; i += 1) listeners[i](progress);
  }

  /**
   * A character's rank from the order: named ones by their place (the full
   * copy one after the light), unnamed ones after every named one by spawn.
   *
   * @param entry The entry.
   * @returns The rank; lower goes first.
   */
  function rankOf(entry: Entry): number {
    const at = order.indexOf(entry.progress.id);
    const base = at >= 0 ? at * 2 : UNORDERED + entry.spawnIndex * 2;
    return base + (entry.progress.copy === 'full' ? 1 : 0);
  }

  /** Re-rank every entry and look again at who may go (the order changed). */
  function rerank(): void {
    for (const entry of entries) entry.rank = rankOf(entry);
    releasePlaceIfFirstDone();
    schedulePump();
  }

  /**
   * Let the place go once the first character in the order has finished (stood or failed): some finished entry
   * ranks no later than every entry still loading.
   */
  function releasePlaceIfFirstDone(): void {
    if (firstReady === null) return;
    let firstDone = Infinity;
    let firstLoading = Infinity;
    for (const entry of entries) {
      if (entry.done) firstDone = Math.min(firstDone, entry.rank);
      else firstLoading = Math.min(firstLoading, entry.rank);
    }
    if (firstDone === Infinity || firstDone > firstLoading) return;
    firstReady();
    firstReady = null;
  }

  /**
   * The entry a URL belongs to: the one whose folder holds it, the
   * longest folder winning; a shared file outside every folder goes to the
   * earliest entry still loading.
   *
   * @param url The request's URL.
   * @returns The entry, or null when no character claims it.
   */
  function entryOf(url: string): Entry | null {
    let best: Entry | null = null;
    for (const entry of entries) {
      if (entry.done) continue;
      if (
        url.startsWith(entry.directory) &&
        (best === null || entry.directory.length > best.directory.length)
      )
        best = entry;
    }
    if (best !== null) return best;
    for (const entry of entries) {
      if (entry.done) continue;
      if (best === null || entry.rank < best.rank) best = entry;
    }
    return best;
  }

  /**
   * Has this character's turn come? Every character ranked before it must
   * have its files down (or be done with), so the first thing really comes
   * first and the line is never shared between two characters.
   *
   * @param entry The character asking.
   * @returns True when nothing ranked before it is still downloading.
   */
  function turnOf(entry: Entry): boolean {
    for (const other of entries) {
      if (other === entry || other.done || other.rank >= entry.rank) continue;
      const files = other.progress.files;
      if (files > 0 && other.progress.filesDone >= files) continue;
      return false;
    }
    return true;
  }

  /**
   * Start every waiter that may go: in rank order (then arrival), one per
   * lane, its character's turn come. Runs on a task of its own, so requests
   * that arrive together are sorted before any of them goes.
   */
  function pump(): void {
    pumpScheduled = false;
    waiters.sort(byRank);
    for (let i = 0; i < waiters.length;) {
      const waiter = waiters[i];
      if (busy.has(waiter.kind) || !turnOf(waiter.entry)) {
        i += 1;
        continue;
      }
      busy.add(waiter.kind);
      waiters.splice(i, 1);
      waiter.go();
    }
  }

  /** Look again soon at who may go. */
  function schedulePump(): void {
    if (pumpScheduled) return;
    pumpScheduled = true;
    setTimeout(pump, 0);
  }

  /**
   * Wait for a turn in a lane.
   *
   * @param entry The character asking.
   * @param kind The lane.
   * @returns Resolves when the request may go; the lane is then busy until `release`.
   */
  function turn(entry: Entry, kind: LoadKind): Promise<void> {
    return new Promise<void>((go) => {
      waiters.push({ entry, kind, arrived: arrivals++, go });
      schedulePump();
    });
  }

  /**
   * A download in a lane ended: the next may go.
   *
   * @param kind The lane.
   */
  function release(kind: LoadKind): void {
    busy.delete(kind);
    schedulePump();
  }

  /**
   * Read the sizes out of a descriptor's body, for the progress.
   *
   * @param entry The character.
   * @param text The descriptor's JSON.
   */
  function readSizes(entry: Entry, text: string): void {
    try {
      const parsed = JSON.parse(text) as {
        files?: Record<string, unknown>;
        package?: { files?: { path?: unknown; bytes?: unknown }[]; bytes?: unknown };
      };
      const sizes = new Map<string, number>();
      let total = 0;
      for (const file of parsed.package?.files ?? []) {
        if (typeof file.path !== 'string' || typeof file.bytes !== 'number') continue;
        const name = file.path.slice(file.path.lastIndexOf('/') + 1);
        sizes.set(name, file.bytes);
        total += file.bytes;
      }
      entry.sizes = sizes;
      entry.progress.total =
        typeof parsed.package?.bytes === 'number' ? parsed.package.bytes : total;
      // The files the loader checks (the descriptor's own list), plus the descriptor: a
      // character's turn is over when these are down. The shared clip pack, fetched once per
      // page, and the mouth's optional files are not waited for.
      const checked = parsed.files;
      entry.progress.files =
        (checked && typeof checked === 'object' ? Object.keys(checked).length : sizes.size) + 1;
    } catch {
      // Not a descriptor after all: the progress counts what comes.
    }
  }

  /**
   * The ordered, counted fetch.
   *
   * @param input What to fetch.
   * @param init How.
   * @returns The response, its body counted as it streams.
   */
  async function orderedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = urlOf(input);
    const entry = entryOf(url);
    const kind = loadKindOf(url);
    if (entry === null) return under(input, init);
    const state = entry.progress;
    await turn(entry, kind);
    if (state.state === 'waiting') {
      state.state = 'loading';
      state.startedAt = now();
      report(true);
    }
    let response: Response;
    try {
      response = await under(input, init);
    } catch (cause) {
      release(kind);
      throw cause;
    }
    if (!response.ok || !response.body) {
      release(kind);
      return response;
    }
    if (kind === 'descriptor' && entry.sizes === null) {
      // Small, and worth reading twice: the sizes of everything that follows.
      const text = await response.clone().text();
      readSizes(entry, text);
    }
    const name = url.split('?')[0];
    const known = entry.sizes?.get(name.slice(name.lastIndexOf('/') + 1));
    const length = Number(response.headers.get('content-length')) || 0;
    // A file the descriptor did not size (a shared file, a mouth file) grows the total by its own length.
    if (known === undefined && length > 0 && !response.headers.get('content-encoding'))
      state.total += length;
    const reader = response.body.getReader();
    let released = false;
    const end = (): void => {
      if (released) return;
      released = true;
      state.filesDone += 1;
      release(kind);
      report(true);
    };
    const counted = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          end();
          return;
        }
        // The descriptor is a file (it counts), not bytes of the package (its total leaves it out).
        if (kind !== 'descriptor') {
          state.loaded += value.byteLength;
          report(false);
        }
        controller.enqueue(value);
      },
      cancel(reason) {
        end();
        return reader.cancel(reason);
      },
    });
    const wrapped = new Response(counted, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
    // A new Response has no URL; the loader resolves a package's other files beside where a
    // redirect landed (a published character's stable character.json), so carry it across.
    Object.defineProperty(wrapped, 'url', { value: response.url });
    return wrapped;
  }

  return {
    fetch: orderedFetch,
    progress,

    begin(entity, id, descriptorUrl, copy = 'full'): LoadTicket {
      anyBegun = true;
      decide?.();
      decide = null;
      const url = urlOf(descriptorUrl);
      const state: CharacterLoadProgress = {
        id,
        entity,
        copy,
        state: 'waiting',
        loaded: 0,
        total: 0,
        filesDone: 0,
        files: 0,
        startedAt: 0,
        readyAt: 0,
        stillAt: 0,
      };
      const entry: Entry = {
        progress: state,
        directory: url.slice(0, url.lastIndexOf('/') + 1),
        sizes: null,
        rank: 0,
        spawnIndex: entries.length,
        done: false,
      };
      entry.rank = rankOf(entry);
      entries.push(entry);
      characters.push(state);
      report(true);
      const finish = (ended: 'ready' | 'failed'): void => {
        if (entry.done) return;
        entry.done = true;
        state.state = ended;
        state.readyAt = now();
        if (ended === 'ready' && state.total > 0) state.loaded = state.total;
        releasePlaceIfFirstDone();
        // Whoever waited on this character's turn may go.
        schedulePump();
        report(true);
      };
      return {
        progress: state,
        still: () => {
          if (entry.done || state.stillAt > 0) return;
          state.stillAt = now();
          report(true);
        },
        ready: () => {
          finish('ready');
        },
        failed: () => {
          finish('failed');
        },
      };
    },

    setOrder(ids): void {
      order = ids.slice();
      rerank();
    },

    onProgress(listener): () => void {
      listeners.push(listener);
      return () => {
        const at = listeners.indexOf(listener);
        if (at >= 0) listeners.splice(at, 1);
      };
    },

    placeTurn(): Promise<void> {
      if ((options.place ?? 'after-first') === 'first') return Promise.resolve();
      if (anyBegun) return firstStood;
      if (stepped) return Promise.resolve();
      deciding ??= Promise.race([
        decided,
        new Promise<void>((resolve) => {
          setTimeout(resolve, options.beginWaitMs ?? BEGIN_WAIT_MS);
        }),
      ]);
      return deciding.then(() => (anyBegun ? firstStood : undefined));
    },

    firstStep(): void {
      if (stepped) return;
      stepped = true;
      decide?.();
      decide = null;
    },

    dispose(): void {
      for (const waiter of waiters) waiter.go();
      waiters.length = 0;
      busy.clear();
      listeners.length = 0;
      firstReady?.();
      firstReady = null;
      decide?.();
      decide = null;
    },
  };
}

/**
 * Lower rank first, then whoever asked first.
 *
 * @param a One waiter.
 * @param b Another.
 * @returns The sort order.
 */
function byRank(a: Waiter, b: Waiter): number {
  return a.entry.rank - b.entry.rank || a.arrived - b.arrived;
}
