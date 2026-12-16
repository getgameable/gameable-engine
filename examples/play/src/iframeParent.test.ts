// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://player.test/"}
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { buildFrameUrl, bootLoader } from './loader';
import { embedFrame } from './iframeParent';
import { trustedMessage } from './frameProtocol';
import raceSettings from '../../race-modular/settings.json';

const url = () =>
  buildFrameUrl(new URL('https://storage.test/prefix/engine/abc/player.js'), location.href, {
    gameId: 'tiny-game',
    version: '1.0.0+one',
    mode: 'online',
    roomCode: 'ABCD',
    roomsUrl: '/services/rooms',
  });
beforeEach(() => {
  vi.stubEnv('VITE_GAMEABLE_PLAY_ORIGIN', location.origin);
  vi.stubEnv('VITE_GAMEABLE_STUDIO_URL', 'https://app.gameable.com');
  vi.stubEnv('VITE_GAMEABLE_STUDIO_API_URL', 'https://app-origin.gameable.com');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  document.body.replaceChildren();
});
function message(
  frame: HTMLIFrameElement,
  type: string,
  origin = 'https://storage.test',
  source: Window = frame.contentWindow!,
) {
  window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type } }));
}
it('builds a distinct storage-origin URL with pinned identity and absolute rooms', () => {
  const frame = url();
  expect(frame.origin).not.toBe(location.origin);
  expect(frame.pathname).toBe('/prefix/engine/abc/frame.html');
  expect(Object.fromEntries(new URLSearchParams(frame.hash.slice(1)))).toEqual({
    game: 'tiny-game',
    version: '1.0.0+one',
    mode: 'online',
    room: 'ABCD',
    rooms: new URL('/services/rooms', location.href).href,
    parent: location.origin,
    public: location.href,
  });
  expect(() =>
    buildFrameUrl(new URL('/engine/abc/player.js', location.href), location.href, {
      gameId: 'tiny-game',
      version: '1.0.0',
      mode: 'solo',
    }),
  ).toThrow('different origin');
  expect(() =>
    embedFrame({ mount: document.body, frameUrl: new URL('/frame.html', location.href) }),
  ).toThrow('different origin');
});
it('forwards only the guestWorker opt-in onto the frame query', () => {
  const player = new URL('https://storage.test/engine/abc/player.js');
  const session = { gameId: 'tiny-game', version: '1.0.0', mode: 'solo' } as const;
  expect(buildFrameUrl(player, 'https://play.test/g/tiny-game/tiny', session).search).toBe('');
  expect(
    buildFrameUrl(player, 'https://play.test/g/tiny-game/tiny?guestWorker=1&x=2', session).search,
  ).toBe('?guestWorker=1');
});
it('checks origin, sending window, protocol version, direction and payload', () => {
  const check = (
    origin: string,
    source: Window,
    data: unknown,
    side: 'parent' | 'frame' = 'parent',
  ) =>
    trustedMessage(
      new MessageEvent('message', { origin, source, data }),
      window,
      'https://play.test',
      side,
    );
  expect(check('https://play.test', window, { type: 'gameable:parent:v1:start' })).toBe(true);
  expect(check('https://evil.test', window, { type: 'gameable:parent:v1:start' })).toBe(false);
  expect(check('https://play.test', {} as Window, { type: 'gameable:parent:v1:start' })).toBe(
    false,
  );
  for (const type of ['gameable:parent:v2:start', 'gameable:frame:v1:ready', 'start'])
    expect(check('https://play.test', window, { type })).toBe(false);
  expect(check('https://play.test', window, { type: 'gameable:frame:v1:error' }, 'frame')).toBe(
    false,
  );
});
it('removes a stalled iframe and reports once even after ready resolved', async () => {
  vi.useFakeTimers();
  const failed = vi.fn();
  const pending = embedFrame({ mount: document.body, frameUrl: url(), onError: failed });
  const frame = document.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-pointer-lock');
  expect(frame.allow).toBe('fullscreen; gamepad; autoplay; microphone');
  const post = vi.spyOn(frame.contentWindow!, 'postMessage');
  message(frame, 'gameable:frame:v1:ready', 'https://evil.test');
  expect(post).not.toHaveBeenCalled();
  message(frame, 'gameable:frame:v1:ready');
  await pending;
  expect(post).toHaveBeenCalledWith({ type: 'gameable:parent:v1:start' }, 'https://storage.test');
  vi.advanceTimersByTime(3000);
  expect(frame.isConnected).toBe(true);
  vi.advanceTimersByTime(250);
  expect(frame.isConnected).toBe(false);
  expect(failed).toHaveBeenCalledOnce();
  expect(post).toHaveBeenLastCalledWith(
    { type: 'gameable:parent:v1:stop' },
    'https://storage.test',
  );
  vi.advanceTimersByTime(4000);
  expect(failed).toHaveBeenCalledOnce();
});
it('accepts only trusted heartbeats and ignores hidden time', async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const failed = vi.fn();
  const pending = embedFrame({ mount: document.body, frameUrl: url(), onError: failed });
  const frame = document.querySelector('iframe')!;
  message(frame, 'gameable:frame:v1:ready');
  const session = await pending;
  vi.advanceTimersByTime(2500);
  message(frame, 'gameable:frame:v1:heartbeat');
  vi.advanceTimersByTime(2500);
  expect(failed).not.toHaveBeenCalled();
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(10000);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(2500);
  message(frame, 'gameable:frame:v1:heartbeat', 'https://evil.test');
  vi.advanceTimersByTime(750);
  expect(frame.isConnected).toBe(false);
  expect(failed).toHaveBeenCalledOnce();
  session.dispose();
  hidden.mockRestore();
});
it('does not count time when the page gets no animation frames (background or covered window)', async () => {
  vi.useFakeTimers();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const raf = vi.fn(() => 1);
  vi.stubGlobal('requestAnimationFrame', raf);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const failed = vi.fn();
  const pending = embedFrame({ mount: document.body, frameUrl: url(), onError: failed });
  const frame = document.querySelector('iframe')!;
  message(frame, 'gameable:frame:v1:ready');
  const session = await pending;
  expect(raf).toHaveBeenCalled();
  vi.advanceTimersByTime(10000);
  expect(failed).not.toHaveBeenCalled();
  expect(frame.isConnected).toBe(true);
  session.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('tears down on frame error, exit, and explicit stop', async () => {
  for (const action of ['error', 'exit', 'dispose']) {
    const failed = vi.fn();
    const exited = vi.fn();
    const pending = embedFrame({
      mount: document.body,
      frameUrl: url(),
      onError: failed,
      onExit: exited,
    });
    const frame = document.querySelector('iframe')!;
    message(frame, 'gameable:frame:v1:ready');
    const session = await pending;
    if (action === 'dispose') session.dispose();
    else
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: url().origin,
          source: frame.contentWindow,
          data: { type: `gameable:frame:v1:${action}`, message: 'guest failed' },
        }),
      );
    expect(frame.isConnected).toBe(false);
    expect(failed).toHaveBeenCalledTimes(action === 'error' ? 1 : 0);
    expect(exited).toHaveBeenCalledTimes(action === 'exit' ? 1 : 0);
  }
});
it('unpublished games create no iframe and fetch only live.json', async () => {
  const get = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ state: 'unpublished', version: '1.0.0' }));
  await expect(
    bootLoader({
      storageBase: 'https://storage.test/',
      href: new URL('/g/tiny-game/tiny', location.href).href,
      mount: document.body,
      replace: vi.fn(),
      get,
    }),
  ).rejects.toThrow('unavailable');
  expect(get).toHaveBeenCalledOnce();
  expect(document.querySelector('iframe')).toBeNull();
});
it.each(['old', '%E2%9C%93', 'canonical'])(
  'resolves a UUID with slug %s and embeds the pinned runtime frame',
  async (slug) => {
    const manifest = {
      gameId: '16362e1d-5fbe-4178-9092-e0de36c165f1',
      version: '1.0.0',
      slug: 'canonical',
      engine: { version: '0.1.0' },
    };
    const get = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: '1.0.0' }))
      .mockResolvedValueOnce(Response.json(manifest));
    const replace = vi.fn();
    const pending = bootLoader({
      storageBase: 'https://storage.test/prefix/',
      href: new URL(
        `/g/16362e1d-5fbe-4178-9092-e0de36c165f1/${slug}?solo&look=chosen`,
        location.href,
      ).href,
      mount: document.body,
      replace,
      get,
    });
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    const frame = document.querySelector('iframe')!;
    const src = new URL(frame.src);
    expect(src.origin).not.toBe(location.origin);
    expect(src.pathname).toBe('/prefix/engine/0.1.0/frame.html');
    const params = new URLSearchParams(src.hash.slice(1));
    expect(params.get('version')).toBe('1.0.0');
    expect(params.get('mode')).toBe('solo');
    expect(params.get('public')).toBe(
      new URL('/g/16362e1d-5fbe-4178-9092-e0de36c165f1/canonical?solo&look=chosen', location.href)
        .href,
    );
    expect(params.get('rooms')).toBe(new URL('/services/rooms/', location.href).href);
    if (slug === 'canonical') expect(replace).not.toHaveBeenCalled();
    else
      expect(replace).toHaveBeenCalledWith(
        new URL('/g/16362e1d-5fbe-4178-9092-e0de36c165f1/canonical?solo&look=chosen', location.href)
          .href,
      );
    expect(get).toHaveBeenCalledTimes(3);
    expect((get.mock.calls[2][0] as URL).href).toContain(
      `/services/store/public/games/${manifest.gameId}/plays`,
    );
    message(frame, 'gameable:frame:v1:ready');
    (await pending).dispose();
  },
);
it('gives a loading frame 30 s before ready, then rejects and removes it', async () => {
  vi.useFakeTimers();
  const pending = embedFrame({ mount: document.body, frameUrl: url() });
  const failure = expect(pending).rejects.toThrow('did not start within 30 seconds');
  // A first visit may still be downloading the runtime: no heartbeat is owed before ready.
  vi.advanceTimersByTime(3250);
  expect(document.querySelector('iframe')).not.toBeNull();
  vi.advanceTimersByTime(27000);
  await failure;
  expect(document.querySelector('iframe')).toBeNull();
});

