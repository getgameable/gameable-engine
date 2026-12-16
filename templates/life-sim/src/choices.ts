import {
  addItem,
  addTag,
  applyEffect,
  endPhase,
  getAttribute,
  hasTag,
  removeTag,
  type GameContext,
} from 'gameable';
import { activities } from './content';
import { life, resident } from './state';
export function stand(): void {
  const actor = resident();
  if (!actor) return;
  removeTag(actor, 'state.seated');
  life().seatedAt = '';
}
export function spend(ctx: GameContext, cost: number): void {
  const s = life(),
    actor = resident();
  s.actions -= cost;
  if (getAttribute(actor, 'energy') <= 20) addTag(actor, 'state.tired');
  else removeTag(actor, 'state.tired');
  s.revision++;
  if (getAttribute(actor, 'energy') === 0) {
    s.notice = 'Exhausted: you slept until the next moment.';
    applyEffect(actor, 'life.sleep');
    removeTag(actor, 'state.tired');
    endPhase(ctx);
  } else if (s.actions <= 0) endPhase(ctx);
}
export function activity(ctx: GameContext, id: string, place = ''): boolean {
  const s = life(),
    actor = resident();
  if (!ctx.started || !actor || s.ended || s.actions <= 0 || s.talking >= 0) return false;
  const row = activities.get(id);
  if (!row || row.cost > s.actions) return false;
  stand();
  applyEffect(actor, row.effect);
  if (row.coins) addItem(actor, 'coin', row.coins);
  s.notice = row.label;
  if (id === 'sit') {
    addTag(actor, 'state.seated');
    s.seatedAt = place || 'bench';
  }
  if (id === 'sleep') {
    removeTag(actor, 'state.tired');
    endPhase(ctx);
  } else spend(ctx, row.cost);
  s.revision++;
  return true;
}
export function seated(): boolean {
  return hasTag(resident(), 'state.seated');
}
