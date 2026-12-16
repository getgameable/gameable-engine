/**
 * What a compiled game was compiled with, and the guard that keeps the host to it.
 *
 * The lists of the contract grow: a new kind of world event, a new kind of asset, a new
 * event altogether. A game compiled before a case existed has no number for it, and jco's
 * generated code throws on the way in (`"broken" is not one of the cases of
 * world-event-kind`), which ends the game. The contract has no place where a game says
 * what it was compiled with, but its transpiled module does carry it: the code that writes
 * each value into the game's memory is a `switch` over exactly the cases the game has.
 * `guestKinds` reads those cases from the module's own text, and `createGuestGuard` leaves
 * out what the game cannot take, saying so once.
 *
 * Only what the host hands the game is guarded. What the game hands the host cannot be a
 * case the game was compiled without.
 */
import type { AssetDesc, Contact, GameEvent, HostFrameInput } from '@gameable/sdk';

/** The lists whose values the host hands a game: `event` is the kinds of event, the others are WIT enums. */
export type HandedList =
  | 'event'
  | 'asset-kind'
  | 'contact-phase'
  | 'expression-space'
  | 'conversation-event-kind'
  | 'cutscene-event-kind'
  | 'motion-event-kind'
  | 'world-event-kind'
  | 'ui-event-kind'
  | 'start-reason';

/**
 * The cases each list had when it first shipped: what every compiled game is sure to have.
 * A game whose own list cannot be read is handed these and no later ones. Never add to
 * these lists: a case added to the contract is new, and the game's own module says whether
 * the game has it.
 */
export const FIRST_CASES: Readonly<Record<HandedList, readonly string[]>> = {
  'start-reason': ['player', 'capture', 'playtest'],
  event: ['asset-loaded', 'character-ready', 'sound-ended', 'anim-event', 'resized'],
  'asset-kind': ['splat', 'gltf', 'character', 'audio', 'collider', 'data'],
  'contact-phase': ['begin', 'stay', 'end'],
  'expression-space': ['arkit52', 'gnm', 'gnm68'],
  'conversation-event-kind': ['input', 'status', 'subtitle', 'error', 'story'],
  'cutscene-event-kind': ['ended', 'skipped', 'failed'],
  'motion-event-kind': ['ready', 'arrived', 'started', 'contact', 'release', 'landed', 'done', 'failed', 'limited'],
  'world-event-kind': ['loaded', 'hit', 'moved', 'unloaded'],
  'ui-event-kind': ['click', 'drag-start', 'drop', 'drag-cancel', 'focus', 'blur', 'change', 'submit'],
};

/**
 * Which field of which event carries a value of which list. A new event with such a field,
 * or a new such field, is added here; `guest-kinds.test.ts` reads the WIT and fails until
 * it is.
 */
export const EVENT_LISTS: Readonly<Record<string, readonly (readonly [string, HandedList])[]>> = {
  'character-ready': [['space', 'expression-space']],
  'conversation-event': [['kind', 'conversation-event-kind']],
  'cutscene-event': [['kind', 'cutscene-event-kind']],
  'motion-event': [['kind', 'motion-event-kind']],
  'world-event': [['kind', 'world-event-kind']],
  ui: [['kind', 'ui-event-kind']],
  start: [['reason', 'start-reason']],
};

/** How each list is named in the text jco writes: the line it throws for a case the game does not have. */
const THROWN: readonly (readonly [HandedList, RegExp])[] = [
  ['start-reason', /is not one of the cases of start-reason\b(?!-)/g],
  ['event', /specified for \\?`Event\\?`/g],
  ['asset-kind', /is not one of the cases of asset-kind\b(?!-)/g],
  ['contact-phase', /is not one of the cases of contact-phase\b(?!-)/g],
  ['expression-space', /is not one of the cases of expression-space\b(?!-)/g],
  ['conversation-event-kind', /is not one of the cases of conversation-event-kind\b(?!-)/g],
  ['cutscene-event-kind', /is not one of the cases of cutscene-event-kind\b(?!-)/g],
  ['motion-event-kind', /is not one of the cases of motion-event-kind\b(?!-)/g],
  ['world-event-kind', /is not one of the cases of world-event-kind\b(?!-)/g],
  ['ui-event-kind', /is not one of the cases of ui-event-kind\b(?!-)/g],
];

/** How far back from a thrown line its `switch` is looked for, in characters. */
const REACH = 400_000;

