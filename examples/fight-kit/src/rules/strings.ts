// Strings (Fight Lab's): quick presses in a rhythm chain hits together. One table: each string's keys, the moves
// they play, the fighting style it belongs to, and what its last hit does. A fighter has the strings of its own
// styles and everyone's basics.
//
// The rules (fighter.ts): the next key links while the last hit is out (from the moment it meets the other) or up to
// LINK_GRACE frames after it ends; a press up to 14 frames early is kept. On a hit every link lands (the other still
// reels when the next one arrives); on a block the string goes on; a miss ends it. The last hit of a string whose every
// hit landed does 25% more and its own effect; blocked, it leaves the one who threw it open, unless it breaks the guard.
import { MOVES } from './moves';

/** the styles of the fight pack a string belongs to */
export type FightStyle = 'boxing' | 'mma' | 'wrestling' | 'kickboxing' | 'kungfu';

/**
 * A key of a string: a button (P punch, K kick, S special, PK punch and kick together), after a direction held (f toward
 * the other, b away, d down, u up) or none (any direction); `a` before it, thrown in the air; `!` after it, with the power
 * key held.
 */
export type Key = string;

export interface StringDef {
  id: string;
  name: string;
  /** the styles it belongs to; 'all': every fighter's */
  styles: FightStyle[] | 'all';
  keys: Key[];
  /** the move each key plays ('@kick': the kick for the direction held; '@special': the special for the direction held) */
  moves: string[];
  /** what its last hit does on top of the 25% when every hit before it landed: knocks down ('high': a high one only) */
  knockdown?: true | 'high';
  /** its last hit blocked opens the guard (the blocker can do nothing for GUARD_BREAK frames) */
  guardBreak?: boolean;
  ends: string;
  hint: string;
}

/** frames after a move ends (or a jump lands) in which a string's next key still links: 0.1 s */
export const LINK_GRACE = 6;
/** a press this many frames early is kept for the link (0.23 s) */
export const LINK_EARLY = 14;
/** the last hit of a string whose hits all landed: this much more damage */
export const FINISH_BONUS = 1.25;
/** a guard broken by a string's last hit: frames the blocker stands open (0.4 s) */
export const GUARD_BREAK = 24;
/** a kick linked into a string starts from the knee up: up to this many frames of its wind-up left out (0.2 s) */
export const KICK_LINK_SKIP = 12;
/** the most a string's next hit steps in after the one it pushed (m) */
export const LINK_STEP_MAX = 0.6;
/** a link that carries itself in (a lunge) goes no further than the distance to make up and this (m) */
export const LINK_TRAVEL_ROOM = 0.3;
/** a string's knockdown: the body thrown back onto the canvas (m/s away and up) */
export const KNOCKDOWN = { x: 2.4, y: 3.2, spin: 0.5 };

