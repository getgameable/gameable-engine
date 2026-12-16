/**
 * Where characters come from: the Gameable studio. Production unless the build names another
 * studio (staging, a local one) with `VITE_GAMEABLE_STUDIO_URL`.
 *
 * The production studio has two addresses. People visit `https://app.gameable.com` (its library,
 * sign-in and character pages); a game fetches data from `https://app-origin.gameable.com`, because
 * `app.gameable.com` redirects every `/companion/` request there without the CORS headers a page on
 * another site needs to follow it. A studio named by the build serves both from its one address,
 * unless `VITE_GAMEABLE_STUDIO_API_URL` names a separate one.
 *
 * @example
 * ```sh
 * VITE_GAMEABLE_STUDIO_URL=https://studio.example npm run build
 * ```
 */

/** The production studio's address for people. */
export const PRODUCTION_STUDIO_URL = 'https://app.gameable.com';

/** The production studio's address for data (character packages, the signed-in person's list). */
export const PRODUCTION_STUDIO_API_URL = 'https://app-origin.gameable.com';

/** The build settings that name another studio. */
export interface StudioSettings {
  VITE_GAMEABLE_STUDIO_URL?: string;
  VITE_GAMEABLE_STUDIO_API_URL?: string;
}

/**
 * One setting as an origin without a trailing slash, or undefined when unset or blank.
 *
 * @param value The setting's value.
 * @returns The trimmed value.
 */
function setting(value: string | undefined): string | undefined {
  const trimmed = value?.trim().replace(/\/+$/, '');
  return trimmed ? trimmed : undefined;
}

/**
 * The studio's two addresses for a set of build settings.
 *
 * @param settings The build's settings; empty for production.
 * @returns The address for people and the address for data.
 *
 * @example
 * ```ts
 * import { studioAddresses } from 'gameable/net/page';
 * studioAddresses({ VITE_GAMEABLE_STUDIO_URL: 'https://studio.example' });
 * // { url: 'https://studio.example', apiUrl: 'https://studio.example' }
 * ```
 */
export function studioAddresses(settings: StudioSettings): { url: string; apiUrl: string } {
  const studio = setting(settings.VITE_GAMEABLE_STUDIO_URL);
  return {
    url: studio ?? PRODUCTION_STUDIO_URL,
    apiUrl: setting(settings.VITE_GAMEABLE_STUDIO_API_URL) ?? studio ?? PRODUCTION_STUDIO_API_URL,
  };
}

// Vite replaces `import.meta.env` in place at build time; under Node or a plain bundler it may not
// exist at all, and reading it must not throw.
const built = studioAddresses((import.meta as unknown as { env?: StudioSettings }).env ?? {});

/**
 * The studio people visit: character pages, sign-in, the library.
 *
 * @example
 * ```ts
 * import { STUDIO_URL } from 'gameable/net/page';
 * console.log(STUDIO_URL); // 'https://app.gameable.com' in a production build
 * ```
 */
export const STUDIO_URL: string = built.url;

/**
 * The studio a game fetches from: published character packages and the signed-in person's list.
 *
 * @example
 * ```ts
 * import { STUDIO_API_URL } from 'gameable/net/page';
 * console.log(`${STUDIO_API_URL}/companion/play/characters`);
 * ```
 */
export const STUDIO_API_URL: string = built.apiUrl;

declare const __GAMEABLE_SHARED_PLAY_RUNTIME__: boolean;

/** Origin pairs for public looks, with both Studios enabled only in the shared CDN runtime. */
export const publicLookStudios = [{ url: STUDIO_URL, apiUrl: STUDIO_API_URL }];
if (typeof __GAMEABLE_SHARED_PLAY_RUNTIME__ !== 'undefined' && __GAMEABLE_SHARED_PLAY_RUNTIME__) {
  publicLookStudios.push({ url: PRODUCTION_STUDIO_URL, apiUrl: PRODUCTION_STUDIO_API_URL });
}