/**
 * The end of a string that starts at `at`.
 *
 * @param source The module's text.
 * @param at Where the opening quote is.
 * @returns The place after the closing quote, or -1 when it does not close.
 */
function afterString(source: string, at: number): number {
  const quote = source[at];
  let i = at + 1;
  while (i < source.length) {
    const c = source[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === quote) return i + 1;
    if (quote !== '`' && c === '\n') return -1;
    if (quote === '`' && c === '$' && source[i + 1] === '{') {
      i = afterBlock(source, i + 1, null);
      if (i < 0) return -1;
      continue;
    }
    i += 1;
  }
  return -1;
}

/**
 * Walk a `{ ... }` block to its end, noting the `case 'name':` labels that stand directly in it.
 *
 * @param source The module's text.
 * @param open Where the block's `{` is.
 * @param cases The labels found, in order; null to walk only.
 * @returns The place after the block's `}`, or -1 when it does not close.
 */
function afterBlock(source: string, open: number, cases: string[] | null): number {
  let depth = 1;
  let afterCase = false;
  let label: string | null = null;
  let i = open + 1;
  while (i < source.length) {
    const c = source[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = afterString(source, i);
      if (end < 0) return -1;
      label = depth === 1 && afterCase ? source.slice(i + 1, end - 1) : null;
      afterCase = false;
      i = end;
      continue;
    }
    if (c === '/' && source[i + 1] === '/') {
      const line = source.indexOf('\n', i);
      if (line < 0) return -1;
      i = line + 1;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close < 0) return -1;
      i = close + 2;
      continue;
    }
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
      i += 1;
      continue;
    }
    if (c === ':' && label !== null) {
      if (cases !== null && /^[a-z0-9-]+$/.test(label)) cases.push(label);
    } else if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    } else if (
      depth === 1 &&
      source.startsWith('case', i) &&
      !/[\w$]/.test(source[i - 1] ?? '') &&
      !/[\w$]/.test(source[i + 4] ?? '')
    ) {
      label = null;
      afterCase = true;
      i += 4;
      continue;
    }
    label = null;
    afterCase = false;
    i += 1;
  }
  return -1;
}

/**
 * The cases of the `switch` a place in the text stands in.
 *
 * @param source The module's text.
 * @param at A place inside the `switch`: the line it throws.
 * @returns The labels of the innermost `switch` round that place, or null when none is found.
 */
function casesRound(source: string, at: number): string[] | null {
  let from = at;
  for (;;) {
    const start = source.lastIndexOf('switch', from - 1);
    if (start < 0 || at - start > REACH) return null;
    from = start;
    // `switch (what) {`: the head, then the block.
    let i = start + 6;
    while (source[i] === ' ') i += 1;
    if (source[i] !== '(') continue;
    let round = 1;
    i += 1;
    while (i < at && round > 0) {
      const c = source[i];
      if (c === "'" || c === '"' || c === '`') {
        const end = afterString(source, i);
        if (end < 0) break;
        i = end;
        continue;
      }
      if (c === '(') round += 1;
      else if (c === ')') round -= 1;
      i += 1;
    }
    if (round !== 0) continue;
    while (source[i] === ' ' || source[i] === '\n' || source[i] === '\r') i += 1;
    if (source[i] !== '{' || i > at) continue;
    const cases: string[] = [];
    if (afterBlock(source, i, cases) > at) return cases;
  }
}

/** What a compiled game can be handed. */
export interface GuestKinds {
  /**
   * @param list The list.
   * @param value One of its cases, as the host names it.
   * @returns True when the game was compiled with that case.
   */
  has(list: HandedList, value: string): boolean;
  /** The lists read from the game's own module. The others stand on {@link FIRST_CASES}. */
  readonly read: readonly HandedList[];
}

/**
 * Read what a compiled game was compiled with from its transpiled module's text.
 *
 * A list the text does not show (a module some other tool made, a bundler that rewrote
 * it) stands on its first cases: the game is then handed nothing newer, and lives.
 *
 * @param source The text of the module's `instantiate`, as `Function.prototype.toString` gives it.
 * @returns The cases of each list.
 *
 * @example
 * ```ts
 * import { guestKinds } from './guest-kinds';
 *
 * const mod = (await import('./guest/game.js')) as { instantiate: () => unknown };
 * const kinds = guestKinds(Function.prototype.toString.call(mod.instantiate));
 * console.log(kinds.has('world-event-kind', 'broken'));
 * ```
 */
