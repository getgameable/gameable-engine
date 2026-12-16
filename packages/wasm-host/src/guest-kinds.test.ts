import { readFileSync } from 'node:fs';

import type { AssetDesc, GameEvent, HostFrameInput } from '@gameable/sdk';
import { describe, expect, it } from 'vitest';

import {
  EVENT_LISTS,
  FIRST_CASES,
  createGuestGuard,
  guestKinds,
  type HandedList,
} from './guest-kinds';

// What jco writes for one enum on the way in: a `switch` over the game's cases, then the throw.
const enumIn = (name: string, cases: readonly string[]): string =>
  [
    'var val33 = v32_0;',
    'let enum33;',
    'switch (val33) {',
    ...cases.map((one, at) => `  case '${one}': {\n    enum33 = ${String(at)};\n    break;\n  }`),
    '  default: {',
    "    // A value the game doesn't have.",
    '    if ((v32_0) instanceof Error) {',
    '      console.error(v32_0);',
    '    }',
    `    throw new TypeError(\`"\${val33}" is not one of the cases of ${name}\`);`,
    '  }',
    '}',
  ].join('\n');

// A module in jco's shape: a game with these events, and these cases of each list.
const moduleOf = (
  events: readonly string[],
  lists: Partial<Record<HandedList, readonly string[]>>,
): string =>
  [
    'export function instantiate(getCoreModule, imports) {',
    "  // The game's lists, as it was compiled (it doesn't have later ones).",
    enumIn('asset-kind', lists['asset-kind'] ?? FIRST_CASES['asset-kind']),
    enumIn('contact-phase', lists['contact-phase'] ?? FIRST_CASES['contact-phase']),
    'switch (variant37.tag) {',
    ...events.map((tag, at) => {
      const fields = EVENT_LISTS[tag] as (typeof EVENT_LISTS)[string] | undefined;
      const inner = (fields ?? []).map(([, list]) =>
        enumIn(list, lists[list] ?? FIRST_CASES[list]),
      );
      return `  case '${tag}': {\n    const e = variant37.val;\n    set(base, ${String(at)});\n${inner.join('\n')}\n    break;\n  }`;
    }),
    '  default: {',
    '    throw new TypeError(`invalid variant tag value \\`${JSON.stringify(variant37.tag)}\\` (received \\`${variant37}\\`) specified for \\`Event\\``);',
    '  }',
    '}',
    '}',
  ].join('\n');

const TODAY = [
  ...FIRST_CASES.event,
  'conversation-event',
  'cutscene-event',
  'world-event',
  'motion-event',
  'ui',
  'start',
];

