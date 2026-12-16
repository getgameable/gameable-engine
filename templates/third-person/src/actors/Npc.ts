import { characterBody, defineActor, Interactable, interactable } from 'gameable';
import { NPC_COLOUR, NPC_HALF_HEIGHT, NPC_RADIUS, tint } from '../prefabs';
import { beginDialogue, dialogueFor } from '../systems/dialogue';
import { questForEntity } from '../systems/quest';

/** A standing character whose script is selected by the level's props. */
export const Npc = defineActor('Npc', {
  components: {
    root: { ...characterBody(), dims: [NPC_RADIUS, NPC_HALF_HEIGHT] },
    interaction: interactable(),
  },
  props: {
    ...Interactable.spec.props,
    prompt: 'E: talk',
    script: 'guide',
    character: 'char.guide',
  },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
  construct(self) {
    tint(self.entity, NPC_COLOUR);
  },
  onInteract(self, who, ctx) {
    const seat = questForEntity(ctx, who);
    const dialogue = dialogueFor(seat);
    if (!dialogue.active) beginDialogue(ctx, self.entity, dialogue, who);
  },
});
