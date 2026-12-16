export type { EffectDefinition, AbilityDefinition, AbilitiesOptions } from './abilitiesTypes';
export { resetAbilitiesRegistry, defineEffect, defineAbility } from './abilitiesRegistry';
export { hasTag, hasAnyTag, hasAllTags, addTag, removeTag } from './abilitiesTags';
export { getAttribute, getAttributeBase, setAttributeBase } from './abilitiesAttributes';
export { applyEffect, removeEffect, hasEffect } from './abilitiesEffects';
export {
  grantAbility,
  canActivate,
  activateAbility,
  abilityCooldownRemaining,
} from './abilitiesAbilities';
export { abilities } from './abilitiesComponent';

/** @deprecated use AbilitiesOptions */
export type { AbilitiesOptions as AbilitySystemOptions } from './abilitiesTypes';

/** @deprecated use resetAbilitiesRegistry */
export { resetAbilitiesRegistry as resetAbilitySystemRegistry } from './abilitiesRegistry';

/** @deprecated use abilities */
export { abilities as abilitySystem } from './abilitiesComponent';
