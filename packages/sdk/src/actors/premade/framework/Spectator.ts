import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { flyingMovement } from '../components/flyingMovement';

/**
 * A flying spectator without collision or health to damage.
 *
 * @example const pawn = spawnActor(ctx, Spectator, { position: { x: 0, y: 2, z: 0 } });
 */
export const Spectator = defineActor('Spectator', {
  description: 'Flying spectator without collision or damageable health.',
  category: 'Framework',

  props: { maxSpeed: 12 },
  propsMeta: {
    maxSpeed: {
      description: 'Maximum flying speed.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
  },
  components: { root: scene(), movement: flyingMovement() },
});
markPremadeActor(Spectator);