it.each([
  ['tiny-game', true],
  ['other-game', false],
])('only delegates device motion to host-listed site IDs (%s)', async (allowedId, expected) => {
  const meta = document.createElement('meta');
  meta.name = 'gameable-motion-game';
  meta.content = allowedId;
  document.head.append(meta);
  onTestFinished(() => meta.remove());
  const get = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ version: '1.2.3+site' }))
    .mockResolvedValueOnce(Response.json({ kind: 'site', entry: 'site/index.html', files: [] }))
    .mockResolvedValueOnce(Response.json({}));
  const session = await bootLoader({
    storageBase: 'https://storage.test/prefix/',
    href: new URL('/g/tiny-game/other-game?motion=1&solo', location.href).href,
    mount: document.body,
    replace: vi.fn(),
    get,
  });
  try {
    const frame = document.querySelector('iframe')!;
    expect(frame.allow).toBe(
      'fullscreen; gamepad; autoplay; microphone' + (expected ? '; accelerometer; gyroscope' : ''),
    );
  } finally {
    session.dispose();
  }
});

it.each([false, true])(
  'embeds a pinned site without fetching a runtime (draft=%s)',
  async (draft) => {
    vi.useFakeTimers();
    const get = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: '1.2.3+site' }))
      .mockResolvedValueOnce(Response.json({ kind: 'site', entry: 'site/index.html', files: [] }))
      .mockResolvedValueOnce(Response.json({}));
    const failed = vi.fn();
    const replace = vi.fn();
    const session = await bootLoader({
      storageBase: 'https://storage.test/prefix/',
      href: new URL(`/g/tiny-game/tiny?solo${draft ? '&draft=1' : ''}`, location.href).href,
      mount: document.body,
      replace,
      get,
      onError: failed,
    });
    const frame = document.querySelector('iframe')!;
    // the fragment names the play page as the only parent the game's page client may ask
    expect(frame.src).toBe(
      `https://storage.test/prefix/games/tiny-game/1.2.3%2Bsite/site/index.html#gameable-parent=${encodeURIComponent(location.origin)}`,
    );
    expect(frame.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin allow-pointer-lock',
    );
    expect(frame.allow).toBe('fullscreen; gamepad; autoplay; microphone');
    expect(get.mock.calls.map(([input]) => (input as URL).href)).toEqual([
      `https://storage.test/prefix/games/tiny-game/${draft ? 'draft' : 'live'}.json`,
      'https://storage.test/prefix/games/tiny-game/1.2.3%2Bsite/manifest.json',
      new URL('/services/store/public/games/tiny-game/plays', location.href).href,
    ]);
    expect(replace).not.toHaveBeenCalled();
    // No ready message or heartbeats, including after the bundle's loading deadline.
    vi.advanceTimersByTime(31000);
    expect(frame.isConnected).toBe(true);
    expect(failed).not.toHaveBeenCalled();
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');
    message(frame, 'gameable:frame:v1:ready');
    expect(post).toHaveBeenCalledWith({ type: 'gameable:parent:v1:start' }, 'https://storage.test');
    vi.advanceTimersByTime(4000);
    expect(frame.isConnected).toBe(true);
    // A mounted site cannot trigger a Studio lookup without a player action.
    get.mockResolvedValueOnce(Response.json({ characters: [] }));
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow!,
        origin: 'https://storage.test',
        data: { type: 'gameable:frame:v1:characters', id: 7 },
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(3);
    const guest = document.querySelector<HTMLButtonElement>('.gm-site-choice button:last-child')!;
    expect(guest).toBeTruthy();
    guest.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(post).toHaveBeenCalledWith(
      {
        type: 'gameable:parent:v1:characters',
        id: 7,
        result: { state: 'ok', characters: [], choice: 'guest' },
      },
      'https://storage.test',
    );
    session.dispose();
    expect(frame.isConnected).toBe(false);
  },
);

