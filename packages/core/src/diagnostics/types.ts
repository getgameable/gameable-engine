/**
 * A page-side problem, shared through a window event without package dependencies.
 *
 * @example
 * import type { GameableDiagnostic } from 'gameable/core';
 * const detail: GameableDiagnostic = { code: 'GAMEABLE_EXAMPLE', severity: 'warning', message: 'Try again.', source: '@gameable/core' };
 */
export interface GameableDiagnostic {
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
 * A collected problem with monotonic timestamps and an occurrence count.
 *
 * @example
 * import { installDiagnostics, type GameableDiagnosticEntry } from 'gameable/core';
 * const entries: GameableDiagnosticEntry[] = installDiagnostics().list();
 */
export interface GameableDiagnosticEntry extends GameableDiagnostic {
  count: number;
  firstAt: number;
  lastAt: number;
}

/**
 * Event used by page-side packages to report diagnostics.
 *
 * @example
 * import { DIAGNOSTIC_EVENT } from 'gameable/core';
 * const detail = { code: 'GAMEABLE_EXAMPLE', severity: 'info', message: 'Ready.', source: '@gameable/core' };
 * window.dispatchEvent(new CustomEvent(DIAGNOSTIC_EVENT, { detail }));
 */
export const DIAGNOSTIC_EVENT = 'gameable:diagnostic';
