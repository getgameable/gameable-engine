import { describe, expect, it, vi } from 'vitest';

import { createLoadOrder, loadKindOf, type LoadProgress } from './loading';

/** A request the fake server holds open until the test feeds it. */
interface Held {
  url: string;
  controller: ReadableStreamDefaultController<Uint8Array> | null;
  /** Bytes served so far. */
  sent: number;
  /** Resolve the fetch itself (the headers), once. */
  open: () => void;
}

/**
 * A server whose every response streams as the test says: `open(url)` answers
 * the request, `send(url, n)` streams n bytes, `end(url)` closes the body.
 *
 * @param descriptors The JSON served for a `character.json`, by URL.
 *
 * @returns The fetch and the controls.
 */
function fakeServer(descriptors: Record<string, unknown> = {}): {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  asked: string[];
  held: Map<string, Held>;
  open: (url: string) => Promise<void>;
  send: (url: string, bytes: number) => Promise<void>;
  end: (url: string) => Promise<void>;
  serveWhole: (url: string, bytes: number) => Promise<void>;
} {
  const asked: string[] = [];
  const held = new Map<string, Held>();
  const fetchFake = (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    asked.push(url);
    return new Promise<Response>((resolve) => {
      const entry: Held = { url, controller: null, sent: 0, open: () => undefined };
      entry.open = (): void => {
        const descriptor = descriptors[url];
        if (descriptor !== undefined) {
          resolve(
            new Response(JSON.stringify(descriptor), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
          );
          return;
        }
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            entry.controller = controller;
          },
        });
        resolve(new Response(body, { status: 200 }));
      };
      held.set(url, entry);
    });
  };
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 2));
  return {
    fetch: fetchFake,
    asked,
    held,
    async open(url) {
      // The order lets a request out on a task of its own: give it a few.
      let entry = held.get(url);
      for (let i = 0; entry === undefined && i < 5; i += 1) {
        await tick();
        entry = held.get(url);
      }
      if (!entry) throw new Error(`nothing asked for ${url}`);
      entry.open();
      await tick();
    },
    async send(url, bytes) {
      const entry = held.get(url);
      if (!entry?.controller) throw new Error(`${url} is not streaming`);
      entry.controller.enqueue(new Uint8Array(bytes));
      entry.sent += bytes;
      await tick();
    },
    async end(url) {
      const entry = held.get(url);
      if (!entry?.controller) throw new Error(`${url} is not streaming`);
      entry.controller.close();
      await tick();
      await tick();
    },
    async serveWhole(url, bytes) {
      await this.open(url);
      if (bytes > 0) await this.send(url, bytes);
      await this.end(url);
    },
  };
}

/** Read a response's body to the end, as the package loader does. */
async function drain(response: Response): Promise<number> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes.byteLength;
}

/** A descriptor naming its files and their sizes. */
function descriptor(sizes: Record<string, number>): Record<string, unknown> {
  const files: Record<string, unknown> = {};
  for (const name of Object.keys(sizes)) files[name] = { src: name };
  return {
    files,
    package: {
      files: Object.entries(sizes).map(([path, bytes]) => ({ path, bytes })),
      bytes: Object.values(sizes).reduce((a, b) => a + b, 0),
    },
  };
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 2));

describe('loadKindOf', () => {
  it('names a file by its kind', () => {
    expect(loadKindOf('http://x/hero/character.json')).toBe('descriptor');
    expect(loadKindOf('http://x/hero/character.ply?v=2')).toBe('splat');
    expect(loadKindOf('http://x/hero/bindings.bin')).toBe('bindings');
    expect(loadKindOf('http://x/hero/character.psp')).toBe('splat');
    expect(loadKindOf('http://x/hero/bindings.pbn')).toBe('bindings');
    expect(loadKindOf('http://x/hero/head.aosrig')).toBe('head');
    expect(loadKindOf('http://x/hero/skeleton.json')).toBe('other');
    expect(loadKindOf('http://x/hero/body.glb')).toBe('mesh');
    expect(loadKindOf('http://x/soma_ready_clips.json')).toBe('clips');
    expect(loadKindOf('http://x/hero/mouth_hidden.bin')).toBe('mouth');
    expect(loadKindOf('http://x/hero/persona.md')).toBe('other');
  });
});

