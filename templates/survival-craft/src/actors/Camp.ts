import {
  abilities,
  applyEffect,
  box,
  countItem,
  defineActor,
  getAttribute,
  hasEffect,
  inventoryComponent,
  physics,
  removeEffect,
  removeItem,
  setAttributeBase,
  Transform,
} from 'gameable';
import { itemIds, items } from '../content';
import { burning, sheltered } from '../state';
const bagItems = itemIds.map((id) => ({ id, stack: items.get(id)!.stack }));
const effects = ['hunger', 'cold', 'heat', 'starve', 'freeze'] as const;
export const Camp = defineActor('Camp', {
  components: {
    root: box([0.5, 0.15, 0.5], { collision: 'none' }),
    bag: inventoryComponent({ slots: 16, items: bagItems }),
    stats: abilities({
      attributes: {
        health: { base: 100, min: 0, max: 100 },
        hunger: { base: 100, min: 0, max: 100 },
        warmth: { base: 100, min: 0, max: 100 },
      },
    }),
  },
  construct(self) {
    Object.assign(self.state, {
      fuel: 0,
      fire: false,
      downed: false,
      phase: 'waiting',
      phaseElapsed: 0,
      night: 0,
      won: false,
      deaths: 0,
      revision: 0,
      notice: '',
    });
  },
  onDamage(self, amount) {
    if (!self.state.downed && !self.state.won)
      setAttributeBase(self, 'health', getAttribute(self, 'health') - amount);
  },
  tick(self, ctx) {
    const active =
      ctx.started && self.state.phase !== 'waiting' && !self.state.won && !self.state.downed;
    const warm = sheltered(Transform.x[ctx.player], Transform.z[ctx.player]);
    for (let i = 0; i < effects.length; i++) {
      const id = effects[i];
      const enabled =
        active &&
        (id === 'hunger' ||
          (id === 'cold' && self.state.phase === 'night' && !warm) ||
          (id === 'heat' && (warm || self.state.phase === 'day')) ||
          (id === 'starve' && getAttribute(self, 'hunger') === 0) ||
          (id === 'freeze' && getAttribute(self, 'warmth') === 0));
      if (enabled && !hasEffect(self, id)) applyEffect(self, id);
      else if (!enabled && hasEffect(self, id)) removeEffect(self, id);
    }
    if (!ctx.started || self.state.won) return;
    if (self.state.phase !== 'waiting')
      self.state.phaseElapsed = Number(self.state.phaseElapsed) + ctx.dt;
    if (burning()) self.state.fuel = Math.max(0, Number(self.state.fuel) - ctx.dt);
    if (!self.state.downed && getAttribute(self, 'health') <= 0) {
      self.state.downed = true;
      self.state.deaths = Number(self.state.deaths) + 1;
      self.state.notice = 'Lost half your supplies. Rest until morning.';
      for (let i = 0; i < itemIds.length; i++)
        removeItem(self, itemIds[i], Math.ceil(countItem(self, itemIds[i]) / 2));
      self.state.revision = Number(self.state.revision) + 1;
    }
  },
});
export function wake(ctx: import('gameable').GameContext): void {
  const c = importCamp();
  if (!c.state.downed) return;
  c.state.downed = false;
  setAttributeBase(c, 'health', 100);
  setAttributeBase(c, 'hunger', 60);
  setAttributeBase(c, 'warmth', 70);
  physics.teleport(ctx.player, 0, 1.15, 2);
}
import { camp as importCamp } from '../state';
