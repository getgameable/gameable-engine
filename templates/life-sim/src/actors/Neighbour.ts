import { life } from '../state';
import { defineActor, CharacterPawn, interactable, Interactable } from 'gameable';
import { beginTalk } from '../conversation';
const neighbourProps = {
  ...CharacterPawn.spec.props!,
  ...Interactable.spec.props!,
  neighbour: 0,
  prompt: 'E: talk',
};
/** Character movement and interaction are engine components; the hook opens authored dialogue. */
export const Neighbour = defineActor<typeof neighbourProps>('Neighbour', {
  ...CharacterPawn.spec,
  props: neighbourProps,
  components: { ...CharacterPawn.spec.components, interaction: interactable() },
  interactPrompt(self, _seat, ctx) {
    const s = life();
    return ctx.started && !s.ended && s.talking < 0 ? self.props.prompt : null;
  },
  onInteract(self, _who, ctx) {
    beginTalk(ctx, self.props.neighbour);
  },
});
