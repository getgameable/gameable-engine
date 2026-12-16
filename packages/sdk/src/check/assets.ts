import { assetFileReferences, manifestRelativePath, matchesAssetGlob } from './inclusion';
import { readJson, record, JsonProblem } from './json';
import { compare, location, type GameDiagnostic } from './types';

/**
 * A validated manifest lookup used by the checker.
 *
 * @example const manifest: Manifest = { file: 'assets.json', ids: ['sword'] };
 */
export interface Manifest {
  file: string;
  ids: readonly string[];
  aliases?: ReadonlyMap<string, string>;
}

/**
 * Read the selected manifest and append syntax or shape diagnostics.
 *
 * @example const result = manifest(new Map(), undefined, []); // undefined
 * @param files Game text files.
 * @param requested Explicit manifest key, if supplied.
 * @param diagnostics Destination for manifest problems.
 * @returns Validated ids, or undefined if absent or invalid.
 */
export function manifest(
  files: ReadonlyMap<string, string>,
  requested: string | undefined,
  diagnostics: GameDiagnostic[],
): Manifest | undefined {
  const file =
    requested ??
    ['src/assets.json', 'assets.json', 'public/assets.json'].find((name) => files.has(name));
  if (!file) return;
  const source = files.get(file);
  if (source === undefined) {
    diagnostics.push({
      file,
      severity: 'error',
      code: 'GAMEABLE_ASSET_MANIFEST',
      message: 'Manifest file is missing; supply its contents or correct manifestPath',
    });
    return;
  }
  try {
    const { data } = readJson(source);
    // assets/src/manifest.ts: AssetManifest.assets is an array of AssetEntry objects with string ids.
    // SDK has no @gameable/assets dependency: deliberately validate only the permitted minimal shape.
    const entries: unknown = record(data) ? (data.assets ?? data.entries) : undefined;
    if (
      !Array.isArray(entries) ||
      !entries.every((entry: unknown) => record(entry) && typeof entry.id === 'string')
    ) {
      diagnostics.push({
        file,
        severity: 'error',
        code: 'GAMEABLE_ASSET_MANIFEST',
        message:
          'Manifest must have an assets (or entries) array of objects with string ids; correct the manifest shape',
      });
      return;
    }
    const names = new Set<string>();
    const aliases = new Map<string, string>();
    for (const entry of entries as Record<string, unknown>[]) {
      const id = entry.id as string;
      if (
        entry.aliases !== undefined &&
        (!Array.isArray(entry.aliases) ||
          !entry.aliases.every((a: unknown) => typeof a === 'string'))
      )
        throw new JsonProblem('aliases must be an array of strings', 0);
      for (const name of [id, ...(entry.aliases ?? [])]) {
        if (names.has(name)) throw new JsonProblem(`duplicate id or alias "${name}"`, 0);
        names.add(name);
        if (name !== id) aliases.set(name, id);
      }
    }
    if (record(data)) {
      for (const key of ['include', 'exclude']) {
        const patterns: unknown = data[key];
        if (
          patterns !== undefined &&
          (!Array.isArray(patterns) ||
            !patterns.every((p: unknown) => typeof p === 'string' && p.length > 0))
        )
          throw new JsonProblem(`${key} must be an array of non-empty strings`, 0);
      }
      const exclude = (data.exclude ?? []) as string[];
      const base = typeof data.baseUrl === 'string' ? data.baseUrl : '';
      for (const entry of entries as Record<string, unknown>[]) {
        for (const src of assetFileReferences(entry, base)) {
          if (/^(?:[a-z][a-z0-9+.-]*:|@|\/\/)/i.test(src)) continue;
          const path = manifestRelativePath(file, src);
          if (matchesAssetGlob(path, exclude))
            diagnostics.push({
              file,
              severity: 'error',
              code: 'GAMEABLE_EXCLUDED_ASSET',
              message: `asset "${String(entry.id)}" references excluded file ${path}`,
            });
        }
      }
    }
    return { file, ids: [...names].sort(compare), aliases };
  } catch (error) {
    if (!(error instanceof JsonProblem)) throw error;
    diagnostics.push({
      file,
      severity: 'error',
      code: 'GAMEABLE_ASSET_MANIFEST',
      ...location(source, error.offset),
      message: error.message,
    });
  }
}

/**
 * Compute Levenshtein distance for asset suggestions.
 *
 * @example distance('swrod', 'sword'); // 2
 * @param a Misspelled id.
 * @param b Candidate id.
 * @returns Minimum number of single-character edits.
 */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = old;
    }
  }
  return row[b.length];
}

/**
 * Describe an unknown id and suggest a correction.
 *
 * @example unknownAsset('swrod', { file: 'assets.json', ids: ['sword'] });
 * @param id Referenced manifest id.
 * @param manifest Selected manifest and ids.
 * @returns An actionable message, or undefined for a known id.
 */
export function unknownAsset(id: string, manifest: Manifest): string | undefined {
  if (manifest.ids.includes(id)) return;
  const ranked = manifest.ids
    .map((name) => ({ name, score: distance(id, name) }))
    .sort((a, b) => a.score - b.score || compare(a.name, b.name));
  const best = ranked.at(0);
  const hint =
    best && best.score <= 2
      ? `did you mean ${JSON.stringify(best.name)}?`
      : manifest.ids.length
        ? `use one of: ${manifest.ids
            .slice(0, 5)
            .map((name) => JSON.stringify(name))
            .join(', ')}`
        : 'add an entry for it';
  return `asset ${JSON.stringify(id)} is not in ${manifest.file}; ${hint}`;
}
