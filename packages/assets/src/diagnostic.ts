/** Page-side diagnostics, kept dependency-free in each reporting package. */
interface GameableDiagnostic {
  code: string;
  severity: 'fatal' | 'error' | 'warning' | 'info';
  message: string;
  phase?: 'boot' | 'asset' | 'guest' | 'client' | 'physics' | 'graphics' | 'runtime';
  source: string;
  assetId?: string;
  url?: string;
  status?: number;
  attempts?: number;
  actor?: string;
  entity?: number;
  stack?: string;
}

/**
 * Report a problem without interrupting the original error path.
 *
 * @param detail The public diagnostic, containing no secrets.
 * @example
 * ```ts
 * emitDiagnostic({
 *   code: 'GAMEABLE_ASSET_LOAD_FAILED', severity: 'error',
 *   message: 'A game file failed to load.', source: '@gameable/assets',
 * });
 * ```
 */
export function emitDiagnostic(detail: GameableDiagnostic): void {
  try {
    if (typeof globalThis.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      globalThis.dispatchEvent(new CustomEvent('gameable:diagnostic', { detail }));
    }
  } catch {
    // Reporting must never stop the game or replace its original error.
  }
}
