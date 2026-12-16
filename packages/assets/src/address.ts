const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i;

/** The game root set by setGameRoot(), or null for the page's folder. */
let gameRootOverride: string | null = null;

/**
 * Site-root mounts for rooms, visit and talk services and the dev server's local
 * characters. These belong to the host, not to a published game's folder.
 *
 * @example
 * ```ts
 * import { SITE_ROOTS } from 'gameable/assets';
 * console.log(SITE_ROOTS.includes('services'));
 * ```
 */
export const SITE_ROOTS: readonly string[] = Object.freeze([
  'services',
  'companion',
  'api',
  'local',
]);

/**
 * The game's folder, as an absolute URL ending in `/`, or `/` without a page.
 *
 * @returns The override, document folder, location folder, or `/`, in that order.
 * @example
 * ```ts
 * import { gameRoot } from 'gameable/assets';
 * console.log(gameRoot());
 * ```
 */
export function gameRoot(): string {
  const page =
    typeof document !== 'undefined'
      ? document.baseURI
      : (globalThis as { location?: { href?: string } }).location?.href;
  if (gameRootOverride !== null) {
    const root = gameRootOverride.endsWith('/') ? gameRootOverride : `${gameRootOverride}/`;
    return page ? new URL(root, page).href : ABSOLUTE_URL.test(root) ? new URL(root).href : root;
  }
  return page ? new URL('./', page).href : '/';
}

/**
 * Override the game folder for a host, worker or test. Pass `null` to clear it.
 * Relative roots resolve against the current page.
 *
 * @param root The folder, or `null` to use the page again.
 * @example
 * ```ts
 * import { setGameRoot } from 'gameable/assets';
 * setGameRoot('https://cdn.example/games/demo/site/');
 * setGameRoot(null);
 * ```
 */
export function setGameRoot(root: string | null): void {
  gameRootOverride = root;
}

/**
 * An unsafe game address and the reason it was refused.
 *
 * @example
 * ```ts
 * import { GameAddressError, resolveGameAddress } from 'gameable/assets';
 * try { resolveGameAddress('javascript:alert(1)'); }
 * catch (error) { if (error instanceof GameAddressError) console.log(error.reason); }
 * ```
 */
export class GameAddressError extends Error {
  /** The refused address. */
  readonly address: string;
  /** Why the address is unsafe. */
  readonly reason: string;

  constructor(address: string, reason: string) {
    super(`Unsafe game address "${address}": ${reason}`);
    this.name = 'GameAddressError';
    this.address = address;
    this.reason = reason;
  }
}

/**
 * Sanitize and resolve a game file address, safely repeatable on its own output.
 * `game:x` uses the game folder; `/x` is its legacy spelling. Bundler URLs
 * already under the game folder and site service mounts retain their paths.
 * Relative paths and http(s), data, blob and protocol-relative URLs are unchanged.
 * File URLs are also unchanged when no browser page exists.
 *
 * @param address A game file address.
 * @returns The resolved address.
 * @throws {GameAddressError} For controls, backslashes, unsafe schemes or paths escaping the game folder.
 * @example
 * ```ts
 * import { resolveGameAddress } from 'gameable/assets';
 * const response = await fetch(resolveGameAddress('game:worlds/attic/world.json'));
 * console.log(response.ok);
 * ```
 */
export function resolveGameAddress(address: string): string {
  if (address === '') return '';
  for (let i = 0; i < address.length; i++) {
    const code = address.charCodeAt(i);
    if (code < 32 || code === 127 || code === 92) {
      throw new GameAddressError(address, 'controls and backslashes are forbidden');
    }
  }
  const scheme = /^ *([a-z][a-z0-9+.-]*):/i.exec(address)?.[1]?.toLowerCase();
  const hasPage =
    typeof document !== 'undefined' ||
    /^https?:/i.test((globalThis as { location?: { href?: string } }).location?.href ?? '');
  if (
    scheme &&
    !['game', 'http', 'https', 'data', 'blob'].includes(scheme) &&
    !(scheme === 'file' && !hasPage)
  ) {
    throw new GameAddressError(address, `scheme ${scheme}: is forbidden`);
  }
  if (/^game:/i.test(address)) {
    return resolveGamePath(address, address.slice(5), addressRoot());
  }
  if (address.startsWith('//') || ABSOLUTE_URL.test(address)) return address;
  if (!address.startsWith('/')) return address;
  const first = address.slice(1).split(/[/?#]/, 1)[0];
  if (SITE_ROOTS.includes(first)) return address;
  const root = addressRoot();
  if (ABSOLUTE_URL.test(root)) {
    const url = new URL(root);
    if (url.pathname !== '/' && address.startsWith(url.pathname)) return url.origin + address;
  } else if (root !== '/' && address.startsWith(root)) {
    return address;
  }
  return resolveGamePath(address, address, root);
}

/**
 * Use a root-relative result for path-only worker overrides without a page.
 *
 * @returns The absolute or root-relative game folder.
 */
function addressRoot(): string {
  const root = gameRoot();
  return ABSOLUTE_URL.test(root) || root.startsWith('//')
    ? root
    : new URL(root, 'https://game.invalid/').pathname;
}

/**
 * Normalize a game-folder path, refusing traversal above its root.
 *
 * @param address Original address for error reporting.
 * @param pathSource Path with an optional leading slash, query and hash.
 * @param root Resolved game folder ending in `/`.
 * @returns The sanitized address under the game folder.
 */
function resolveGamePath(address: string, pathSource: string, root: string): string {
  const source = pathSource.replace(/^\/+/, '');
  const boundary = source.search(/[?#]/);
  const path = boundary < 0 ? source : source.slice(0, boundary);
  const suffix = boundary < 0 ? '' : source.slice(boundary);
  const segments: string[] = [];
  const parts = path.split('/');
  for (let i = 0; i < parts.length; i++) {
    const segment = parts[i];
    // URL parsers treat percent-encoded dots as dot segments too.
    const dot = segment.replace(/%2e/gi, '.');
    if (dot === '..') {
      if (segments.length === 0) {
        throw new GameAddressError(address, 'path climbs above the game folder');
      }
      segments.pop();
      if (i === parts.length - 1) segments.push('');
    } else if (dot === '.') {
      if (i === parts.length - 1) segments.push('');
    } else {
      segments.push(segment);
    }
  }
  const clean = segments.join('/').replace(/^\/+/, '');
  return root + clean + suffix;
}
