import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import {
  prepareNavigation,
  stepNavigationModifier,
  removeNavigationModifier,
} from '../framework/navigation';

/**
 * Axis-aligned blocking or weighted area dimensions.
 *
 * @example const props: NavigationModifierProps = { halfExtents: [1, 2, 3], areaClass: 'null', cost: 3 };
 */
export interface NavigationModifierProps {
  halfExtents: [number, number, number];
  areaClass: 'null' | 'costly';
  cost: number;
}

/**
 * Blocks or weights its XZ footprint in the shared navigation grid while alive.
 *
 * @example spawnActor(ctx, NavigationModifier, { position: { x: 2, y: 0, z: 0 } });
 */
export const NavigationModifier = defineActor<NavigationModifierProps>('NavigationModifier', {
  description: 'Axis-aligned blocking or costly navigation area, removed on destruction.',
  category: 'Volumes',

  props: { halfExtents: [1, 1, 1], areaClass: 'null', cost: 3 },
  propsMeta: {
    halfExtents: {
      description: 'Blocked half sizes; navigation uses the XZ footprint.',
      type: 'vec3',
      min: 0,
      unit: 'metres',
    },
    areaClass: {
      description: 'Null blocks; costly multiplies entry cost (overlaps take the max).',
      type: 'enum',
      values: ['null', 'costly'],
    },
    cost: { description: 'Cell entry multiplier for costly areas.', type: 'number', min: 1 },
  },
  components: {
    root: {
      ...scene(),
      create(self) {
        self.state.navigationModifier = true;
        prepareNavigation();
      },
      step(self) {
        stepNavigationModifier(self);
      },
      destroy(self) {
        removeNavigationModifier(self);
      },
    },
  },
});
markPremadeActor(NavigationModifier);
