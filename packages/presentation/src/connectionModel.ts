import { netStatusText } from '@gameable/net/page';
import type { UISettings } from './settings.js';
/**
 * Pure connection projection; the caller records the first refusal deadline.
 *
 * @param state Current connection state.
 * @param reason Transport closure reason.
 * @param until First refusal deadline in milliseconds.
 * @param now Current time in milliseconds.
 * @param settings Validated presentation settings.
 * @returns Connection text, visibility, cooldown and permitted actions.
 */
export function connectionModel(
  state: string,
  reason: string,
  until: number,
  now: number,
  settings: NonNullable<UISettings['connection']>,
) {
  const closed = state === 'closed';
  const refused = closed && settings.refusalReasons.some((r) => r === reason);
  const seconds = refused ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
  return {
    visible: closed,
    refused,
    seconds,
    retry: refused && seconds === 0,
    rejoin: closed && settings.rejoinReasons.some((r) => r === reason),
    message: netStatusText(state as Parameters<typeof netStatusText>[0], reason, false),
  };
}
/**
 * Bound fatal cause chains, including cyclic causes.
 *
 * @param error Host failure or warning.
 * @param causes Maximum nested causes to include.
 * @returns A bounded readable cause chain.
 */
export function errorModel(error: unknown, causes: number) {
  const lines: string[] = [];
  const seen = new Set<unknown>();
  for (
    let current = error;
    current !== undefined && !seen.has(current) && lines.length <= causes;
  ) {
    seen.add(current);
    lines.push(
      current instanceof Error
        ? current.message
        : typeof current === 'string'
          ? current
          : 'Unknown error',
    );
    current = current instanceof Error ? current.cause : undefined;
  }
  return lines.join('\n');
}

/**
 * Project fatal errors and optional warnings independently of their renderer.
 *
 * @param error Host failure or warning.
 * @param severity Fatal failure or recoverable warning channel.
 * @param settings Validated presentation settings.
 * @returns Severity, visibility and readable error text.
 */
export function errorView(
  error: unknown,
  severity: 'fatal' | 'warning',
  settings: NonNullable<UISettings['errors']>,
) {
  return {
    severity,
    visible: severity === 'fatal' || settings.warnings,
    message: errorModel(error, settings.causes),
  };
}
