import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import {
  prepareNavigation,
  stepNavigationLink,
  removeNavigationLink,
} from '../framework/navigation';

/**
 * A connection from the actor position to a relative endpoint. The path and
 * teleport preserve both authored endpoint heights.
 *
 * @example const props: NavigationLinkProps = { end: [4, 0, 0], bidirectional: false, cost: 4 };
 */
export interface NavigationLinkProps {
  end: [number, number, number];
  bidirectional: boolean;
  cost: number;
}

/**
 * Adds an off-grid connection while alive. Both endpoint cells must be walkable.
 * Bounds rebuilds and save/restore re-register the link in the new shared grid.
 *
 * @example spawnActor(ctx, NavigationLink, { position: { x: -2, y: 0, z: 0 }, props: { end: [4, 0, 0] } });
 */
export const NavigationLink = defineActor<NavigationLinkProps>('NavigationLink', {
  description: 'One-way or two-way navigation connection; AI teleports between its endpoints.',
  category: 'Volumes',

  props: { end: [2, 0, 0], bidirectional: true, cost: 2 },
  propsMeta: {
    end: {
      description: 'Relative endpoint, including teleport landing height.',
      type: 'vec3',
      unit: 'metres',
    },
    bidirectional: { description: 'Allow traversal in both directions.', type: 'boolean' },
    cost: { description: 'Absolute traversal cost.', type: 'number', min: 0, unit: 'metres' },
  },
  components: {
    root: {
      ...scene(),
      create(self) {
        self.state.navigationLink = true;
        prepareNavigation();
      },
      step(self) {
        stepNavigationLink(self);
      },
      destroy(self) {
        removeNavigationLink(self);
      },
    },
  },
});
markPremadeActor(NavigationLink);
