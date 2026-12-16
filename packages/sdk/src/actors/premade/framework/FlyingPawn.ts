import { sphere } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { flyingMovement } from '../components/flyingMovement';

/**
 * A flying pawn with an optional blocking kinematic sphere.
 *
 * @example const pawn = spawnActor(ctx, FlyingPawn, { position: { x: 0, y: 1, z: 0 } });
 */
export const FlyingPawn = defineActor('FlyingPawn', {
  description:
    'Flying pawn with a kinematic sphere root. WASD or the left touch stick moves horizontally; Space flies up and Control flies down.',
  category: 'Framework',

  props: { maxSpeed: 12, collision: true },
  propsMeta: {
    maxSpeed: {
      description: 'Maximum flying speed.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    collision: { description: 'Create a blocking sphere body.', type: 'boolean' },
  },
  components: {
    root: sphere([0.35], { body: 'kinematic', collision: 'block' }),
    movement: flyingMovement(),
  },
  configureComponents(props) {
    return {
      root: {
        body: props.collision
          ? { shape: 'sphere' as const, dims: [0.35], kind: 'kinematic' as const }
          : undefined,
      },
    };
  },
});
markPremadeActor(FlyingPawn);
