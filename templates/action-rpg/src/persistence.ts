import { actors, addItem, countItem, equipped, equipItem, removeItem, unequipItem } from 'gameable';
import { items, slots } from './content';
import { levels } from './equipment';
import { run } from './run';
import { state } from './state';

export interface Progress {
  saveVersion: number;
  counts: Record<string, number>;
  equipment: Record<string, string>;
  levels: Record<string, number>;
  best: number;
}
/** Progress is part of the game's SDK snapshot as well as the host save envelope. */
export function snapshotProgress(): Progress | null {
  const hero = actors.of(state.hero);
  if (!hero) return null;
  const counts: Record<string, number> = {},
    equipment: Record<string, string> = {};
  for (const id of items.keys()) counts[id] = countItem(hero, id);
  for (const slot of slots) equipment[slot] = equipped(hero, slot) ?? '';
  return { saveVersion: 1, counts, equipment, levels: { ...levels(hero) }, best: run.best };
}
export function restoreProgress(data: Progress | null): boolean {
  const hero = actors.of(state.hero);
  if (!hero || !data || data.saveVersion !== 1 || !data.counts || !data.levels || !data.equipment)
    return false;
  // Validate before making changes. Saves are a bounded content projection, never executable data.
  for (const id of items.keys()) {
    const n = data.counts[id] ?? 0,
      level = data.levels[id] ?? 1;
    if (
      !Number.isSafeInteger(n) ||
      n < 0 ||
      n > items.get(id)!.maxCount ||
      !Number.isSafeInteger(level) ||
      level < 1 ||
      level > items.get(id)!.maxLevel
    )
      return false;
  }
  if (!Number.isSafeInteger(data.best) || data.best < 0) return false;
  for (const slot of slots) {
    const id = data.equipment[slot];
    if (
      id &&
      (!items.has(id) ||
        items.get(id)!.slot !== slot ||
        (data.counts[id] ?? 0) + 1 > items.get(id)!.maxCount)
    )
      return false;
  }
  for (const slot of slots) unequipItem(hero, slot);
  for (const id of items.keys()) removeItem(hero, id, countItem(hero, id));
  for (const id of items.keys()) addItem(hero, id, data.counts[id] ?? 0);
  for (const slot of slots) {
    const id = data.equipment[slot];
    if (id) {
      addItem(hero, id);
      equipItem(hero, slot, id);
    }
  }
  hero.state.levels = { ...data.levels };
  run.best = data.best;
  return true;
}
