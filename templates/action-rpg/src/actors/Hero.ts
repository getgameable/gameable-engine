import { characterBody, defineActor } from 'gameable';

import { stats } from '../stats';
import { bag, initialEquipment } from '../equipment';

/** A cast member on the selector's walker, later possessed by the player. */
export const Hero = defineActor('ActionHero', {
  construct(self) {
    initialEquipment(self);
    // Default walk speed is an attribute, just like enemy movement.
  },
  components: {
    stats: stats(100),
    inventory: bag,
    root: {
      ...characterBody({
        mass: 75,
        layer: { player: true },
        mask: { defaultLayer: true, staticGeometry: true, enemy: true, character: true },
      }),
      dims: [0.3, 0.6],
    },
  },
  health: 100,
  props: { character: '' },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
});