export const STRINGS: StringDef[] = [
  // ---------------------------------------------------------------- every fighter
  { id: 'onetwohook', name: 'One-two-hook', styles: 'all', keys: ['P', 'P', 'P'], moves: ['jab', 'cross', 'hook'], ends: 'the head turned, +25%', hint: 'three punches' },
  { id: 'onetwokick', name: 'One-two-kick', styles: 'all', keys: ['P', 'P', 'K'], moves: ['jab', 'cross', '@kick'], knockdown: 'high', ends: 'knockdown (head kick)', hint: 'two punches, then a kick' },
  { id: 'jabelbow', name: 'Jab-elbow', styles: 'all', keys: ['P', 'fP'], moves: ['jab', 'jabelbow'], guardBreak: true, ends: 'guard break', hint: 'a jab, then forward' },
  { id: 'onetwospecial', name: 'One-two-special', styles: 'all', keys: ['P', 'P', 'S'], moves: ['jab', 'cross', '@special'], knockdown: true, ends: 'knockdown', hint: 'two punches, then your special' },
  // the third punch with the power key held: its power version (the power strikes); a power strike ends a string
  { id: 'onetwopower', name: 'One-two-power', styles: 'all', keys: ['P', 'P', 'P!'], moves: ['jab', 'cross', 'powerhook'], knockdown: true, guardBreak: true, ends: 'knockdown; blocked, a guard break', hint: 'two punches, then a power punch' },
  // ---------------------------------------------------------------- boxing
  { id: 'downup', name: 'Downstairs, upstairs', styles: ['boxing'], keys: ['bP', 'P'], moves: ['bodyhook', 'hook'], ends: '+25%, the head turned', hint: 'to the body, then the head' },
  { id: 'onetwouppercut', name: 'One-two-uppercut', styles: ['boxing'], keys: ['P', 'P', 'dP'], moves: ['jab', 'cross', 'leaduppercut'], ends: '+25%; with power, a launch', hint: 'two punches, then up from below' },
  { id: 'headbody', name: 'Head, then body', styles: ['boxing'], keys: ['P', 'P', 'bP', 'bP'], moves: ['jab', 'cross', 'bodyjab', 'bodycross'], guardBreak: true, ends: 'guard break', hint: 'two to the head, two to the body' },
  // ---------------------------------------------------------------- MMA
  { id: 'onetwoshoot', name: 'One-two-shoot', styles: ['mma', 'wrestling'], keys: ['P', 'P', 'PK'], moves: ['jab', 'cross', 'tackle'], ends: 'takedown (no block stops it)', hint: 'two punches, then shoot for the legs' },
  { id: 'elbowcut', name: 'Elbow, uppercut', styles: ['mma'], keys: ['fP', 'P'], moves: ['elbow', 'risingcut'], ends: 'launch', hint: 'an elbow, then up the middle' },
  { id: 'clinchknees', name: 'Clinch knees', styles: ['mma', 'kungfu'], keys: ['K', 'K', 'K'], moves: ['knee', 'clinchknee', 'clinchknee3'], knockdown: true, ends: 'knockdown', hint: 'from close, knees' },
  { id: 'kneecut', name: 'Knees to uppercut', styles: ['mma'], keys: ['K', 'K', 'dP'], moves: ['knee', 'clinchknee', 'kneecut'], ends: 'launch', hint: 'from close, knees, then up from below' },
  // ---------------------------------------------------------------- kicks
  { id: 'lowhigh', name: 'Low, high', styles: ['kungfu', 'kickboxing'], keys: ['dK', 'uK'], moves: ['lowkick', 'snapkick'], knockdown: true, ends: 'knockdown', hint: 'a low kick, then high' },
  { id: 'threekicks', name: 'Three kicks', styles: ['kungfu'], keys: ['K', 'fK', 'uK'], moves: ['leadround', 'teep', 'snapkick'], knockdown: true, ends: 'knockdown', hint: 'three kicks, rising' },
  // ---------------------------------------------------------------- found by playing
  { id: 'jumpin', name: 'Jump-in', styles: 'all', keys: ['aP', 'P', 'P'], moves: ['jumppunch', 'jab', 'cross'], ends: '+25%', hint: 'from a jump, onto the landing' },
  { id: 'jumpinkick', name: 'Jump-in', styles: 'all', keys: ['aK', 'dP'], moves: ['jumpkick', 'leaduppercut'], ends: '+25%; with power, a launch', hint: 'from a jump, onto the landing' },
];

/** a place in a fighter's strings: the move played to get here, the keys on from here, the strings that end here */
export interface StrNode {
  move: string;
  next: Map<Key, StrNode>;
  /** the string this node is the last hit of */
  end: StringDef | null;
  /** how many hits in to here */
  depth: number;
}

export interface StringTree {
  /** the first move of each string (as a press from the guard, or in the air, plays it) */
  root: Map<string, StrNode>;
  strings: StringDef[];
}

/** a move the table names exists (the power strikes' moves come with them) */
const playable = (s: StringDef): boolean => s.moves.every((m) => m.startsWith('@') || MOVES[m] !== undefined);

const trees = new Map<string, StringTree>();

/** the strings of these styles and everyone's, as a tree of keys (built once the moves are in) */
export function stringsFor(styles: readonly FightStyle[]): StringTree {
  const k = [...styles].sort().join(',');
  let t = trees.get(k);
  if (t) return t;
  const strings = STRINGS.filter((s) => playable(s) && (s.styles === 'all' || s.styles.some((x) => styles.includes(x))));
  t = { root: new Map(), strings };
  const node = (move: string, depth: number): StrNode => ({ move, next: new Map(), end: null, depth });
  for (const s of strings) {
    let n: StrNode = t.root.get(s.moves[0]) ?? node(s.moves[0], 1);
    t.root.set(s.moves[0], n);
    for (let i = 1; i < s.moves.length; i++) {
      let c: StrNode | undefined = n.next.get(s.keys[i]);
      if (!c) n.next.set(s.keys[i], (c = node(s.moves[i], i + 1)));
      else if (c.move !== s.moves[i]) throw new Error(`strings: ${s.id} plays ${s.moves[i]} where another plays ${c.move}`);
      n = c;
    }
    n.end = s;
  }
  trees.set(k, t);
  return t;
}

/** the trees forgotten (the moves changed) */
export function clearStrings(): void {
  trees.clear();
}
