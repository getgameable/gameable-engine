/**
 * The day's rules: one authoritative state and the small language the script speaks.
 *
 * Pure: no engine, no DOM, no clock. The script (`script.json`) holds every line, choice, condition and effect;
 * this file reads conditions (`"nigelTrust>=2"`, `"arrival=samples"`, `"!warningUsed"`), applies effects once
 * (`set`, `add`, `task`, `know`, `event`), keeps the notebook and decides the ending. `day.ts` runs the scenes.
 */
import script from './script.json';

/** Everyone in the day. */
export type Who = 'saskia' | 'meg' | 'granny' | 'betsy' | 'jimmy' | 'nigel' | 'boss';
/** The six people Saskia works with, in the order they load after her. */
export const NPCS: readonly Who[] = ['betsy', 'meg', 'granny', 'jimmy', 'nigel', 'boss'];
/** Everyone, Saskia first. */
export const CAST: readonly Who[] = ['saskia', ...NPCS];
/** Names on screen. */
export const NAMES: Readonly<Record<Who, string>> = {
  saskia: 'Saskia',
  meg: 'Meg',
  granny: 'Granny',
  betsy: 'Betsy',
  jimmy: 'Jimmy',
  nigel: 'Nigel',
  boss: 'Boss Man',
};

/** One spoken line: who, its id (the recording's), its words. */
export type Line = readonly [Who, string, string];
/** Effects of a node or a choice. */
export interface Effects {
  set?: Record<string, string | number | boolean>;
  add?: Record<string, number>;
  task?: readonly string[];
  know?: Partial<Record<Who, readonly string[]>>;
  event?: string;
}
/** A choice in a conversation. */
export interface Choice {
  id: string;
  intent: string;
  text: string;
  if?: readonly string[];
  say: readonly Line[];
  do?: Effects;
  next?: string;
}
/** A conversation (or a single beat) of the script. */
export interface ScriptNode {
  scene: string;
  cast: readonly Who[];
  overheard?: boolean;
  say: readonly Line[];
  choices?: readonly Choice[];
  do?: Effects;
  next?: string;
  evidence?: Readonly<Record<string, Line>>;
}
/** The whole script. */
export const SCRIPT = script as unknown as { version: number; nodes: Readonly<Record<string, ScriptNode>> };

/** A flag's value. */
export type Flag = string | number | boolean;

/** The day's one state: everything a save holds. */
export interface DayState {
  /** The save's shape; bumped when it changes. */
  v: number;
  scene: string;
  phase: string;
  /** Minutes since midnight. */
  clock: number;
  suspicion: number;
  patience: number;
  flags: Record<string, Flag>;
  /** The notebook: open promises and duties, by id. */
  tasks: string[];
  /** What each person saw, heard or was told. */
  know: Partial<Record<Who, string[]>>;
  /** Nodes already played (a node plays once unless the day says again). */
  seen: string[];
  /** Effects applied, by choice key, so a double press never applies one twice. */
  applied: string[];
  /** Seconds left on the escape's clock, or the race's. */
  countdown: number;
  ending: string | null;
}

/** The save schema's version. */
export const SAVE_VERSION = 1;

/** A fresh day at 9:17. */
export function newDay(): DayState {
  return {
    v: SAVE_VERSION,
    scene: 's1',
    phase: 'car',
    clock: 9 * 60 + 17,
    suspicion: 15,
    patience: 70,
    flags: { nigelTrust: 1 },
    tasks: [],
    know: {},
    seen: [],
    applied: [],
    countdown: 0,
    ending: null,
  };
}

/** A flag, or the meters by name. */
export function valueOf(state: DayState, key: string): Flag | undefined {
  if (key === 'suspicion') return state.suspicion;
  if (key === 'patience') return state.patience;
  return state.flags[key];
}

/**
 * One condition: `key`, `!key`, `key=value`, `key!=value`, `key>=n`, `key<=n`, `key>n`, `key<n`.
 *
 * @param state The day.
 * @param clause The condition.
 * @returns Whether it holds.
 */