describe('guestKinds', () => {
  it('reads each list from the switch that writes it into the game', () => {
    const kinds = guestKinds(
      moduleOf(TODAY, {
        'world-event-kind': ['loaded', 'hit', 'moved', 'unloaded', 'joint'],
        'asset-kind': [...FIRST_CASES['asset-kind'], 'video'],
      }),
    );
    expect([...kinds.read].sort()).toEqual(Object.keys(FIRST_CASES).sort());
    expect(kinds.has('world-event-kind', 'joint')).toBe(true);
    expect(kinds.has('world-event-kind', 'broken')).toBe(false);
    expect(kinds.has('asset-kind', 'video')).toBe(true);
    expect(kinds.has('event', 'world-event')).toBe(true);
    // The events' own list is not mixed up with the lists written inside each event.
    expect(kinds.has('event', 'loaded')).toBe(false);
    expect(kinds.has('cutscene-event-kind', 'skipped')).toBe(true);
  });

  it('reads a game from before an event existed', () => {
    const kinds = guestKinds(moduleOf([...FIRST_CASES.event, 'conversation-event'], {}));
    expect(kinds.has('event', 'conversation-event')).toBe(true);
    expect(kinds.has('event', 'cutscene-event')).toBe(false);
    expect(kinds.has('event', 'world-event')).toBe(false);
    // A list the module never writes stands on its first cases.
    expect(kinds.read).not.toContain('world-event-kind');
    expect(kinds.has('world-event-kind', 'hit')).toBe(true);
    expect(kinds.has('world-event-kind', 'joint')).toBe(false);
  });

  it('reads the same from a module with its spaces and line ends taken out', () => {
    const tight = moduleOf(TODAY, {
      'world-event-kind': [...FIRST_CASES['world-event-kind'], 'joint'],
    })
      .replace(/\/\/[^\n]*\n/g, '')
      .replace(/\s*\n\s*/g, '')
      .replace(/case '([a-z0-9-]+)': \{/g, 'case"$1":{')
      .replace(/switch \(/g, 'switch(');
    const kinds = guestKinds(tight);
    expect(kinds.has('world-event-kind', 'joint')).toBe(true);
    expect(kinds.has('world-event-kind', 'broken')).toBe(false);
    expect(kinds.has('event', 'cutscene-event')).toBe(true);
    expect(kinds.read).toContain('event');
  });

  it('keeps a game it cannot read to the first cases of every list', () => {
    const kinds = guestKinds('() => Promise.resolve({ game })');
    expect(kinds.read).toEqual([]);
    for (const [list, cases] of Object.entries(FIRST_CASES) as [HandedList, string[]][]) {
      for (const one of cases) expect(kinds.has(list, one)).toBe(true);
    }
    expect(kinds.has('world-event-kind', 'joint')).toBe(false);
    expect(kinds.has('asset-kind', 'video')).toBe(false);
    expect(kinds.has('event', 'world-event')).toBe(false);
  });
});

const world = (kind: string, thing = 0): GameEvent =>
  ({
    tag: 'world-event',
    val: {
      kind,
      thing,
      text: '',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      strength: 0,
    },
  }) as GameEvent;

const frame = (events: GameEvent[], phases: string[] = []): HostFrameInput =>
  ({
    events,
    contacts: phases.map((phase) => ({ phase })),
  }) as unknown as HostFrameInput;

describe('createGuestGuard', () => {
  const before = guestKinds(
    moduleOf([...FIRST_CASES.event, 'conversation-event', 'world-event'], {
      'world-event-kind': ['loaded', 'hit', 'moved', 'unloaded', 'joint'],
    }),
  );

  it('hands on a tick with nothing new in it as it came', () => {
    const lines: string[] = [];
    const guard = createGuestGuard(before, (line) => lines.push(line));
    const events = [world('loaded'), world('joint', 2)];
    const input = frame(events, ['begin', 'end']);
    const contacts = input.contacts;
    expect(guard.input(input)).toBe(input);
    expect(input.events).toBe(events);
    expect(input.contacts).toBe(contacts);
    expect(lines).toEqual([]);
  });

  it('delivers start to a rebuilt component and filters it for an older component', () => {
    const start: GameEvent = { tag: 'start', val: { reason: 'capture' } };
    const rebuilt = createGuestGuard(guestKinds(moduleOf(TODAY, {})), () => undefined);
    expect(rebuilt.input(frame([start])).events).toEqual([start]);
    const lines: string[] = [];
    const older = createGuestGuard(guestKinds(moduleOf(FIRST_CASES.event, {})), (line) => lines.push(line));
    expect(older.input(frame([start])).events).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('start');
  });

  it('leaves out what the game was compiled without, in order, and says so once for each', () => {
    const lines: string[] = [];
    const guard = createGuestGuard(before, (line) => lines.push(line));
    const cutscene = {
      tag: 'cutscene-event',
      val: { asset: 1, kind: 'ended', seconds: 2 },
    } as GameEvent;
    for (let tick = 0; tick < 3; tick += 1) {
      const events = [
        world('hit', 1),
        world('broken', 4),
        cutscene,
        world('moved', 1),
        world('mended', 4),
      ];
      const input = guard.input(frame(events));
      expect(
        input.events.map((event) => (event.tag === 'world-event' ? event.val.kind : event.tag)),
      ).toEqual(['hit', 'moved']);
      // The host's own queue is not touched.
      expect(events).toHaveLength(5);
    }
    expect(lines).toEqual([
      'this compiled game does not take world-event-kind "broken" (it was compiled before that existed): not delivered to it',
      'this compiled game does not take "cutscene-event" events (it was compiled before that existed): not delivered to it',
      'this compiled game does not take world-event-kind "mended" (it was compiled before that existed): not delivered to it',
    ]);
  });

  it('answers none for an asset of a kind the game has no number for', () => {
    const lines: string[] = [];
    const guard = createGuestGuard(before, (line) => lines.push(line));
    const clip = { id: 3, name: 'intro', kind: 'video' } as AssetDesc;
    const sound = { id: 4, name: 'shot', kind: 'audio' } as AssetDesc;
    expect(guard.asset(clip)).toBeUndefined();
    expect(guard.asset(clip)).toBeUndefined();
    expect(guard.asset(sound)).toBe(sound);
    expect(guard.asset(undefined)).toBeUndefined();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('asset-kind "video"');
  });

  it('says why when the game could not be read', () => {
    const lines: string[] = [];
    const guard = createGuestGuard(guestKinds('function () { [native code] }'), (line) =>
      lines.push(line),
    );
    expect(guard.input(frame([world('joint')])).events).toEqual([]);
    expect(lines).toEqual([
      'this compiled game does not take "world-event" events (what it was compiled with could not be read, so it gets the first kinds only): not delivered to it',
    ]);
  });
});

/** The contract's own text, without its comments. */
const wit = ['types', 'game', 'host']
  .map((name) => readFileSync(new URL(`../../../wit/${name}.wit`, import.meta.url), 'utf8'))
  .join('\n')
  .replace(/\/\/[^\n]*/g, '');

/**
 * The body of every block of one sort in the contract.
 *
 * @param sort `enum`, `record` or `variant`.
 * @returns Each block's parts by its name.
 */
const blocks = (sort: string): Map<string, string[]> => {
  const found = new Map<string, string[]>();
  for (const [, name, body] of wit.matchAll(
    new RegExp(`\\b${sort}\\s+([a-z0-9-]+)\\s*\\{([^}]*)\\}`, 'g'),
  )) {
    found.set(
      name,
      body
        .split(/,(?![^<(]*[>)])/)
        .map((part) => part.trim())
        .filter((part) => part !== ''),
    );
  }
  return found;
};

describe('the guard against the contract as it stands', () => {
  const enums = blocks('enum');
  const records = blocks('record');
  const variants = blocks('variant');
  // Every type name a type is made of: `list<option<ray-hit>>` is `ray-hit`.
  const namesIn = (type: string): string[] => type.match(/[a-z][a-z0-9-]*/g) ?? [];

  // Everything the host hands a game: what `tick` and `init` take, and what the host's own
  // functions answer.
  const handed = ['frame-input', 'game-config', 'asset-desc', 'ray-hit', 'overlap-hit'];
  /** `owner.field` to the enum it carries, for every record the host hands over. */
  const carried = new Map<string, string>();
  const reachedVariants = new Set<string>();
  const seen = new Set<string>();
  const walk = (name: string): void => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const part of records.get(name) ?? []) {
      const [field, type] = part.split(':').map((side) => side.trim());
      for (const inner of namesIn(type)) {
        if (enums.has(inner)) carried.set(`${name}.${field}`, inner);
        else walk(inner);
      }
    }
    if (variants.has(name)) {
      reachedVariants.add(name);
      for (const part of variants.get(name) ?? [])
        for (const inner of namesIn(part.replace(/^[a-z0-9-]+/, ''))) walk(inner);
    }
  };
  for (const root of handed) walk(root);

  it('guards every list the host hands a game a value of', () => {
    expect(handed.filter((name) => !records.has(name))).toEqual([]);
    // The only choice between records the host hands over is `event`, guarded by its tag.
    expect([...reachedVariants]).toEqual(['event']);
    const events = new Map(
      (variants.get('event') ?? []).map((part) => {
        const [, tag, record] = /^([a-z0-9-]+)\(([a-z0-9-]+)\)$/.exec(part) ?? [];
        return [record, tag] as const;
      }),
    );
    const guarded: string[] = [];
    for (const [tag, fields] of Object.entries(EVENT_LISTS)) {
      const record = [...events].find(([, t]) => t === tag)?.[0] ?? '?';
      for (const [field, list] of fields) guarded.push(`${record}.${field}: ${list}`);
    }
    guarded.push('contact.phase: contact-phase', 'asset-desc.kind: asset-kind');
    // A field added to what the host hands over, carrying a list: add it to EVENT_LISTS (or
    // guard it in `createGuestGuard`), with the list's first cases in FIRST_CASES.
    expect([...carried].map(([at, list]) => `${at}: ${list}`).sort()).toEqual(guarded.sort());
  });

  it('keeps the first cases as each list began: today’s list starts with them', () => {
    for (const [list, first] of Object.entries(FIRST_CASES)) {
      const today =
        list === 'event'
          ? (variants.get('event') ?? []).map((part) => part.replace(/\(.*$/, ''))
          : (enums.get(list) ?? []);
      expect(today.slice(0, first.length), list).toEqual(first);
    }
  });
});

it('guards UI events and their kinds for compiled guests', () => {
  const event: GameEvent = {
    tag: 'ui',
    val: { kind: 'drop', id: 'answer', target: 'slot', value: '', x: 0, y: 0 },
  };
  const old = createGuestGuard(guestKinds(moduleOf(FIRST_CASES.event, {})), () => undefined);
  expect(old.input(frame([event])).events).toEqual([]);
  const current = createGuestGuard(guestKinds(moduleOf(TODAY, {})), () => undefined);
  expect(current.input(frame([event])).events).toEqual([event]);
  const partial = createGuestGuard(
    guestKinds(moduleOf(TODAY, { 'ui-event-kind': ['click'] })),
    () => undefined,
  );
  expect(partial.input(frame([event])).events).toEqual([]);
});
