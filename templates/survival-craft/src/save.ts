/** Versioned game data only; no engine snapshots or entity ids cross visits. */
export const SAVE_VERSION = 1;
export const SAVE_KEY = 'survival-craft:saveVersion:1';
export interface CampSave {
  saveVersion: 1;
  night: number;
  phase: 'day' | 'dusk' | 'night';
  phaseElapsed: number;
  won: boolean;
  downed: boolean;
  deaths: number;
  fire: boolean;
  fuel: number;
  stats: number[];
  items: number[];
  player: number[];
  placed: number[][];
  nodes: { name: string; hp: number; remaining: number }[];
  creatures: { position: number[]; attack: number }[];
  spawned: number;
}
interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const nodeNames = ['tree', 'rock', 'bush', 'tree2', 'rock2', 'bush2'];
function number(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
}
function position(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100)
  );
}
/** Reject the whole record before applying any gameplay changes. */
export function parseSave(raw: string): CampSave | null {
  try {
    const s = JSON.parse(raw) as CampSave;
    if (
      !s ||
      s.saveVersion !== SAVE_VERSION ||
      !Number.isInteger(s.night) ||
      !number(s.night, 1000) ||
      s.night < 1 ||
      !['day', 'dusk', 'night'].includes(s.phase) ||
      !number(s.phaseElapsed, 86400) ||
      !number(s.fuel, 1000000) ||
      !number(s.deaths, 1000000) ||
      !Number.isInteger(s.deaths) ||
      ![s.won, s.downed, s.fire].every((v) => typeof v === 'boolean') ||
      !Array.isArray(s.stats) ||
      s.stats.length !== 3 ||
      !s.stats.every((v) => number(v, 100)) ||
      !Array.isArray(s.items) ||
      s.items.length !== 7 ||
      !s.items.every((v) => number(v, 15984) && Number.isInteger(v)) ||
      !position(s.player) ||
      !Array.isArray(s.placed) ||
      s.placed.length > 48 ||
      !s.placed.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every((n) => typeof n === 'number' && Number.isFinite(n) && n % 2 === 0) &&
          p[0] * p[0] + p[1] * p[1] >= 16 &&
          p[0] * p[0] + p[1] * p[1] <= 64,
      ) ||
      new Set(s.placed.map((p) => p.join(':'))).size !== s.placed.length ||
      !Array.isArray(s.nodes) ||
      s.nodes.length !== nodeNames.length ||
      !s.nodes.every(
        (n, i) =>
          n &&
          n.name === nodeNames[i] &&
          Number.isInteger(n.hp) &&
          number(n.hp, n.name.startsWith('tree') ? 3 : n.name.startsWith('rock') ? 4 : 2) &&
          number(n.remaining, 40) &&
          (n.hp === 0 ? n.remaining > 0 : n.remaining === 0),
      ) ||
      !Array.isArray(s.creatures) ||
      s.creatures.length > 4 ||
      !s.creatures.every((c) => c && position(c.position) && number(c.attack, 1)) ||
      !Number.isInteger(s.spawned) ||
      !number(s.spawned, 4) ||
      s.creatures.length > s.spawned ||
      (s.phase !== 'night' && s.creatures.length > 0) ||
      (s.downed && s.stats[0] !== 0) ||
      (!s.fire && s.fuel !== 0)
    )
      return null;
    return s;
  } catch {
    return null;
  }
}
export function loadSave(storage: Store): CampSave | null {
  try {
    return parseSave(storage.getItem(SAVE_KEY) ?? '');
  } catch {
    return null;
  }
}
export function storeSave(raw: string, storage: Store): boolean {
  if (!parseSave(raw)) return false;
  try {
    storage.setItem(SAVE_KEY, raw);
    return true;
  } catch {
    return false;
  }
}
