import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseManifest } from '@gameable/assets/node';
import { rewriteAssetReferences } from '@gameable/sdk/check';
import { readGameFiles } from '@gameable/sdk/check/node';

/**
 * Rename a manifest id, retaining its old name and fixing static references.
 *
 * @param argv Old and new ids.
 * @param cwd Game directory.
 * @returns Zero on success; one on invalid input without changing files.
 * @example
 * ```ts
 * import { main } from 'gameable/cli';
 * await main(['rename-asset', 'old', 'new'], process.cwd());
 * ```
 */
export function renameAssetCommand(argv: readonly string[], cwd: string): number {
  try {
    if (argv.length !== 2) throw new Error('gameable rename-asset <old> <new>');
    const [oldId, newId] = argv;
    const files = readGameFiles(cwd);
    const file = ['src/assets.json', 'assets.json', 'public/assets.json'].find((name) =>
      files.has(name),
    );
    if (!file) throw new Error('Asset manifest not found');
    const raw = JSON.parse(readFileSync(resolve(cwd, file), 'utf8')) as {
      assets: { id: string; aliases?: string[] }[];
    };
    const manifest = parseManifest(raw);
    if (manifest.assets.some((entry) => entry.id === newId || entry.aliases?.includes(newId)))
      throw new Error(`Asset id or alias "${newId}" already exists`);
    const entry = raw.assets.find((entry) => entry.id === oldId);
    if (!entry) throw new Error(`Asset id "${oldId}" not found`);
    entry.id = newId;
    entry.aliases = [...(entry.aliases ?? []), oldId];
    parseManifest(raw);
    // Prepare every edit before writing, so parse/validation failures leave the game intact.
    const edits = new Map<string, { source: string; count: number }>();
    for (const [path, source] of files) {
      if (path === file || !path.startsWith('src/')) continue;
      const edit = rewriteAssetReferences(path, source, oldId, newId);
      if (edit.count) edits.set(path, edit);
    }
    writeFileSync(resolve(cwd, file), `${JSON.stringify(raw, null, 2)}\n`);
    console.log(`${file}: renamed "${oldId}" to "${newId}"; retained alias "${oldId}"`);
    for (const [path, edit] of edits) {
      writeFileSync(resolve(cwd, path), edit.source);
      console.log(`${path}: rewrote ${String(edit.count)} asset reference(s)`);
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
