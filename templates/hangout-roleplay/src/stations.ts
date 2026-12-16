/** Interactable owns range, facing, key/touch selection and prompt publication. */
import { defineActor, Interactable, type InteractableProps } from 'gameable';
import { action } from './activities';
import { session } from './state';
export const Station = defineActor<InteractableProps & { command: string }>('CommonsStation', {
  ...Interactable.spec,
  props: {
    prompt: 'E: interact',
    range: 2,
    facingDegrees: 180,
    action: 'E',
    once: false,
    enabled: true,
    asset: '',
    command: '',
  },
  onInteract(self, _who, ctx) {
    let command = self.props.command;
    if (command === 'board') command = session.role === 'cook' ? 'role:angler' : 'role:cook';
    if (command === 'wardrobe') command = session.outfit === 'mint' ? 'outfit:pink' : 'outfit:mint';
    action(ctx, command);
  },
});
