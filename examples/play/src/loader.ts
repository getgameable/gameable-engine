import {
  PRODUCTION_STUDIO_API_URL,
  PRODUCTION_STUDIO_URL,
  STUDIO_MY_CHARACTERS_ENDPOINT,
  STUDIO_URL,
} from 'gameable/net/page';
import { embedFrame } from './iframeParent';
// Only the portable contract is bundled here; engine implementations stay in the selected runtime.
import {
  canonicalComposition,
  compositionId,
  validateEngineComposition,
  type EngineComposition,
  isBundleVersion,
  validateBundlePath,
} from '@gameable/bundle';
/** Parsed session intent, independent of the cosmetic slug.
 * @example
 * const route: Route = { gameId: 'tiny-game', mode: 'solo' };
 * console.log(route.mode);
 */
export interface Route {
  gameId: string;
  mode: 'online' | 'solo';
  roomCode?: string;
  look?: string;
  draft?: boolean;
}

/** Parse a game link without requiring the canonical slug.
 * @example
 * console.log(parseRoute('https://play.test/g/tiny-game/old?solo').mode);
 */
export function parseRoute(href: string): Route {
  const url = new URL(href);
  const match = /^\/g\/([a-z0-9][a-z0-9-]{2,62})\/[^/]+\/?$/.exec(url.pathname);
  if (!match) throw new Error('Invalid game URL: expected /g/<gameId>/<slug>');
  const roomCode = url.searchParams.get('room') || undefined;
  return {
    gameId: match[1],
    mode: url.searchParams.has('solo') ? 'solo' : 'online',
    roomCode,
    ...(url.searchParams.get('draft') === '1' ? { draft: true } : {}),
    ...(url.searchParams.has('look') ? { look: url.searchParams.get('look')! } : {}),
  };
}

// The full manifest validator lives in the selected runtime, not in this tiny loader.
/** The identity fields the fixed loader needs; the runtime validates the full document.
 * @example
 * const manifest: LoaderManifest = { gameId: 'tiny-game', version: '1.0.0', slug: 'tiny', engine: { version: '0.1.0' } };
 * console.log(manifest.slug);
 */
export interface LoaderManifest {
  gameId: string;
  version: string;
  slug: string;
  schemaVersion?: 1 | 2 | 3;
  settings?: string;
  files?: readonly { path: string; from?: string }[];
  engine: { version: string } | EngineComposition;
}
/** Version selected from the live/draft pointer, with optional publication metadata.
 * @example
 * const loaded: LoadedVersion = { version: '0.0.9', state: 'beta' };
 * console.log(loaded.version);
 */
export interface LoadedVersion {
  version: string;
  state?: string;
  publishedAt?: string;
}
/** A site game's characters, as the stock race settings name them: the play page asks the studio for the person. */
const SITE_CHARACTERS = {
  endpoint: STUDIO_MY_CHARACTERS_ENDPOINT,
  studio: `${STUDIO_URL}/`,
};

const semver =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** Normalize a trusted HTTP storage directory.
 * @example
 * console.log(storageUrl('https://storage.test/prefix').href);
 */