export function guestKinds(source: string): GuestKinds {
  const lists = new Map<HandedList, ReadonlySet<string>>();
  for (const [list, thrown] of THROWN) {
    let found: Set<string> | null = null;
    thrown.lastIndex = 0;
    for (let hit = thrown.exec(source); hit !== null; hit = thrown.exec(source)) {
      const cases = casesRound(source, hit.index);
      if (cases === null || cases.length === 0) continue;
      // The same list written in at more than one place: what every place has.
      const all: Set<string> = found === null ? new Set(cases) : new Set();
      if (found !== null) for (const one of cases) if (found.has(one)) all.add(one);
      found = all;
    }
    if (found !== null) lists.set(list, found);
  }
  const first = new Map<HandedList, ReadonlySet<string>>();
  for (const [list] of THROWN) first.set(list, new Set(FIRST_CASES[list]));
  return {
    has: (list, value) => (lists.get(list) ?? first.get(list))?.has(value) === true,
    read: [...lists.keys()],
  };
}

/** The guard between the host and one compiled game. */
export interface GuestGuard {
  /**
   * Leave out of a tick's input what the game cannot take.
   *
   * @param input The frame input; its `events` and `contacts` are replaced when something is left out.
   * @returns The same record.
   */
  input(input: HostFrameInput): HostFrameInput;
  /**
   * @param desc What the host answers for an asset.
   * @returns The same, or `undefined` for an asset of a kind the game cannot take.
   */
  asset(desc: AssetDesc | undefined): AssetDesc | undefined;
}

/**
 * Keep a compiled game from being handed a case it was compiled without.
 *
 * An event, a contact or an asset the game has no number for is left out, and the host is
 * told once for each case. In a tick where nothing is left out, nothing is allocated and
 * the input is handed on as it came.
 *
 * @param kinds What the game was compiled with.
 * @param warn Where the one line for each case goes.
 * @returns The guard.
 *
 * @example
 * ```ts
 * import { createGuestGuard, guestKinds } from './guest-kinds';
 *
 * const guard = createGuestGuard(guestKinds(source), (line) => console.warn(line));
 * const out = guest.tick(guard.input(input));
 * ```
 */
export function createGuestGuard(kinds: GuestKinds, warn: (line: string) => void): GuestGuard {
  const told = new Map<HandedList, Set<string>>();
  const events: GameEvent[] = [];
  const contacts: Contact[] = [];

  /**
   * Whether the game has a case; the first time it has not, the host is told.
   *
   * @param list The list.
   * @param value The case.
   * @returns True when the game can take it.
   */
  const takes = (list: HandedList, value: string): boolean => {
    if (kinds.has(list, value)) return true;
    let said = told.get(list);
    if (said === undefined) {
      said = new Set();
      told.set(list, said);
    }
    if (!said.has(value)) {
      said.add(value);
      const what = list === 'event' ? `"${value}" events` : `${list} "${value}"`;
      const why = kinds.read.includes(list)
        ? 'it was compiled before that existed'
        : 'what it was compiled with could not be read, so it gets the first kinds only';
      warn(`this compiled game does not take ${what} (${why}): not delivered to it`);
    }
    return false;
  };

  /**
   * @param event One event.
   * @returns True when the game can take it.
   */
  const fits = (event: GameEvent): boolean => {
    if (!takes('event', event.tag)) return false;
    const fields = EVENT_LISTS[event.tag] as (typeof EVENT_LISTS)[string] | undefined;
    if (fields === undefined) return true;
    const val = event.val as unknown as Record<string, unknown>;
    for (let i = 0; i < fields.length; i += 1) {
      const value = val[fields[i][0]];
      if (typeof value === 'string' && !takes(fields[i][1], value)) return false;
    }
    return true;
  };

  return {
    input(input) {
      const given = input.events;
      for (let i = 0; i < given.length; i += 1) {
        if (fits(given[i])) continue;
        events.length = 0;
        for (let k = 0; k < given.length; k += 1)
          if (k < i || fits(given[k])) events.push(given[k]);
        input.events = events;
        break;
      }
      const touched = input.contacts;
      for (let i = 0; i < touched.length; i += 1) {
        if (takes('contact-phase', touched[i].phase)) continue;
        contacts.length = 0;
        for (let k = 0; k < touched.length; k += 1) {
          if (takes('contact-phase', touched[k].phase)) contacts.push(touched[k]);
        }
        input.contacts = contacts;
        break;
      }
      return input;
    },
    asset(desc) {
      return desc === undefined || takes('asset-kind', desc.kind) ? desc : undefined;
    },
  };
}
