import { life } from '../state';
import { defineActor, Interactable } from 'gameable';
import { activity } from '../choices';
const placeProps = { ...Interactable.spec.props!, activity: 'eat' };
/** A normal Interactable with one data-table activity id. */
export const Place = defineActor<typeof placeProps>('Place', {
  ...Interactable.spec,
  props: placeProps,
  interactPrompt(self, _seat, ctx) {
    const s = life();
    return ctx.started && !s.ended && s.talking < 0 ? self.props.prompt : null;
  },
  onInteract(self, _who, ctx) {
    activity(ctx, self.props.activity, self.name);
  },
});
