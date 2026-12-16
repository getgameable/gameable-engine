// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://player.test/"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountSiteHeader, SITE_LINKS } from './siteHeader';

let host: HTMLElement;
let handles: ReturnType<typeof mountSiteHeader>[];
beforeEach(() => {
  vi.stubEnv('VITE_GAMEABLE_PLAY_ORIGIN', location.origin);
  vi.stubEnv('VITE_GAMEABLE_STUDIO_URL', 'https://app.gameable.com');
  vi.stubEnv('VITE_GAMEABLE_STUDIO_API_URL', 'https://app-origin.gameable.com');
  document.body.replaceChildren();
  host = document.createElement('div');
  document.body.append(host);
  handles = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const handle of handles) handle.dispose();
  document.querySelectorAll('meta[name^="gameable-"]').forEach((meta) => meta.remove());
  vi.restoreAllMocks();
});
const ok = () => Response.json({ characters: [] });
function mount(
  fetcher: typeof fetch,
  context: 'gallery' | 'play' = 'gallery',
  current?: 'list' | 'detail',
) {
  const handle = mountSiteHeader(host, { context, fetcher, current });
  handles.push(handle);
  return handle;
}
function anchor(label: string) {
  return [...host.querySelectorAll('a')].find((node) => node.firstChild?.textContent === label);
}
async function signedIn() {
  await vi.waitFor(() => expect(anchor('My characters')).toBeDefined());
}
async function signedOut() {
  await vi.waitFor(() => expect(anchor('Sign in')).toBeDefined());
}
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function meta(name: string, content: string) {
  const node = document.createElement('meta');
  node.name = `gameable-${name}`;
  node.content = content;
  document.head.append(node);
}
it('reserves checking space with no account links while retaining configured Create a game', async () => {
  meta('sandbox', 'https://sandbox.test/');
  const pending = deferred();
  mount(vi.fn<typeof fetch>().mockReturnValue(pending.promise));
  expect(anchor('Sign in')).toBeUndefined();
  expect(anchor('My games')).toBeUndefined();
  expect(anchor('Create a game')?.getAttribute('href')).toBe('https://sandbox.test/');
  expect(host.querySelector('[data-state="checking"]')).not.toBeNull();
  expect(host.querySelector('header nav')?.getAttribute('aria-label')).toBe('Site');
  pending.resolve(ok());
  await signedIn();
});
it('keeps signed-in studio links and omits sandbox links when none is configured', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(ok());
  mount(fetcher);
  await signedIn();
  expect(anchor('My games')).toBeUndefined();
  expect(anchor('My characters')?.getAttribute('href')).toBe('https://app.gameable.com/library');
  expect(anchor('Profile')?.getAttribute('href')).toBe('https://app.gameable.com/account');
  expect(anchor('Create a game')).toBeUndefined();
  expect(anchor('Sign in')).toBeUndefined();
  expect(fetcher).toHaveBeenCalledWith(
    'https://app-origin.gameable.com/companion/play/characters',
    {
      credentials: 'include',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- vitest's asymmetric matcher
      signal: expect.any(AbortSignal),
    },
  );
});
it('offers Sign in when both the list and session refresh return 401', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })));
  mount(fetcher);
  await signedOut();
  expect(anchor('Sign in')?.getAttribute('href')).toBe('https://app.gameable.com/signin');
  expect(anchor('My games')).toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1]).toEqual([
    'https://app-origin.gameable.com/auth/refresh',
    {
      method: 'POST',
      credentials: 'include',
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- vitest's asymmetric matcher
      signal: expect.any(AbortSignal),
    },
  ]);
});
it('offers Sign in when the studio cannot be reached', async () => {
  mount(vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Network error')));
  await signedOut();
  expect(anchor('My games')).toBeUndefined();
});
it('opens studio and sandbox destinations in new tabs during play, with accessible hints', async () => {
  meta('sandbox', 'https://sandbox.test/');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(ok());
  const handle = mount(fetcher, 'play');
  await signedIn();
  for (const label of ['My games', 'My characters', 'Profile', 'Create a game']) {
    expect(anchor(label)?.target).toBe('_blank');
    expect(anchor(label)?.rel).toBe('noopener noreferrer');
    expect(anchor(label)?.textContent).toContain(' (opens in a new tab)');
  }
  const back = anchor('← Games')!;
  expect(back.getAttribute('href')).toBe('/games');
  expect(back.getAttribute('aria-label')).toBe('Back to all games');
  expect(back.hasAttribute('target')).toBe(false);
  fetcher.mockResolvedValue(new Response(null, { status: 503 }));
  await handle.refresh();
  expect(anchor('Sign in')?.target).toBe('_blank');
  expect(anchor('Sign in')?.rel).toBe('noopener noreferrer');
});
it('keeps gallery destinations in the tab except Sign in', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(ok());
  const handle = mount(fetcher, 'gallery', 'list');
  await signedIn();
  for (const node of host.querySelectorAll('a')) expect(node.hasAttribute('target')).toBe(false);
  expect(anchor('Gameable')?.getAttribute('href')).toBe('/games');
  expect(anchor('Games')?.getAttribute('href')).toBe('/games');
  expect(anchor('Games')?.getAttribute('aria-current')).toBe('page');
  fetcher.mockResolvedValue(new Response(null, { status: 503 }));
  await handle.refresh();
  expect(anchor('Sign in')?.target).toBe('_blank');
  expect(anchor('Sign in')?.rel).toBe('noopener noreferrer');
  expect(anchor('Sign in')?.textContent).toContain(' (opens in a new tab)');
  expect([...host.querySelectorAll('a[target]')]).toEqual([anchor('Sign in')]);
});
it('does not mark Games as the current page on gallery details', async () => {
  mount(vi.fn<typeof fetch>().mockResolvedValue(ok()), 'gallery', 'detail');
  await signedIn();
  expect(anchor('Games')?.hasAttribute('aria-current')).toBe(false);
});
it.each([
  'VITE_GAMEABLE_PLAY_ORIGIN',
  'VITE_GAMEABLE_STUDIO_URL',
  'VITE_GAMEABLE_STUDIO_API_URL',
])('keeps guest navigation without an account probe when %s is missing or wrong', (key) => {
  const fetcher = vi.fn<typeof fetch>();
  for (const value of [undefined, '', 'https://other.test']) {
    vi.stubEnv(key, value);
    mount(fetcher);
    expect(host.querySelector('[data-state="unavailable"]')).not.toBeNull();
    expect(anchor('Games')).toBeDefined();
  }
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects an HTTPS meta override outside the build configuration', () => {
  meta('studio', 'https://other.test');
  const fetcher = vi.fn<typeof fetch>();
  mount(fetcher);
  expect(fetcher).not.toHaveBeenCalled();
});
it('uses an HTTPS meta override that matches the build configuration', async () => {
  vi.stubEnv('VITE_GAMEABLE_STUDIO_URL', 'https://studio.test');
  vi.stubEnv('VITE_GAMEABLE_STUDIO_API_URL', 'https://studio.test');
  meta('studio', 'https://studio.test/');
  meta('sandbox', 'https://sandbox.test/');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(ok());
  const handle = mount(fetcher);
  await signedIn();
  expect(anchor('My games')?.getAttribute('href')).toBe('https://sandbox.test/?games');
  expect(anchor('Create a game')?.getAttribute('href')).toBe('https://sandbox.test/');
  expect(anchor('My characters')?.getAttribute('href')).toBe('https://studio.test/library');
  expect(anchor('Profile')?.getAttribute('href')).toBe('https://studio.test/account');
  expect(fetcher.mock.calls[0][0]).toBe('https://studio.test/companion/play/characters');
  fetcher.mockResolvedValue(new Response(null, { status: 503 }));
  await handle.refresh();
  expect(anchor('Sign in')?.getAttribute('href')).toBe('https://studio.test/signin');
});
it.each(['http://unsafe.test', 'javascript:alert(1)', 'invalid'])(
  'ignores unsafe or invalid meta URL %s',
  async (value) => {
    meta('studio', value);
    meta('sandbox', value);
    mount(vi.fn<typeof fetch>().mockResolvedValue(ok()));
    await signedIn();
    expect(anchor('My games')).toBeUndefined();
    expect(anchor('Create a game')).toBeUndefined();
    expect(anchor('My characters')?.getAttribute('href')).toBe(SITE_LINKS.myCharacters);
  },
);
it('re-probes only when visible and updates a signed-out session', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
  mount(fetcher);
  await signedOut();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  fetcher.mockResolvedValue(ok());
  document.dispatchEvent(new Event('visibilitychange'));
  await signedIn();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(anchor('Sign in')).toBeUndefined();
});
it('ignores an older probe that completes after a newer probe', async () => {
  const pending = deferred();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(ok());
  const handle = mount(fetcher);
  await handle.refresh();
  expect(anchor('My characters')).toBeDefined();
  pending.resolve(new Response(null, { status: 503 }));
  // Drain the older probe without starting another that could mask a stale update.
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(anchor('My characters')).toBeDefined();
  expect(anchor('Sign in')).toBeUndefined();
});
it('toggles the menu, closes on Escape with focus restored, and closes on link activation', async () => {
  mount(vi.fn<typeof fetch>().mockResolvedValue(ok()));
  await signedIn();
  const menu = host.querySelector('button')!;
  expect(menu.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(menu.getAttribute('aria-controls')!)).not.toBeNull();
  menu.click();
  expect(menu.getAttribute('aria-expanded')).toBe('true');
  anchor('My characters')!.focus();
  anchor('My characters')!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
  expect(menu.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(menu);
  menu.click();
  anchor('My characters')!.addEventListener('click', (event) => event.preventDefault());
  anchor('My characters')!.click();
  expect(menu.getAttribute('aria-expanded')).toBe('false');
});
it('sets title as plain text and disposes the header and visibility listener', async () => {
  const pending = deferred();
  const fetcher = vi.fn<typeof fetch>().mockReturnValue(pending.promise);
  const handle = mount(fetcher, 'play');
  handle.setTitle('<img src=x> Sky Race');
  expect(host.querySelector('.site-header-title')?.textContent).toBe('<img src=x> Sky Race');
  expect(host.querySelector('img')).toBeNull();
  handle.dispose();
  pending.resolve(ok());
  await handle.refresh();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(host.children).toHaveLength(0);
});
