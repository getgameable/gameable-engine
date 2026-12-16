import { inspectCode } from './references';
import { tokenize } from './lexer';
import { JsonProblem, readJson, record } from './json';
import { levelAssetReferences } from './levels';

/**
 * Rewrite only literal asset references recognized by the static checker.
 *
 * @param file Source or level file name.
 * @param source Original text.
 * @param oldId Asset id to replace.
 * @param newId Canonical replacement id.
 * @returns Updated text and the number of literals changed.
 * @example rewriteAssetReferences('src/game.ts', "assetId('old')", 'old', 'new');
 */
export function rewriteAssetReferences(
  file: string,
  source: string,
  oldId: string,
  newId: string,
): { source: string; count: number } {
  const offsets = new Set<number>();
  if (/\.(?:ts|tsx|js|mjs)$/.test(file)) {
    for (const ref of inspectCode(source).references) if (ref.id === oldId) offsets.add(ref.offset);
  } else if (file.endsWith('.json')) {
    let parsed: ReturnType<typeof readJson>;
    try {
      parsed = readJson(source);
    } catch (error) {
      if (error instanceof JsonProblem) return { source, count: 0 };
      throw error;
    }
    const { data, positions } = parsed;
    if (record(data))
      for (const ref of levelAssetReferences(data))
        if (ref.value === oldId) {
          const offset = positions.get(ref.path);
          if (offset !== undefined) offsets.add(offset);
        }
  }
  const tokens = tokenize(source);
  for (const offset of [...offsets].sort((a, b) => b - a)) {
    const token = tokens.find((token) => token.offset === offset);
    if (!token) continue;
    const quote = token.text[0];
    source =
      source.slice(0, offset) + quote + newId + quote + source.slice(offset + token.text.length);
  }
  return { source, count: offsets.size };
}