it('refuses a same-origin site frame', async () => {
  const get = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ version: '1.0.0' }))
    .mockResolvedValueOnce(Response.json({ kind: 'site', entry: 'site/index.html', files: [] }));
  await expect(
    bootLoader({
      storageBase: new URL('/storage/', location.href).href,
      href: new URL('/g/tiny-game/tiny', location.href).href,
      mount: document.body,
      replace: vi.fn(),
      get,
    }),
  ).rejects.toThrow('Game frame must use a different origin from the loader');
  expect(document.querySelector('iframe')).toBeNull();
  expect(get).toHaveBeenCalledTimes(2);
});

it('accepts site character messages only from the exact frame and origin without ready', async () => {
  const session = await embedFrame({ mount: document.body, frameUrl: url(), watchdog: false });
  const frame = document.querySelector('iframe')!;
  const post = vi.spyOn(frame.contentWindow!, 'postMessage');
  const send = (origin: string, source: Window = frame.contentWindow!) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin,
        data: { type: 'gameable:frame:v1:characters', id: 1 },
      }),
    );
  send('https://evil.test');
  send(url().origin, window);
  await Promise.resolve();
  expect(post).not.toHaveBeenCalled();
  send(url().origin);
  await Promise.resolve();
  expect(post).toHaveBeenCalledWith(
    { type: 'gameable:parent:v1:characters', id: 1, result: { state: 'unavailable' } },
    url().origin,
  );
  session.dispose();
});

