import type { CharacterBridge } from 'gameable/host/characters';
import type { RaceModel } from './hudModel';

/**
 * @param bridge Read the bound character bridge.
 * @param failed Whether a character load failed.
 * @param send Report the completed round's load; false retries once the connection is available.
 * @returns A reader called on frames, including frames with no new HUD model.
 */
export function createLoadingSender(
  bridge: () => Pick<CharacterBridge, 'entryOf'> | undefined,
  failed: (entity: number) => boolean,
  send: (round: number) => boolean | void,
): (model: RaceModel | null) => void {
  let sentRound = -1;
  return (model) => {
    if (!model || model.phase !== 'loading' || model.round === sentRound) return;
    const own = model.roster.find((row) => row.seat === model.me);
    if (!own || own.spectator) return;
    const characters = bridge();
    for (const row of model.roster) {
      if (row.spectator) continue;
      const entry = characters?.entryOf(row.entity);
      if (entry && !entry.ready && !failed(row.entity)) return;
    }
    if (send(model.round) !== false) sentRound = model.round;
  };
}
