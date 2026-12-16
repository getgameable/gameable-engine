import { installDiagnostics } from '@gameable/core';

/**
 * Put an error card on the page. The fallback `onDead` of `createHostLoop`.
 *
 * Styled as the Gameable `.gm-card` + `.gm-error` (STYLE.md):
 * pink text on the `--s1` surface with a hairline, never a red box.
 *
 * Without a `document` (a server, a test) the message goes to
 * `console.error` alone.
 *
 * @param message What to show.
 * @param error The cause; preserves a specific guest diagnostic code.
 *
 * @example
 * ```ts
 * import { showErrorOverlay } from './adapter/index';
 *
 * showErrorOverlay('the game module died: unreachable');
 * ```
 */
export function showErrorOverlay(message: string, error?: Error | null): void {
  const code =
    error && 'code' in error && error.code === 'GAMEABLE_GUEST_HUNG'
      ? error.code
      : 'GAMEABLE_GUEST_TRAPPED';
  installDiagnostics().report({
    code,
    severity: 'fatal',
    phase: 'guest',
    source: '@gameable/wasm-host',
    message,
  });
}
