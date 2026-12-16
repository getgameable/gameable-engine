import { actors, equipItem, type GameContext } from 'gameable';
import { combat, drink, skill } from './combat';
import { items, slots } from './content';
import { buy, upgrade } from './equipment';
import { restoreProgress, type Progress } from './persistence';
import { nextWave, run } from './run';
import { state } from './state';

/** Discrete UI actions use the same inventory and ability gates as keyboard input. */
export function rpgStatus(line: string, ctx: GameContext): boolean {
  const hero = actors.of(state.hero);
  if (!hero || state.phase !== 'play') return false;
  if (line.startsWith('load:')) {
    try {
      restoreProgress(JSON.parse(line.slice(5)) as Progress);
    } catch {
      return true;
    }
    return true;
  }
  if (line === 'skill') {
    if (!run.shop) skill(ctx, hero);
    return true;
  }
  if (line === 'drink') {
    drink(hero);
    return true;
  }
  if (line === 'next-wave') {
    if (run.shop) nextWave(ctx);
    return true;
  }
  const [action, id] = line.split(':');
  if (action === 'active' && id && slots.includes(id)) {
    if (id.startsWith('weapon')) combat.weapon = id;
    if (id.startsWith('skill')) combat.skill = id;
    if (id.startsWith('potion')) combat.potion = id;
    return true;
  }
  if (!run.shop || !id || !items.has(id)) return false;
  if (action === 'buy') buy(hero, id);
  if (action === 'upgrade') upgrade(hero, id);
  if (action === 'equip') equipItem(hero, items.get(id)!.slot, id);
  return true;
}
