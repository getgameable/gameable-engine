import { bootLoader, parseRoute, storeGameUrl } from './loader';
import { mountMaintenanceNotice } from './maintenanceNotice';
import { mountSiteHeader } from './siteHeader';
import './style.css';
import './siteHeader.css';
import './maintenanceNotice.css';

const pageUrl = new URL(location.href);
const embed = pageUrl.searchParams.get('embed') === '1';
const parent = embed && window.parent !== window ? window.parent : undefined;
const targetOrigin =
  parent && document.referrer ? new URL(document.referrer).origin : location.origin;
const notifyParent = (event: 'ready' | 'error' | 'exit', message?: string) => {
  parent?.postMessage(
    { source: 'gameable-embed', v: 1, event, ...(message !== undefined && { message }) },
    targetOrigin,
  );
};

if (embed) {
  document.body.classList.add('gm-embed');
  document.getElementById('site-header')?.remove();
  // Public room links open the standalone player.
  pageUrl.searchParams.delete('embed');
}

const joinRoom = (url: string) => {
  try {
    if (window.top && window.top !== window) {
      window.top.location.href = url;
      return;
    }
  } catch {
    // A surrounding page or iframe sandbox can block top-level navigation.
  }
  const room = new URL(url);
  room.searchParams.set('embed', '1');
  location.assign(room.href);
};

// The header is navigation around the game: a page without its host, or a header that fails, still boots the game.
const mountHeader = () => {
  try {
    const host = document.querySelector<HTMLElement>('#site-header');
    return host ? mountSiteHeader(host, { context: 'play' }) : undefined;
  } catch {
    return undefined;
  }
};
const header = embed ? undefined : mountHeader();
const storeApiBase =
  document.querySelector<HTMLMetaElement>('meta[name="gameable-store-api"]')?.content || undefined;
const mount = document.querySelector<HTMLElement>('#player')!;
const loadStandaloneChrome = async () => {
  try {
    const { gameId } = parseRoute(pageUrl.href);
    mountMaintenanceNotice(mount, pageUrl.origin);
    const response = await fetch(storeGameUrl(pageUrl, gameId, storeApiBase), {
      credentials: 'omit',
    });
    if (response.status !== 200) return;
    const game: unknown = await response.json();
    if (game && typeof game === 'object' && 'title' in game && typeof game.title === 'string') {
      header?.setTitle(game.title);
    }
  } catch {
    // Title metadata is optional; the loader reports its own failures.
  }
};
if (!embed) void loadStandaloneChrome();
const status = document.querySelector<HTMLElement>('#status')!;
const storageBase = new URL(
  document.querySelector<HTMLMetaElement>('meta[name="gameable-storage"]')?.content || '/',
  location.href,
).href;
const roomsUrl = document.querySelector<HTMLMetaElement>('meta[name="gameable-rooms"]')?.content;
const talkBase =
  document.querySelector<HTMLMetaElement>('meta[name="gameable-talk"]')?.content || undefined;
let reportedError = false;
let exited = false;
const failed = (error: unknown) => {
  if (embed && reportedError) return;
  reportedError = true;
  const message =
    error instanceof Error ? error.message : embed ? 'The game could not start.' : String(error);
  status.classList.add('gm-error');
  status.textContent = message;
  document.body.append(status);
  notifyParent('error', message);
};
void bootLoader({
  storageBase,
  storeApiBase,
  talkBase,
  onError: failed,
  onExit: embed
    ? () => {
        exited = true;
        notifyParent('exit');
      }
    : undefined,
  onVersion: (loaded) => header?.setVersion(loaded),
  href: pageUrl.href,
  mount,
  roomsUrl: roomsUrl ? new URL(roomsUrl, location.href).href : undefined,
  replace: embed ? () => {} : (url) => history.replaceState(null, '', url),
  navigate: embed ? joinRoom : undefined,
})
  .then(() => {
    status.remove();
    if (!exited && !reportedError) notifyParent('ready');
  })
  .catch(failed);
