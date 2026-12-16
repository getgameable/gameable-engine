// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { embedFrame } from '../../examples/play/src/iframeParent';
import { buildFrameUrl } from '../../examples/play/src/loader';
import { trustedMessage } from '../../examples/play/src/frameProtocol';

// Under jsdom import.meta.url is not a file: URL, so paths start at the repo root vitest runs from.
const repo = (path: string) => resolve(process.cwd(), path);

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('isolates page-side parent cookie/storage reads and top navigation by origin and sandbox policy', async () => {
  vi.useFakeTimers();
  const attacks = await readFile(repo('tests/security/fixtures/parent-attacks.js'), 'utf8');
  expect(attacks).toContain('window.parent.document.cookie');
  expect(attacks).toContain('window.parent.localStorage');
  expect(attacks).toContain('window.top.location');
  const frameUrl = buildFrameUrl(
    new URL('https://assets.test/engine/pinned/player.js'),
    location.href,
    {
      gameId: 'hostile-test',
      version: '1.0.0',
      mode: 'solo',
    },
  );
  expect(frameUrl.origin).not.toBe(location.origin);
  expect(() =>
    embedFrame({ mount: document.body, frameUrl: new URL('/frame.html', location.href) }),
  ).toThrow(/different origin/);
  const pending = embedFrame({ mount: document.body, frameUrl });
  const frame = document.querySelector('iframe')!;
  // Exact allow-list: no top-navigation, popups, forms or sandbox escape permission.
  expect(frame.getAttribute('sandbox')?.split(' ')).toEqual([
    'allow-scripts',
    'allow-same-origin',
    'allow-pointer-lock',
  ]);
  expect(new URL(frame.src).origin).toBe('https://assets.test');
  // This tests the policy the browser receives. jsdom does NOT implement SOP/sandbox enforcement.
  window.dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow!,
      origin: frameUrl.origin,
      data: { type: 'gameable:frame:v1:ready' },
    }),
  );
  (await pending).dispose();
});

it('refuses forged parent protocol messages from another origin/window and unsafe room routes', () => {
  const source = window;
  const data = { type: 'gameable:frame:v1:room', code: 'ABCD' };
  const check = (origin: string, sender: Window, payload: unknown) =>
    trustedMessage(
      new MessageEvent('message', { origin, source: sender, data: payload }),
      source,
      'https://assets.test',
      'frame',
    );
  expect(check('https://assets.test', source, data)).toBe(true);
  expect(check(location.origin, source, data)).toBe(false);
  expect(check('https://assets.test', {} as Window, data)).toBe(false);
  expect(check('https://assets.test', source, { ...data, code: '../escape' })).toBe(false);
  expect(
    check('https://assets.test', source, { type: 'navigate', url: 'https://attacker.invalid' }),
  ).toBe(false);
});
