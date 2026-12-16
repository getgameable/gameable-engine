import { browseRows, type PublicRoom } from '@gameable/net/page';
import type { UISettings } from './settings.js';
/**
 * Project only rooms matching the immutable session version.
 *
 * @param rooms Live public room metadata.
 * @param version Pinned game version.
 * @param settings Validated presentation settings.
 * @returns Sorted rows from only the pinned game version.
 */
export function roomsModel(
  rooms: readonly PublicRoom[],
  version: string,
  settings: NonNullable<UISettings['rooms']>,
) {
  return browseRows(rooms.filter((room) => room.version === version)).map((room) => ({
    ...room,
    label: settings.activePhases.some((phase) => phase === room.phase)
      ? settings.activeLabel
      : settings.idleLabel,
  }));
}
