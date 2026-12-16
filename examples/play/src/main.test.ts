// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { boot, mountHeader, setTitle } = vi.hoisted(() => ({
  boot: vi.fn(),
  mountHeader: vi.fn(),
  setTitle: vi.fn(),
}));
vi.mock('./loader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./loader')>()),
  bootLoader: boot,
  parseRoute: (href: string) => {
    const match = new URL(href).pathname.match(/^\/g\/([^/]+)\/[^/]+$/);
    if (!match) throw new Error('Invalid game URL');
    return { gameId: match[1] };
  },
}));
vi.mock('./siteHeader', () => ({ mountSiteHeader: mountHeader }));
const loaderOptions = () =>
  boot.mock.calls[0][0] as Parameters<typeof import('./loader').bootLoader>[0];

let originalHref: string;
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  originalHref = location.href;
  history.replaceState(null, '', '/g/tiny-game/old-slug');
  document.body.innerHTML =
    '<div id="site-header"></div><main id="player"></main><div id="status"></div>';
  boot.mockResolvedValue(undefined);
  mountHeader.mockReturnValue({ setTitle });
});
afterEach(() => {
  history.replaceState(null, '', originalHref);
  document.body.classList.remove('gm-embed');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('boots without waiting for optional title metadata and applies its title later', async () => {
  const postMessage = vi.fn();
  vi.stubGlobal('window', { parent: { postMessage } });
  let finish!: (response: Response) => void;
  const fetcher = vi.fn<typeof fetch>().mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  await import('./main');
  expect(boot).toHaveBeenCalledWith(
    expect.objectContaining({
      mount: document.getElementById('player'),
      navigate: undefined,
      onExit: undefined,
    }),
  );
  expect(document.body.classList.contains('gm-embed')).toBe(false);
  loaderOptions().replace('/g/tiny-game/canonical?room=ABCD');
  expect(location.pathname + location.search).toBe('/g/tiny-game/canonical?room=ABCD');
  expect(mountHeader).toHaveBeenCalledWith(document.getElementById('site-header'), {
    context: 'play',
  });
  expect(fetcher).toHaveBeenCalledWith(
    new URL('/services/store/public/games/tiny-game', location.href),
    {
      credentials: 'omit',
    },
  );
  expect(setTitle).not.toHaveBeenCalled();
  finish(Response.json({ title: 'Sky Race' }));
  await vi.waitFor(() => expect(setTitle).toHaveBeenCalledWith('Sky Race'));
  expect(postMessage).not.toHaveBeenCalled();
});
it('uses the configured Store base for title metadata and passes it to the loader', async () => {
  const meta = document.createElement('meta');
  meta.name = 'gameable-store-api';
  meta.content = 'https://store.test/custom/api';
  document.head.append(meta);
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ title: 'Custom title' }));
  vi.stubGlobal('fetch', fetcher);
  try {
    await import('./main');
    expect(fetcher).toHaveBeenCalledWith(
      new URL('https://store.test/custom/api/public/games/tiny-game'),
      {
        credentials: 'omit',
      },
    );
    expect(loaderOptions().storeApiBase).toBe(meta.content);
    await vi.waitFor(() => expect(setTitle).toHaveBeenCalledWith('Custom title'));
  } finally {
    meta.remove();
  }
});

it.each([503, 'malformed', 'network', 'invalid-title', 'null'])(
  'leaves the title empty and still boots when metadata is %s',
  async (failure) => {
    const fetcher = vi.fn<typeof fetch>();
    if (failure === 'network') fetcher.mockRejectedValue(new TypeError('Network error'));
    else if (failure === 'malformed') fetcher.mockResolvedValue(new Response('{'));
    else if (failure === 'invalid-title') fetcher.mockResolvedValue(Response.json({ title: 42 }));
    else if (failure === 'null') fetcher.mockResolvedValue(Response.json(null));
    else fetcher.mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetcher);
    await import('./main');
    // Drain metadata's fetch/json continuations before checking the absent update.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(boot).toHaveBeenCalledTimes(1);
    expect(setTitle).not.toHaveBeenCalled();
  },
);
it('leaves invalid-route error reporting to the loader', async () => {
  history.replaceState(null, '', '/invalid');
  const mountNotice = vi.spyOn(await import('./maintenanceNotice'), 'mountMaintenanceNotice');
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  await import('./main');
  expect(fetcher).not.toHaveBeenCalled();
  expect(mountNotice).not.toHaveBeenCalled();
  expect(boot).toHaveBeenCalledTimes(1);
});

