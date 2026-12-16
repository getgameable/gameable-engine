// Every move, from the fight pack as the host hands it over (the `fight-set` event: the pack's fight block, JSON):
// its timing in frames (60 a second), what it does on a hit and on a block, where it is aimed. The contact frame sits
// at `startup`: the first frame that can hit. A fighter's own speed stretches the startup and recovery (the heavy
// fighter is slower). The game keeps no table of its own.

export type Level = 'high' | 'mid' | 'low' | 'overhead';
/** the striking part: hands, feet, knees, elbows */
export type Limb = 'lh' | 'rh' | 'lf' | 'rf' | 'lk' | 'rk' | 'le' | 're';
export type Btn = 'P' | 'K' | 'B' | 'S';

/** a move as the game plays it: the pack's strike, as the pack wrote it */
export interface Move {
  id: string;
  name: string;
  /** frames at 60 a second: the wind-up, the hitting frames, the recovery; `total` their sum */
  startup: number;
  active: number;
  recovery: number;
  total: number;
  damage: number;
  hitstun: number;
  blockstun: number;
  level: Level;
  limb: Limb;
  /** the striking part's reach radius, metres */
  radius: number;
  /** how far the one hit slides back, metres, on a hit and on a block */
  push: number;
  pushBlock: number;
  /** the impact freeze, frames */
  hitstop: number;
  /** 0 to 1: the size of the reaction, the shake and the sound */
  strength: number;
  /** into the rag-doll: speed away and up, metres a second, and a spin */
  launch?: { x: number; y: number; spin?: number };
  sweep?: boolean;
  /** thrown from the crouch; thrown in the air */
  crouch?: boolean;
  air?: boolean;
  /** forward travel, metres, between frames */
  travel?: { from: number; to: number; dx: number; dy?: number }[];
  /** how close the bodies come while it is thrown (each body's share, metres at scale 1) */
  close?: number;
  special?: boolean;
  /** frames that take a hit without flinching */
  armor?: [number, number];
  aim?: string;
  aimWeight?: number;
  reachMax?: number;
  /** a kick whose standing foot stays down; the legs pedal (a bicycle kick) */
  plant?: boolean;
  pedal?: { rate: number; hits: number; gap: number };
  /** thrown in the air: the flight it sets as it starts, metres a second forward and up */
  airBoost?: { x: number; y: number };
  /** a throw, not a strike (the takedown): not played here */
  grab?: unknown;
  /** a power strike: slower, stronger, open to a counter while it recovers too */
  power?: boolean;
  /** the id of its power version (the power button held), when it has one */
  powerOf?: string;
  /** the styles it belongs to; empty: every fighter's */
  styles: string[];
}

/** a take of the set: its name and its length (a window of it is played by its seconds) */
export interface TakeInfo {
  name: string;
  frames: number;
  fps: number;
}

/** the moves, by id: filled from the fight set when the host hands it over; empty before */
export const MOVES: Record<string, Move> = {};
/** each quick strike's power version (the power button held), from the pack; a power strike is its own */
export const POWER: Record<string, string> = {};
/** the set's takes by name */
export const TAKES: Record<string, TakeInfo> = {};

/**
 * The fight set's block as the game's moves.
 *
 * @param json The pack's fight block as the host hands it over.
 * @returns How many moves it has.
 */
export function setFightMoves(json: string): number {
  for (const k of Object.keys(MOVES)) delete MOVES[k];
  for (const k of Object.keys(POWER)) delete POWER[k];
  for (const k of Object.keys(TAKES)) delete TAKES[k];
  const block = JSON.parse(json) as { strikes?: unknown[]; takes?: TakeInfo[] };
  for (const raw of block.strikes ?? []) {
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string') continue;
    const m = { ...(r as unknown as Move) };
    m.total = m.startup + m.active + m.recovery;
    m.styles = Array.isArray(r.styles) ? (r.styles as string[]) : [];
    // the pack writes a quick strike's power version as `power: "<id>"` and a power strike as `power: true`
    if (typeof r.power === 'string') {
      m.powerOf = r.power;
      delete m.power;
      POWER[m.id] = r.power;
    } else m.power = r.power === true;
    MOVES[m.id] = m;
  }
  for (const t of block.takes ?? []) TAKES[t.name] = t;
  return Object.keys(MOVES).length;
}

/** the move thrown for this one with the power button held */
export function powerOf(id: string): string {
  return POWER[id] ?? id;
}

/** a take's length in seconds (0 when the set has it not) */
export function takeSeconds(name: string): number {
  const t = TAKES[name];
  return t !== undefined && t.fps > 0 ? t.frames / t.fps : 0;
}
