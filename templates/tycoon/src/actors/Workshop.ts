import { abilities, addItem, defineActor, defineEffect, inventoryComponent, scene } from 'gameable';
import { settings } from '../content';

defineEffect({
  id: 'workshop.rebirth',
  duration: 'instant',
  modifiers: [{ attribute: 'income', op: 'add', magnitude: 1 }],
});
/** Persistent plot ledger: no premade actor combines a wallet and production bookkeeping. */
export const Workshop = defineActor('Workshop', {
  components: {
    root: scene(),
    bag: inventoryComponent({ slots: 1, items: [{ id: 'coin', stack: 65535 }] }),
    bonuses: abilities({ attributes: { income: { base: 1, min: 1 } } }),
  },
  construct(self) {
    self.state.workshop = {
      rebirths: 0,
      lastSave: 0,
      away: 0,
      rivalClock: 0,
      target: -1,
      stolen: 0,
    };
    addItem(self, 'coin', settings.startingCoins);
  },
});
