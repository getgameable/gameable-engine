import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { matchesAssetGlob } from '@gameable/sdk/check';

/**
 * Resolve inclusion rules relative to the source manifest, without following symlinks.
 *
 * @param gameDir Game project directory.
 * @param manifestFile Manifest path relative to the game directory.
 * @param rules Validated include and exclude patterns.
 * @param rules.include Additional files to bundle.
 * @param rules.exclude Files never bundled.
 * @returns Included source files and a shared exclusion predicate for all bundle copies.
 * @example inclusionFiles('.', 'src/assets.json', { include: ['../public/media/**'] });
 */
export function inclusionFiles(
  gameDir: string,
  manifestFile: string,
  rules: { readonly include?: readonly string[]; readonly exclude?: readonly string[] },
): { files: string[]; excluded: (path: string) => boolean } {
  const root = resolve(gameDir);
  const folder = dirname(resolve(root, manifestFile));
  const excluded = (path: string): boolean =>
    matchesAssetGlob(relative(folder, path).replaceAll('\\', '/'), rules.exclude ?? []);
  const files: string[] = [];
  const walk = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      if (path === resolve(root, manifestFile)) continue;
      if (entry.isDirectory()) {
        if (!['node_modules', '.git', 'dist', 'build', '.gameable'].includes(entry.name))
          walk(path);
      } else if (
        entry.isFile() &&
        !excluded(path) &&
        matchesAssetGlob(relative(folder, path).replaceAll('\\', '/'), rules.include ?? [])
      )
        files.push(path);
    }
  };
  if (rules.include?.length) walk(root);
  return { files: files.sort(), excluded };
}
