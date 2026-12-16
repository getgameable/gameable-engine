import { actors, abilityCooldownRemaining, equipped, getAttribute, countItem } from 'gameable';
import { combat } from './combat';
import { items, slots } from './content';
import { levels } from './equipment';
import { run } from './run';
import { state } from './state';
import type { Progress } from './persistence';

export interface RpgHud {
  mana: number;
  maxMana: number;
  tokens: number;
  wave: number;
  best: number;
  combo: number;
  shop: boolean;
  slots: { name: string; item: string; cooldown: number; active: boolean }[];
  progress: Progress | null;
}
const itemIds = items.keys();
const skillIds = itemIds.filter((id) => items.get(id)!.type === 'skill');
const progress: Progress = { saveVersion: 1, counts: {}, equipment: {}, levels: {}, best: 0 };
for (const id of itemIds) {
  progress.counts[id] = 0;
  progress.levels[id] = 1;
}
for (const slot of slots) progress.equipment[slot] = '';
const model: RpgHud = {
  mana: 0,
  maxMana: 100,
  tokens: 0,
  wave: 0,
  best: 0,
  combo: 0,
  shop: false,
  slots: slots.map((name) => ({ name, item: '', cooldown: 0, active: false })),
  progress: null,
};
/** Borrow the preallocated HUD projection. No frame creates slot or save objects. */
export function rpgHud(): RpgHud {
  const hero = actors.of(state.hero);
  model.mana = hero ? getAttribute(hero, 'mana') : 0;
  model.maxMana = hero ? getAttribute(hero, 'maxMana') : 100;
  model.tokens = hero ? countItem(hero, 'token') : 0;
  model.wave = run.wave;
  model.best = run.best;
  model.combo = combat.step;
  model.shop = run.shop;
  let skillCooldown = 0;
  if (hero)
    for (const id of skillIds)
      skillCooldown = Math.max(
        skillCooldown,
        abilityCooldownRemaining(hero, items.get(id)!.grantedAbility),
      );
  for (let i = 0; i < slots.length; i++) {
    const slot = model.slots[i];
    slot.item = hero ? (equipped(hero, slot.name) ?? '') : '';
    slot.cooldown =
      hero && slot.item ? abilityCooldownRemaining(hero, items.get(slot.item)!.grantedAbility) : 0;
    if (slot.item && items.get(slot.item)!.type === 'skill') slot.cooldown = skillCooldown;
    slot.active =
      slot.name === combat.weapon || slot.name === combat.skill || slot.name === combat.potion;
    progress.equipment[slot.name] = slot.item;
  }
  if (hero)
    for (const id of itemIds) {
      progress.counts[id] = countItem(hero, id);
      progress.levels[id] = levels(hero)[id] ?? 1;
    }
  progress.best = run.best;
  model.progress = hero ? progress : null;
  return model;
}
