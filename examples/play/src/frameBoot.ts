import type { MyCharactersResult } from 'gameable/net/page';
import { storageUrl, type LoaderManifest } from './loader';
interface FrameSession {
  dispose(): unknown;
  done?: Promise<unknown>;
}
/** The frame's contract with an independently published engine.
 * @example
 * const player: LoaderPlayer = { start: async () => ({ dispose() {} }) };
 * console.log(typeof player.start);
 */
export interface LoaderPlayer {
  start(options: {
    storageBase: string;
    gameId: string;
    manifest: LoaderManifest;
    mount: HTMLElement;
    mode: 'online' | 'solo';
    roomCode?: string;
    roomsUrl?: string;
    look?: string;
    roomPage?: { location: { readonly href: string }; history: Pick<History, 'replaceState'> };
    loadCharacters?: (fresh?: boolean) => Promise<MyCharactersResult>;
    openStudio?: () => void;
    copyLink?: (text: string) => Promise<void>;
    onRoom?: (code: string | null) => void;
  }): Promise<FrameSession>;
}
/** Boot the immutable version selected by the parent, without reading live.json again.
 * @example
 * const session = await bootPinnedPlayer({ frameHref: location.href, mount: document.body });
 * await session.dispose();
 */
export async function bootPinnedPlayer(options: {
  frameHref: string;
  mount: HTMLElement;
  get?: typeof fetch;
  onRoom?: (code: string | null) => void;
  loadCharacters?: (fresh?: boolean) => Promise<MyCharactersResult>;
  openStudio?: () => void;
  copyLink?: (code: string) => Promise<void>;
  importPlayer?: (url: string) => Promise<LoaderPlayer>;
}): Promise<FrameSession> {
  const frame = new URL(options.frameHref);
  const params = new URLSearchParams(frame.hash.slice(1));
  const gameId = params.get('game') ?? '';
  const version = params.get('version') ?? '';
  if (
    !/^[a-z0-9][a-z0-9-]{2,62}$/.test(gameId) ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(
      version,
    )
  )
    throw new Error('Invalid frame session identity');
  const mode = params.get('mode');
  if (mode !== 'solo' && mode !== 'online') throw new Error('Invalid frame session mode');
  let publicHref = params.get('public');
  if (publicHref) {
    const url = new URL(publicHref);
    if (url.origin !== params.get('parent') || !['https:', 'http:'].includes(url.protocol))
      throw new Error('Unexpected public origin');
  }
  const storageBase = storageUrl(new URL('../../', frame).href).href;
  const response = await (options.get ?? fetch)(
    new URL(`games/${gameId}/${encodeURIComponent(version)}/manifest.json`, storageBase),
  );
  if (!response.ok) throw new Error(`Missing version: ${gameId}@${version}`);
  const manifest = (await response.json()) as LoaderManifest;
  if (manifest.gameId !== gameId || manifest.version !== version)
    throw new Error('Invalid frame manifest identity');
  const roomsUrl = params.get('rooms') || undefined;
  if (roomsUrl) new URL(roomsUrl); // Relative URLs must never resolve against storage.
  const player = await (
    options.importPlayer ??
    ((url: string) => import(/* @vite-ignore */ url) as Promise<typeof import('./player')>)
  )(new URL('player.js', frame).href);
  const onRoom = (code: string | null) => {
    if (publicHref) {
      const url = new URL(publicHref);
      url.searchParams.delete('room');
      url.searchParams.delete('solo');
      if (code) url.searchParams.set('room', code);
      publicHref = url.href;
    }
    options.onRoom?.(code);
  };
  return player.start({
    storageBase,
    gameId,
    manifest,
    mount: options.mount,
    loadCharacters: options.loadCharacters,
    openStudio: options.openStudio,
    mode,
    roomCode: params.get('room') || undefined,
    roomsUrl,
    look: params.get('look') ?? undefined,
    ...(publicHref
      ? {
          roomPage: {
            location: {
              get href() {
                return publicHref!;
              },
            },
            history: {
              replaceState(_data: unknown, _unused: string, url?: string | URL | null) {
                onRoom(new URL(String(url)).searchParams.get('room'));
              },
            },
          },
          ...(options.copyLink
            ? {
                copyLink: (text: string) =>
                  options.copyLink!(new URL(text).searchParams.get('room')!),
              }
            : {}),
          onRoom,
        }
      : {}),
  });
}