export function holds(state: DayState, clause: string): boolean {
  const m = /^(!?)([A-Za-z_]+)\s*(>=|<=|!=|=|>|<)?\s*(.*)$/.exec(clause.trim());
  if (!m) return false;
  const [, not, key, op, raw] = m;
  const value = valueOf(state, key);
  if (!op) {
    const truthy = value !== undefined && value !== false && value !== 0 && value !== '' && value !== 'none';
    return not ? !truthy : truthy;
  }
  const number = Number(raw);
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  switch (op) {
    case '=':
      return String(value ?? '') === raw;
    case '!=':
      return String(value ?? '') !== raw;
    case '>=':
      return n >= number;
    case '<=':
      return n <= number;
    case '>':
      return n > number;
    default:
      return n < number;
  }
}

/** Whether every condition holds. */
export function allHold(state: DayState, clauses: readonly string[] | undefined): boolean {
  return (clauses ?? []).every((c) => holds(state, c));
}

/** The meters' bounds. */
const clamp = (n: number): number => Math.max(0, Math.min(100, n));

/**
 * Apply effects once. `key` names the application (a node or a choice); a key already applied is skipped, so a
 * repeated press or a replayed frame changes nothing.
 *
 * @param state The day (changed in place).
 * @param effects What to do.
 * @param key The application's name.
 * @returns The event the effects name, for the scenes to run, or null.
 */
export function apply(state: DayState, effects: Effects | undefined, key: string): string | null {
  if (!effects || state.applied.includes(key)) return null;
  state.applied.push(key);
  for (const [k, v] of Object.entries(effects.set ?? {})) {
    if (k === 'suspicion') state.suspicion = clamp(Number(v));
    else if (k === 'patience') state.patience = clamp(Number(v));
    else state.flags[k] = v;
  }
  for (const [k, v] of Object.entries(effects.add ?? {})) {
    if (k === 'suspicion') state.suspicion = clamp(state.suspicion + v);
    else if (k === 'patience') state.patience = clamp(state.patience + v);
    else state.flags[k] = Number(state.flags[k] ?? 0) + v;
  }
  for (const t of effects.task ?? []) {
    const id = t.slice(1);
    if (t.startsWith('+') && !state.tasks.includes(id)) state.tasks.push(id);
    if (t.startsWith('-')) state.tasks = state.tasks.filter((x) => x !== id);
  }
  for (const [who, facts] of Object.entries(effects.know ?? {})) {
    const list = (state.know[who as Who] ??= []);
    for (const f of facts ?? []) if (!list.includes(f)) list.push(f);
  }
  return effects.event ?? null;
}

/** The notebook's words for a task. */
export function taskText(state: DayState, id: string): string {
  switch (id) {
    case 'sampleBox':
      return state.flags.boxOwner === 'saskia'
        ? 'Samples: fetch the sample box from your car and put it on the sales counter. By lunch.'
        : "Betsy's sample box: fetch it from her car and bring it to the sales counter. By lunch.";
    case 'binders':
      return 'Nigel: say sorry and help with the binders you knocked over.';
    case 'callback':
      return state.flags.dispatchChecked
        ? 'Customer: ring him back from your desk phone. Banners ship Friday.'
        : 'Customer: find his delivery date on the dispatch sheet (stockroom), then ring him back.';
    case 'apology':
      return 'Customer: apologise for promising the banners today.';
    case 'tellJimmy':
      return 'Jimmy: tell him the banners proof needs the new phone number.';
    case 'slips':
      return "Granny: sort her message slips at reception (you promised).";
    case 'log':
      return "Meg is going to read Granny's log of who came in when.";
    case 'proof':
      return 'Duty: get the banners proof approved (Jimmy, this afternoon).';
    default:
      return id;
  }
}

/** The two duties that gate a good exit. */
export function dutiesDone(state: DayState): boolean {
  return state.flags.proof === 'approved' && state.flags.callback === 'resolved';
}

/** What is still missing of the two duties, in words. */
export function dutiesMissing(state: DayState): string[] {
  const out: string[] = [];
  if (state.flags.proof !== 'approved') out.push('the banners proof approved');
  if (state.flags.callback !== 'resolved') out.push('the customer rung back');
  return out;
}

/** Coworkers on Saskia's side: Betsy, Granny, Nigel, Jimmy. */
export function friends(state: DayState): string[] {
  const out: string[] = [];
  if (state.flags.betsyFavor === 'earned' || state.flags.betsyFavor === 'used') out.push('Betsy');
  if ((state.flags.grannyFavor === 'earned' || state.flags.grannyFavor === 'used') && !state.flags.grannyCold)
    out.push('Granny');
  if (Number(state.flags.nigelTrust ?? 0) >= 2) out.push('Nigel');
  if (state.flags.jimmyMood === 'friendly') out.push('Jimmy');
  return out;
}

