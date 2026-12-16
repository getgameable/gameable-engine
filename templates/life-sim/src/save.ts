/** Versioned game data shared by the guest and the page; no engine snapshots. */
import type { RngState, Vec3 } from 'gameable';
import type { LifeState } from './state';
import { validSave } from './saveValidation';
export const SAVE_VERSION = 2;
export const SAVE_KEY = 'gameable.life-sim.saveVersion.2';
export interface SavedPlace {
  name: string;
  position: Vec3;
  props: {
    activity: string;
    prompt: string;
    range: number;
    facingDegrees: number;
    action: string;
    once: boolean;
    enabled: boolean;
    asset?: string;
  };
}
export interface LifeSave {
  saveVersion: typeof SAVE_VERSION;
  days: number;
  actionsPerMoment: number;
  life: LifeState;
  needs: { mood: number; energy: number; hunger: number };
  coins: number;
  rng: RngState;
  hero: Vec3;
  neighbours: { id: string; position: Vec3 }[];
  places: SavedPlace[];
}
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export function parseSave(value: unknown): LifeSave | null {
  return validSave(value) ? value : null;
}
export function loadSave(storage: SaveStorage): LifeSave | null {
  try {
    const text = storage.getItem(SAVE_KEY);
    return text ? parseSave(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}
export function writeSave(storage: SaveStorage, record: LifeSave): boolean {
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}