describe('createLoadOrder', () => {
  const HERO = 'http://x/characters/hero/';
  const NEXT = 'http://x/characters/next/';

  it('lets the first character through first, its files by kind together, the next after', async () => {
    const server = fakeServer({
      [`${HERO}character.json`]: descriptor({ 'character.ply': 100, 'head.aosrig': 50 }),
      [`${NEXT}character.json`]: descriptor({ 'character.ply': 100, 'head.aosrig': 50 }),
    });
    const order = createLoadOrder({ fetch: server.fetch, order: ['char.hero', 'char.next'] });
    // Spawned in the wrong order: the game's order wins.
    order.begin(2, 'char.next', `${NEXT}character.json`);
    order.begin(1, 'char.hero', `${HERO}character.json`);

    // Both descriptors asked at once: the hero's goes out first.
    const nextDescriptor = order.fetch(`${NEXT}character.json`);
    const heroDescriptor = order.fetch(`${HERO}character.json`);
    await tick();
    expect(server.asked).toEqual([`${HERO}character.json`]);
    await server.open(`${HERO}character.json`);
    await drain(await heroDescriptor);
    await tick();
    // The hero's files, and only then the next's descriptor may go: the descriptor lane is
    // free, but the next's turn has not come while the hero's files are still to come.
    const heroSplat = order.fetch(`${HERO}character.ply`);
    const heroHead = order.fetch(`${HERO}head.aosrig`);
    await tick();
    expect(server.asked).toEqual([
      `${HERO}character.json`,
      `${HERO}character.ply`,
      `${HERO}head.aosrig`,
    ]);
    await server.open(`${HERO}character.ply`);
    await server.open(`${HERO}head.aosrig`);
    await server.send(`${HERO}character.ply`, 60);
    expect(order.progress.loaded).toBe(60);
    expect(order.progress.characters[1].loaded).toBe(60);
    expect(order.progress.characters[1].total).toBe(150);
    expect(order.progress.characters[1].files).toBe(3);
    await server.send(`${HERO}character.ply`, 40);
    await server.end(`${HERO}character.ply`);
    await server.send(`${HERO}head.aosrig`, 50);
    await server.end(`${HERO}head.aosrig`);
    await drain(await heroSplat);
    await drain(await heroHead);
    await tick();
    expect(order.progress.characters[1].filesDone).toBe(3);
    // The hero's files are down: the next's descriptor goes now.
    expect(server.asked.at(-1)).toBe(`${NEXT}character.json`);
    await server.open(`${NEXT}character.json`);
    await drain(await nextDescriptor);
    expect(order.progress.total).toBe(300);
    expect(order.progress.files).toBe(6);
    expect(order.progress.filesDone).toBe(4);
  });

  it('counts a character done when its files are down, not when it draws; a failure frees the next', async () => {
    const server = fakeServer({
      [`${HERO}character.json`]: descriptor({ 'character.ply': 10 }),
      [`${NEXT}character.json`]: descriptor({}),
    });
    const order = createLoadOrder({ fetch: server.fetch, order: ['char.hero', 'char.next'] });
    const hero = order.begin(1, 'char.hero', `${HERO}character.json`);
    order.begin(2, 'char.next', `${NEXT}character.json`);
    const heroDescriptor = order.fetch(`${HERO}character.json`);
    const nextDescriptor = order.fetch(`${NEXT}character.json`);
    await server.open(`${HERO}character.json`);
    await drain(await heroDescriptor);
    await tick();
    expect(server.asked).toHaveLength(1);
    // The hero fails outright: the next may go.
    hero.failed();
    await tick();
    expect(server.asked).toHaveLength(2);
    expect(hero.progress.state).toBe('failed');
    await server.open(`${NEXT}character.json`);
    await drain(await nextDescriptor);
  });

  it('ranks a light copy before its full one, and both before the next character', async () => {
    const LIGHT = 'http://x/characters/phone/hero/';
    const server = fakeServer({
      [`${LIGHT}character.json`]: descriptor({ 'character.ply': 10 }),
      [`${HERO}character.json`]: descriptor({ 'character.ply': 10 }),
      [`${NEXT}character.json`]: descriptor({ 'character.ply': 10 }),
    });
    const order = createLoadOrder({ fetch: server.fetch, order: ['char.hero', 'char.next'] });
    order.begin(2, 'char.next', `${NEXT}character.json`);
    order.begin(1, 'char.hero', `${LIGHT}character.json`, 'light');
    order.begin(1, 'char.hero', `${HERO}character.json`, 'full');
    const requests = [
      order.fetch(`${NEXT}character.json`),
      order.fetch(`${HERO}character.json`),
      order.fetch(`${LIGHT}character.json`),
    ];
    await tick();
    expect(server.asked).toEqual([`${LIGHT}character.json`]);
    await server.open(`${LIGHT}character.json`);
    await drain(await requests[2]);
    // The light copy's one file, then the full copy's descriptor, then the next character's.
    const lightSplat = order.fetch(`${LIGHT}character.ply`);
    await server.serveWhole(`${LIGHT}character.ply`, 10);
    await drain(await lightSplat);
    await tick();
    expect(server.asked.at(-1)).toBe(`${HERO}character.json`);
    await server.open(`${HERO}character.json`);
    await drain(await requests[1]);
    const fullSplat = order.fetch(`${HERO}character.ply`);
    await server.serveWhole(`${HERO}character.ply`, 10);
    await drain(await fullSplat);
    await tick();
    expect(server.asked.at(-1)).toBe(`${NEXT}character.json`);
    await server.open(`${NEXT}character.json`);
    await drain(await requests[0]);
    expect(order.progress.characters.map((c) => `${c.id}:${c.copy}`)).toEqual([
      'char.next:full',
      'char.hero:light',
      'char.hero:full',
    ]);
  });

  it('takes the order late, re-sorting what waits', async () => {
    const server = fakeServer({
      [`${HERO}character.json`]: descriptor({}),
      [`${NEXT}character.json`]: descriptor({}),
    });
    const order = createLoadOrder({ fetch: server.fetch });
    order.begin(2, 'char.next', `${NEXT}character.json`);
    order.begin(1, 'char.hero', `${HERO}character.json`);
    const next = order.fetch(`${NEXT}character.json`);
    const hero = order.fetch(`${HERO}character.json`);
    order.setOrder(['char.hero']);
    await tick();
    expect(server.asked).toEqual([`${HERO}character.json`]);
    await server.open(`${HERO}character.json`);
    await drain(await hero);
    await tick();
    await server.open(`${NEXT}character.json`);
    await drain(await next);
  });

  it('reports every step to the listeners, with the totals in all', async () => {
    const server = fakeServer({
      [`${HERO}character.json`]: descriptor({ 'character.ply': 30 }),
    });
    const reports: { loaded: number; total: number; filesDone: number; state: string }[] = [];
    const order = createLoadOrder({
      fetch: server.fetch,
      reportEveryMs: 0,
      onProgress: (p: LoadProgress) => {
        reports.push({
          loaded: p.loaded,
          total: p.total,
          filesDone: p.filesDone,
          state: p.characters[0]?.state ?? '',
        });
      },
    });
    const ticket = order.begin(1, 'char.hero', `${HERO}character.json`);
    expect(reports.at(-1)).toEqual({ loaded: 0, total: 0, filesDone: 0, state: 'waiting' });
    const d = order.fetch(`${HERO}character.json`);
    await server.open(`${HERO}character.json`);
    await drain(await d);
    await tick();
    expect(reports.at(-1)).toMatchObject({ total: 30, filesDone: 1, state: 'loading' });
    const splat = order.fetch(`${HERO}character.ply`);
    await server.open(`${HERO}character.ply`);
    await server.send(`${HERO}character.ply`, 12);
    expect(reports.at(-1)).toMatchObject({ loaded: 12, total: 30 });
    await server.send(`${HERO}character.ply`, 18);
    await server.end(`${HERO}character.ply`);
    await drain(await splat);
    await tick();
    expect(reports.at(-1)).toMatchObject({ loaded: 30, filesDone: 2 });
    ticket.ready();
    expect(reports.at(-1)).toMatchObject({ state: 'ready' });
    expect(ticket.progress.readyAt).toBeGreaterThan(0);
  });

  it('lets the place go after the first character stands, or at once when told', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch });
    let placed = false;
    // The game's first step with nothing begun: the place goes.
    order.firstStep();
    await order.placeTurn();
    const ticket = order.begin(1, 'char.hero', `${HERO}character.json`);
    void order.placeTurn().then(() => {
      placed = true;
    });
    await tick();
    expect(placed).toBe(false);
    ticket.ready();
    await tick();
    expect(placed).toBe(true);
    const eager = createLoadOrder({ fetch: server.fetch, place: 'first' });
    eager.begin(1, 'char.hero', `${HERO}character.json`);
    let eagerPlaced = false;
    void eager.placeTurn().then(() => {
      eagerPlaced = true;
    });
    await tick();
    expect(eagerPlaced).toBe(true);
  });

  // a published page's live site: the page asked for the place as it built itself, before the game's first
  // step had spawned the character; "nothing is loading" was read as "nothing is coming", and his place went out at once
  it('asked before anything has begun: the place waits for the character that comes, never goes beside it', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch });
    let placed = false;
    void order.placeTurn().then(() => {
      placed = true;
    });
    await tick();
    expect(placed).toBe(false);
    const ticket = order.begin(1, 'char.hero', `${HERO}character.json`);
    await tick();
    expect(placed).toBe(false);
    ticket.ready();
    await tick();
    expect(placed).toBe(true);
  });

  it('the game’s first step passes with no character begun: the place goes', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch });
    let placed = false;
    void order.placeTurn().then(() => {
      placed = true;
    });
    await tick();
    expect(placed).toBe(false);
    order.firstStep();
    await tick();
    expect(placed).toBe(true);
    // and asked again later it is open
    await order.placeTurn();
  });

  it('a character begun before the first step is stepped over: the place still waits for it', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch });
    const ticket = order.begin(1, 'char.hero', `${HERO}character.json`);
    let placed = false;
    void order.placeTurn().then(() => {
      placed = true;
    });
    order.firstStep();
    await tick();
    expect(placed).toBe(false);
    ticket.failed();
    await tick();
    expect(placed).toBe(true);
  });

  it('a host that never says the first step: the place waits at most beginWaitMs', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch, beginWaitMs: 5 });
    await order.placeTurn();
  });

  it('a shutdown lets a waiting place go', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch });
    const turn = order.placeTurn();
    order.dispose();
    await turn;
  });

  it('passes a request no character claims straight through', async () => {
    const server = fakeServer({});
    const order = createLoadOrder({ fetch: server.fetch });
    const response = order.fetch('http://x/place/room.spz');
    await tick();
    expect(server.asked).toEqual(['http://x/place/room.spz']);
    await server.serveWhole('http://x/place/room.spz', 5);
    expect(await drain(await response)).toBe(5);
    expect(order.progress.loaded).toBe(0);
  });

  it("goes through the page's asset cache, unless told not to", async () => {
    const page = globalThis as { caches?: unknown };
    const opened: string[] = [];
    // A Cache Storage that holds nothing and keeps nothing: enough to see the order's requests reach it.
    page.caches = {
      open: (name: string) => {
        opened.push(name);
        return Promise.resolve({
          match: () => Promise.resolve(undefined),
          put: () => Promise.resolve(),
          keys: () => Promise.resolve([]),
          delete: () => Promise.resolve(false),
        });
      },
    };
    try {
      const seen: (RequestInit | undefined)[] = [];
      const fetch = (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        seen.push(init);
        return Promise.resolve(new Response('x'));
      };
      // a file's hash, as a package loader names it (core's AssetFetchInit)
      const hash: RequestInit & { sha256: string } = { sha256: 'b'.repeat(64) };
      await drain(await createLoadOrder({ fetch }).fetch('http://x/head.aosrig', hash));
      expect(opened).toEqual(['gameable-assets-v1']);
      expect(seen[0]).toEqual({ cache: 'no-store' });
      await drain(
        await createLoadOrder({ fetch, cache: false }).fetch('http://x/head.aosrig', hash),
      );
      expect(seen[1]).toEqual(hash);
    } finally {
      delete page.caches;
    }
  });

  it('keeps the URL a redirect landed on, so a package resolves its files beside it', async () => {
    const landed = 'https://cc.example/public/o/s/files/7/character.json';
    const fetch = (): Promise<Response> => {
      const response = new Response(JSON.stringify({ version: 2, files: [] }));
      Object.defineProperty(response, 'url', { value: landed });
      return Promise.resolve(response);
    };
    const order = createLoadOrder({ fetch, order: ['char.p0'] });
    order.begin(1, 'char.p0', 'https://cc.example/public/o/s/character.json');
    const response = await order.fetch('https://cc.example/public/o/s/character.json');
    expect(response.url).toBe(landed);
    await drain(response);
  });
});

