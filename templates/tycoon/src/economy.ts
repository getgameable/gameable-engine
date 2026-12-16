import {
  actors,
  addItem,
  applyEffect,
  countItem,
  getAttribute,
  removeItem,
  type ActorHandle,
} from 'gameable';
import { cycle, output, padNames, product, settings, upgradePrice } from './content';
import type { BuildPad } from './actors/BuildPad';

type PadProps = NonNullable<typeof BuildPad.spec.props>;

export interface PadState {
  id: string;
  level: number;
  store: number;
  clock: number;
  collector: boolean;
  guard: boolean;
}
export interface WorkshopState {
  rebirths: number;
  lastSave: number;
  away: number;
  rivalClock: number;
  target: number;
  stolen: number;
}
export function workshop(): ActorHandle {
  return actors.named('workshop')!;
}
export function state(): WorkshopState {
  return workshop().state.workshop as WorkshopState;
}
export function pad(index: number): ActorHandle<PadProps> {
  return actors.named(padNames[index])! as ActorHandle<PadProps>;
}
export function padState(index: number): PadState {
  return pad(index).state.producer as PadState;
}
export function coins(): number {
  return countItem(workshop(), 'coin');
}
export function multiplier(): number {
  return getAttribute(workshop(), 'income');
}
export function buy(index: number, id: string): boolean {
  const s = padState(index);
  if (s.id || !product(id) || !removeItem(workshop(), 'coin', product(id).price)) return false;
  placeProducer(index, id);
  return true;
}
/** Both purchases and saved placements initialise an already level-created producer pad. */
export function placeProducer(index: number, id: string): void {
  const s = padState(index);
  s.id = id;
  s.level = 1;
}
export function collect(index: number): number {
  const s = padState(index);
  const amount = Math.floor(s.store);
  const overflow = addItem(workshop(), 'coin', amount);
  s.store -= amount - overflow;
  return amount - overflow;
}
export function upgrade(index: number): boolean {
  const s = padState(index);
  if (
    !s.id ||
    s.level >= product(s.id).maxLevel ||
    !removeItem(workshop(), 'coin', upgradePrice(s.id, s.level))
  )
    return false;
  s.level += 1;
  return true;
}
export function equipment(index: number, kind: 'collector' | 'guard'): boolean {
  const s = padState(index);
  const price = kind === 'collector' ? settings.collectorPrice : settings.guardPrice;
  if (!s.id || s[kind] || !removeItem(workshop(), 'coin', price)) return false;
  s[kind] = true;
  return true;
}
export function resetPads(): void {
  for (let i = 0; i < padNames.length; i++) {
    const s = padState(i);
    s.id = '';
    s.level = 0;
    s.store = 0;
    s.clock = 0;
    s.collector = false;
    s.guard = false;
  }
}
export function rebirth(): boolean {
  if (coins() < settings.rebirthTarget || !applyEffect(workshop(), 'workshop.rebirth'))
    return false;
  removeItem(workshop(), 'coin', coins());
  addItem(workshop(), 'coin', settings.startingCoins);
  resetPads();
  state().rebirths += 1;
  state().target = -1;
  return true;
}
export function incomePerSecond(): number {
  let income = 0;
  for (let i = 0; i < padNames.length; i++) {
    const s = padState(i);
    if (s.id) income += (output(s.id, s.level) * multiplier()) / cycle(s.id, s.level);
  }
  return income;
}
/** Offline output pays directly into the coin stack, without rival visits. */
export function offline(now: number): number {
  const s = state();
  const elapsed = Math.min(settings.offlineCap, Math.max(0, (now - s.lastSave) / 1000));
  const earned = Math.floor(elapsed * incomePerSecond());
  s.away = earned - addItem(workshop(), 'coin', earned);
  s.lastSave = Math.max(s.lastSave, now);
  return s.away;
}
