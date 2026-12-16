import { defineActor, markPremadeActor } from '../../registry';
import { capsule } from '../../components';
import { triggerEnter, triggerExit } from './onTrigger';
/**
 * Overlap marker. Sizes are read from props at spawn; overlaps use entity root points.
 *
 * @example spawnActor(ctx, TriggerCapsule, { name: 'gate', position: { x: 0, y: 0, z: 0 } });
 */
export const TriggerCapsule = defineActor('TriggerCapsule', {
  description: 'Overlap marker.',
  category: 'Volumes',

  propsMeta: {
    radius: {
      description: 'Radius in metres, read at spawn.',
      unit: 'metres',
      min: 0,
    },
    halfHeight: {
      description: 'Capsule straight-section half height, metres.',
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
  components: {
    root: capsule([0.5, 1], { collision: 'overlap', dimensions: ['radius', 'halfHeight'] }),
  },
  props: { radius: 0.5, halfHeight: 1 },
  onBeginOverlap: triggerEnter,
  onEndOverlap: triggerExit,
});

markPremadeActor(TriggerCapsule);