describe('loading public promises', () => {
  it.fails('lists progress in load order even when spawns arrive in reverse order', () => {
    const order = createLoadOrder({ order: ['hero', 'other'], cache: false });
    try {
      order.begin(2, 'other', 'http://x/other/character.json');
      order.begin(1, 'hero', 'http://x/hero/character.json');
      // engine promise broken: progress.characters stays in spawn order rather than load order.
      expect(order.progress.characters.map((c) => c.id)).toEqual(['hero', 'other']);
    } finally {
      order.dispose();
    }
  });

  it('holds the place until the first ranked character finishes', async () => {
    const order = createLoadOrder({ order: ['hero', 'other'], cache: false });
    try {
      const hero = order.begin(1, 'hero', 'http://x/hero/character.json');
      const other = order.begin(2, 'other', 'http://x/other/character.json');
      let placed = false;
      const place = order.placeTurn().then(() => {
        placed = true;
      });
      other.failed();
      await Promise.resolve();
      expect(placed).toBe(false);
      hero.ready();
      await place;
      expect(placed).toBe(true);
    } finally {
      order.dispose();
    }
  });

  it('unsubscribes progress listeners and releases waiters on dispose', async () => {
    const fetched: string[] = [];
    const order = createLoadOrder({
      cache: false,
      fetch: (input) => {
        fetched.push(input instanceof Request ? input.url : input.toString());
        return Promise.resolve(new Response('ok'));
      },
    });
    let reports = 0;
    const off = order.onProgress(() => {
      reports += 1;
    });
    order.begin(1, 'hero', 'http://x/hero/character.json');
    expect(reports).toBe(1);
    off();
    const next = order.begin(2, 'other', 'http://x/other/character.json');
    const response = order.fetch('http://x/other/file.bin');
    const place = order.placeTurn();
    order.dispose();
    expect(await (await response).text()).toBe('ok');
    await place;
    next.failed();
    expect(reports).toBe(1);
    expect(fetched).toEqual(['http://x/other/file.bin']);
  });
});

