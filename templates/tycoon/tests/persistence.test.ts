import { actors, addItem } from 'gameable';
import { describe, expect, it, vi } from 'vitest';
import { buildSave } from '../src/gameSave';
import { coins, multiplier, padState, state, workshop } from '../src/economy';
import { readSave, SAVE_KEY } from '../src/saveRecord';
import { installPersistence } from '../src/persistence';
import type { EngineAdapterHandle } from 'gameable/host';
import { boot } from './harness';

function populated() {
  const h = boot();
  h.place();
  h.read(() => addItem(workshop(), 'coin', 1500));
  h.action('rebirth', '');
  h.read(() => addItem(workshop(), 'coin', 1000));
  h.action('pad0', 'press');
  h.action('pad0', 'upgrade');
  h.action('pad0', 'guard');
  h.place('pad1');
  h.action('pad1', 'planter');
  h.action('pad1', 'collector');
  h.action('pad1', 'guard');
  h.step(240);
  h.action('save-time', '12345');
  return h;
}
function serialize(h: ReturnType<typeof boot>) {
  return h.read(() => JSON.stringify(buildSave()));
}

describe('game-data persistence through a fresh real guest', () => {
  it('rebuilds placed pad actors and host bodies, inventory, upgrades and rebirth attributes', () => {
    const original = populated();
    const raw = serialize(original);
    const saved = readSave(raw)!;
    expect(saved.placed[0].store).toBeGreaterThan(0);
    const h = boot(false, raw);
    expect(serialize(h)).toBe(raw);
    expect(h.read(coins)).toBe(saved.coins);
    expect(h.read(multiplier)).toBe(2);
    expect(h.read(state)).toMatchObject({ rebirths: 1, lastSave: 12345 });
    for (let i = 0; i < 4; i++) {
      const actor = h.read(() => actors.named(`pad${i}`)!);
      expect(actor).toBeDefined();
      expect(h.read(() => padState(i))).toEqual(saved.placed[i]);
      expect(h.commands.some((c) => c.tag === 'add-body' && c.val.entity === actor.entity)).toBe(
        true,
      );
      expect(h.bodies.some((b) => b.entity === actor.entity)).toBe(true);
    }
    h.step(1, [{ tag: 'start', val: { reason: 'playtest' } }]);
    h.action('offline', '22345');
    expect(h.read(state).away).toBeGreaterThan(0);
    h.place('pad0');
    h.action('pad0', 'collect');
    expect(h.read(coins)).toBeGreaterThan(saved.coins);
    h.step(360);
    expect(h.read(() => padState(1).store)).toBe(0);
    expect(h.read(coins)).toBeGreaterThan(saved.coins);
    h.action('rebirth', '');
    expect(h.read(multiplier)).toBe(3);
    expect(h.read(() => padState(0).id)).toBe('');
  });
  it('publishes a valid record to the page through the HUD', () => {
    const h = populated();
    const model = h.hud();
    expect(readSave(JSON.stringify(model.save))).toMatchObject({
      coins: model.coins,
      rebirths: model.rebirths,
    });
  });
  it('publishes partial cycle progress even while all other HUD values stay unchanged', () => {
    const raw = serialize(populated());
    const h = boot(false, raw);
    const before = readSave(JSON.stringify(h.hud().save))!;
    h.read(() => {
      padState(0).clock += 0.25;
    });
    const after = readSave(JSON.stringify(h.hud().save))!;
    expect(after.placed[0].clock).toBeCloseTo(before.placed[0].clock + 0.25);
    expect(after.coins).toBe(before.coins);
  });
  it.each(['oops', 'null', '{}', '{"saveVersion":1,"lastSave":0,"snapshot":[1,2,3]}'])(
    'starts a fresh world for corrupt or legacy data: %s',
    (raw) => {
      expect(readSave(raw)).toBeNull();
      const h = boot(true, raw);
      expect(h.read(coins)).toBe(100);
      expect(h.read(multiplier)).toBe(1);
      expect(h.read(() => padState(0).id)).toBe('');
    },
  );
  it('rejects old versions and malformed economic state before applying any field', () => {
    const raw = serialize(populated());
    for (const patch of [
      { saveVersion: 0 },
      { saveVersion: 2 },
      { coins: -1 },
      { coins: 65536 },
      { coins: 1.5 },
      { rebirths: -1 },
      { lastSave: -1 },
      { placed: [] },
    ]) {
      const bad = JSON.stringify({ ...readSave(raw)!, ...patch });
      expect(readSave(bad)).toBeNull();
      const h = boot(true, bad);
      expect(h.read(coins)).toBe(100);
      expect(h.read(() => padState(0).id)).toBe('');
    }
    for (const patch of [
      { id: 'missing' },
      { level: 99 },
      { store: 201 },
      { clock: -1 },
      { collector: 'yes' },
      { guard: null },
      { id: '', level: 0 },
    ]) {
      const bad = readSave(raw)!;
      Object.assign(bad.placed[1], patch);
      expect(readSave(JSON.stringify(bad))).toBeNull();
      const h = boot(true, JSON.stringify(bad));
      expect(h.read(coins)).toBe(100);
      expect(h.read(() => padState(0).id)).toBe('');
    }
  });
  it('only applies startup data once and refuses reloads after Play', () => {
    const raw = serialize(populated());
    const h = boot(false, raw);
    h.action('load-save', raw);
    expect(serialize(h)).toBe(raw);
    const active = boot();
    active.action('load-save', raw);
    expect(active.read(coins)).toBe(100);
  });
  it('applies startup data when Play arrives in the same frame', () => {
    const raw = serialize(populated());
    const h = boot(false);
    h.step(1, [
      { tag: 'start', val: { reason: 'playtest' } },
      { tag: 'ui', val: { id: 'load-save', value: raw, kind: 'click', target: '', x: 0, y: 0 } },
    ]);
    expect(h.read(coins)).toBe(readSave(raw)!.coins);
    expect(h.read(() => padState(0).id)).toBe('press');
  });
  it('stores the HUD game record on the page and returns it through startup events', () => {
    const raw = serialize(populated());
    const stored = new Map([[SAVE_KEY, raw]]);
    const events: unknown[] = [];
    const timers: (() => void)[] = [];
    let pagehide: (() => void) | undefined;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key),
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.stubGlobal('window', {
      setInterval: (fn: () => void) => timers.push(fn),
      addEventListener: (_name: string, fn: () => void) => {
        pagehide = fn;
      },
    });
    try {
      const adapter = { events, hudModel: { save: readSave(raw) } };
      installPersistence(adapter as unknown as EngineAdapterHandle);
      expect(events).toMatchObject([
        { tag: 'ui', val: { id: 'load-save', value: raw } },
        { tag: 'ui', val: { id: 'offline' } },
      ]);
      timers[0]();
      expect(readSave(stored.get(SAVE_KEY)!)).toMatchObject({ coins: readSave(raw)!.coins });
      expect(readSave(stored.get(SAVE_KEY)!)!.lastSave).toBeGreaterThan(12345);
      pagehide!();
      expect(readSave(stored.get(SAVE_KEY)!)).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
