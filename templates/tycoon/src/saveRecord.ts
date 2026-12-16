import { cycle, padNames, product, settings } from './content';
import type { PadState } from './economy';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'gameable.tycoon.saveVersion.1';
export interface SaveRecord {
  saveVersion: number;
  lastSave: number;
  coins: number;
  rebirths: number;
  stolen: number;
  placed: Record<string, PadState>;
}
function bounded(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
}
function integer(value: unknown, max: number): value is number {
  return bounded(value, max) && Number.isInteger(value);
}
function validPad(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const p = value as PadState;
  if (typeof p.collector !== 'boolean' || typeof p.guard !== 'boolean') return false;
  if (!p.id)
    return (
      p.id === '' && p.level === 0 && p.store === 0 && p.clock === 0 && !p.collector && !p.guard
    );
  return (
    typeof p.id === 'string' &&
    !!product(p.id) &&
    integer(p.level, product(p.id).maxLevel) &&
    p.level >= 1 &&
    bounded(p.store, settings.capacity) &&
    bounded(p.clock, cycle(p.id, p.level))
  );
}
/** Validate the whole record before any game state changes. Old snapshots start fresh. */
export function readSave(raw: string | null): SaveRecord | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as SaveRecord | null;
    if (
      !s ||
      s.saveVersion !== SAVE_VERSION ||
      !bounded(s.lastSave, Number.MAX_SAFE_INTEGER) ||
      !integer(s.coins, 65535) ||
      !integer(s.rebirths, Number.MAX_SAFE_INTEGER - 1) ||
      !integer(s.stolen, Number.MAX_SAFE_INTEGER) ||
      !s.placed ||
      typeof s.placed !== 'object' ||
      Array.isArray(s.placed) ||
      Object.keys(s.placed).length !== padNames.length ||
      !padNames.every((_name, i) => validPad(s.placed[i]))
    )
      return null;
    return s;
  } catch {
    return null;
  }
}
