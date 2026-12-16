import type { UiTheme } from '@gameable/sdk';

/**
 * Resolve missing tokens to the Gameable values from STYLE.md.
 *
 * @param partial Optional token overrides.
 * @returns Every theme token with a concrete value.
 */
export function resolveTheme(partial?: UiTheme): Required<UiTheme> {
  return {
    text: partial?.text ?? '#f2f2f4',
    muted: partial?.muted ?? '#9a9ba3',
    accent: partial?.accent ?? '#74ecc6',
    onAccent: partial?.onAccent ?? '#0e1f1a',
    danger: partial?.danger ?? '#ff7ab8',
    surface: partial?.surface ?? 'rgba(28, 29, 34, 0.6)',
    surfaceRaised: partial?.surfaceRaised ?? '#24252b',
    border: partial?.border ?? '#2e2f36',
    backdrop: partial?.backdrop ?? 'rgba(20, 21, 25, 0.6)',
    radius: partial?.radius ?? 16,
    gap: partial?.gap ?? 12,
    font:
      partial?.font ??
      "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    scale: partial?.scale ?? 1,
  };
}
