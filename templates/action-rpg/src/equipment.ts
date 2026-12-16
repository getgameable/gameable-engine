import {
  inventoryComponent,
  addItem,
  countItem,
  equipped,
  equipItem,
  removeItem,
  type ActorHandle,
} from 'gameable';
import { items, growth, slots } from './content';

export const bag = inventoryComponent({
  slots: 24,
  equipSlots: slots,
  items: items.keys().map((id) => ({
    id,
    stack: items.get(id)!.maxCount,
    equipSlot: items.get(id)!.slot || undefined,
  })),
});
export function levels(hero: ActorHandle): Record<string, number> {
  return hero.state.levels as Record<string, number>;
}
export function owned(hero: ActorHandle, id: string): number {
  let n = countItem(hero, id);
  for (let i = 0; i < slots.length; i++) if (equipped(hero, slots[i]) === id) n++;
  return n;
}
export function power(hero: ActorHandle, id: string): number {
  const row = items.get(id);
  return row ? row.power * growth.curve('multiplier', levels(hero)[id] ?? 1) : 0;
}
export function give(hero: ActorHandle, id: string, amount = 1): boolean {
  const row = items.get(id);
  if (!row || owned(hero, id) + amount > row.maxCount) return false;
  return addItem(hero, id, amount) === 0;
}
export function buy(hero: ActorHandle, id: string): boolean {
  const row = items.get(id);
  if (!row || row.type === 'token' || countItem(hero, 'token') < row.price || !give(hero, id))
    return false;
  removeItem(hero, 'token', row.price);
  return true;
}
export function upgrade(hero: ActorHandle, id: string): boolean {
  const row = items.get(id),
    level = levels(hero)[id] ?? 1;
  if (
    !row ||
    row.type === 'token' ||
    !owned(hero, id) ||
    level >= row.maxLevel ||
    !removeItem(hero, 'token', row.price)
  )
    return false;
  levels(hero)[id] = level + 1;
  return true;
}
export function initialEquipment(hero: ActorHandle): void {
  hero.state.levels = {};
  give(hero, 'blade');
  give(hero, 'flare');
  give(hero, 'potion', 3);
  equipItem(hero, 'weapon1', 'blade');
  equipItem(hero, 'skill1', 'flare');
  equipItem(hero, 'potion1', 'potion');
}