it('keeps one progress object and records still, ready and failed timestamps', () => {
  let now = 10;
  const seen: LoadProgress[] = [];
  const order = createLoadOrder({ cache: false, now: () => now, onProgress: (p) => seen.push(p) });
  try {
    const first = order.begin(1, 'hero', 'http://x/hero/character.json');
    expect(first.progress).toMatchObject({
      state: 'waiting',
      loaded: 0,
      total: 0,
      filesDone: 0,
      files: 0,
      stillAt: 0,
      readyAt: 0,
      startedAt: 0,
    });
    first.still();
    now = 20;
    first.still();
    expect(first.progress.stillAt).toBe(10);
    expect(first.progress.state).toBe('waiting');
    first.ready();
    expect(first.progress).toMatchObject({ state: 'ready', readyAt: 20 });
    first.failed();
    expect(first.progress.state).toBe('ready');
    const second = order.begin(2, 'next', 'http://x/next/character.json');
    now = 30;
    second.failed();
    expect(second.progress).toMatchObject({ state: 'failed', readyAt: 30 });
    expect(seen.every((p) => p === order.progress)).toBe(true);
  } finally {
    order.dispose();
  }
});

it.fails('lets the place load at once with the documented any option', async () => {
  // The comment documents 'any', although the option union also omits it.
  const order = createLoadOrder({ cache: false, place: 'any' as 'first' });
  try {
    order.begin(1, 'hero', 'http://x/hero/character.json');
    let placed = false;
    void order.placeTurn().then(() => {
      placed = true;
    });
    await Promise.resolve();
    // engine promise broken: documented place:any is treated as after-first rather than first.
    expect(placed).toBe(true);
  } finally {
    order.dispose();
  }
});

