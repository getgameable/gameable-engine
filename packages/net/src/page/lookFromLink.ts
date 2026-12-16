import { publicLookStudios } from './studio.js';

/**
 * Turn a published Gameable page link or data link into a character source on
 * the corresponding Studio's data address.
 *
 * @param link A studio page link or a direct character.json URL.
 * @returns The public character URL, or undefined for another link.
 *
 * @example
 * ```ts
 * import { lookFromLink } from 'gameable/net/page';
 * lookFromLink('https://app.gameable.com/avataros_main/haruto');
 * // https://app-origin.gameable.com/companion/public/avataros_main/haruto/character.json?quality=auto
 * ```
 */
export function lookFromLink(link: string): string | undefined {
  // No whitespace and no control characters (code points up to space, and DEL).
  for (let i = 0; i < link.length; i += 1) {
    const code = link.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return undefined;
  }
  if (/\s/u.test(link)) return undefined;
  try {
    const url = new URL(link);
    const studio = publicLookStudios.find(
      ({ url: home, apiUrl }) => url.origin === home || url.origin === apiUrl,
    );
    if (!studio || url.username || url.password) return undefined;
    // Read from the data address: the studio's own redirects to it carry no CORS headers.
    if (url.pathname.endsWith('/character.json'))
      return `${studio.apiUrl}${url.pathname}${url.search}`;
    const page = /^\/([a-z0-9_-]+)\/([a-z0-9_-]+)$/.exec(url.pathname);
    if (!page) return undefined;
    return `${studio.apiUrl}/companion/public/${page[1]}/${page[2]}/character.json?quality=auto`;
  } catch {
    return undefined;
  }
}
