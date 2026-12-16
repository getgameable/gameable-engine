import { box, defineActor, destroyActor, Interactable, interactable, playtest } from 'gameable';
import { KEY_COLOUR, KEY_HALF, tint } from '../prefabs';
import { inventory, notify, questForEntity } from '../systems/quest';

/** An E pickup rather than an overlap pickup: the chest reveals it. */
export const Key = defineActor('Key', {
  components: {
    root: box([KEY_HALF, KEY_HALF, KEY_HALF], { collision: 'overlap' }),
    interaction: interactable(),
  },
  props: { ...Interactable.spec.props, prompt: 'E: take key', once: true },
  construct(self) {
    tint(self.entity, KEY_COLOUR);
  },
  onInteract(self, who, ctx) {
    const seat = questForEntity(ctx, who);
    inventory.add(seat.id, 'key');
    playtest.reward(2, 'key taken');
    ctx.audio.play('sfx.key', { entity: who, volume: 0.9 });
    notify(ctx, seat, 'Key taken.');
    destroyActor(ctx, self);
  },
});