it('updates only the public room address, delegates copy, and ignores malformed or untrusted requests', async () => {
  const replace = vi.fn();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const pending = embedFrame({
    mount: document.body,
    frameUrl: url(),
    publicHref: new URL('/g/tiny-game/canonical?solo&look=chosen', location.href).href,
    replace,
  });
  const frame = document.querySelector('iframe')!;
  const post = vi.spyOn(frame.contentWindow!, 'postMessage');
  message(frame, 'gameable:frame:v1:ready');
  const session = await pending;
  const send = (data: unknown, origin = url().origin, source: Window = frame.contentWindow!) =>
    window.dispatchEvent(new MessageEvent('message', { origin, source, data }));
  send({ type: 'gameable:frame:v1:room', code: 'ABCD' }, 'https://evil.test');
  send({ type: 'gameable:frame:v1:room', code: 'ABCD' }, url().origin, window);
  send({ type: 'gameable:frame:v1:room', code: '../bad' });
  expect(replace).not.toHaveBeenCalled();
  send({ type: 'gameable:frame:v1:room', code: 'ABCD' });
  const publicHref = new URL('/g/tiny-game/canonical?look=chosen&room=ABCD', location.href).href;
  expect(replace).toHaveBeenLastCalledWith(publicHref);
  send({ type: 'gameable:frame:v1:copy', code: 'ABCD', id: 1 });
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(publicHref));
  expect(post).toHaveBeenCalledWith(
    { type: 'gameable:parent:v1:copied', id: 1, ok: true },
    url().origin,
  );
  writeText.mockRejectedValueOnce(new Error('refused'));
  send({ type: 'gameable:frame:v1:copy', code: 'ABCD', id: 2 });
  await vi.waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      { type: 'gameable:parent:v1:copied', id: 2, ok: false },
      url().origin,
    ),
  );
  send({ type: 'gameable:frame:v1:room', code: null });
  expect(replace).toHaveBeenLastCalledWith(
    new URL('/g/tiny-game/canonical?look=chosen', location.href).href,
  );
  send({ type: 'gameable:frame:v1:copy', code: 'ABCD', id: 3 });
  session.dispose();
  send({ type: 'gameable:frame:v1:copy', code: 'ABCD', id: 4 });
  await Promise.resolve();
  expect(writeText).toHaveBeenCalledTimes(2);
});

