import { describe, expect, it } from 'vitest';
import { boot } from './harness';
import { loadSave, parseSave, SAVE_KEY, storeSave } from '../src/save';
import { buildSave } from '../src/persistence';
import { addItem, countItem } from 'gameable';
function store() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}
describe('versioned persistence and routing', () => {
  it('publishes game data, stores it and applies it in a fresh guest on Play', () => {
    const e = boot(),
      storage = store();
    e.run(() => addItem(e.camp(), 'wood', 8));
    let raw = '';
    e.run((ctx) => {
      raw = JSON.stringify(buildSave(ctx));
    });
    expect(storeSave(raw, storage)).toBe(true);
    e.guest.shutdown();
    const next = boot({}, false, JSON.stringify(loadSave(storage)));
    expect(next.read(() => countItem(next.camp(), 'wood'))).toBe(0);
    next.start();
    expect(next.read(() => countItem(next.camp(), 'wood'))).toBe(8);
    next.step();
  });
  for (const raw of ['{', 'null', '{}', '{"saveVersion":0}', '{"saveVersion":2,"bytes":[1]}']) {
    it(`starts fresh for corrupt or old data: ${raw}`, () => {
      const storage = store();
      storage.setItem(SAVE_KEY, raw);
      expect(loadSave(storage)).toBeNull();
      const e = boot({}, true, raw);
      e.step();
      expect(e.read(() => e.camp().state.phase)).toBe('day');
      expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(0);
    });
  }
  it('rejects invalid fields atomically and tolerates unavailable browser storage', () => {
    const e = boot();
    let saved: unknown;
    e.run((ctx) => {
      saved = buildSave(ctx);
    });
    for (const patch of [
      { stats: [100, -1, 100] },
      { placed: [[0, 0]] },
      { items: [1] },
      { player: [0, null, 0] },
      { nodes: [] },
      { phase: 'invalid' },
    ])
      expect(parseSave(JSON.stringify({ ...(saved as object), ...patch }))).toBeNull();
    const denied = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {},
    };
    expect(loadSave(denied)).toBeNull();
    expect(storeSave(JSON.stringify(saved), denied)).toBe(false);
  });
});
