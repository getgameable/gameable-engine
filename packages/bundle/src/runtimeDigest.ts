import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Hash every served runtime file by sorted relative path and SHA-256 content hash.
 * Only composition.json is excluded, because it contains the resulting identity.
 *
 * @param directory Built runtime directory.
 * @returns Deterministic lowercase SHA-256, independent of timestamps and root paths.
 * @example
 * ```ts
 * import { runtimeDigest } from 'gameable/bundle/node';
 * console.log(runtimeDigest('./dist/engine/0123456789abcdef'));
 * ```
 */
export function runtimeDigest(directory: string): string {
  const files: { path: string; sha256: string }[] = [];
  /**
   * Collect regular files without following symlinks.
   *
   * @param prefix Relative directory path.
   */
  function walk(prefix: string): void {
    for (const entry of readdirSync(join(directory, prefix))) {
      const path = prefix ? `${prefix}/${entry}` : entry;
      const stat = lstatSync(join(directory, path));
      if (stat.isDirectory()) walk(path);
      else if (!stat.isFile()) throw new Error(`Not a regular runtime file: ${path}`);
      else if (path !== 'composition.json')
        files.push({
          path,
          sha256: createHash('sha256')
            .update(readFileSync(join(directory, path)))
            .digest('hex'),
        });
    }
  }
  walk('');
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(files)).digest('hex');
}