it('validates new protocol payloads and direction', () => {
  const check = (data: unknown, side: 'frame' | 'parent') =>
    trustedMessage(
      new MessageEvent('message', { origin: location.origin, source: window, data }),
      window,
      location.origin,
      side,
    );
  for (const data of [
    { type: 'gameable:frame:v1:room', code: null },
    { type: 'gameable:frame:v1:copy', code: 'ABCD', id: 0 },
  ]) {
    expect(check(data, 'frame')).toBe(true);
    expect(check(data, 'parent')).toBe(false);
  }
  expect(check({ type: 'gameable:parent:v1:copied', id: 0, ok: true }, 'frame')).toBe(false);
  for (const data of [
    { type: 'gameable:frame:v1:room' },
    { type: 'gameable:frame:v1:copy', code: 'ABCD', id: -1 },
    { type: 'gameable:parent:v1:copied', id: 0, ok: 'yes' },
  ]) {
    expect(check(data, 'frame')).toBe(false);
    expect(check(data, 'parent')).toBe(false);
  }
});

it('checks frame identity, waits for player consent and aborts the Studio request on disposal', async () => {
  mockDialog();
  const characters = {
    endpoint: 'https://app-origin.gameable.com/companion/play/characters',
    studio: 'https://app.gameable.com/',
  };
  const get = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ characters: [] }));
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const pending = embedFrame({ mount: document.body, frameUrl: url(), characters, get });
  const frame = document.querySelector('iframe')!;
  const post = vi.spyOn(frame.contentWindow!, 'postMessage');
  const send = (data: unknown, origin = url().origin, source = frame.contentWindow) =>
    window.dispatchEvent(new MessageEvent('message', { origin, source, data }));
  send({ type: 'gameable:frame:v1:characters', id: 0 });
  expect(get).not.toHaveBeenCalled();
  message(frame, 'gameable:frame:v1:ready');
  const session = await pending;
  send({ type: 'gameable:frame:v1:characters', id: 0 }, 'https://evil.test');
  send({ type: 'gameable:frame:v1:characters', id: 0 }, url().origin, window);
  send({ type: 'gameable:frame:v1:characters', id: 0, endpoint: 'https://evil.test' });
  send({ type: 'gameable:frame:v1:studio', url: 'https://evil.test' });
  expect(get).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  send({ type: 'gameable:frame:v1:studio' });
  expect(open).not.toHaveBeenCalled();
  let signal!: AbortSignal;
  let finish!: (response: Response) => void;
  get.mockImplementationOnce((_input, init) => {
    signal = init!.signal!;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  send({ type: 'gameable:frame:v1:characters', id: 4 });
  expect(get).not.toHaveBeenCalled();
  document.querySelector<HTMLButtonElement>('.gm-site-choice button')!.click();
  expect(get).toHaveBeenCalledWith(
    characters.endpoint,
    expect.objectContaining({ credentials: 'include' }),
  );
  session.dispose();
  expect(signal.aborted).toBe(true);
  const count = post.mock.calls.length;
  finish(Response.json({ characters: [] }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(post).toHaveBeenCalledTimes(count);
  open.mockRestore();
});

it('rejects malformed character replies and requests', () => {
  const check = (data: unknown, side: 'frame' | 'parent') =>
    trustedMessage(
      new MessageEvent('message', { origin: location.origin, source: window, data }),
      window,
      location.origin,
      side,
    );
  for (const result of [
    { state: 'signed-out' },
    { state: 'unavailable' },
    {
      state: 'ok',
      characters: [
        { name: 'Tove', link: 'https://cc.test/tove', image: 'https://cc.test/tove.png' },
      ],
    },
  ]) {
    const data = { type: 'gameable:parent:v1:characters', id: 1, result };
    expect(check(data, 'parent')).toBe(true);
    expect(check(data, 'frame')).toBe(false);
  }
  for (const result of [
    null,
    { state: 'error' },
    { state: 'ok' },
    { state: 'ok', characters: [null] },
    { state: 'ok', characters: [], choice: 'character' },
    { state: 'ok', characters: [], choice: 'unknown' },
    { state: 'ok', characters: [{ name: 3, link: 'x' }] },
  ])
    expect(check({ type: 'gameable:parent:v1:characters', id: 1, result }, 'parent')).toBe(false);
  for (const id of [-1, 1.5, '1', NaN]) {
    expect(check({ type: 'gameable:frame:v1:characters', id }, 'frame')).toBe(false);
    expect(
      check(
        { type: 'gameable:parent:v1:characters', id, result: { state: 'signed-out' } },
        'parent',
      ),
    ).toBe(false);
  }
});

const customCharacters = {
  endpoint: 'https://cc.test/characters',
  studio: 'https://cc.test/studio',
};

it.each([
  {
    name: 'stock',
    characters: raceSettings.ui.characters,
    expected: {
      endpoint: 'https://studio-data.test/companion/play/characters',
      studio: 'https://studio.test/',
    },
  },
  { name: 'custom', characters: customCharacters, expected: undefined },
])(
  'resolves $name character settings from the pinned bundle before embedding',
  async ({ characters, expected }) => {
    vi.stubEnv('VITE_GAMEABLE_STUDIO_URL', 'https://studio.test');
    vi.stubEnv('VITE_GAMEABLE_STUDIO_API_URL', 'https://studio-data.test');
    vi.resetModules();
    vi.doMock('gameable/net/page', async (importOriginal) => ({
      ...(await importOriginal<typeof import('gameable/net/page')>()),
      STUDIO_URL: 'https://studio.test',
      STUDIO_MY_CHARACTERS_ENDPOINT: 'https://studio-data.test/companion/play/characters',
    }));
    const { bootLoader } = await import('./loader');
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    onTestFinished(() => {
      vi.doUnmock('gameable/net/page');
      open.mockRestore();
    });
    const get = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: '1.2.3' }))
      .mockResolvedValueOnce(
        Response.json({
          gameId: 'tiny-game',
          version: '1.2.3',
          slug: 'tiny',
          engine: { version: '0.1.0' },
          settings: 'settings.json',
        }),
      )
      .mockResolvedValueOnce(Response.json({ ui: { characters } }))
      .mockResolvedValueOnce(Response.json({ characters: [] }));
    const pending = bootLoader({
      storageBase: 'https://storage.test/prefix/',
      href: new URL('/g/tiny-game/tiny', location.href).href,
      mount: document.body,
      replace: vi.fn(),
      get,
    });
    await vi.waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    expect((get.mock.calls[2][0] as URL).href).toBe(
      'https://storage.test/prefix/games/tiny-game/1.2.3/settings.json',
    );
    const frame = document.querySelector('iframe')!;
    message(frame, 'gameable:frame:v1:ready');
    const session = await pending;
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        origin: url().origin,
        data: { type: 'gameable:frame:v1:characters', id: 1 },
      }),
    );
    expect(get).toHaveBeenCalledTimes(4);
    if (expected) {
      mockDialog();
      document.querySelector<HTMLButtonElement>('.gm-site-choice button')!.click();
      await vi.waitFor(() =>
        expect(get).toHaveBeenCalledWith(
          expected.endpoint,
          expect.objectContaining({ credentials: 'include' }),
        ),
      );
    } else {
      expect(document.querySelector('.gm-site-choice')).toBeNull();
      expect(get).not.toHaveBeenCalledWith(customCharacters.endpoint, expect.anything());
    }
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        origin: url().origin,
        data: { type: 'gameable:frame:v1:studio' },
      }),
    );
    expect(open).not.toHaveBeenCalled();
    session.dispose();
  },
);

