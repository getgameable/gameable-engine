import type { UiText } from '../../../ui/model';
import { defineActor, markPremadeActor } from '../../registry';
import type { ActorHandle } from '../../types';
import { registerActorWidget, type ActorWidgetState } from '../components/actorWidgets';
import { worldText } from '../components/worldText';

interface WorldTextProps {
  text: string;
  size: NonNullable<UiText['size']>;
  tone: NonNullable<UiText['tone']>;
}
const root = worldText('');

/**
 * Initialize from placed props on both authority spawn and lazy client display.
 *
 * @param self Owning actor.
 * @param name Component name.
 */
function initialize(self: ActorHandle, name: string): void {
  const props = self.props as WorldTextProps;
  self.state[name] = {
    actorWidget: true,
    visible: true,
    node: {
      type: 'text',
      text: props.text,
      size: props.size,
      tone: props.tone,
      id: `actor-${String(self.entity)}-${name}`,
      anchor: { entity: self.component(name), offset: [0, 0, 0] },
    },
  } satisfies ActorWidgetState;
}
root.create = (self, _ctx, name) => {
  initialize(self, name);
};
registerActorWidget(root, initialize);

/**
 * Placeable world text, included when the game composes actorWidgets() into its UI.
 * In rooms the game's UI system chooses which side displays these guest data.
 *
 * @example spawnActor(ctx, WorldText, { position: { x: 0, y: 2, z: 0 }, props: { text: 'Welcome' } });
 */
export const WorldText = defineActor<WorldTextProps>('WorldText', {
  description: 'Placeable world text anchored to its component entity.',
  category: 'Scene',

  propsMeta: {
    text: { description: 'World text contents.', type: 'string' },
    size: {
      description: 'Text size; defaults to lg.',
      type: 'enum',
      values: ['sm', 'md', 'lg', 'xl', 'display'],
    },
    tone: {
      description: 'Semantic text tone; defaults to default.',
      type: 'enum',
      values: ['default', 'muted', 'accent', 'danger'],
    },
  },
  events: [],
  components: { root },
  props: { text: '', size: 'lg', tone: 'default' },
});
markPremadeActor(WorldText);
