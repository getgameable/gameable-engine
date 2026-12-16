import { checkActions } from './actions';
import { manifest, unknownAsset } from './assets';
import { checkUrls } from './urls';
import { checkLevel } from './levels';
import { inspectCode } from './references';
import { compare, location, type CheckGameInput, type GameDiagnostic } from './types';
export type { CheckGameInput, GameDiagnostic } from './types';
export { ASSET_REFERENCES } from './calls';
export { matchesAssetGlob } from './inclusion';
export { rewriteAssetReferences } from './rewrite';

/**
 * Check game text without importing or executing any game code.
 *
 * @param input Repo-relative POSIX file names and their text contents.
 * @returns Diagnostics sorted by file, line and code. Dynamic asset warnings are capped at 20.
 * @example
 * ```ts
 * import { checkGame } from 'gameable/sdk/check';
 * const diagnostics = checkGame({ files: new Map([['src/game.ts', "assetId('sword')"]]) });
 * console.log(diagnostics.length); // 0: no manifest supplied
 * ```
 */
export function checkGame(input: CheckGameInput): GameDiagnostic[] {
  const diagnostics: GameDiagnostic[] = [];
  const assets = manifest(input.files, input.manifestPath, diagnostics);
  const files = [...input.files].sort(([a], [b]) => compare(a, b));
  const code = files
    .filter(
      ([file]) => /^src\/.*\.(?:ts|tsx|js|mjs)$/.test(file) && !/\.(?:test|gametest)\./.test(file),
    )
    .map(([file, source]) => ({ file, source, ...inspectCode(source) }));
  for (const { file, source } of code) diagnostics.push(...checkActions(file, source));
  const classes = [...new Set(code.flatMap((entry) => entry.classes))].sort(compare);
  for (const [file, source] of files)
    if (/^src\/.*\.(?:ts|tsx|js|mjs|css)$/.test(file) && !/\.(?:test|gametest)\./.test(file))
      diagnostics.push(...checkUrls(file, source));
  let dynamic = 0;
  if (assets)
    for (const { file, source, references } of code) {
      for (const ref of references) {
        if (ref.id === undefined) {
          if (dynamic++ < 20)
            diagnostics.push({
              file,
              ...location(source, ref.offset),
              severity: 'warning',
              code: 'GAMEABLE_DYNAMIC_ASSET',
              message:
                'Cannot check a computed asset id; use a string literal or verify it against the manifest',
            });
        } else {
          const canonical = assets.aliases?.get(ref.id);
          if (canonical)
            diagnostics.push({
              file,
              ...location(source, ref.offset),
              severity: 'warning',
              code: 'GAMEABLE_ASSET_ALIAS_USED',
              message: `"${ref.id}" is now "${canonical}"; use "${canonical}"`,
            });
          const message = unknownAsset(ref.id, assets);
          if (message)
            diagnostics.push({
              file,
              ...location(source, ref.offset),
              severity: 'error',
              code: 'GAMEABLE_UNKNOWN_ASSET',
              message,
            });
        }
      }
    }
  for (const [file, source] of files)
    if (file.startsWith('src/') && file.endsWith('.json'))
      diagnostics.push(...checkLevel(file, source, classes, assets));
  return diagnostics.sort(
    (a, b) =>
      compare(a.file, b.file) ||
      (a.line ?? 1) - (b.line ?? 1) ||
      compare(a.code, b.code) ||
      (a.column ?? 1) - (b.column ?? 1) ||
      compare(a.path ?? '', b.path ?? '') ||
      compare(a.message, b.message),
  );
}

/**
 * Render a diagnostic in the same shape as TypeScript's command-line output.
 *
 * @param d Diagnostic to render.
 * @returns One line with a file location, severity, code, message and optional JSON path.
 * @example
 * ```ts
 * import { formatDiagnostic } from 'gameable/sdk/check';
 * console.log(formatDiagnostic({ file: 'src/game.ts', severity: 'error', code: 'GAMEABLE_UNKNOWN_ASSET', message: 'Add sword to assets.json' }));
 * ```
 */
export function formatDiagnostic(d: GameDiagnostic): string {
  return `${d.file}(${String(d.line ?? 1)},${String(d.column ?? 1)}): ${d.severity} ${d.code}: ${d.message}${d.path ? ` [${d.path}]` : ''}`;
}