it('mounts standalone maintenance alongside the canonical public games lookup', async () => {
  const href = 'https://play.test/g/tiny-game/old-slug?embed=false';
  vi.stubGlobal('location', new URL(href));
  const mountNotice = vi
    .spyOn(await import('./maintenanceNotice'), 'mountMaintenanceNotice')
    .mockReturnValue(undefined);
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ title: 'Tiny Game' }));
  vi.stubGlobal('fetch', fetcher);

  await import('./main');

  expect(mountNotice).toHaveBeenCalledWith(
    document.getElementById('player'),
    'https://play.test',
  );
  expect(fetcher).toHaveBeenCalledWith(
    new URL('https://play.test/services/store/public/games/tiny-game'),
    { credentials: 'omit' },
  );
  expect(loaderOptions().href).toBe(href);
});

function embedPage(referrer: string, top = { location: { href: '' } }) {
  history.replaceState(null, '', '/g/tiny-game/old-slug?embed=1');
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  const postMessage = vi.fn();
  vi.stubGlobal('window', { parent: { postMessage }, top });
  return postMessage;
}

it('boots an embedded game without chrome and relays ready, room join, and exit', async () => {
  const top = { location: { href: '' } };
  const postMessage = embedPage('https://store.test:8443/games/tiny-game', top);
  const mountNotice = vi.spyOn(await import('./maintenanceNotice'), 'mountMaintenanceNotice');
  const { bootLoader } = await vi.importActual<typeof import('./loader')>('./loader');
  boot.mockImplementation(bootLoader);
  const storage = document.createElement('meta');
  storage.name = 'gameable-storage';
  storage.content = 'https://storage.test/';
  document.head.append(storage);
  const fetcher = vi.fn<typeof fetch>().mockImplementation((input) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname.endsWith('/live.json'))
      return Promise.resolve(Response.json({ version: '0.0.9' }));
    if (url.pathname.endsWith('/manifest.json')) {
      return Promise.resolve(
        Response.json({
          gameId: 'tiny-game',
          version: '0.0.9',
          slug: 'canonical',
          engine: { version: '0.1.0' },
          talk: { characters: ['elora'] },
        }),
      );
    }
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  vi.stubGlobal('fetch', fetcher);
  try {
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    expect(document.body.classList.contains('gm-embed')).toBe(true);
    expect(document.getElementById('site-header')).toBeNull();
    expect(mountHeader).not.toHaveBeenCalled();
    expect(mountNotice).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher).toHaveBeenCalledWith(
      new URL('/services/store/public/games/tiny-game/plays', location.href),
      { method: 'POST', keepalive: true },
    );
    expect(postMessage).not.toHaveBeenCalled();
    const frame = document.querySelector('iframe')!;
    expect(new URLSearchParams(new URL(frame.src).hash.slice(1)).has('gameable-talk')).toBe(false);
    const send = (event: string, data = {}) =>
      document.defaultView!.dispatchEvent(
        new MessageEvent('message', {
          origin: new URL(frame.src).origin,
          source: frame.contentWindow,
          data: { type: `gameable:frame:v1:${event}`, ...data },
        }),
      );
    send('ready');
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    send('room', { code: 'ABCD' });
    expect(location.pathname + location.search).toBe('/g/tiny-game/old-slug?embed=1');
    send('join', { code: 'ABCD' });
    expect(top.location.href).toBe(new URL('/g/tiny-game/canonical?room=ABCD', location.href).href);
    send('exit');
    expect(postMessage.mock.calls).toEqual([
      [{ source: 'gameable-embed', v: 1, event: 'ready' }, 'https://store.test:8443'],
      [{ source: 'gameable-embed', v: 1, event: 'exit' }, 'https://store.test:8443'],
    ]);
  } finally {
    storage.remove();
  }
});