it('uses global fetch without replacing it and honours the global cache opt-out', async () => {
  const fetch = vi.fn(() => Promise.resolve(new Response('payload')));
  const open = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('caches', { open });
  vi.stubGlobal('__gameableAssetCache', false);
  const order = createLoadOrder();
  try {
    expect(globalThis.fetch).toBe(fetch);
    expect(await (await order.fetch('http://x/unclaimed')).text()).toBe('payload');
    expect(fetch).toHaveBeenCalledWith('http://x/unclaimed', undefined);
    expect(open).not.toHaveBeenCalled();
    expect(globalThis.fetch).toBe(fetch);
  } finally {
    order.dispose();
    vi.unstubAllGlobals();
  }
});

it.each([undefined, 25])(
  'throttles byte reports at %s ms (100 by default)',
  async (reportEveryMs) => {
    vi.useFakeTimers();
    let now = 0;
    let source: ReadableStreamDefaultController<Uint8Array> | undefined;
    const reports = vi.fn();
    const order = createLoadOrder({
      cache: false,
      now: () => now,
      reportEveryMs,
      onProgress: reports,
      fetch: () =>
        Promise.resolve(new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              source = controller;
            },
          }),
        )),
    });
    try {
      order.begin(1, 'hero', 'http://x/hero/character.json');
      const loading = order.fetch('http://x/hero/model.bin');
      await vi.advanceTimersByTimeAsync(0);
      await loading;
      reports.mockClear();
      source?.enqueue(new Uint8Array(3));
      await vi.advanceTimersByTimeAsync(0);
      expect(order.progress.loaded).toBe(3);
      expect(reports).not.toHaveBeenCalled();
      const interval = reportEveryMs ?? 100;
      now = interval - 1;
      await vi.advanceTimersByTimeAsync(interval - 1);
      expect(reports).not.toHaveBeenCalled();
      now = interval;
      await vi.advanceTimersByTimeAsync(1);
      expect(reports).toHaveBeenCalledExactlyOnceWith(order.progress);
    } finally {
      source?.close();
      order.dispose();
      vi.useRealTimers();
    }
  },
);
