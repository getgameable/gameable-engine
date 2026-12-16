import { defineActor, markPremadeActor } from '../../registry';
import { sphere } from '../../components';
import { triggerEnter, triggerExit } from './onTrigger';
/**
 * Overlap marker. Sizes are read from props at spawn; overlaps use entity root points.
 *
 * @example spawnActor(ctx, TriggerSphere, { name: 'gate', position: { x: 0, y: 0, z: 0 } });
 */
export const TriggerSphere = defineActor('TriggerSphere', {
  description: 'Overlap marker.',
  category: 'Volumes',

  propsMeta: {
    radius: {
      description: 'Radius in metres, read at spawn.',
      unit: 'metres',
      min: 0,
    },
  },
  events: [
    {
      name: 'onTrigger',
      description: 'Dispatches named enter and exit listeners for eligible actors and players.',
    },
  ],
  components: { root: sphere([1], { collision: 'overlap', dimensions: ['radius'] }) },
  props: { radius: 1 },
  onBeginOverlap: triggerEnter,
  onEndOverlap: triggerExit,
});

markPremadeActor(TriggerSphere);
