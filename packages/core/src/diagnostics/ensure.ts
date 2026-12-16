import { installDiagnostics, type DiagnosticsStore } from './store.js';
import type { GameableDiagnostic } from './types.js';

const firstFailures = new WeakMap<DiagnosticsStore, Map<string, GameableDiagnostic>>();

/**
 * Check an invariant without stopping the game. Each code keeps its first warning and counts repeats.
 *
 * @param condition Value to test.
 * @param code Stable GAMEABLE_ diagnostic code.
 * @param message Plain description of the failure.
 * @param extra Optional problem context.
 * @returns Boolean(condition), even if reporting fails.
 * @example
 * import { ensure } from 'gameable/core';
 * console.log(ensure(false, 'GAMEABLE_PLAYER_MISSING', 'The player is missing.')); // false
 */
export function ensure(
  condition: unknown,
  code: string,
  message: string,
  extra?: Partial<GameableDiagnostic>,
): boolean {
  const ok = Boolean(condition);
  if (!ok) {
    try {
      const store = installDiagnostics();
      let failures = firstFailures.get(store);
      if (!failures) {
        failures = new Map();
        firstFailures.set(store, failures);
      }
      let detail = failures.get(code);
      if (!detail) {
        detail = { ...extra, code, message, severity: 'warning', source: '@gameable/core' };
        failures.set(code, detail);
      }
      store.report(detail);
    } catch {
      /* An assertion must never become a crash. */
    }
  }
  return ok;
}
