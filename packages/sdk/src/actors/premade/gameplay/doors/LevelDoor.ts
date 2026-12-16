import { defineActor, markPremadeActor } from '../../../registry';
import { stepActorAttachments } from '../../../attachment';
import { HingedDoor, type HingedDoorProps } from './HingedDoor';
import { SlidingDoor } from './SlidingDoor';
import { doorCore } from './doorCore';
import { kitState } from './doorState';
import { doorEvents } from './doorProps';
import { paintDoor } from './doorLook';
import { poseHingedDoor } from './hingedPose';
import { poseSlidingDoor } from './slidingPose';
import { queueLevelTravel } from './levelTravel';
import { classProps } from '../classProps';

/**
 * A door's destination and which players travel through it.
 *
 * @example const props: Partial<LevelDoorProps> = { toLevel: 'cave', toPlayerStart: 'stairs' };
 */
export interface LevelDoorProps extends HingedDoorProps {
  opens: 'swing' | 'slide';
  toLevel: string;
  toPlayerStart: string;
  travel: 'party' | 'player';
  requireOpen: boolean;
  travelPrompt: string;
}
const hooks = doorCore<LevelDoorProps>(
  (self, ctx, fraction) => {
    if (self.props.opens === 'slide') poseSlidingDoor(self, ctx, fraction, 1, 'right', 0);
    else poseHingedDoor(self, ctx, fraction);
  },
  { passesClosed: (self) => !self.props.requireOpen },
);

/**
 * A kit door that loads a level and places the party at its arrival marker.
 * Travel runs after actor steps; onTravel can clear or redirect toLevel first.
 *
 * @example spawnActor(ctx, LevelDoor, { position: { x: 0, y: 1.05, z: 0 }, props: { toLevel: 'cave' } });
 */
export const LevelDoor = defineActor<LevelDoorProps>('LevelDoor', {
  ...HingedDoor.spec,
  description: 'A swinging or sliding door that takes players to another level.',
  category: 'Gameplay',
  events: [
    ...doorEvents,
    {
      name: 'onTravel',
      description: 'Once per accepted crossing, before loading; may change toLevel.',
    },
  ],
  props: {
    ...classProps(HingedDoor),
    opens: 'swing',
    toLevel: '',
    toPlayerStart: '',
    travel: 'party',
    requireOpen: true,
    travelPrompt: 'Walk through to travel',
  },
  propsMeta: {
    ...HingedDoor.spec.propsMeta,
    opens: { description: 'Leaf movement.', type: 'enum', values: ['swing', 'slide'] },
    toLevel: { description: 'Declared destination level; empty fires only onTravel.' },
    toPlayerStart: {
      description: 'Arrival PlayerStart or TargetPoint name; empty uses the first PlayerStart.',
    },
    travel: {
      description: 'Move the whole party or only the crossing player.',
      type: 'enum',
      values: ['party', 'player'],
    },
    requireOpen: { description: 'Require open or opening; false accepts any unlocked door phase.' },
    travelPrompt: { description: 'Prompt once fully open.' },
  },
  // Include the inactive second panel so both posing helpers share their component graph.
  components: SlidingDoor.spec.components,
  configureComponents(p) {
    return (
      SlidingDoor.spec.configureComponents?.({ ...p, panels: 1, slide: 'right', travel: 0 }) ?? {}
    );
  },
  ...hooks,
  construct(self, ctx) {
    self.state.levelTravel = { used: false, pending: false, who: 0 };
    hooks.construct(self, ctx);
    paintDoor(self, 'leaf');
    stepActorAttachments();
  },
  interactPrompt(self, seat, ctx) {
    if (kitState(self).phase === 'open' && !self.props.lockedBy) return self.props.travelPrompt;
    return hooks.interactPrompt(self, seat, ctx);
  },
  onPassed(self, who, ctx) {
    const s = kitState(self);
    if (!self.props.enabled || self.props.lockedBy) return;
    if (self.props.requireOpen && s.phase !== 'open' && s.phase !== 'opening') return;
    queueLevelTravel(self, who, ctx);
  },
});
markPremadeActor(LevelDoor);