it.each([undefined, '/custom/rooms?region=west'])(
  'pins rooms for a site with a server guest (%s)',
  async (roomsUrl) => {
    const get = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: '1.2.3+site' }))
      .mockResolvedValueOnce(
        Response.json({
          kind: 'site',
          entry: 'site/index.html',
          room: 'room/manifest.json',
          files: [],
        }),
      )
      .mockResolvedValueOnce(Response.json({}));
    const session = await bootLoader({
      storageBase: 'https://storage.test/prefix/',
      href: new URL('/g/tiny-game/tiny', location.href).href,
      mount: document.body,
      replace: vi.fn(),
      get,
      roomsUrl,
    });
    const rooms = new URL(roomsUrl ?? '/services/rooms/', location.href).href;
    expect(document.querySelector('iframe')!.src).toBe(
      `https://storage.test/prefix/games/tiny-game/1.2.3%2Bsite/site/index.html#gameable-parent=${encodeURIComponent(location.origin)}&gameable-rooms=${encodeURIComponent(rooms)}&gameable-game=tiny-game&gameable-version=1.2.3%2Bsite`,
    );
    session.dispose();
  },
);

it.each(['YEFV', 'new', 'quick', undefined])(
  'forwards a site invite %s only for an online room-capable site',
  async (code) => {
    const get = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: '1.2.3' }))
      .mockResolvedValueOnce(
        Response.json({
          kind: 'site',
          entry: 'site/index.html',
          room: 'room/manifest.json',
          files: [],
        }),
      )
      .mockResolvedValue(Response.json({}));
    const session = await bootLoader({
      storageBase: 'https://storage.test/',
      href: new URL(`/g/tiny-game/tiny?${code ? `room=${code}` : 'solo&room=YEFV'}`, location.href)
        .href,
      mount: document.body,
      replace: vi.fn(),
      get,
    });
    const frame = new URL(document.querySelector('iframe')!.src);
    // ?room= too, for games copied from an older race template that read only their own query
    expect(frame.search).toBe(code ? `?room=${code}` : '');
    expect(new URLSearchParams(frame.hash.slice(1)).get('gameable-room')).toBe(code ?? null);
    session.dispose();
  },
);