it.each([
  { name: 'live with defaults', relay: '/services/games/talk/tiny-game/1.0.0/' },
  {
    name: 'draft with a relative base',
    draft: true,
    talkBase: 'custom/talk',
    relay: '/custom/talk/tiny-game/2.0.0%2Bdraft/',
  },
  {
    name: 'live with an absolute base',
    talkBase: 'https://relay.test/talk/',
    relay: 'https://relay.test/talk/tiny-game/1.0.0/',
  },
  { name: 'live without talk', talkBase: 'https://relay.test/talk/', relay: null },
])('adds the expected site relay fragment for $name', async ({ draft, talkBase, relay }) => {
  embedPage('');
  if (draft) history.replaceState(null, '', `${location.href}&draft=1`);
  const { bootLoader } = await vi.importActual<typeof import('./loader')>('./loader');
  boot.mockImplementation(bootLoader);
  const storage = document.createElement('meta');
  storage.name = 'gameable-storage';
  storage.content = 'https://storage.test/';
  const talkMeta = document.createElement('meta');
  talkMeta.name = 'gameable-talk';
  if (talkBase !== undefined) {
    talkMeta.content = talkBase;
    document.head.append(talkMeta);
  }
  document.head.append(storage);
  const talk = relay === null ? undefined : { characters: ['elora'] };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ version: draft ? '2.0.0+draft' : '1.0.0' }))
    .mockResolvedValueOnce(Response.json({ kind: 'site', entry: 'site/index.html', talk }))
    .mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetcher);
  try {
    await import('./main');
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const frameUrl = new URL(document.querySelector('iframe')!.src);
    const params = new URLSearchParams(frameUrl.hash.slice(1));
    expect(params.get('gameable-talk')).toBe(
      relay === null ? null : new URL(relay, location.origin).href,
    );
    expect(params.get('gameable-parent')).toBe(location.origin);
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      new URL(`https://storage.test/games/tiny-game/${draft ? 'draft' : 'live'}.json`),
      { cache: 'no-store' },
    );
  } finally {
    storage.remove();
    talkMeta.remove();
    const session = (await boot.mock.results[0]?.value) as { dispose(): void } | undefined;
    session?.dispose();
  }
});

it.each([new Error('Published version is unavailable'), 'Network failure'])(
  'posts a single loader error and falls back to the play origin when the referrer is empty',
  async (error) => {
    const postMessage = embedPage('');
    if (error instanceof Error) {
      boot.mockImplementation((options: ReturnType<typeof loaderOptions>) => {
        options.onError?.(error);
        return Promise.reject(error);
      });
    } else {
      boot.mockRejectedValue(error);
    }
    await import('./main');
    const message = error instanceof Error ? error.message : 'The game could not start.';
    await vi.waitFor(() =>
      expect(postMessage.mock.calls).toEqual([
        [{ source: 'gameable-embed', v: 1, event: 'error', message }, location.origin],
      ]),
    );
    expect(document.getElementById('status')?.textContent).toBe(message);
  },
);

it('joins in the embedded frame when top navigation is blocked', async () => {
  embedPage('https://store.test/games/tiny-game', {
    get location(): Location {
      throw new DOMException('Navigation blocked', 'SecurityError');
    },
  });
  const assign = vi.fn();
  vi.stubGlobal('location', { href: location.href, origin: location.origin, assign });
  await import('./main');
  const room = new URL('/g/tiny-game/canonical?room=ABCD', location.href);
  loaderOptions().navigate?.(room.href);
  room.searchParams.set('embed', '1');
  expect(assign).toHaveBeenCalledWith(room.href);
});

it('sends only exit if the game exits before the loader resolves', async () => {
  const postMessage = embedPage('https://store.test/games/tiny-game');
  boot.mockImplementation((options: ReturnType<typeof loaderOptions>) => {
    options.onExit?.();
    return Promise.resolve();
  });
  await import('./main');
  await vi.waitFor(() => expect(document.getElementById('status')).toBeNull());
  expect(postMessage.mock.calls).toEqual([
    [{ source: 'gameable-embed', v: 1, event: 'exit' }, 'https://store.test'],
  ]);
});

