/** Versioned game data only: restoring uses ordinary inventory/spawn/material APIs. */
import { addItem, countItem, getAttribute, removeItem, type GameContext } from 'gameable';
import { itemIds, outfits, roles } from './content';
import { adopt, wear } from './activities';
import { session as s, bag } from './state';
export interface SaveRecord {
  saveVersion: 1;
  coins: number;
  inventory: Record<string, number>;
  pet: boolean;
  happiness: number;
  outfit: string;
  role: string;
}
export const record: SaveRecord = {
  saveVersion: 1,
  coins: 0,
  inventory: { food: 0, silverfin: 0, moonray: 0 },
  pet: false,
  happiness: 80,
  outfit: 'pearl',
  role: '',
};
export function captureSave(): SaveRecord {
  record.coins = countItem(bag(), 'coin');
  for (let i = 1; i < itemIds.length; i++)
    record.inventory[itemIds[i]] = countItem(bag(), itemIds[i]);
  record.pet = s.pet !== null;
  record.happiness = s.pet ? getAttribute(s.pet, 'happiness') : 80;
  record.outfit = s.outfit;
  record.role = s.role;
  return record;
}
function amount(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}
export function applySave(ctx: GameContext, text: string): boolean {
  try {
    const data = JSON.parse(text) as Partial<SaveRecord> | null;
    if (
      !data ||
      data.saveVersion !== 1 ||
      !amount(data.coins, 65535) ||
      typeof data.pet !== 'boolean' ||
      typeof data.happiness !== 'number' ||
      !Number.isFinite(data.happiness) ||
      data.happiness < 0 ||
      data.happiness > 100 ||
      typeof data.outfit !== 'string' ||
      !outfits.has(data.outfit) ||
      typeof data.role !== 'string' ||
      (data.role !== '' && !roles.has(data.role)) ||
      !data.inventory ||
      typeof data.inventory !== 'object'
    )
      return false;
    for (let i = 1; i < itemIds.length; i++)
      if (!amount(data.inventory[itemIds[i]], 999)) return false;
    for (const id of itemIds) removeItem(bag(), id, countItem(bag(), id));
    addItem(bag(), 'coin', data.coins);
    for (let i = 1; i < itemIds.length; i++) addItem(bag(), itemIds[i], data.inventory[itemIds[i]]);
    s.role = data.role;
    wear(ctx, data.outfit);
    if (data.pet) adopt(ctx, data.happiness);
    return true;
  } catch {
    return false;
  }
}
