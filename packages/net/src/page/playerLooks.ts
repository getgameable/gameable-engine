import { publicLookStudios } from './studio.js';

/**
 * Trusted origins for player character looks loaded by a page: the studio's two addresses.
 *
 * @example
 * ```ts
 * import { DEFAULT_LOOK_ORIGINS } from 'gameable/net/page';
 * console.log(DEFAULT_LOOK_ORIGINS); // ['https://app-origin.gameable.com', 'https://app.gameable.com']
 * ```
 */
export const DEFAULT_LOOK_ORIGINS: readonly string[] = [
  ...new Set(publicLookStudios.flatMap(({ apiUrl, url }) => [apiUrl, url])),
];

/**
 * Resolve player character assets from the room's current player list.
 * Only looks from the configured origins are used; other looks use the stock character.
 *
 * @example
 * ```ts
 * import { lookSource } from 'gameable/net/page';
 * const srcOf = lookSource(
 *   { players: [{ id: 2, look: 'https://app-origin.gameable.com/character.json' }] },
 *   { prefix: 'char.p', origins: ['https://app-origin.gameable.com'] },
 * );
 * srcOf('char.p2'); // 'https://app-origin.gameable.com/character.json'
 * ```
 */
export function lookSource(
  net: { players: readonly { id: number; look?: string }[] },
  {
    prefix = 'char.p',
    origins = DEFAULT_LOOK_ORIGINS,
  }: { prefix?: string; origins?: readonly string[] } = {},
): (assetId: string) => string | undefined {
  // Repeated bridge updates use the cached validation and allocate nothing.
  const cache = new Map<string, { id: number; look?: string; source?: string }>();
  return (assetId) => {
    let entry = cache.get(assetId);
    if (entry === undefined) {
      if (!assetId.startsWith(prefix)) return undefined;
      const suffix = assetId.slice(prefix.length);
      if (!/^(0|[1-9]\d*)$/.test(suffix)) return undefined;
      const id = Number(suffix);
      if (!Number.isSafeInteger(id)) return undefined;
      entry = { id };
      cache.set(assetId, entry);
    }
    let look: string | undefined;
    const players = net.players;
    for (let i = 0; i < players.length; i += 1) {
      if (players[i].id === entry.id) {
        look = players[i].look;
        break;
      }
    }
    if (entry.look === look) return entry.source;
    if (look === undefined) {
      delete entry.look;
      delete entry.source;
      return undefined;
    }
    entry.look = look;
    delete entry.source;
    try {
      if (origins.includes(new URL(look).origin)) entry.source = look;
    } catch {
      /* Invalid looks use the stock character. */
    }
    return entry.source;
  };
}
