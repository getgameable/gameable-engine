/**
 * `gameable/assets/node` — manifest sources as files on disk, for Node
 * hosts (`gameable serve`, `gameable build`'s server bundle). The browser
 * gets the same files through the bundler's `?url` imports instead.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';

// Keep Node manifest validation independent of the browser loader and renderer.
export { parseManifest } from './manifest.js';

/**
 * `src` prefixes for files shipped inside a package, and the folders each is
 * looked for in, in order: the published `gameable` package, which ships both
 * packs in one `assets/` folder (what an npm-installed game has), then the
 * workspace package (this repository, where `gameable/assets` may be unsynced).
 */
const PACKAGED: readonly (readonly [prefix: string, folders: readonly string[]])[] = [
  ['@placeholder/', ['gameable/assets/', '@gameable/assets-placeholder/assets/']],
  ['@aosrig/', ['gameable/assets/', '@gameable/assets-aosrig/assets/']],
];

/** `https:`, `data:`, `file:`...: a src that is already a URL. */
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * The file a manifest `src` names, for a game in `gameDir`:
 *
 * - `@placeholder/<file>` and `@aosrig/<file>` are files inside the installed
 *   `gameable` package's `assets/` folder (or, in this repository, the
 *   `@gameable/assets-placeholder` and `@gameable/assets-aosrig` workspace
 *   packages), found from the game's own `node_modules`;
 * - anything else is a path the page serves from the game's `public/` folder
 *   (`models/hero.glb` is `<gameDir>/public/models/hero.glb`).
 *
 * @param src The manifest `src` (an entry's or a collider's).
 * @param gameDir The game's directory, holding its `package.json`.
 * @returns The absolute file path.
 * @throws {Error} When a packaged file is not installed, or `src` is a URL.
 *
 * @example
 * ```ts
 * import { resolvePackagedAssetPath } from 'gameable/assets/node';
 *
 * resolvePackagedAssetPath('@placeholder/arena.collider.bin', process.cwd());
 * // '<game>/node_modules/gameable/assets/arena.collider.bin'
 * ```
 */
export function resolvePackagedAssetPath(src: string, gameDir: string): string {
  for (const [prefix, folders] of PACKAGED) {
    if (!src.startsWith(prefix)) continue;
    const require = createRequire(join(gameDir, 'package.json'));
    const tried = folders.map((folder) => `${folder}${src.slice(prefix.length)}`);
    const causes: unknown[] = [];
    for (const id of tried) {
      try {
        return require.resolve(id);
      } catch (cause) {
        causes.push(cause);
      }
    }
    throw new Error(`"${src}" is not installed: no ${tried.join(' or ')} from ${gameDir}`, {
      cause: new AggregateError(causes),
    });
  }
  if (src.startsWith('//') || URL_SCHEME.test(src)) {
    throw new Error(`"${src}" is a URL, not a file of the game`);
  }
  return join(gameDir, 'public', src.replace(/^\/+/, ''));
}
