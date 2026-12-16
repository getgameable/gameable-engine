import { box, defineActor, interactable, Interactable } from 'gameable';
import { buy, collect, padState, upgrade } from '../economy';

/** An interactable fixed pad owns one producer's game-data cycle and store. */
export const BuildPad = defineActor('BuildPad', {
  components: { root: box([0.7, 0.25, 0.7]), interaction: interactable() },
  props: { ...Interactable.spec.props, index: 0, product: 'press', facingDegrees: 180, range: 2.5 },
  construct(self) {
    self.state.producer = { id: '', level: 0, store: 0, clock: 0, collector: false, guard: false };
  },
  onInteract(self, _who, ctx) {
    if (!ctx.started) return;
    const index = self.props.index;
    const s = padState(index);
    if (!s.id) buy(index, self.props.product);
    else if (s.store >= 1) collect(index);
    else upgrade(index);
  },
});
