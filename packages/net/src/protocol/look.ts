/**
 * Keep a public HTTPS character URL, or drop an invalid look.
 *
 * @example
 * ```ts
 * import { normaliseLook } from 'gameable/net';
 * normaliseLook('https://example.com/character.json');
 * ```
 */
export function normaliseLook(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 512 || /\s/u.test(value)) {
    return undefined;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return undefined;
  }
  if (!/^https:\/\//i.test(value)) return undefined;
  try {
    return new URL(value).protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
}
