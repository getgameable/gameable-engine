import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { fetchGameFile, isNetworkLoadError } from './fetchGameFile.js';

const immediate = {
  sleep: vi.fn(() => Promise.resolve()),
  random: () => 0.5,
  now: () => 0,
  isOnline: () => true,
};

describe('fetchGameFile', () => {
  it('recovers from a TypeError and reports two attempts', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(new Response('ok'));
    const onAttempts = vi.fn();
    const sleep = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    expect(
      (await fetchGameFile('/file', undefined, { ...immediate, fetch, sleep, onAttempts })).ok,
    ).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep.mock.calls[0]?.[0]).toBe(500);
    expect(onAttempts).toHaveBeenCalledWith(2);
  });

  it.each([
    [0, 250, 750],
    [0.999, 749.5, 2248.5],
  ])('applies jitter to exponential backoff with random %f', async (random, first, second) => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('first'))
      .mockRejectedValueOnce(new TypeError('second'))
      .mockResolvedValue(new Response('ok'));
    const sleep = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    await fetchGameFile('/file', undefined, { ...immediate, fetch, sleep, random: () => random });
    expect(sleep.mock.calls[0]?.[0]).toBeCloseTo(first);
    expect(sleep.mock.calls[1]?.[0]).toBeCloseTo(second);
  });

  it('throws the last of three network failures with attempts attached', async () => {
    const last = new TypeError('last');
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('first'))
      .mockRejectedValueOnce(new TypeError('second'))
      .mockRejectedValue(last);
    await expect(fetchGameFile('/file', undefined, { ...immediate, fetch })).rejects.toBe(last);
    expect(last).toHaveProperty('attempts', 3);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('retries a failed-fetch TypeError from another realm', async () => {
    const cause: unknown = runInNewContext("new TypeError('Failed to fetch')");
    expect(cause).not.toBeInstanceOf(TypeError);
    const fetch = vi.fn().mockRejectedValue(cause);
    await expect(fetchGameFile('/file', undefined, { ...immediate, fetch })).rejects.toBe(cause);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(cause).toHaveProperty('attempts', 3);
    expect(isNetworkLoadError(cause)).toBe(true);
  });

  it('retries 503 twice and returns the successful response', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValue(new Response('ok'));
    const sleep = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    expect((await fetchGameFile('/file', undefined, { ...immediate, fetch, sleep })).status).toBe(
      200,
    );
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([500, 1500]);
  });

  it.each([408, 429, 500, 502, 503, 504])(
    'returns the last retryable HTTP %i response',
    async (status) => {
      const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response('', { status })));
      expect((await fetchGameFile('/file', undefined, { ...immediate, fetch })).status).toBe(
        status,
      );
      expect(fetch).toHaveBeenCalledTimes(3);
    },
  );

  it.each([400, 403, 404])('returns HTTP %i without retrying', async (status) => {
    const response = new Response('', { status });
    const fetch = vi.fn().mockResolvedValue(response);
    expect(await fetchGameFile('/file', undefined, { ...immediate, fetch })).toBe(response);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('never retries AbortError or other non-network exceptions', async () => {
    for (const error of [new DOMException('cancelled', 'AbortError'), new Error('broken')]) {
      const fetch = vi.fn().mockRejectedValue(error);
      await expect(fetchGameFile('/file', undefined, { ...immediate, fetch })).rejects.toBe(error);
      expect(fetch).toHaveBeenCalledOnce();
    }
  });

  it('aborts immediately during a pending wait', async () => {
    const controller = new AbortController();
    const fetch = vi.fn().mockRejectedValue(new TypeError('offline'));
    let waiting!: () => void;
    const started = new Promise<void>((resolve) => {
      waiting = resolve;
    });
    const sleep = vi.fn(() => {
      waiting();
      return new Promise<void>(() => undefined);
    });
    const pending = fetchGameFile(
      '/file',
      { signal: controller.signal },
      { ...immediate, fetch, sleep },
    );
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await started;
    controller.abort();
    await assertion;
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('aborts a fetch even when an injected transport ignores cancellation', async () => {
    const controller = new AbortController();
    const fetch = vi.fn(() => new Promise<Response>(() => undefined));
    const pending = fetchGameFile('/file', { signal: controller.signal }, { ...immediate, fetch });
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('does not fetch for an already aborted signal', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetch = vi.fn();
    await expect(
      fetchGameFile('/file', { signal: controller.signal }, { fetch }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [2, 2000],
    [60, 10000],
    [0, 0],
  ])('honours Retry-After %i seconds, capped at ten seconds', async (seconds, delay) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('', { status: 429, headers: { 'Retry-After': String(seconds) } }),
      )
      .mockResolvedValue(new Response('ok'));
    const sleep = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    await fetchGameFile('/file', undefined, { ...immediate, fetch, sleep });
    expect(sleep.mock.calls[0]?.[0]).toBe(delay);
  });

  it('waits for online instead of backoff, and cleans up its listener', async () => {
    const onlineTarget = new EventTarget();
    const remove = vi.spyOn(onlineTarget, 'removeEventListener');
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue(new Response('ok'));
    let waiting!: () => void;
    const started = new Promise<void>((resolve) => {
      waiting = resolve;
    });
    const sleep = vi.fn<(ms: number) => Promise<void>>(() => {
      waiting();
      return new Promise<void>(() => undefined);
    });
    const pending = fetchGameFile('/file', undefined, {
      ...immediate,
      fetch,
      sleep,
      isOnline: () => false,
      onlineTarget,
    });
    await started;
    expect(fetch).toHaveBeenCalledOnce();
    expect(sleep.mock.calls[0]?.[0]).toBe(30000);
    onlineTarget.dispatchEvent(new Event('online'));
    expect((await pending).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledWith('online', expect.any(Function));
  });

  it('retries when the thirty-second offline wait expires', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue(new Response('ok'));
    const sleep = vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve());
    await fetchGameFile('/file', undefined, {
      ...immediate,
      fetch,
      sleep,
      isOnline: () => false,
      onlineTarget: new EventTarget(),
    });
    expect(sleep.mock.calls[0]?.[0]).toBe(30000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

it('recognises marked connection errors through causes and tolerates cycles', () => {
  const network = Object.assign(new TypeError('network'), { attempts: 3 });
  expect(isNetworkLoadError(network)).toBe(true);
  expect(isNetworkLoadError(new Error('wrapped', { cause: network }))).toBe(true);
  expect(isNetworkLoadError({ code: 'GAMEABLE_ASSET_NETWORK' })).toBe(true);
  for (const value of [
    null,
    undefined,
    'network',
    new TypeError('parse'),
    Object.assign(new Error('parse'), { attempts: 3 }),
    { code: 'GAMEABLE_ASSET_LOAD_FAILED' },
  ]) {
    expect(isNetworkLoadError(value)).toBe(false);
  }
  const cycle = { cause: {} };
  cycle.cause = cycle;
  expect(isNetworkLoadError(cycle)).toBe(false);
});

it.each([
  new TypeError('Failed to fetch'),
  new Error('wrapped', { cause: new TypeError('NetworkError when attempting to fetch resource.') }),
  new Error(
    'Aborted(both async and sync fetching of the wasm failed). Build with -sASSERTIONS for more info.',
  ),
  { cause: 'Aborted(both async and sync fetching of the wasm failed)' },
])('recognises loader transport failures: %s', (error) => {
  expect(isNetworkLoadError(error)).toBe(true);
});

it.each([
  new WebAssembly.CompileError('expected magic word'),
  new WebAssembly.LinkError('import mismatch'),
  new WebAssembly.RuntimeError('Aborted(out of memory)'),
  new Error('character binding hash mismatch'),
])('keeps corrupt content and wasm execution failures as crashes: %s', (error) => {
  expect(isNetworkLoadError(error)).toBe(false);
});
