import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Record the engine resolved by the app and a deterministic digest of authored inputs.
 *
 * @param root App root.
 * @returns Public build metadata, without machine paths.
 * @example
 * const build = buildProvenance(process.cwd());
 * console.log(build.engine.gameable);
 */
export function buildProvenance(root: string) {
  let at = root;
  let installed: string | undefined;
  for (;;) {
    const candidate = join(at, 'node_modules/gameable');
    if (existsSync(join(candidate, 'package.json'))) {
      installed = candidate;
      break;
    }
    const parent = dirname(at);
    if (parent === at) break;
    at = parent;
  }
  // Provenance is best-effort: a project that resolves gameable some other way (a workspace
  // alias, a monorepo source condition) still builds; it just records no engine version.
  const version = installed
    ? (JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')) as { version?: string })
        .version
    : undefined;
  const metadata = installed ? join(installed, 'runtime-composition.json') : '';
  const composition =
    installed && existsSync(metadata)
      ? (JSON.parse(readFileSync(metadata, 'utf8')) as { compositionId?: string }).compositionId
      : undefined;
  const hash = createHash('sha256');
  /** Hash ordered names and bytes with unambiguous boundaries.
   *
   * @param path Root-relative input.
   */
  function visit(path: string): void {
    const absolute = join(root, path);
    if (!existsSync(absolute)) return;
    const entries = readdirSync(absolute, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const name = `${path}/${entry.name}`;
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) add(name);
    }
  }
  /** Hash one source file.
   *
   * @param name Root-relative input.
   */
  function add(name: string): void {
    if (!existsSync(join(root, name))) return;
    const bytes = readFileSync(join(root, name));
    hash.update(`${name}\0${String(bytes.length)}\0`).update(bytes);
  }
  visit('src');
  visit('public');
  for (const name of [
    'package.json',
    'settings.json',
    'tsconfig.json',
    'vite.config.ts',
    'vite.config.js',
    'vite.config.mts',
    'vite.config.mjs',
    'index.html',
  ])
    add(name);
  return {
    engine: { gameable: version, ...(composition ? { composition } : {}) },
    builtAt: new Date().toISOString(),
    sourceHash: hash.digest('hex'),
  };
}
