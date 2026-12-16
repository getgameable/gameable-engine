import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMyCharactersEndpoint, fetchMyCharacters } from './myCharacters.js';

const link = 'https://app.gameable.com/avataros_main/tove';
/** Any abort signal: every request carries the timeout's. */
const anySignal = expect.any(AbortSignal) as unknown as AbortSignal;

/**
 * Make a fetch stand-in.
 *
 * @param body JSON response text.
 * @param status HTTP status.
 * @returns A fetch stand-in.
 */
function responseFetch(body: string, status = 200): typeof fetch {
  return vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status }));
}

describe('defaultMyCharactersEndpoint', () => {
  afterEach(() => {
    delete (globalThis as { __gameableMyCharactersEndpoint?: unknown })
      .__gameableMyCharactersEndpoint;
  });

  it("is the studio's list unless the host page names its own", async () => {
    expect(defaultMyCharactersEndpoint()).toBe('https://app-origin.gameable.com/companion/play/characters');
    (globalThis as { __gameableMyCharactersEndpoint?: unknown }).__gameableMyCharactersEndpoint =
      42;
    expect(defaultMyCharactersEndpoint()).toBe('https://app-origin.gameable.com/companion/play/characters');
    (globalThis as { __gameableMyCharactersEndpoint?: unknown }).__gameableMyCharactersEndpoint =
      '/api/my-characters';
    expect(defaultMyCharactersEndpoint()).toBe('/api/my-characters');
    const fetchImpl = responseFetch(JSON.stringify({ characters: [] }));
    await fetchMyCharacters(undefined, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith('/api/my-characters', {
      credentials: 'include',
      signal: anySignal,
    });
  });

  it("is asked when an older template names the studio's list itself, but not over another site's", async () => {
    (globalThis as { __gameableMyCharactersEndpoint?: unknown }).__gameableMyCharactersEndpoint =
      '/api/my-characters';
    const studio = responseFetch(JSON.stringify({ characters: [] }));
    await fetchMyCharacters('https://app-origin.gameable.com/companion/play/characters', studio);
    expect(studio).toHaveBeenCalledWith('/api/my-characters', {
      credentials: 'include',
      signal: anySignal,
    });
    const other = responseFetch(JSON.stringify({ characters: [] }));
    await fetchMyCharacters('https://studio.example/characters', other);
    expect(other).toHaveBeenCalledWith('https://studio.example/characters', {
      credentials: 'include',
      signal: anySignal,
    });
  });
});

describe('fetchMyCharacters', () => {
  it('includes credentials, filters invalid entries and preserves newest-first order', async () => {
    const fetchImpl = responseFetch(
      JSON.stringify({
        characters: [
          { name: 'Tove', link, image: 'https://images.example/tove.png' },
          null,
          'not an entry',
          { name: 42, link },
          { name: 'No link' },
          { name: 'Wrong link type', link: 42 },
          { name: 'Private', link: 'https://example.com/org/slug' },
          { name: 'HTTP link', link: 'http://app.gameable.com/org/slug' },
          { name: 'Reese', link: 'https://app.gameable.com/avataros_main/reese' },
        ],
      }),
    );
    expect(await fetchMyCharacters(undefined, fetchImpl)).toEqual({
      state: 'ok',
      characters: [
        { name: 'Tove', link, image: 'https://images.example/tove.png' },
        { name: 'Reese', link: 'https://app.gameable.com/avataros_main/reese' },
      ],
    });
    expect(fetchImpl).toHaveBeenCalledWith('https://app-origin.gameable.com/companion/play/characters', {
      credentials: 'include',
      signal: anySignal,
    });
  });

  it('drops non-https, relative, invalid and non-string images without dropping characters', async () => {
    const images = ['http://images.example/a.png', 'data:image/png;base64,a', '/a.png', 'bad', 42];
    const fetchImpl = responseFetch(
      JSON.stringify({ characters: images.map((image) => ({ name: 'Tove', link, image })) }),
    );
    expect(await fetchMyCharacters('https://studio.example/characters', fetchImpl)).toEqual({
      state: 'ok',
      characters: images.map(() => ({ name: 'Tove', link })),
    });
    expect(fetchImpl).toHaveBeenCalledWith('https://studio.example/characters', {
      credentials: 'include',
      signal: anySignal,
    });
  });

  it('keeps an empty list as ok', async () => {
    expect(await fetchMyCharacters(undefined, responseFetch('{"characters":[]}'))).toEqual({
      state: 'ok',
      characters: [],
    });
  });

  it('returns signed-out for 401 without depending on the body', async () => {
    expect(await fetchMyCharacters(undefined, responseFetch('{"detail":"sign in"}', 401))).toEqual({
      state: 'signed-out',
    });
  });

  it('after a 401 refreshes the session once and retries the list', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ characters: [{ name: 'Tove', link }] })),
      );
    expect(await fetchMyCharacters(undefined, fetchImpl)).toEqual({
      state: 'ok',
      characters: [{ name: 'Tove', link }],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl).toHaveBeenNthCalledWith(2, 'https://app-origin.gameable.com/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      signal: anySignal,
    });
  });

  it('derives the refresh endpoint from the list origin, or takes the one given', async () => {
    const derived = responseFetch('', 401);
    await fetchMyCharacters('https://studio.example/companion/list', derived);
    expect(derived).toHaveBeenNthCalledWith(
      2,
      'https://studio.example/auth/refresh',
      expect.anything(),
    );
    const given = responseFetch('', 401);
    await fetchMyCharacters(undefined, given, 'https://auth.example/renew');
    expect(given).toHaveBeenNthCalledWith(2, 'https://auth.example/renew', expect.anything());
  });

  it('is signed-out when the refresh is refused, without retrying', async () => {
    const fetchImpl = responseFetch('', 401);
    expect(await fetchMyCharacters(undefined, fetchImpl)).toEqual({ state: 'signed-out' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('is signed-out when the refresh throws', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await fetchMyCharacters(undefined, fetchImpl)).toEqual({ state: 'signed-out' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('is signed-out when the retry is a 401 again', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(await fetchMyCharacters(undefined, fetchImpl)).toEqual({ state: 'signed-out' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('does not refresh when the first answer is 200', async () => {
    const fetchImpl = responseFetch('{"characters":[]}');
    await fetchMyCharacters(undefined, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  describe('when the studio does not answer', () => {
    afterEach(() => vi.useRealTimers());

    it('gives up after the timeout as unavailable and aborts the request', async () => {
      vi.useFakeTimers();
      let signal: AbortSignal | undefined;
      const fetchImpl = vi.fn<typeof fetch>((_url, init) => {
        signal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      });
      const result = fetchMyCharacters(undefined, fetchImpl);
      await vi.advanceTimersByTimeAsync(7999);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toEqual({ state: 'unavailable' });
      expect(signal?.aborted).toBe(true);
    });

    it('counts the refresh and the retry inside the same timeout', async () => {
      vi.useFakeTimers();
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('', { status: 401 }))
        .mockReturnValueOnce(new Promise<Response>(() => {}));
      const result = fetchMyCharacters(undefined, fetchImpl, undefined, 500);
      await vi.advanceTimersByTimeAsync(500);
      expect(await result).toEqual({ state: 'unavailable' });
    });
  });

  it('returns unavailable for 404', async () => {
    expect(await fetchMyCharacters(undefined, responseFetch('Not found', 404))).toEqual({
      state: 'unavailable',
    });
  });

  it('returns unavailable on a network error', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await fetchMyCharacters(undefined, fetchImpl)).toEqual({ state: 'unavailable' });
  });

  it.each(['{', 'null', '[]', '{}', '{"characters":{}}'])(
    'returns unavailable for malformed JSON or an invalid response shape: %s',
    async (body) => {
      expect(await fetchMyCharacters(undefined, responseFetch(body))).toEqual({
        state: 'unavailable',
      });
    },
  );
});
