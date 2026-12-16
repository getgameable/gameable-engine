import { defineActor, getAttribute, Health, setAttributeBase } from 'gameable';
import { Soldier } from './Soldier';
import { stats } from '../stats';

/** A heavier cast-backed enemy, with the same hit hook and chase. */
export const Boss = defineActor('CourtBoss', {
  ...Soldier.spec,
  components: { ...Soldier.spec.components, stats: stats(300) },
  health: 300,
  construct(self, ctx) {
    Soldier.spec.construct?.(self, ctx);
    setAttributeBase(self, 'attackPower', 18);
    setAttributeBase(self, 'defensePower', 15);
    Health.current[self.entity] = Health.max[self.entity] = getAttribute(self, 'health');
  },
});