/** The three good endings, by the brief's priority. */
export function goodEnding(state: DayState): 'favourite' | 'legend' | 'made' {
  if (friends(state).length >= 3 && state.flags.falsePromise !== 'open') return 'favourite';
  if ((state.flags.longLunch === true || state.flags.bathroom === 'smoke') && state.suspicion < 70) return 'legend';
  return 'made';
}

/** The endings' titles. */
export const ENDINGS: Readonly<Record<string, string>> = {
  favourite: 'Office favourite, somehow',
  legend: 'Bare minimum legend',
  made: 'Made the concert',
  fired: 'Fired',
  missed: 'Missed it',
};

/** Three or four facts from the day, for the ending card: written from the state, never made up. */
export function callbacks(state: DayState): string[] {
  const f = state.flags;
  const out: string[] = [];
  const box = f.sampleBox === 'delivered';
  switch (f.arrival) {
    case 'samples':
      out.push(box ? 'You told Betsy you were fetching samples, and the samples turned up.' : 'You told Betsy you were fetching samples. No samples ever came.');
      break;
    case 'admitted':
    case 'admitted_meg':
      out.push(box ? "You admitted you were late and carried Betsy's sample box in." : 'You admitted you were late.');
      break;
    case 'front_claim':
      out.push(
        (state.know.meg ?? []).includes('lied_arrival')
          ? "You said you came in the front. Granny's log said otherwise."
          : 'You said you came in the front, and nobody checked.',
      );
      break;
    default:
      out.push('You walked in the front door at 9:18, past Meg.');
  }
  if (f.longLunch === true)
    out.push(
      f.lunchCover === 'betsy'
        ? 'Betsy covered your long lunch: "with a customer".'
        : f.lunchCover === 'nigel'
          ? 'Nigel covered your long lunch: the post office, with the banner tubes.'
          : 'Nobody covered your long lunch.',
    );
  else if (f.lunchBoundary !== undefined) out.push('Lunch with Nigel, who now knows where he stands.');
  else if (f.bgListened !== undefined || f.tonerRep !== undefined || f.grannyCold !== undefined)
    out.push('Lunch with Betsy and Granny, and a north-facing conservatory.');
  else if (f.jimmyMood !== undefined) out.push('Lunch with Jimmy and one lying font.');
  const customer =
    f.callback === 'resolved'
      ? f.falsePromise === 'fixed'
        ? 'The banners customer got a true date, Friday, and an apology.'
        : 'The banners customer got a true date: Friday.'
      : f.falsePromise === 'open'
        ? 'The banners customer is still expecting them today.'
        : 'Nobody rang the banners customer back.';
  out.push(f.proofBy === 'jimmy' ? `${customer} Jimmy fixed the proof in ten minutes.` : customer);
  const exit: string[] = [];
  if (f.permission === true) exit.push('Meg let you go (she will deny it)');
  if (f.exitHelp === 'nigel') exit.push('Nigel kept Meg busy with paper sizes');
  if (f.exitHelpBetsy === true) exit.push('Betsy set Clive Henderson on Boss Man');
  if (f.exitHelpGranny === true) exit.push("Granny wrote 'dentist'");
  if (f.exposedBy === 'nigel') exit.push('Nigel told the whole office you were leaving');
  if (exit.length > 0) out.push(`${exit.join('; ')}.`);
  return out.slice(0, 4);
}

/** The node by id (throws on a typo, so a test finds it). */
export function node(id: string): ScriptNode {
  const n = SCRIPT.nodes[id];
  if (!n) throw new Error(`no script node ${id}`);
  return n;
}

/** The choices of a node the state allows. */
export function choicesOf(state: DayState, id: string): Choice[] {
  return (node(id).choices ?? []).filter((c) => allHold(state, c.if));
}

/** The evidence lines the confrontation can use, from what Meg knows. */
export function evidenceLines(state: DayState): Line[] {
  const ev = node('confront').evidence ?? {};
  // Meg knows only what she saw, heard or was told: never by telepathy.
  const known = new Set(state.know.meg ?? []);
  return Object.entries(ev)
    .filter(([fact]) => known.has(fact))
    .map(([, line]) => line)
    .slice(0, 3);
}
