import { characterBody } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';

/**
 * An NPC character controller and splat bundle that stands and animates.
 * An empty animation keeps the bundle's idle; a named clip uses the body layer.
 * Initial props select the bundle and clip. No movement is requested.
 *
 * @example
 * spawnActor(ctx, CharacterActor, { position: { x: 0, y: 0, z: 0 },
 *   props: { character: 'guide', animation: 'idle' } });
 */
export const CharacterActor = defineActor('CharacterActor', {
  description: 'An NPC character controller and splat bundle that stands and animates.',
  category: 'Scene',

  propsMeta: {
    character: {
      description: 'Manifest character-bundle id; empty means no bundle.',
    },
    animation: {
      description: 'Body-layer clip; empty keeps bundle idle.',
    },
  },
  events: [],
  components: { root: characterBody() },
  props: { character: '', animation: '' },
  configureComponents(props) {
    return { root: { character: props.character || undefined } };
  },
  beginPlay(self, ctx) {
    if (!ctx.character.bundleOf(self.entity)) return;
    ctx.character.setState(self.entity, 'idle', 0, 0, 0, true);
    if (self.props.animation) {
      ctx.character.motion(self.entity, { on: false });
      ctx.character.setClipWeights(self.entity, [self.props.animation], [1]);
    }
  },
});

markPremadeActor(CharacterActor);
