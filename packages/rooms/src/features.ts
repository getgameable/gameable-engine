import type { FeatureLoader, LoadedFeature } from '@gameable/core';
import type { MultiplayerClientOptions } from '@gameable/net/client';
import type { LiveRoomList } from '@gameable/net/page';
import type { RoomsMultiplayerOptions } from './client';

/**
 * Page-owned multiplayer options; game definitions own the seat count and send rate.
 *
 * @example
 * ```ts
 * import type { MultiplayerFeatureOptions } from 'gameable/rooms/features';
 * const options: MultiplayerFeatureOptions = { game: 'party', name: 'Ana' };
 * console.log(options.name);
 * ```
 */
export type MultiplayerFeatureOptions = Omit<RoomsMultiplayerOptions, 'maxPlayers' | 'sendHz'>;

/**
 * A lazy multiplayer loader, using net alone for a supplied connection (including Play Solo).
 *
 * @param multiplayer Page-owned connection and identity.
 * @returns A feature loader for the application's table.
 *
 * @example
 * ```ts
 * import { multiplayerFeature } from 'gameable/rooms/features';
 * const table = { multiplayer: multiplayerFeature({ game: 'party' }) };
 * console.log(Object.keys(table));
 * ```
 */
export function multiplayerFeature(multiplayer: MultiplayerFeatureOptions = {}): FeatureLoader {
  const overrides = { multiplayer };
  return async (options): Promise<LoadedFeature> => {
    const page = { ...(options as MultiplayerClientOptions), ...overrides.multiplayer };
    if (page.connection !== undefined) {
      const { multiplayer } = await import('@gameable/net/client'); // no Colyseus in this chunk
      return multiplayer(page);
    }
    const { multiplayer } = await import('@gameable/rooms/client');
    return multiplayer(page);
  };
}

/**
 * Open a game's public room list, for the room badge's "Browse rooms" panel
 * (`attachRoomClient({ badge: { browse: { game, list: listPublicRooms } } })`).
 * The room server client is a dynamic import here, so a page downloads it
 * only when the panel opens.
 *
 * @param game The game's catalog name.
 * @param endpoint The room server (`roomsEndpoint(location.href)`).
 * @returns The live list (`gameable/rooms/client`'s `listRooms`).
 *
 * @example
 * ```ts
 * import { listPublicRooms } from 'gameable/host/features';
 *
 * const list = await listPublicRooms('my-game', 'wss://play.example/services/rooms/');
 * console.log(list.rooms);
 * list.close();
 * ```
 */
export async function listPublicRooms(game: string, endpoint: string): Promise<LiveRoomList> {
  const { listRooms } = await import('@gameable/rooms/client');
  return listRooms(game, { url: endpoint });
}
