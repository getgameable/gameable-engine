import { defineActor, scene } from 'gameable';
import { composePrompts } from '../systems/quest';

/** Level director: connect actor prompts to the adventure's per-seat HUD. */
export const Adventure = defineActor('Adventure', {
  components: { root: scene() },
  tick(_self, ctx) {
    composePrompts(ctx);
  },
});
