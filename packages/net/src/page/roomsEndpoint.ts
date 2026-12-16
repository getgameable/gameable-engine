/**
 * Where a page finds its room server. The rule lives here, beside the rest of
 * the page boot, so a page can ask without loading the room server client;
 * `gameable/rooms/client` re-exports it.
 */

import { parentOrigin } from './parentCharacters.js';

/**
 * Hosts a page is served from in local development, where `?rooms=` is
 * honoured: exactly these three. Not `*.localhost`, and nothing that only
 * starts with one of them (`localhost.evil.com`, `127.0.0.1.nip.io`).
 */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/**
 * @param url An `http(s)://` or `ws(s)://` address.
 * @returns It with `http` mapped to `ws` and `https` to `wss`.
 */
function asSocketUrl(url: URL): string {
  if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol === 'http:') url.protocol = 'ws:';
  return url.href;
}

/**
 * Pinned room settings supplied by the loader for a framed published site.
 * All three keys travel together; standalone pages keep their own defaults.
 * The optional `gameable-room` is the parent's room choice or invite code.
 *
 * @param href The page's address.
 * @returns The published session, or null without a named cross-origin parent and complete settings.
 * @example
 * const session = parentRoomSession(location.href);
 * console.log(session?.game);
 */
export function parentRoomSession(
  href: string,
): { url: string; game: string; version: string; room?: string } | null {
  const parent = parentOrigin();
  if (!parent) return null;
  const params = new URLSearchParams(new URL(href).hash.slice(1));
  if (params.get('gameable-parent') !== parent) return null;
  const url = params.get('gameable-rooms');
  const game = params.get('gameable-game');
  const version = params.get('gameable-version');
  if (
    !url ||
    !game ||
    !version ||
    !/^[a-z0-9][a-z0-9-]{2,62}$/.test(game) ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(
      version,
    )
  )
    return null;
  try {
    const endpoint = new URL(url);
    if (
      !['http:', 'https:', 'ws:', 'wss:'].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password
    )
      return null;
    const room = params.get('gameable-room');
    return {
      url: asSocketUrl(endpoint),
      game,
      version,
      ...(room && /^[A-Za-z0-9-]{1,64}$/.test(room) ? { room } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * The room server a page talks to: `<page origin>/services/rooms/`, with
 * https mapped to wss (http to ws). On a page served from a local host
 * (exactly `localhost`, `127.0.0.1` or `[::1]`) a `?rooms=<url>` query
 * parameter points it elsewhere, for local development against `gameable
 * serve`; elsewhere `?rooms=` is ignored, so a shared link cannot send a
 * player's input to a server the game did not choose. A framed published site
 * uses the loader's pinned `gameable-rooms/game/version` fragment settings
 * when `parentOrigin()` names a different origin.
 *
 * @param href The page's address (`location.href`).
 * @returns The room server's address.
 * @throws {TypeError} When `href`, or a local page's `?rooms=`, is not a URL.
 *
 * @example
 * ```ts
 * import { roomsEndpoint } from 'gameable/net/page';
 *
 * roomsEndpoint('https://play.example/race/?room=KQTX'); // 'wss://play.example/services/rooms/'
 * roomsEndpoint('http://localhost:5173/?rooms=http://localhost:8790'); // 'ws://localhost:8790/'
 * ```
 */
export function roomsEndpoint(href: string): string {
  const page = new URL(href);
  const session = parentRoomSession(href);
  if (session) return session.url;
  const override = page.searchParams.get('rooms');
  if (override !== null && override !== '' && LOCAL_HOST.test(page.hostname)) {
    return asSocketUrl(new URL(override));
  }
  return asSocketUrl(new URL('/services/rooms/', page.origin));
}
