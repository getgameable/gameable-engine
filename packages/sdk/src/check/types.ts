/**
 * A static content problem, suitable for editors and command-line tools.
 *
 * @example const d: GameDiagnostic = { code: 'GAMEABLE_UNKNOWN_ASSET', severity: 'error', file: 'src/game.ts', message: 'Add the asset to assets.json' };
 */
export interface GameDiagnostic {
  code: string;
  severity: 'error' | 'warning';
  file: string;
  line?: number;
  column?: number;
  path?: string;
  message: string;
}
/**
 * Text files belonging to one game; no game module is loaded.
 *
 * @example const input: CheckGameInput = { files: new Map([['assets.json', '{"assets":[]}']]) };
 */
export interface CheckGameInput {
  files: ReadonlyMap<string, string>;
  manifestPath?: string;
}

/**
 * Convert a source offset to a one-based line and column.
 *
 * @example location('abc', 1); // { line: 1, column: 2 }
 * @param source Source text.
 * @param offset Zero-based character offset.
 * @returns One-based line and column.
 */
export function location(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, offset);
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
}

/**
 * Compare strings by code unit, without locale-dependent ordering.
 *
 * @example compare('a', 'b'); // -1
 * @param a First string.
 * @param b Second string.
 * @returns Negative, zero or positive according to string order.
 */
export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
