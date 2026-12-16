import { defineActor, markPremadeActor } from '../../registry';
import { box } from '../../components';
import { triggerEnter, triggerExit } from './onTrigger';
/**
 * Overlap marker. Sizes are read from props at spawn; overlaps use entity root points.
 *
 * @example spawnActor(ctx, TriggerBox, { name: 'gate', position: { x: 0, y: 0, z: 0 } });
 */
export const TriggerBox = defineActor('TriggerBox', {
  description: 'Overlap marker.',
  category: 'Volumes',

  propsMeta: {
    halfExtents: {
      type: 'vec3',
      description: 'Box half sizes [x,y,z], metres, read at spawn.',
      unit: 'metres',
    },
  },
  events: [
    {
      name: 'onTrigger',
      description: 'Dispatches named enter and exit listeners for eligible actors and players.',
    },
  ],
  components: { root: box([1, 1, 1], { collision: 'overlap', dimensions: ['halfExtents'] }) },
  props: { halfExtents: [1, 1, 1] },
  onBeginOverlap: triggerEnter,
  onEndOverlap: triggerExit,
});

markPremadeActor(TriggerBox);
