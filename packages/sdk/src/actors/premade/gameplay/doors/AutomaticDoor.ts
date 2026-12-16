import { defineActor, markPremadeActor } from '../../../registry';
import { stepActorAttachments } from '../../../attachment';
import { paintDoor } from './doorLook';
import { SlidingDoor, type SlidingDoorProps } from './SlidingDoor';
import { doorCore } from './doorCore';
import { poseSlidingDoor } from './slidingPose';
import { classProps } from '../classProps';

/**
 * Automatic sliding door tuning.
 *
 * @example const props: Partial<AutomaticDoorProps> = { holdSeconds: 1 };
 */
export interface AutomaticDoorProps extends SlidingDoorProps {
  holdSeconds: number;
}
const hooks = doorCore<AutomaticDoorProps>(poseSlidingDoor, { automatic: true });
/**
 * Two metal panels that split for nearby players and wait after they leave.
 * Locked arrivals receive one notice and onLocked per entry, without an E prompt.
 *
 * @example spawnActor(ctx, AutomaticDoor, { position: { x: 0, y: 1.05, z: 0 } });
 */
export const AutomaticDoor = defineActor<AutomaticDoorProps>('AutomaticDoor', {
  ...SlidingDoor.spec,
  description: 'An automatic double sliding door with a departure hold and key checks.',
  props: {
    ...classProps(SlidingDoor),
    panels: 2,
    toggledBy: 'proximity',
    look: 'metal',
    seconds: 0.4,
    range: 2.5,
    holdSeconds: 0.5,
    lockedMessage: 'Locked',
  },
  propsMeta: {
    ...SlidingDoor.spec.propsMeta,
    holdSeconds: {
      description: 'Hold open after the last player leaves.',
      unit: 'seconds',
      min: 0,
    },
  },
  ...hooks,
  interactPrompt() {
    return null;
  },
  construct(self, ctx) {
    hooks.construct(self, ctx);
    paintDoor(self, 'leaf');
    paintDoor(self, 'second');
    stepActorAttachments();
  },
});
markPremadeActor(AutomaticDoor);
