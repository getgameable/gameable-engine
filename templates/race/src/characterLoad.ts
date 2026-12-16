import type { CharacterBridge } from 'gameable/host/characters';
import type { RaceModel } from './hudModel';
import type { CharacterLoad } from './lobbyControl';

/**
 * Track the local entity independently of other players' character loads.
 * @param bridge Read the optional character bridge after binding.
 * @returns A load reader and the bridge's failure callback.
 */
export function trackCharacterLoad(bridge: () => CharacterBridge | undefined): {
  read: (model: RaceModel) => CharacterLoad;
  onLoadFailed: (info: { entity: number }) => void;
  failed: (entity: number) => boolean;
  reset: (entity: number) => void;
} {
  const failed = new Set<number>();
  let entity: number | undefined;
  let since = 0;
  return {
    failed: (entity) => failed.has(entity),
    reset: (changed) => {
      failed.delete(changed);
      if (entity === changed) since = performance.now();
    },
    onLoadFailed: (info) => { failed.add(info.entity); },
    read(model) {
      const characters = bridge();
      if (!characters) return 'ready';
      const own = model.roster.find((row) => row.seat === model.me);
      if (!own) return 'loading';
      if (entity !== own.entity) {
        entity = own.entity;
        since = performance.now();
      }
      if (characters.entryOf(own.entity)?.ready === true) {
        failed.delete(own.entity);
        return 'ready';
      }
      if (failed.has(own.entity) || performance.now() - since >= 90_000) return 'failed';
      return 'loading';
    },
  };
}
