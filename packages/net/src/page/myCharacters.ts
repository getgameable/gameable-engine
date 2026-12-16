import { lookFromLink } from './lookFromLink.js';
import { askParent, parentOrigin } from './parentCharacters.js';
import { STUDIO_API_URL } from './studio.js';

/**
 * A published character offered by the signed-in person's studio.
 *
 * @example
 * ```ts
 * import type { MyCharacter } from 'gameable/net/page';
 * const character: MyCharacter = { name: 'Haruto', link: 'https://app.gameable.com/avataros_main/haruto' };
 * ```
 */
export interface MyCharacter {
  name: string;
  link: string;
  image?: string;
}

/**
 * The studio list, or the reason the page should offer a pasted link.
 *
 * @example
 * ```ts
 * import { fetchMyCharacters, type MyCharactersResult } from 'gameable/net/page';
 * const result: MyCharactersResult = await fetchMyCharacters();
 * if (result.state === 'ok') console.log(result.characters);
 * ```
 */
export type MyCharactersResult =
  | {
      state: 'ok';
      characters: MyCharacter[];
      /** An explicit decision in the trusted Play picker. Ordinary lists omit this field. */
      choice?: 'guest' | 'character';
    }
  | { state: 'signed-out' }
  | { state: 'unavailable' };

/** The studio's list, used unless the page that hosts the game names its own. */
export const STUDIO_MY_CHARACTERS_ENDPOINT = `${STUDIO_API_URL}/companion/play/characters`;

/**
 * The list endpoint a page should use: the host page's own when it sets
 * `__gameableMyCharactersEndpoint` (the sandbox does, before the game loads, because its
 * games cannot fetch the studio's list cross-site), otherwise the studio's.
 *
 * @returns An absolute or same-origin URL.
 *
 * @example
 * ```ts
 * import { defaultMyCharactersEndpoint } from 'gameable/net/page';
 * console.log(defaultMyCharactersEndpoint());
 * ```
 */
export function defaultMyCharactersEndpoint(): string {
  const own = (globalThis as { __gameableMyCharactersEndpoint?: unknown })
    .__gameableMyCharactersEndpoint;
  return typeof own === 'string' && own.length > 0 ? own : STUDIO_MY_CHARACTERS_ENDPOINT;
}

/**
 * Fetch the signed-in person's published characters; failures never reject.
 *
 * The studio's session cookie lives an hour and only the studio refreshes it,
 * so a 401 first asks the refresh endpoint once and retries the list once; the
 * person is signed out only when that fails too. A studio that does not answer
 * within `timeoutMs` (the whole sequence) is `unavailable`, never a hang.
 *
 * @param endpoint The studio list endpoint, configurable for another site. The studio's own
 *   address gives way to the host page's list when it names one (`defaultMyCharactersEndpoint`).
 * @param fetchImpl The page's fetch, or a stand-in for tests.
 * @param refreshEndpoint The session refresh endpoint. Default `/auth/refresh` on the list's origin.
 * @param timeoutMs How long the whole sequence may take, ms. Default 8000.
 * @returns Valid published links in the studio's order, or a fallback state.
 *
 * @example
 * ```ts
 * import { fetchMyCharacters } from 'gameable/net/page';
 * const result = await fetchMyCharacters();
 * if (result.state === 'signed-out') console.log('Sign in to the studio');
 * ```
 */
export async function fetchMyCharacters(
  endpoint = defaultMyCharactersEndpoint(),
  fetchImpl: typeof fetch = fetch,
  refreshEndpoint?: string,
  timeoutMs = 8000,
): Promise<MyCharactersResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<MyCharactersResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ state: 'unavailable' });
    }, timeoutMs);
  });
  // A game made from an older template names the studio's list itself; on a host page that
  // names its own (the sandbox), the studio's cannot be reached, so the host's is asked.
  const list =
    endpoint === STUDIO_MY_CHARACTERS_ENDPOINT ? defaultMyCharactersEndpoint() : endpoint;
  // A published site game, framed by the play page: that page holds the studio session, so it is asked.
  const parent = list === STUDIO_MY_CHARACTERS_ENDPOINT ? parentOrigin() : null;
  if (parent) {
    clearTimeout(timer);
    const answer = await askParent(parent, timeoutMs);
    if (answer.state === 'ok') {
      const result = readCharacters(answer);
      if (answer.choice === undefined || result.state !== 'ok') return result;
      if (
        (answer.choice === 'guest' && result.characters.length === 0) ||
        (answer.choice === 'character' && result.characters.length === 1)
      )
        return { ...result, choice: answer.choice };
      return { state: 'unavailable' };
    }
    return answer.state === 'signed-out' ? { state: 'signed-out' } : { state: 'unavailable' };
  }
  try {
    const signal = controller.signal;
    return await Promise.race([
      loadMyCharacters(list, refreshEndpoint, fetchImpl, signal),
      timedOut,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The list, with one refresh and one retry on a 401.
 *
 * @param endpoint The studio list endpoint.
 * @param refreshEndpoint The session refresh endpoint, or undefined for the list origin's.
 * @param fetchImpl The fetch.
 * @param signal Aborts every request when the time is up.
 * @returns The result.
 */
async function loadMyCharacters(
  endpoint: string,
  refreshEndpoint: string | undefined,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<MyCharactersResult> {
  try {
    const list = (): Promise<Response> => fetchImpl(endpoint, { credentials: 'include', signal });
    let response = await list();
    if (response.status === 401) {
      const renewed = await refreshSession(endpoint, refreshEndpoint, fetchImpl, signal);
      if (!renewed) return { state: 'signed-out' };
      response = await list();
      if (response.status === 401) return { state: 'signed-out' };
    }
    if (response.status !== 200) return { state: 'unavailable' };
    return readCharacters(await response.json());
  } catch {
    return { state: 'unavailable' };
  }
}

/**
 * @param endpoint The studio list endpoint, whose origin the default refresh endpoint is on.
 * @param refreshEndpoint The session refresh endpoint, or undefined for that default.
 * @param fetchImpl The fetch.
 * @param signal Aborts the request when the time is up.
 * @returns Whether the studio renewed the session; any failure is false.
 */
async function refreshSession(
  endpoint: string,
  refreshEndpoint: string | undefined,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const url = refreshEndpoint ?? new URL('/auth/refresh', endpoint).href;
    const response = await fetchImpl(url, {
      method: 'POST',
      credentials: 'include',
      signal,
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * @param body The list's untrusted JSON.
 * @returns Valid published links in the studio's order, or `unavailable` for a wrong shape.
 */
function readCharacters(body: unknown): MyCharactersResult {
  if (!isRecord(body) || !Array.isArray(body.characters)) return { state: 'unavailable' };
  const entries: unknown[] = body.characters;
  const characters: MyCharacter[] = [];
  for (const entry of entries) {
    if (
      !isRecord(entry) ||
      typeof entry.name !== 'string' ||
      typeof entry.link !== 'string' ||
      !lookFromLink(entry.link)
    )
      continue;
    const character: MyCharacter = { name: entry.name, link: entry.link };
    if (typeof entry.image === 'string') {
      try {
        if (new URL(entry.image).protocol === 'https:') character.image = entry.image;
      } catch {
        // A missing or invalid thumbnail still leaves a playable character.
      }
    }
    characters.push(character);
  }
  return { state: 'ok', characters };
}

/**
 * Check for JSON object fields.
 *
 * @param value Untrusted JSON.
 * @returns Whether it has object fields.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
