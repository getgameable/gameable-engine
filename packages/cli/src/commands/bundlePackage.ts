import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

import { bundleReferences } from './bundleReferences.js';

const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 1024 * 1024 * 1024;
const MAX_PACKAGE_FILES = 2048;

const inside = (base: string, file: string): boolean => {
  const path = relative(base, file);
  return (
    path !== '..' &&
    !path.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) &&
    !isAbsolute(path)
  );
};

/**
 * Refuse lexical and symlink escapes before opening an asset.
 *
 * @param root Allowed source directory.
 * @param path Asset path.
 * @example
 * ```ts
 * assertBundleSource(process.cwd(), process.cwd());
 * ```
 */
export function assertBundleSource(root: string, path: string): void {
  if (!inside(resolve(root), resolve(path)) || !inside(realpathSync(root), realpathSync(path)))
    throw new Error(`Asset escapes source root ${root}: ${path}`);
}

/**
 * Copy local packages without changing JSON or relative fetch paths. Limits apply
 * to all emitted asset files in one bundle; repeated destinations count once.
 *
 * @param bundleDir Staging directory, later inventoried by inventoryBundle.
 * @param sourceRoot Public source directory. Installed packages may override it per copy.
 * @param excluded Files excluded by source-manifest rules, including indirect dependencies.
 * @returns A copier for a source file, bundle-relative destination and optional source root.
 * @example
 * ```ts
 * const copy = createBundlePackageCopier('./dist', './public');
 * copy('./public/hero/character.json', 'assets/0/character.json');
 * ```
 */
export function createBundlePackageCopier(
  bundleDir: string,
  sourceRoot: string,
  excluded: (path: string) => boolean = () => false,
): (source: string, file: string, root?: string) => void {
  let total = 0;
  let count = 0;
  const destinations = new Map<string, string>();
  return (source, file, root = sourceRoot): void => {
    const packageRoot = dirname(source);
    const target = dirname(file);
    const packageJson = ['character.json', 'world.json'].includes(basename(source));
    const pending = [source];
    const seen = new Set<string>();
    while (pending.length) {
      const path = pending.pop();
      if (path === undefined) break;
      if (seen.has(path) || excluded(path)) continue;
      seen.add(path);
      // A file a package names but does not ship (the stock characters' shared clip pack, a
      // mouth.json texture) is left out: the published game fetches the same files the game
      // did. A missing escape outside the source root is still refused below.
      if (path !== source && inside(resolve(root), resolve(path)) && !existsSync(path)) {
        console.warn(`Asset package file not found, left out: ${relative(root, path)}`);
        continue;
      }
      assertBundleSource(root, path);
      const destination = resolve(bundleDir, target, relative(packageRoot, path));
      const allowedRoot = file.startsWith('assets/')
        ? resolve(bundleDir, 'assets')
        : resolve(bundleDir);
      if (
        !inside(allowedRoot, destination) ||
        ['assets.json', 'settings.json', 'manifest.json', 'guest'].includes(
          relative(bundleDir, destination).split(/[\\/]/)[0],
        )
      )
        throw new Error(
          `Asset package destination escapes bundle root ${bundleDir}: ${destination}`,
        );
      const canonical = realpathSync(path);
      const existing = destinations.get(destination);
      if (existing !== undefined) {
        if (existing !== canonical)
          throw new Error(
            `Asset package destination collision at ${destination}: ${existing} and ${canonical}`,
          );
        continue;
      }
      const stat = statSync(path);
      if (!stat.isFile()) throw new Error(`Asset package reference is not a file: ${path}`);
      if (stat.size > MAX_FILE_BYTES)
        throw new Error(`Asset package file exceeds 128 MiB: ${path}`);
      total += stat.size;
      count++;
      if (total > MAX_PACKAGE_BYTES || count > MAX_PACKAGE_FILES)
        throw new Error(`Asset package limit exceeded (1 GiB, 2048 files): ${source}`);
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(path, destination);
      destinations.set(destination, canonical);
      const ext = extname(path).toLowerCase();
      if (ext !== '.gltf' && !(packageJson && ext === '.json')) continue;
      const doc: unknown = JSON.parse(readFileSync(path, 'utf8'));
      const refs = bundleReferences(doc, path);
      // Older character packages do not list optional files. Match the loader's
      // known fallback names, only when present, rather than copying arbitrary files.
      if (basename(path) === 'character.json') {
        for (const optional of [
          'mouth_hidden.bin',
          'teeth.json',
          'mouth.json',
          'corrective/index.json',
        ])
          if (existsSync(join(dirname(path), optional))) refs.push(optional);
      }
      for (const ref of refs) {
        if (/^(https?:|data:)/i.test(ref) || ref.startsWith('//')) continue;
        const decoded = decodeURIComponent(ref.split(/[?#]/, 1)[0]);
        if (
          !decoded ||
          decoded.includes('\\') ||
          decoded.includes('\0') ||
          isAbsolute(decoded) ||
          /^[a-z][a-z0-9+.-]*:/i.test(decoded)
        )
          throw new Error(
            `Asset package path escapes source root or is unsupported: ${ref} in ${path}`,
          );
        pending.push(resolve(dirname(path), decoded));
      }
    }
  };
}
