import {
  addItem,
  box,
  countItem,
  defineActor,
  Interactable,
  interactable,
  type ActorHandle,
} from 'gameable';
import { nodes } from '../content';
import { camp } from '../state';
export const Resource = defineActor('Resource', {
  components: { root: box([0.5, 0.7, 0.5]), interaction: interactable() },
  props: { ...Interactable.spec.props, prompt: 'E: gather', kind: 'tree' },
  construct(self) {
    self.state.hp = nodes.get(self.props.kind)!.hp;
    self.state.remaining = 0;
  },
  onInteract(self) {
    harvest(self);
  },
  tick(self, ctx) {
    if (!ctx.started || !self.state.remaining) return;
    self.state.remaining = Math.max(0, Number(self.state.remaining) - ctx.dt);
    if (!self.state.remaining) self.state.hp = nodes.get(self.props.kind)!.hp;
  },
});
export function harvest(self: ActorHandle<{ kind: string }>): boolean {
  const c = camp();
  if (c.state.phase === 'waiting' || c.state.won || c.state.downed || Number(self.state.hp) <= 0)
    return false;
  const row = nodes.get(self.props.kind)!;
  addItem(c, row.item, row.yield * (countItem(c, 'tool') ? 2 : 1));
  self.state.hp = Number(self.state.hp) - 1;
  if (self.state.hp === 0) self.state.remaining = row.respawn;
  c.state.revision = Number(c.state.revision) + 1;
  return true;
}
