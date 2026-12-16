import { addItem, removeItem, setAttributeBase } from 'gameable';
import { padNames } from './content';
import { coins, padState, placeProducer, state, workshop } from './economy';
import { readSave, SAVE_VERSION, type SaveRecord } from './saveRecord';

const record: SaveRecord = {
  saveVersion: SAVE_VERSION,
  lastSave: 0,
  coins: 0,
  rebirths: 0,
  stolen: 0,
  placed: Object.fromEntries(
    padNames.map((_name, i) => [
      i,
      {
        id: '',
        level: 0,
        store: 0,
        clock: 0,
        collector: false,
        guard: false,
      },
    ]),
  ),
};
let loaded = false;
export function resetSave(): void {
  loaded = false;
}
export function closeSaveLoading(): void {
  loaded = true;
}
/** Reuse the record and pad objects; HUD serialization transports game data to the page. */
export function buildSave(): SaveRecord {
  record.coins = coins();
  record.lastSave = state().lastSave;
  record.rebirths = state().rebirths;
  record.stolen = state().stolen;
  for (let i = 0; i < padNames.length; i++) Object.assign(record.placed[i], padState(i));
  return record;
}
/** Level loading creates pads and their host bodies; apply purchases using the same placement helper. */
export function applySave(raw: string): boolean {
  if (loaded) return false;
  loaded = true;
  const saved = readSave(raw);
  if (!saved) return false;
  removeItem(workshop(), 'coin', coins());
  addItem(workshop(), 'coin', saved.coins);
  state().rebirths = saved.rebirths;
  state().lastSave = saved.lastSave;
  state().stolen = saved.stolen;
  setAttributeBase(workshop(), 'income', 1 + saved.rebirths);
  for (let i = 0; i < padNames.length; i++) {
    const p = saved.placed[i];
    if (p.id) placeProducer(i, p.id);
    Object.assign(padState(i), p);
  }
  return true;
}
