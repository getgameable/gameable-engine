/** Actor-owned inventory and attributes shared by the player cargo and companions. */
import {
  abilities,
  addItem,
  applyEffect,
  countItem,
  defineActor,
  getAttribute,
  hasEffect,
  inventoryComponent,
  removeEffect,
  removeItem,
  scene,
  stamina,
  type ActorHandle,
} from 'gameable';
import { itemIds, loot, sprint } from './content';
export const Cargo = defineActor('Cargo', {
  components: {
    root: scene(),
    stamina: stamina(sprint.get('player')),
    bag: inventoryComponent({ slots: 12, items: itemIds.map((id) => ({ id, stack: 12 })) }),
    stats: abilities({
      attributes: {
        moveSpeed: { base: 4.5, min: 0 },
        battery: { base: 100, min: 0, max: 100 },
        fear: { base: 0, min: 0, max: 100 },
      },
    }),
  },
});
export function carried(bag: ActorHandle, field: 'value' | 'weight'): number {
  let total = 0;
  for (let i = 0; i < itemIds.length; i++) {
    const id = itemIds[i];
    total += countItem(bag, id) * loot.get(id)![field];
  }
  return total;
}
export function burden(bag: ActorHandle): void {
  const heavy = carried(bag, 'weight') > 10;
  if (heavy && !hasEffect(bag, 'night.burden')) applyEffect(bag, 'night.burden');
  else if (!heavy && hasEffect(bag, 'night.burden')) removeEffect(bag, 'night.burden');
}
export function sell(bag: ActorHandle): number {
  const value = carried(bag, 'value');
  for (let i = 0; i < itemIds.length; i++) removeItem(bag, itemIds[i], countItem(bag, itemIds[i]));
  burden(bag);
  return value;
}
export { addItem, getAttribute };