it('routes site browse choices to the public page and rejects malformed or untrusted joins', async () => {
  const navigate = vi.fn();
  const session = await embedFrame({
    mount: document.body,
    frameUrl: url(),
    watchdog: false,
    navigate,
  });
  const frame = document.querySelector('iframe')!;
  const src = frame.src;
  const send = (code: unknown, origin = url().origin, source: Window = frame.contentWindow!) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source,
        data: { type: 'gameable:frame:v1:join', code },
      }),
    );
  send('YEFV', 'https://evil.test');
  send('YEFV', url().origin, window);
  for (const code of [null, '../bad', 'https://evil.test', '', 42]) send(code);
  expect(navigate).not.toHaveBeenCalled();
  for (const code of ['YEFV', 'new', 'quick']) {
    send(code);
    const expected = new URL(location.href);
    expected.searchParams.delete('solo');
    expected.searchParams.set('room', code);
    expect(navigate).toHaveBeenLastCalledWith(expected.href);
  }
  expect(frame.src).toBe(src);
  session.dispose();
  send('ABCD');
  expect(navigate).toHaveBeenCalledTimes(3);
});

function mockDialog() {
  // jsdom has the dialog element but does not implement the top layer.
  const proto = HTMLDialogElement.prototype;
  if (!proto.showModal) {
    Object.defineProperties(proto, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = true;
        },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) {
          this.open = false;
        },
      },
    });
    onTestFinished(() => {
      Reflect.deleteProperty(proto, 'showModal');
      Reflect.deleteProperty(proto, 'close');
    });
  }
}
it.each([false, true])(
  'shares one explicit choice and clears it on navigation (bundle=%s)',
  async (bundle) => {
    vi.useFakeTimers();
    mockDialog();
    const chosen = { name: 'Kai', link: 'https://app.gameable.com/artist/kai' };
    const get = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        characters: [
          { name: 'Ada', link: 'https://app.gameable.com/artist/ada' },
          { ...chosen, image: 'https://image.test/photo.png' },
        ],
      }),
    );
    const pending = embedFrame({
      mount: document.body,
      frameUrl: url(),
      watchdog: bundle,
      characters: {
        endpoint: 'https://app-origin.gameable.com/companion/play/characters',
        studio: 'https://app.gameable.com/',
      },
      get,
    });
    const frame = document.querySelector('iframe')!;
    frame.dispatchEvent(new Event('load'));
    if (bundle) message(frame, 'gameable:frame:v1:ready');
    const session = await pending;
    const post = vi.spyOn(frame.contentWindow!, 'postMessage');
    const send = (id: number) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          source: frame.contentWindow,
          origin: url().origin,
          data: { type: 'gameable:frame:v1:characters', id },
        }),
      );
    send(1);
    expect(get).not.toHaveBeenCalled();
    const btn = document.querySelector<HTMLButtonElement>('.gm-site-choice button')!;
    btn.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith({ type: 'gameable:parent:v1:choosing', id: 1 }, url().origin);
    expect(post).toHaveBeenCalledTimes(1);
    const buttons = document.querySelectorAll<HTMLButtonElement>('dialog div button');
    expect(buttons).toHaveLength(2);
    for (let i = 0; i < 6; i++) {
      message(frame, 'gameable:frame:v1:heartbeat');
      await vi.advanceTimersByTimeAsync(2000);
    }
    buttons[1].click();
    await vi.advanceTimersByTimeAsync(0);
    expect(post).toHaveBeenLastCalledWith(
      {
        type: 'gameable:parent:v1:characters',
        id: 1,
        result: { state: 'ok', characters: [chosen], choice: 'character' },
      },
      url().origin,
    );
    expect(JSON.stringify(post.mock.calls)).not.toContain('Ada');
    expect(JSON.stringify(post.mock.calls)).not.toContain('photo.png');
    send(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(post).toHaveBeenLastCalledWith(
      {
        type: 'gameable:parent:v1:characters',
        id: 2,
        result: { state: 'ok', characters: [chosen], choice: 'character' },
      },
      url().origin,
    );
    frame.dispatchEvent(new Event('load'));
    send(3);
    expect(document.querySelector('.gm-site-choice')).toBeTruthy();
    session.dispose();
    expect(document.querySelector('.gm-site-choice')).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(post).toHaveBeenLastCalledWith({ type: 'gameable:parent:v1:stop' }, url().origin);
  },
);

