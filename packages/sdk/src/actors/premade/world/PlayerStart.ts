import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
/**
 * Player spawn marker; yaw comes from its root transform. Seat null accepts any seat.
 *
 * @example spawnActor(ctx, PlayerStart, { position: { x: 2, y: 0, z: 0 }, yaw: 90, props: { tag: 'red', seat: 0 } });
 */
export const PlayerStart = defineActor('PlayerStart', {
  description: 'Player spawn marker; yaw comes from its root transform.',
  category: 'Markers',

  propsMeta: {
    tag: {
      description: 'Added to instance tags at construction.',
    },
    seat: {
      type: 'number',
      nullable: true,
      description: 'Preferred player seat; null is not seat-specific.',
    },
  },
  events: [],
  components: { root: scene() },
  props: { tag: '', seat: null as number | null },
  construct(self) {
    if (self.props.tag) self.addTag(self.props.tag);
  },
});

markPremadeActor(PlayerStart);
