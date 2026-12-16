import { defineActor, markPremadeActor } from '../../registry';
import { box } from '../../components';
/**
 * Invisible fixed box; dimensions are half extents in metres, read at spawn.
 *
 * @example spawnActor(ctx, BlockingVolume, { position: { x: 0, y: 1, z: 4 }, props: { halfExtents: [4, 1, 0.2] } });
 */
export const BlockingVolume = defineActor('BlockingVolume', {
  description: 'Invisible fixed box; dimensions are half extents in metres, read at spawn.',
  category: 'Volumes',

  propsMeta: {
    halfExtents: {
      type: 'vec3',
      description: 'Box half sizes [x,y,z], metres, read at spawn.',
      unit: 'metres',
    },
  },
  events: [],
  components: { root: box([1, 1, 1], { body: 'static', dimensions: ['halfExtents'] }) },
  props: { halfExtents: [1, 1, 1] },
});

markPremadeActor(BlockingVolume);
