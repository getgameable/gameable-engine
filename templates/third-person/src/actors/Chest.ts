import { actors, box, defineActor, Interactable, interactable, playtest } from 'gameable';
import { CHEST_COLOUR, CHEST_HALF, tint } from '../prefabs';
import { notify, questForEntity, questState } from '../systems/quest';

/** A chest opens once; its named key and drop marker are authored in the level. */
export const Chest = defineActor('Chest', {
  components: { root: box(CHEST_HALF), interaction: interactable() },
  props: {
    ...Interactable.spec.props,
    prompt: 'E: open chest',
    once: true,
    holdsKey: false,
    keySpot: '',
  },
  construct(self) {
    tint(self.entity, CHEST_COLOUR);
  },
  onInteract(self, who, ctx) {
    questState.chestsOpened += 1;
    playtest.reward(1, 'chest opened');
    ctx.audio.play('sfx.key', { entity: self.entity, volume: 0.7 });
    const seat = questForEntity(ctx, who);
    if (self.props.holdsKey) {
      const key = actors.named('key');
      const spot = actors.named(self.props.keySpot);
      if (key && spot && 'enabled' in key.props) {
        key.setPosition(ctx, spot.position);
        key.props.enabled = true;
      }
      notify(ctx, seat, 'A key. Of course it was this one.');
    } else notify(ctx, seat, 'Empty. Someone got here first.');
  },
});
