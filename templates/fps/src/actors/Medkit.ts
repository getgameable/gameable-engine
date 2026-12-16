import { addComponent, box, defineActor, Pickup } from 'gameable';
import { MEDKIT_COLOUR, MEDKIT_HALF, tint } from '../prefabs';

/** Arena medkit placement; collection retains the FPS radius and per-frame limit. */
export const Medkit = defineActor('Medkit', {
  components: {
    root: box([MEDKIT_HALF, MEDKIT_HALF, MEDKIT_HALF], {
      collision: 'overlap',
      layer: { pickup: true },
      mask: { player: true },
    }),
  },
  construct(self, ctx) {
    addComponent(ctx.world, self.entity, Pickup);
    tint(self.entity, MEDKIT_COLOUR[0], MEDKIT_COLOUR[1], MEDKIT_COLOUR[2]);
  },
});
