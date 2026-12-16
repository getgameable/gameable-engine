import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { invalidateNavigation, prepareNavigation, stepNavigation } from '../framework/navigation';

/**
 * Grid bounds and agent tuning, in metres and degrees.
 *
 * @example const props: Partial<NavigationBoundsProps> = { build: 'flat', cellSize: 0.5 };
 */
export interface NavigationBoundsProps {
  halfExtents: [number, number, number];
  cellSize: number;
  agentRadius: number;
  maxClimb: number;
  maxSlope: number;
  build: 'physics' | 'flat';
}

/**
 * Axis-aligned navigation bounds. Multiple volumes build one grid over their union;
 * the first volume supplies agent tuning and build mode. Physics baking retries for ten
 * seconds before falling back to flat ground. Bounds are rebuilt on spawn/destruction.
 *
 * @example spawnActor(ctx, NavigationBounds, { position: { x: 0, y: 0, z: 0 }, props: { build: 'flat' } });
 */
export const NavigationBounds = defineActor<NavigationBoundsProps>('NavigationBounds', {
  description: 'Shared navigation grid over the union of axis-aligned bounds volumes.',
  category: 'Volumes',

  props: {
    halfExtents: [10, 10, 10],
    cellSize: 0.5,
    agentRadius: 0.4,
    maxClimb: 0.4,
    maxSlope: 45,
    build: 'physics',
  },
  propsMeta: {
    halfExtents: {
      description: 'Axis-aligned XZ footprint and vertical bake range.',
      type: 'vec3',
      min: 0.001,
      unit: 'metres',
    },
    cellSize: { description: 'Grid cell width.', type: 'number', min: 0.001, unit: 'metres' },
    agentRadius: {
      description: 'Obstacle clearance radius.',
      type: 'number',
      min: 0.001,
      unit: 'metres',
    },
    maxClimb: {
      description: 'Maximum traversable height change.',
      type: 'number',
      min: 0.001,
      unit: 'metres',
    },
    maxSlope: {
      description: 'Maximum ground slope.',
      type: 'number',
      min: 0.001,
      max: 90,
      unit: 'degrees',
    },
    build: {
      description: 'Bake colliders or supply flat ground.',
      type: 'enum',
      values: ['physics', 'flat'],
    },
  },
  components: {
    root: {
      ...scene(),
      create(self) {
        self.state.navigationBounds = true;
        prepareNavigation();
        invalidateNavigation();
      },
      step(_self, ctx) {
        stepNavigation(ctx);
      },
      destroy() {
        invalidateNavigation();
      },
    },
  },
});
markPremadeActor(NavigationBounds);
