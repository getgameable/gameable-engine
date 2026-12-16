import type { UISettings } from './settings.js';
export interface StartIntent {
  kind: 'quick' | 'new' | 'solo' | 'join';
  code?: string;
  look?: string;
}
/**
 * Normalize only valid room codes, using the authored limits.
 *
 * @param value User-entered room code.
 * @param settings Validated presentation settings.
 * @returns The normalized valid code, or undefined.
 */
export function roomCode(value: string, settings: NonNullable<UISettings['menu']>) {
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9]+$/.test(code) &&
    code.length >= settings.code.min &&
    code.length <= settings.code.max
    ? code
    : undefined;
}
/**
 * Direct links skip mode selection, after character selection.
 *
 * @param code Direct room-link value.
 * @returns The direct session intent, or undefined to open the menu.
 */
export function directStart(code?: string): StartIntent | undefined {
  return code
    ? code === 'new' || code === 'quick'
      ? { kind: code }
      : { kind: 'join', code }
    : undefined;
}
