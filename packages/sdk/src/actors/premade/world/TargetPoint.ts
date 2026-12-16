import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
/**
 * Named destination with no collision or behaviour.
 *
 * @example spawnActor(ctx, TargetPoint, { name: 'goal', position: { x: 0, y: 0, z: 4 }, props: { tag: 'route' } });
 */
export const TargetPoint = defineActor('TargetPoint', {
  description: 'Named destination with no collision or behaviour.',
  category: 'Markers',

  propsMeta: {
    tag: {
      description: 'Added to instance tags at construction.',
    },
  },
  events: [],
  components: { root: scene() },
  props: { tag: '' },
  construct(self) {
    if (self.props.tag) self.addTag(self.props.tag);
  },
});

markPremadeActor(TargetPoint);
