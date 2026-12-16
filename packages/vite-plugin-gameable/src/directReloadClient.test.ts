import { afterEach, describe, expect, it, vi } from 'vitest';
import { installDirectReloadClient } from './directReloadClient';

function fixture() {
  const target = new EventTarget();
  const storage = new Map<string, string>();
  const sessionStorage = {
    getItem: vi.fn((key: string) => storage.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      storage.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      storage.delete(key);
    }),
  };
  vi.stubGlobal(
    'window',
    Object.assign(target, { location: { href: 'http://localhost/' }, sessionStorage }),
  );
  const listeners = new Map<string, (data: { url: string; message: string }) => void>();
  const hot = {
    send: vi.fn(),
    on: vi.fn((event: string, callback: (data: { url: string; message: string }) => void) => {
      listeners.set(event, callback);
    }),
  };
  const diagnostics: unknown[] = [];
  target.addEventListener('gameable:diagnostic', (event) => {
    diagnostics.push((event as CustomEvent).detail);
  });
  const register = installDirectReloadClient(hot);
  register('http://localhost/src/game.ts');
  return {
    hot,
    diagnostics,
    storage,
    sessionStorage,
    emit: (event: string, url = '/src/game.ts') => listeners.get(event)?.({ url, message: '' }),
    boot: (guest: { snapshot(): Uint8Array; restore(bytes: Uint8Array): void; restart(): void }) =>
      target.dispatchEvent(new CustomEvent('gameable:direct-guest', { detail: guest })),
    fail: (url: string, message: string) => {
      listeners.get('gameable:reload-failed')?.({ url, message });
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('direct reload client', () => {
  it('registers the game module with the server', () => {
    const f = fixture();
    expect(f.hot.send).toHaveBeenCalledWith('gameable:guest', { url: '/src/game.ts' });
    expect(f.hot.on).toHaveBeenCalledWith('gameable:reload-failed', expect.any(Function));
  });

  it('a failed edit of the registered game reports GAMEABLE_RELOAD_KEPT_OLD_CODE', () => {
    const f = fixture();
    f.fail('/src/game.ts', 'Failed to resolve import "./missing"');
    expect(f.diagnostics).toEqual([
      {
        severity: 'error',
        phase: 'guest',
        code: 'GAMEABLE_RELOAD_KEPT_OLD_CODE',
        source: '@gameable/vite-plugin-gameable',
        message:
          'Your change did not load, so the game kept running the previous version: Failed to resolve import "./missing"',
      },
    ]);
  });

  it('ignores failures for modules this page did not register', () => {
    const f = fixture();
    f.fail('/src/other.ts', 'boom');
    expect(f.diagnostics).toEqual([]);
  });
});

describe('direct reload client without HMR', () => {
  it('is a no-op when import.meta.hot is missing (SSR, production)', () => {
    const register = installDirectReloadClient(undefined);
    expect(() => {
      register('http://localhost/src/game.ts');
    }).not.toThrow();
  });
});

const KEY = 'gameable:reload:/';
it('a good edit keeps player position and score across the reload', () => {
  const f = fixture();
  const state = { position: [12, 3, -8], score: 42 };
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  f.boot({ snapshot: () => bytes, restore: vi.fn(), restart: vi.fn() });
  f.emit('gameable:reload-ready');
  f.emit('vite:beforeFullReload');
  const saved = f.storage.get(KEY)!;
  const next = fixture();
  next.storage.set(KEY, saved);
  let restored = { position: [0, 0, 0], score: 0 };
  next.boot({
    snapshot: () => bytes,
    restore: (b) => {
      restored = JSON.parse(new TextDecoder().decode(b)) as typeof restored;
    },
    restart: vi.fn(),
  });
  expect(restored).toEqual(state);
  expect(next.storage.has(KEY)).toBe(false);
  expect(next.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'GAMEABLE_RELOADED', severity: 'info' }),
  );
});

it.each([
  ['stale', () => JSON.stringify({ time: Date.now() - 60_001, bytes: [1] })],
  ['corrupt', () => '{'],
  ['invalid bytes', () => JSON.stringify({ time: Date.now(), bytes: [256] })],
])('%s state starts fresh and never blocks boot', (_name, saved) => {
  const f = fixture();
  f.storage.set(KEY, saved());
  const restore = vi.fn();
  expect(() =>
    f.boot({ snapshot: () => new Uint8Array(), restore, restart: vi.fn() }),
  ).not.toThrow();
  expect(restore).not.toHaveBeenCalled();
  expect(f.storage.has(KEY)).toBe(false);
  expect(f.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'GAMEABLE_RELOAD_RESTARTED' }),
  );
});

it('a failed cross-build restore reinitialises the guest before boot continues', () => {
  const f = fixture();
  f.storage.set(KEY, JSON.stringify({ time: Date.now(), bytes: [1] }));
  const restart = vi.fn();
  expect(() =>
    f.boot({
      snapshot: () => new Uint8Array(),
      restore: () => {
        throw new Error('incompatible');
      },
      restart,
    }),
  ).not.toThrow();
  expect(restart).toHaveBeenCalledOnce();
  expect(f.storage.has(KEY)).toBe(false);
  expect(f.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'GAMEABLE_RELOAD_RESTARTED' }),
  );
});

it('ignores full reloads that did not follow a known game edit', () => {
  const f = fixture();
  const snapshot = vi.fn(() => new Uint8Array([1]));
  f.boot({ snapshot, restore: vi.fn(), restart: vi.fn() });
  f.emit('vite:beforeFullReload');
  f.emit('gameable:reload-ready', '/src/unrelated.ts');
  f.emit('vite:beforeFullReload');
  expect(snapshot).not.toHaveBeenCalled();
});

it('storage failures do not block boot or reload', () => {
  const f = fixture();
  f.sessionStorage.getItem.mockImplementation(() => {
    throw new Error('denied');
  });
  expect(() =>
    f.boot({ snapshot: () => new Uint8Array([1]), restore: vi.fn(), restart: vi.fn() }),
  ).not.toThrow();
  f.sessionStorage.setItem.mockImplementation(() => {
    throw new Error('quota');
  });
  f.emit('gameable:reload-ready');
  expect(() => f.emit('vite:beforeFullReload')).not.toThrow();
});

it('an accepted HMR update clears the marker before an unrelated full reload', () => {
  const f = fixture();
  const snapshot = vi.fn(() => new Uint8Array([1]));
  f.boot({ snapshot, restore: vi.fn(), restart: vi.fn() });
  f.emit('gameable:reload-ready');
  f.emit('vite:beforeUpdate');
  f.emit('vite:beforeFullReload');
  expect(snapshot).not.toHaveBeenCalled();
});
