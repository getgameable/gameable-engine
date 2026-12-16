/** The engine's seated player state owns the inventory. */
import { defineActor, inventoryComponent, PlayerState, abilities, CharacterActor } from 'gameable';
import { items } from './content';
export const ResidentState = defineActor('ResidentState', {
  ...PlayerState.spec,
  components: { ...PlayerState.spec.components, bag: inventoryComponent({ slots: 4, items }) },
});
/** Happiness is an engine attribute; the character and movement stay engine owned. */
export const Companion = defineActor('Companion', {
  ...CharacterActor.spec,
  components: {
    ...CharacterActor.spec.components,
    care: abilities({ attributes: { happiness: { base: 80, min: 0, max: 100 } } }),
  },
});