export function storageUrl(value: string): URL {
  const base = new URL(value);
  if (
    !['https:', 'http:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error('Invalid storage base URL');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base;
}

/** Resolve live or draft once and return the immutable version's site or engine address.
 * @example
 * const session = await resolveBundle('https://storage.test/', 'tiny-game');
 * console.log(session.manifest.version);
 */
export async function resolveBundle(
  storageBase: string,
  gameId: string,
  get = fetch,
  draft = false,
) {
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(gameId)) throw new Error('Invalid game id');
  const base = storageUrl(storageBase);
  const live = await get(new URL(`games/${gameId}/${draft ? 'draft' : 'live'}.json`, base), {
    cache: 'no-store',
  });
  if (!live.ok) throw new Error(`Unknown game: ${gameId} (HTTP ${live.status})`);
  const pointer = (await live.json()) as {
    version?: unknown;
    state?: unknown;
    reason?: unknown;
    publishedAt?: unknown;
  };
  if (pointer.state === 'unpublished')
    throw new Error(
      `This game is unavailable.${typeof pointer.reason === 'string' ? ` ${pointer.reason}` : ''}`,
    );
  if (typeof pointer.version !== 'string' || !semver.test(pointer.version))
    throw new Error(`Missing version for game: ${gameId}`);
  const loadedVersion: LoadedVersion = {
    version: pointer.version,
    ...(typeof pointer.state === 'string' ? { state: pointer.state } : {}),
    ...(typeof pointer.publishedAt === 'string' && Number.isFinite(Date.parse(pointer.publishedAt))
      ? { publishedAt: new Date(pointer.publishedAt).toISOString() }
      : {}),
  };
  const bundleUrl = new URL(`games/${gameId}/${encodeURIComponent(pointer.version)}/`, base);
  const response = await get(new URL('manifest.json', bundleUrl));
  if (!response.ok)
    throw new Error(`Missing version: ${gameId}@${pointer.version} (HTTP ${response.status})`);
  const document = (await response.json()) as
    | LoaderManifest
    | {
        kind: 'site';
        entry: unknown;
        room?: string;
        talk?: { characters: string[] };
        build?: { engine: { gameable: string } };
      };
  if ('kind' in document && document.kind === 'site') {
    warnSiteEngine(document.build?.engine?.gameable);
    // The immutable directory pins the site identity; provenance is optional on legacy sites.
    // Keep the entry beneath that directory, without URL parsing normalizing an escape.
    if (
      typeof document.entry !== 'string' ||
      !/^site\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.html$/.test(
        document.entry,
      )
    )
      throw new Error('Invalid site entry path');
    return {
      kind: 'site' as const,
      loadedVersion,
      manifest: { ...document, version: pointer.version },
      bundleUrl,
      siteUrl: new URL(document.entry, bundleUrl),
    };
  }
  const manifest = document as LoaderManifest;
  if (
    manifest.gameId !== gameId ||
    manifest.version !== pointer.version ||
    !/^[a-z0-9-]{1,80}$/.test(manifest.slug) ||
    !manifest.engine ||
    (manifest.schemaVersion !== undefined &&
      manifest.schemaVersion !== 1 &&
      manifest.schemaVersion !== 2 &&
      manifest.schemaVersion !== 3) ||
    (manifest.schemaVersion !== 2 &&
      manifest.schemaVersion !== 3 &&
      (!('version' in manifest.engine) || !semver.test(manifest.engine.version)))
  )
    throw new Error('Invalid bundle manifest identity or engine version');
  if (manifest.schemaVersion === 3 && !Array.isArray(manifest.files))
    throw new Error('Shared bundle is missing its file inventory');
  for (const file of manifest.files ?? []) {
    if (file.from !== undefined && (manifest.schemaVersion !== 3 || file.from === manifest.version))
      throw new Error('Invalid shared file schema or version');
  }
  let runtimeId: string;
  if (manifest.schemaVersion === 2 || manifest.schemaVersion === 3) {
    const expected = validateEngineComposition(manifest.engine);
    runtimeId = expected.compositionId;
    let response: Response;
    try {
      response = await get(new URL(`engine/${runtimeId}/composition.json`, base));
    } catch (cause) {
      throw new Error(`engine composition not found: ${runtimeId}`, { cause });
    }
    if (!response.ok)
      throw new Error(`engine composition not found: ${runtimeId} (HTTP ${response.status})`);
    try {
      const actual = validateEngineComposition(await response.json());
      if (
        actual.compositionId !== runtimeId ||
        actual.runtimeDigest !== expected.runtimeDigest ||
        (await compositionId(expected)) !== runtimeId ||
        canonicalComposition(actual) !== canonicalComposition(expected) ||
        actual.guestContract !== expected.guestContract
      )
        throw new Error('Metadata differs');
    } catch (cause) {
      throw new Error(`engine composition mismatch: ${runtimeId}`, { cause });
    }
  } else {
    runtimeId = (manifest.engine as { version: string }).version;
  }
  const playerUrl = new URL(`engine/${encodeURIComponent(runtimeId)}/player.js`, base);
  const fileUrls = new Map(
    manifest.files?.map((file) => [file.path, releaseFileUrl(bundleUrl, file)]),
  );
  return { kind: 'bundle' as const, manifest, bundleUrl, playerUrl, loadedVersion, fileUrls };
}

/** Resolve the published version and mount its isolated storage-origin player.
 * @example
 * await bootLoader({ storageBase: 'https://storage.test/', href: location.href,
 *   mount: document.body, replace: (url) => history.replaceState(null, '', url) });
 */
export async function bootLoader(options: {
  storageBase: string;
  href: string;
  mount: HTMLElement;
  roomsUrl?: string;
  talkBase?: string;
  storeApiBase?: string;
  replace: (url: string) => void;
  navigate?: (url: string) => void;
  get?: typeof fetch;
  onError?: (error: Error) => void;
  onExit?: () => void;
  onVersion?: (loaded: LoadedVersion) => void;
}) {
  const route = parseRoute(options.href);
  const resolved = await resolveBundle(options.storageBase, route.gameId, options.get, route.draft);
  const canonical = new URL(options.href);
  if (resolved.kind === 'site') {
    // The fragment passes play-page settings to the site without sending them to the CDN.
    const frameUrl = new URL(resolved.siteUrl);
    const params = new URLSearchParams({ 'gameable-parent': canonical.origin });
    if ('talk' in resolved.manifest) {
      const base = storageUrl(
        new URL(options.talkBase ?? '/services/games/talk', canonical.origin).href,
      );
      params.set(
        'gameable-talk',
        new URL(`${route.gameId}/${encodeURIComponent(resolved.manifest.version)}/`, base).href,
      );
    }
    if (resolved.manifest.room) {
      params.set('gameable-rooms', new URL(options.roomsUrl ?? '/services/rooms/', canonical).href);
      params.set('gameable-game', route.gameId);
      params.set('gameable-version', resolved.manifest.version);
      if (route.mode !== 'solo' && route.roomCode) {
        params.set('gameable-room', route.roomCode);
        // Games copied from an older race template read only their own ?room= (the CDN serves the page regardless).
        frameUrl.searchParams.set('room', route.roomCode);
      }
    }
    frameUrl.hash = params.toString();
    options.onVersion?.(resolved.loadedVersion);
    const frame = embedFrame({
      ...options,
      frameUrl,
      publicHref: canonical.href,
      watchdog: false,
      // One host-owned tag per trusted game ID. Ignore slugs and URL flags.
      motion: Array.from(
        options.mount.ownerDocument.head.querySelectorAll<HTMLMetaElement>(
          'meta[name="gameable-motion-game"]',
        ),
      ).some((tag) => tag.content === route.gameId),
      characters: SITE_CHARACTERS,
    });
    countPlay(canonical, route.gameId, options.get ?? fetch, options.storeApiBase);
    return frame;
  }
  const { manifest, playerUrl, bundleUrl } = resolved;
  canonical.pathname = `/g/${route.gameId}/${manifest.slug}`;
  if (canonical.pathname !== new URL(options.href).pathname) options.replace(canonical.href);
  const frameUrl = buildFrameUrl(playerUrl, canonical.href, {
    ...route,
    version: manifest.version,
    roomsUrl: options.roomsUrl,
  });
  let characters: { endpoint: string; studio: string } | undefined;
  if (manifest.settings !== undefined) {
    if (manifest.settings !== 'settings.json') throw new Error('Invalid settings path');
    const response = await (options.get ?? fetch)(
      releaseFileUrl(
        bundleUrl,
        manifest.files?.find((file) => file.path === manifest.settings) ?? {
          path: manifest.settings,
        },
      ),
    );
    if (!response.ok) throw new Error(`Missing settings: HTTP ${response.status}`);
    const settings = (await response.json()) as {
      ui?: { characters?: { endpoint?: unknown; studio?: unknown } };
    } | null;
    const configured = settings?.ui?.characters;
    if (configured) {
      const { endpoint, studio } = configured;
      if (typeof endpoint !== 'string' || typeof studio !== 'string')
        throw new Error('Invalid character settings');
      for (const value of [endpoint, studio]) {
        const url = new URL(value);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
          throw new Error('Invalid character settings URL');
      }
      // The stock bundle names the public defaults. Hosted play uses the Studio selected at build time.
      const publicDefaults =
        endpoint === `${PRODUCTION_STUDIO_API_URL}/companion/play/characters` &&
        studio === `${PRODUCTION_STUDIO_URL}/`;
      const matchesBuild =
        endpoint === SITE_CHARACTERS.endpoint && studio === SITE_CHARACTERS.studio;
      if (publicDefaults || matchesBuild) characters = SITE_CHARACTERS;
    }
  }
  options.onVersion?.(resolved.loadedVersion);
  const frame = embedFrame({ ...options, frameUrl, publicHref: canonical.href, characters });
  countPlay(canonical, route.gameId, options.get ?? fetch, options.storeApiBase);
  return frame;
}

/** Build a frame URL and refuse to weaken the loader's origin boundary.
 * @example
 * console.log(buildFrameUrl(new URL('https://storage.test/engine/abc/player.js'),
 *   'https://play.test/g/tiny-game/tiny', { gameId: 'tiny-game', version: '1.0.0', mode: 'solo' }).origin);
 */
export function buildFrameUrl(
  playerUrl: URL,
  loaderHref: string,
  session: Route & {
    version: string;
    roomsUrl?: string;
  },
): URL {
  const loader = new URL(loaderHref);
  const frame = new URL('frame.html', playerUrl);
  if (frame.origin === loader.origin)
    throw new Error('Game frame must use a different origin from the loader');
  const params = new URLSearchParams({
    game: session.gameId,
    version: session.version,
    mode: session.mode,
    parent: loader.origin,
    public: loader.href,
  });
  if (session.look !== undefined) params.set('look', session.look);
  if (session.roomCode) params.set('room', session.roomCode);
  params.set('rooms', new URL(session.roomsUrl ?? '/services/rooms/', loader).href);
  frame.hash = params.toString();
  // Opt-in (Phase 12): the player inside the frame reads ?guestWorker=1 from its own URL.
  if (loader.searchParams.get('guestWorker') === '1') frame.search = '?guestWorker=1';
  return frame;
}

/** Resolve the Store endpoint for a game's public metadata or play count.
 * @example
 * storeGameUrl(new URL('https://play.test/g/tiny-game/tiny'), 'tiny-game');
 */
export function storeGameUrl(loader: URL, gameId: string, base = '/services/store'): URL {
  const directory = storageUrl(new URL(base, loader).href);
  return new URL(`public/games/${encodeURIComponent(gameId)}`, directory);
}

/** Report a session start without delaying or failing play.
 * @example
 * countPlay(new URL('https://play.test/g/tiny-game/tiny'), 'tiny-game');
 */
export function countPlay(loader: URL, gameId: string, post = fetch, storeApiBase?: string): void {
  try {
    const game = storeGameUrl(loader, gameId, storeApiBase);
    void post(new URL(`${game.href}/plays`), {
      method: 'POST',
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* Network accounting never prevents a session. */
  }
}

/** First compatible site engine release; undefined until a known breaking boundary is declared.
 * This gate warns only and never prevents a legacy site from loading.
 * @example
 * console.log(SITE_ENGINE_COMPATIBILITY_FLOOR); // undefined
 */
export const SITE_ENGINE_COMPATIBILITY_FLOOR: string | undefined = undefined;

/** Warn for a recorded engine older than the known compatibility boundary.
 * @param version Recorded gameable release, absent on legacy sites.
 * @param floor Earliest compatible release; no floor initially.
 * @example
 * warnSiteEngine('0.1.0');
 */
export function warnSiteEngine(version?: string, floor = SITE_ENGINE_COMPATIBILITY_FLOOR): void {
  if (!version || !floor || !semver.test(version) || !semver.test(floor)) return;
  const a = version.split(/[.+-]/).slice(0, 3).map(Number);
  const b = floor.split(/[.+-]/).slice(0, 3).map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return;
    if (a[i] < b[i]) {
      console.warn(
        `GAMEABLE_SITE_ENGINE_INCOMPATIBLE: site built with gameable ${version}; compatibility floor is ${floor}`,
      );
      return;
    }
  }
  if (version.split('+')[0].includes('-') && !floor.split('+')[0].includes('-')) {
    console.warn(
      `GAMEABLE_SITE_ENGINE_INCOMPATIBLE: site built with gameable ${version}; compatibility floor is ${floor}`,
    );
  }
}

/** Resolve a shared payload within the same game's immutable version directories.
 * @param bundleUrl Current release directory.
 * @param file Validated inventory entry.
 * @returns The object URL, using its recorded origin version when shared.
 * @example
 * console.log(releaseFileUrl(new URL('https://storage.test/games/tiny/2.0.0/'), { path: 'assets/a.bin', from: '1.0.0' }).href);
 */
export function releaseFileUrl(bundleUrl: URL, file: { path: string; from?: string }): URL {
  validateBundlePath(file.path);
  if (file.from !== undefined && !isBundleVersion(file.from))
    throw new Error('Invalid shared file version');
  const base = file.from ? new URL(`../${encodeURIComponent(file.from)}/`, bundleUrl) : bundleUrl;
  return new URL(file.path, base);
}