it('asks for consent again when the runtime explicitly changes character', async () => {
  vi.useFakeTimers();
  mockDialog();
  const characters = {
    endpoint: 'https://app-origin.gameable.com/companion/play/characters',
    studio: 'https://app.gameable.com/',
  };
  const ada = { name: 'Ada', link: 'https://app.gameable.com/artist/ada' };
  const kai = { name: 'Kai', link: 'https://app.gameable.com/artist/kai' };
  const get = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(Response.json({ characters: [ada, kai] })));
  const pending = embedFrame({ mount: document.body, frameUrl: url(), characters, get });
  const frame = document.querySelector('iframe')!;
  const post = vi.spyOn(frame.contentWindow!, 'postMessage');
  message(frame, 'gameable:frame:v1:ready');
  const session = await pending;
  onTestFinished(() => {
    if (frame.isConnected) session.dispose();
  });
  const request = (id: number, fresh?: true) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame.contentWindow,
        origin: url().origin,
        data: { type: 'gameable:frame:v1:characters', id, ...(fresh && { fresh }) },
      }),
    );
  const select = async (index: number, slow = false) => {
    const consent = document.querySelector<HTMLButtonElement>('.gm-site-choice button');
    expect(consent).not.toBeNull();
    consent!.click();
    await vi.advanceTimersByTimeAsync(0);
    if (slow) {
      for (let i = 0; i < 6; i++) {
        message(frame, 'gameable:frame:v1:heartbeat');
        await vi.advanceTimersByTimeAsync(2000);
      }
    }
    document.querySelectorAll<HTMLButtonElement>('dialog div button')[index].click();
    await vi.advanceTimersByTimeAsync(0);
  };
  request(1);
  await select(0, true);
  request(2, true);
  expect(get).toHaveBeenCalledOnce();
  await select(1);
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenLastCalledWith(
    {
      type: 'gameable:parent:v1:characters',
      id: 2,
      result: { state: 'ok', characters: [kai], choice: 'character' },
    },
    url().origin,
  );
  // Legacy bundle frames also ask again after a timely answer.
  request(3);
  await select(0);
  expect(get).toHaveBeenCalledTimes(3);
});

it('offers a parent-owned Studio link without opening a tab from the frame message', async () => {
  const studio = 'https://app.gameable.com/';
  const pending = embedFrame({
    mount: document.body,
    frameUrl: url(),
    characters: { studio, endpoint: 'https://app-origin.gameable.com/companion/play/characters' },
  });
  const frame = document.querySelector('iframe')!;
  message(frame, 'gameable:frame:v1:ready');
  const session = await pending;
  onTestFinished(() => {
    if (frame.isConnected) session.dispose();
  });
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  onTestFinished(() => open.mockRestore());
  message(frame, 'gameable:frame:v1:studio', 'https://other.test');
  expect(document.querySelector('.gm-site-choice a')).toBeNull();
  message(frame, 'gameable:frame:v1:studio');
  message(frame, 'gameable:frame:v1:studio');
  expect(open).not.toHaveBeenCalled();
  const links = document.querySelectorAll<HTMLAnchorElement>('.gm-site-choice a');
  expect(links).toHaveLength(1);
  expect(links[0].href).toBe(studio);
  expect(links[0].target).toBe('_blank');
  expect(links[0].rel).toBe('noopener noreferrer');
  session.dispose();
  expect(links[0].isConnected).toBe(false);
});