it.each([
  {
    kind: 'site',
    state: 'beta',
    publishedAt: undefined,
    text: 'v0.0.9 · beta',
    title: 'v0.0.9 · beta',
  },
  {
    kind: 'site',
    state: 'published',
    publishedAt: '2026-11-08T23:30:00Z',
    text: 'v0.0.9 · 8 Nov',
    title: 'v0.0.9 · published · 2026-11-08T23:30:00.000Z',
  },
  {
    kind: 'bundle',
    state: 'beta',
    publishedAt: '2026-11-08T23:30:00Z',
    text: 'v0.0.9 · beta · 8 Nov',
    title: 'v0.0.9 · beta · 2026-11-08T23:30:00.000Z',
  },
  {
    kind: 'bundle',
    state: 'published',
    publishedAt: undefined,
    text: 'v0.0.9',
    title: 'v0.0.9 · published',
  },
  { kind: 'site', state: undefined, publishedAt: undefined, text: 'v0.0.9', title: 'v0.0.9' },
  { kind: 'site', state: undefined, publishedAt: 'invalid', text: 'v0.0.9', title: 'v0.0.9' },
])(
  'shows the selected $kind version before game readiness: $state / $publishedAt',
  async (test) => {
    const { bootLoader } = await vi.importActual<typeof import('./loader')>('./loader');
    const { mountSiteHeader } =
      await vi.importActual<typeof import('./siteHeader')>('./siteHeader');
    boot.mockImplementation(bootLoader);
    mountHeader.mockImplementation(mountSiteHeader);
    history.replaceState(null, '', '/g/tiny-game/old-slug?v=9.9.9&unknown=ignored');
    const storage = document.createElement('meta');
    storage.name = 'gameable-storage';
    storage.content = 'https://storage.test/';
    document.head.append(storage);
    const fetcher = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname.endsWith('/live.json'))
        return Promise.resolve(
          Response.json({ version: '0.0.9', state: test.state, publishedAt: test.publishedAt }),
        );
      if (url.pathname.endsWith('/manifest.json'))
        return Promise.resolve(
          Response.json(
            test.kind === 'site'
              ? { kind: 'site', entry: 'site/index.html', room: 'race' }
              : {
                  gameId: 'tiny-game',
                  version: '0.0.9',
                  slug: 'canonical',
                  engine: { version: '0.1.0' },
                },
          ),
        );
      if (url.pathname === '/services/store/public/games/tiny-game')
        return Promise.resolve(
          Response.json({
            title: 'Sky Race',
            version: '8.8.8',
            state: 'beta',
            publishedAt: '2000-01-01T00:00:00Z',
          }),
        );
      return Promise.resolve(new Response(null, { status: 401 }));
    });
    vi.stubGlobal('fetch', fetcher);
    let session: { dispose(): void } | undefined;
    try {
      await import('./main');
      await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
      const tag = document.querySelector<HTMLElement>('[data-testid="game-version"]')!;
      expect(tag.textContent).toBe(test.text);
      expect(tag.title).toBe(test.title);
      expect(tag.hidden).toBe(false);
      expect(tag.closest('#site-header')).not.toBeNull();
      expect(document.getElementById('player')!.contains(tag)).toBe(false);
      const frame = document.querySelector('iframe')!;
      const src = new URL(frame.src);
      const params = new URLSearchParams(src.hash.slice(1));
      expect(params.get(test.kind === 'site' ? 'gameable-version' : 'version')).toBe('0.0.9');
      if (test.kind === 'site') expect(src.pathname).toBe('/games/tiny-game/0.0.9/site/index.html');
      expect(params.has('v')).toBe(false);
      expect(params.has('unknown')).toBe(false);
      const storageRequests = fetcher.mock.calls
        .map(([input]) => new URL(input instanceof Request ? input.url : input, location.href))
        .filter((url) => url.origin === new URL(storage.content).origin);
      expect(storageRequests.map((url) => url.pathname)).toEqual([
        '/games/tiny-game/live.json',
        '/games/tiny-game/0.0.9/manifest.json',
      ]);
      if (test.kind === 'bundle')
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: src.origin,
            source: frame.contentWindow,
            data: { type: 'gameable:frame:v1:ready' },
          }),
        );
      session = await (boot.mock.results[0].value as Promise<{ dispose(): void }>);
    } finally {
      session?.dispose();
      const header = mountHeader.mock.results[0].value as ReturnType<typeof mountSiteHeader>;
      header.dispose();
      storage.remove();
    }
  },
);
