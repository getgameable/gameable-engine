import { defineActor, markPremadeActor } from '../../registry';
import { box } from '../../components';
import { waypointMovement } from './movement/waypointMovement';
import type { WaypointMovementOptions } from './movement/waypointMovement';
import { actorAsset } from './visual';
import type { ActorHandle } from '../../types';

/**
 * Moving platform data; points are relative to spawn. Wait occurs at path endpoints.
 *
 * @example const props: Partial<MovingPlatformProps> = {points: [[4, 0, 0]], seconds: 3, mode: 'pingPong'};
 */
export interface MovingPlatformProps extends WaypointMovementOptions {
  asset: string;
}
const motion = waypointMovement((self) => (self as ActorHandle<MovingPlatformProps>).props);
/**
 * Kinematic box moved by the reusable path component. Teleports supply no ground velocity; translation carries supported player feet explicitly, like race movers.
 *
 * @example spawnActor(ctx, MovingPlatform, {position: {x: 0,y: 0,z: 0}});
 */
export const MovingPlatform = defineActor<MovingPlatformProps>('MovingPlatform', {
  description: 'Kinematic box moved by the reusable path component.',
  category: 'Gameplay',

  propsMeta: {
    points: {
      description:
        'Path offsets [x,y,z] relative to spawn; legacy {x,y,z} objects are also accepted.',
      type: 'array',
      items: { description: 'Relative path point.', type: 'vec3', unit: 'metres' },
    },
    seconds: {
      description: 'Positive whole-path traversal time in seconds; zero is invalid.',
      unit: 'seconds',
      min: 0,
    },
    mode: {
      description: 'Path traversal mode.',
      type: 'enum',
      values: ['once', 'loop', 'pingPong'],
    },
    waitSeconds: {
      description: 'Pause at path endpoints, seconds.',
      unit: 'seconds',
      min: 0,
    },
    asset: {
      description: 'Manifest mesh id; empty means no mesh.',
    },
  },
  events: [],
  components: { root: box([1, 0.25, 1], { body: 'kinematic' }), movement: motion },
  props: {
    points: [[0, 2, 0]],
    seconds: 2,
    mode: 'pingPong',
    waitSeconds: 0,
    asset: '',
  },
  construct(self, ctx) {
    actorAsset(self, ctx, self.props.asset);
  },
});

markPremadeActor(MovingPlatform);
