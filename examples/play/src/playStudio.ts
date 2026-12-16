interface PlaySettings {
  VITE_GAMEABLE_PLAY_ORIGIN?: string;
  VITE_GAMEABLE_STUDIO_URL?: string;
  VITE_GAMEABLE_STUDIO_API_URL?: string;
}

function httpsOrigin(value?: string): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
}

/** Permit account requests only on the Play origin and Studio pair pinned by the build.
 * @param page The origin serving the trusted Play parent.
 * @param studio The configured sign-in page.
 * @param endpoint The configured character-list URL.
 * @returns False for a missing setting, unexpected origin or overridden account endpoint.
 */
export function playStudioMatches(page: string, studio: string, endpoint: string): boolean {
  const env = import.meta.env as PlaySettings | undefined;
  const play = env?.VITE_GAMEABLE_PLAY_ORIGIN;
  const home = env?.VITE_GAMEABLE_STUDIO_URL;
  const api = env?.VITE_GAMEABLE_STUDIO_API_URL;
  return (
    httpsOrigin(play) &&
    httpsOrigin(home) &&
    httpsOrigin(api) &&
    page === play &&
    studio.replace(/\/$/, '') === home &&
    endpoint === api + '/companion/play/characters'
  );
}
