import { NetClient } from './NetClient.js';
import type { NetClientOptions } from './NetClientOptions.js';
import type { RoomConnection } from './RoomConnection.js';

/**
 * The `net` service over a connection.
 *
 * @param connection The link to the room.
 * @param options Who joins, and where.
 * @returns The service; call `start()` to join.
 *
 * @example
 * ```ts
 * import { createLoopbackConnection, createNetClient } from 'gameable/net/client';
 * import { loopbackPair } from 'gameable/net/testing';
 *
 * const net = createNetClient(createLoopbackConnection({ connect: () => loopbackPair()[0] }), { name: 'Ana' });
 * net.start();
 * ```
 */
export function createNetClient(connection: RoomConnection, options?: NetClientOptions): NetClient {
  return new NetClient(connection, options);
}
