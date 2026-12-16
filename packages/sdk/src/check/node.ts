import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', '.gameable', 'tests', '__tests__']);
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Read static game content without importing or executing authored modules.
 * Symlinks are skipped; returned keys are sorted, root-relative POSIX paths.
 *
 * @param root Game project directory.
 * @returns Source and manifest text, excluding tests and files over 2 MB.
 * @example
 * ```ts
 * import { readGameFiles } from 'gameable/sdk/check/node';
 * console.log(readGameFiles(process.cwd()).has('src/game.ts'));
 * ```
 */
export function readGameFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  /**
   * Add a regular file within the byte budget.
   *
   * @param file Root-relative POSIX path.
   */
  function read(file: string): void {
    const path = join(root, file);
    if (!existsSync(path)) return;
    const stat = lstatSync(path);
    if (stat.isFile() && stat.size <= MAX_BYTES) files.set(file, readFileSync(path, 'utf8'));
  }
  /**
   * Visit source directories without following symlinks.
   *
   * @param directory Root-relative POSIX directory.
   */
  function walk(directory: string): void {
    const path = join(root, directory);
    if (!existsSync(path) || !lstatSync(path).isDirectory()) return;
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = `${directory}/${entry.name}`;
      if (entry.isDirectory() && !SKIP.has(entry.name)) walk(file);
      else if (
        entry.isFile() &&
        /\.(?:ts|tsx|js|mjs|json|css)$/.test(entry.name) &&
        !/\.(?:test|gametest)\./.test(entry.name)
      )
        read(file);
    }
  }
  walk('src');
  read('assets.json');
  read('public/assets.json');
  return new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
