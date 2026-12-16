import type { GameHostContext } from 'gameable/game-host';
import { START_HERE_ENDPOINT, START_HERE_MESSAGE } from './startHereMessage';

/** Save ordered placement messages from the solo guest through the Vite dev server. */
export function bindStartPersistence({ adapter, online, levelName }: GameHostContext): void {
  if (online || (levelName && levelName !== 'main')) return;
  // Tap the command after adapter creation so the normal solo save store stays enabled.
  const send = adapter.send.bind(adapter);
  let pending = Promise.resolve();
  adapter.send = (to, name, payload, reliable) => {
    if (name !== START_HERE_MESSAGE) {
      send(to, name, payload, reliable);
      return;
    }
    pending = pending
      .then(async () => {
        const result = await fetch(`${import.meta.env.BASE_URL}${START_HERE_ENDPOINT}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });
        if (!result.ok) throw new Error(await result.text());
      })
      .catch((error: unknown) => {
        console.warn('Could not save Start Here.', error);
      });
  };
}
