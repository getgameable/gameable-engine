import { playStudioMatches } from './playStudio';
import type { LoadedVersion } from './loader';
import { STUDIO_MY_CHARACTERS_ENDPOINT, STUDIO_URL, fetchMyCharacters } from 'gameable/net/page';

function httpsBase(value?: string): string | undefined {
  try {
    const url = new URL(value?.trim() ?? '');
    if (url.protocol === 'https:') return url.href.replace(/\/+$/, '');
  } catch {
    // Missing and invalid URLs leave the destination unconfigured.
  }
}

const studioDefault = STUDIO_URL;
const sandboxDefault = httpsBase(
  (import.meta as ImportMeta & { env?: { VITE_GAMEABLE_SANDBOX_URL?: string } }).env
    ?.VITE_GAMEABLE_SANDBOX_URL,
);
const linksFor = (studio: string, sandbox?: string) => ({
  gallery: '/games',
  myCharacters: `${studio}/library`,
  profile: `${studio}/account`,
  signIn: `${studio}/signin`,
  createGame: sandbox ? `${sandbox}/` : undefined,
  myGames: sandbox ? `${sandbox}/?games` : undefined,
});

/** Default public site destinations; pages may override studio and sandbox with HTTPS meta URLs.
 * @example
 * location.assign(SITE_LINKS.gallery);
 */
export const SITE_LINKS = Object.freeze(linksFor(studioDefault, sandboxDefault));

function metaBase(doc: Document, name: string): string | undefined {
  return httpsBase(doc.querySelector<HTMLMetaElement>(`meta[name="gameable-${name}"]`)?.content);
}
/** Resolve public destinations using this page's configured studio and sandbox.
 * @example
 * location.assign(siteLinks(document).signIn);
 */
export function siteLinks(doc: Document) {
  return linksFor(
    metaBase(doc, 'studio') ?? studioDefault,
    metaBase(doc, 'sandbox') ?? sandboxDefault,
  );
}
let nextMenuId = 0;

/** Mount navigation and probe the studio session without delaying the page.
 * @example
 * const header = mountSiteHeader(document.getElementById('site-header')!, { context: 'play' });
 * header.setTitle('Sky Race');
 * // When the page unmounts:
 * header.dispose();
 */
export function mountSiteHeader(
  host: HTMLElement,
  options: { context: 'gallery' | 'play'; current?: 'list' | 'detail'; fetcher?: typeof fetch },
): {
  refresh(): Promise<void>;
  setTitle(title: string): void;
  setVersion(loaded: LoadedVersion): void;
  dispose(): void;
} {
  const doc = host.ownerDocument;
  const studio = metaBase(doc, 'studio') ?? studioDefault;
  // The build's studio is read from its data address; a studio a page names serves both.
  const listEndpoint =
    studio === studioDefault
      ? STUDIO_MY_CHARACTERS_ENDPOINT
      : `${studio}/companion/play/characters`;
  const links = linksFor(studio, metaBase(doc, 'sandbox') ?? sandboxDefault);
  const header = doc.createElement('header');
  header.className = 'site-header';
  const nav = doc.createElement('nav');
  nav.setAttribute('aria-label', 'Site');
  const left = doc.createElement('div');
  left.className = 'site-header-left';
  const title = doc.createElement('span');
  title.className = 'site-header-title';
  const version = doc.createElement('span');
  version.className = 'site-header-version';
  version.dataset.testid = 'game-version';
  version.hidden = true;
  const link = (label: string, href: string, external = false): HTMLAnchorElement => {
    const node = doc.createElement('a');
    node.textContent = label;
    node.href = href;
    if (external) {
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
      const hint = doc.createElement('span');
      hint.className = 'site-header-sr';
      hint.textContent = ' (opens in a new tab)';
      node.append(hint);
    }
    return node;
  };
  if (options.context === 'play') {
    const back = link('← Games', links.gallery);
    back.setAttribute('aria-label', 'Back to all games');
    left.append(back, title, version);
  } else {
    const brand = link('Gameable', links.gallery);
    brand.className = 'site-header-brand';
    const games = link('Games', links.gallery);
    if (options.current === 'list') games.setAttribute('aria-current', 'page');
    left.append(brand, games);
  }
  const menu = doc.createElement('button');
  menu.className = 'site-header-menu';
  menu.type = 'button';
  menu.textContent = 'Menu';
  menu.setAttribute('aria-expanded', 'false');
  const actions = doc.createElement('div');
  actions.id = `site-header-actions-${++nextMenuId}`;
  actions.className = 'site-header-actions';
  menu.setAttribute('aria-controls', actions.id);
  const account = doc.createElement('div');
  account.className = 'site-header-account';
  account.dataset.state = 'checking';
  actions.append(account);
  if (links.createGame) {
    const create = link('Create a game', links.createGame, options.context === 'play');
    create.className = 'site-header-create';
    actions.append(create);
  }
  nav.append(left, menu, actions);
  header.append(nav);
  host.append(header);
  const close = () => {
    menu.setAttribute('aria-expanded', 'false');
    actions.classList.remove('is-open');
  };
  const toggle = () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
    actions.classList.toggle('is-open', open);
  };
  const activate = (event: MouseEvent) => {
    if ((event.target as Element).closest('a')) close();
  };
  menu.addEventListener('click', toggle);
  actions.addEventListener('click', activate);
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      close();
      menu.focus();
    }
  };
  header.addEventListener('keydown', escape);
  let generation = 0;
  let disposed = false;
  const refresh = async () => {
    if (disposed) return;
    if (!playStudioMatches(doc.location.origin, studio, listEndpoint)) {
      account.replaceChildren();
      account.dataset.state = 'unavailable';
      return;
    }
    const current = ++generation;
    const result = await fetchMyCharacters(listEndpoint, options.fetcher);
    if (disposed || current !== generation) return;
    account.replaceChildren();
    account.dataset.state = result.state === 'ok' ? 'signed-in' : 'signed-out';
    if (result.state === 'ok') {
      for (const [label, href] of [
        ['My games', links.myGames],
        ['My characters', links.myCharacters],
        ['Profile', links.profile],
      ] as const)
        if (href) account.append(link(label, href, options.context === 'play'));
    } else {
      account.append(link('Sign in', links.signIn, true));
    }
  };
  const visible = () => {
    if (doc.visibilityState === 'visible') void refresh();
  };
  doc.addEventListener('visibilitychange', visible);
  void refresh();
  return {
    refresh,
    setTitle(value) {
      if (!disposed) title.textContent = value;
    },
    setVersion(loaded) {
      if (disposed || options.context !== 'play') return;
      const label = `v${loaded.version}`;
      const date = loaded.publishedAt
        ? new Intl.DateTimeFormat('en-GB', {
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
          }).format(new Date(loaded.publishedAt))
        : undefined;
      version.textContent = [label, loaded.state === 'beta' ? 'beta' : undefined, date]
        .filter(Boolean)
        .join(' · ');
      version.title = [label, loaded.state, loaded.publishedAt].filter(Boolean).join(' · ');
      version.hidden = false;
    },
    dispose() {
      disposed = true;
      generation++;
      doc.removeEventListener('visibilitychange', visible);
      header.removeEventListener('keydown', escape);
      menu.removeEventListener('click', toggle);
      actions.removeEventListener('click', activate);
      header.remove();
    },
  };
}
