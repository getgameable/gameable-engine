import {
  abilities,
  defineEffect,
  getAttribute,
  setAttributeBase,
  actors,
  Health,
  type AbilitiesOptions,
} from 'gameable';

defineEffect({ id: 'damage', duration: 'instant', modifiers: [] });
defineEffect({
  id: 'cooldown.skill',
  duration: 4,
  stacking: 'refresh',
  modifiers: [],
  grantTags: ['cooldown.skill'],
});

/** The only damage formula, shared by every hit and skill. */
export function damageDone(base: number, attack: number, defense: number): number {
  return (base * attack) / Math.max(defense, 1);
}
export function stats(health: number) {
  const options: AbilitiesOptions = {
    attributes: {
      health: { base: health, min: 0 },
      maxHealth: { base: health, min: 1 },
      mana: { base: 100, min: 0 },
      maxMana: { base: 100, min: 1 },
      attackPower: { base: 10, min: 0 },
      defensePower: { base: 10, min: 0 },
      moveSpeed: { base: 1.8, min: 0 },
      baseDamage: { base: 0, min: 0 },
    },
    onEffectApplied(self, event) {
      if (event.id !== 'damage') {
        setAttributeBase(
          self,
          'health',
          Math.min(getAttribute(self, 'health'), getAttribute(self, 'maxHealth')),
        );
        return;
      }
      const source = actors.of(event.source);
      const damage = damageDone(
        getAttribute(self, 'baseDamage'),
        source ? getAttribute(source, 'attackPower') : 10,
        getAttribute(self, 'defensePower'),
      );
      setAttributeBase(self, 'health', getAttribute(self, 'health') - damage);
      Health.current[self.entity] = getAttribute(self, 'health');
    },
    onAttributeChanged(self) {
      setAttributeBase(
        self,
        'health',
        Math.min(getAttribute(self, 'health'), getAttribute(self, 'maxHealth')),
      );
      setAttributeBase(
        self,
        'mana',
        Math.min(getAttribute(self, 'mana'), getAttribute(self, 'maxMana')),
      );
      Health.current[self.entity] = getAttribute(self, 'health');
      Health.max[self.entity] = getAttribute(self, 'maxHealth');
    },
  };
  return abilities(options);
}
