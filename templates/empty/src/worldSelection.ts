const WORLD_ADDRESS = /^worlds\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;

/**
 * A Vite development page follows the selected world file. Builds and older
 * workspaces still support the world address supplied through the environment.
 *
 * @param fallback The address supplied by the private Vite environment or build.
 * @param selection Text from the development-only selection file, if present.
 * @returns The selected package's relative world address or the fallback.
 */
export function resolveEmptyWorldUrl(
  fallback: string | undefined,
  selection?: string,
): string | undefined {
  if (selection === undefined) return fallback;
  try {
    const config: unknown = JSON.parse(selection);
    if (
      config === null ||
      typeof config !== 'object' ||
      !('worldUrl' in config) ||
      Object.keys(config).length !== 1
    ) {
      return fallback;
    }
    const { worldUrl } = config;
    if (
      typeof worldUrl === 'string' &&
      worldUrl.length <= 48 &&
      worldUrl.endsWith('/') &&
      WORLD_ADDRESS.test(worldUrl)
    ) {
      return worldUrl;
    }
  } catch {
    return fallback;
  }
  return fallback;
}
