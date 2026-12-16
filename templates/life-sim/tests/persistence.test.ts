import { describe, expect, it } from 'vitest';
import { actors, spawnActor } from 'gameable';
import { Place } from '../src/actors/Place';
import { buildSave } from '../src/persistence';
import { activity } from '../src/choices';
import { beginTalk, reply } from '../src/conversation';
import { loadSave, writeSave, SAVE_KEY } from '../src/save';
import { boot } from './harness';
function talk(h: ReturnType<typeof boot>, choice = 0, who = 0) {
  h.step((ctx) => {
    beginTalk(ctx, who);
  });
  h.step((ctx) => {
    reply(ctx, choice);
  });
}
function storage() {
  const rows = new Map<string, string>();
  return {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => {
      rows.set(key, value);
    },
  };
}
describe('Little moments persistence and restart', () => {
  it('applies JSON data in a fresh guest, including saved placed actors and host spawns', () => {
    const h = boot();
    h.start();
    talk(h);
    h.step((ctx) => {
      activity(ctx, 'work');
    });
    let record!: ReturnType<typeof buildSave>;
    h.step((ctx) => {
      spawnActor(ctx, Place, {
        name: 'extraBench',
        position: { x: 8, y: 0, z: 4 },
        props: { activity: 'sit', prompt: 'E: rest here', range: 3, asset: 'env.arena' },
      });
      activity(ctx, 'sit', 'extraBench');
      record = buildSave(ctx);
    });
    const before = h.state;
    const store = storage();
    expect(writeSave(store, record)).toBe(true);
    h.guest.shutdown();
    const fresh = boot(7, 2, 999, loadSave(store));
    expect(fresh.state.day).toBe(0);
    const started = fresh.start();
    expect(started.commands.some((command) => command.tag === 'set-body-transform')).toBe(true);
    const spawned = started.commands.find(
      (command) => command.tag === 'spawn' && command.val.position.x === 8,
    );
    expect(spawned?.tag === 'spawn' ? spawned.val.position : null).toEqual({ x: 8, y: 0, z: 4 });
    expect(fresh.state).toMatchObject({
      day: before.day,
      moment: before.moment,
      actions: before.actions,
      coins: before.coins,
      mood: before.mood,
      energy: before.energy,
      hunger: before.hunger,
      closeness: before.closeness,
      kindness: before.kindness,
      seated: true,
      seatedAt: 'extraBench',
      phase: before.phase,
      targets: before.targets,
      lastLines: before.lastLines,
    });
    fresh.step((ctx) => {
      const bench = actors.ofClass(Place).find((place) => place.name === 'extraBench');
      expect(bench?.position).toEqual({ x: 8, y: 0, z: 4 });
      expect(bench?.props).toMatchObject({ activity: 'sit', range: 3 });
      const rebuilt = buildSave(ctx);
      expect(rebuilt.rng).toEqual(record.rng);
      expect(rebuilt.hero).toEqual(record.hero);
      expect(rebuilt.neighbours).toEqual(record.neighbours);
      expect(rebuilt.places).toEqual(record.places);
      expect(actors.ofClass(Place)).toHaveLength(record.places.length);
    });
    fresh.tap('W');
    fresh.step((ctx) => {
      expect(activity(ctx, 'work')).toBe(true);
    });
    expect(fresh.state).toMatchObject({ moment: 2, actions: 2, coins: 8 });
  });
  it('a saveVersion mismatch starts a fresh week', () => {
    const store = storage();
    store.setItem(SAVE_KEY, JSON.stringify({ saveVersion: 1, snapshot: [1, 2, 3] }));
    expect(loadSave(store)).toBeNull();
    const h = boot(7, 2, 134, { saveVersion: 1, snapshot: [1, 2, 3] });
    h.start();
    expect(h.state).toMatchObject({ day: 1, moment: 0, actions: 2, coins: 0, mood: 50 });
  });
  it('ignores corrupt or unavailable browser storage', () => {
    const store = storage();
    store.setItem(SAVE_KEY, 'broken');
    expect(loadSave(store)).toBeNull();
    const h = boot(7, 2, 134, { saveVersion: 2, life: { day: 99 } });
    h.start();
    expect(h.state).toMatchObject({ day: 1, moment: 0, coins: 0 });
    h.step((ctx) => {
      expect(
        writeSave(
          {
            ...store,
            setItem() {
              throw new Error('full');
            },
          },
          buildSave(ctx),
        ),
      ).toBe(false);
    });
    h.tap('Q');
    expect(h.state.moment).toBe(1);
  });
  it('resumes an open conversation and continues from its saved dialogue line', () => {
    const h = boot();
    h.start();
    let record!: ReturnType<typeof buildSave>;
    h.step((ctx) => {
      beginTalk(ctx, 2);
      record = buildSave(ctx);
    });
    h.guest.shutdown();
    const resumed = boot(7, 2, 999, record);
    resumed.start();
    expect(resumed.state).toMatchObject({ talking: 2, line: record.life.line, actions: 2 });
    resumed.tap('3');
    expect(resumed.state).toMatchObject({ talking: -1, actions: 1, curiosity: 1 });
  });
  it('resumes an ending and restarts without applying the old visit again', () => {
    const h = boot(1);
    h.start();
    h.tap('Q');
    h.tap('Q');
    h.tap('Q');
    let record!: ReturnType<typeof buildSave>;
    h.step((ctx) => {
      record = buildSave(ctx);
    });
    h.guest.shutdown();
    const resumed = boot(1, 2, 134, record);
    resumed.start();
    expect(resumed.state).toMatchObject({ ended: true, summary: record.life.summary });
    resumed.tap('R');
    resumed.step();
    expect(resumed.state).toMatchObject({ ended: false, day: 1, moment: 0, actions: 2, mood: 50 });
  });
  it('rejects malformed current-version game data before applying any part of it', () => {
    const h = boot();
    h.start();
    let record!: ReturnType<typeof buildSave>;
    h.step((ctx) => {
      activity(ctx, 'work');
      record = buildSave(ctx);
    });
    const store = storage();
    for (const invalid of [
      { ...record, coins: -1 },
      { ...record, needs: { ...record.needs, energy: 'bad' } },
      { ...record, life: { ...record.life, moment: 99 } },
      { ...record, places: [{ ...record.places[0], name: 'calendar' }] },
    ]) {
      store.setItem(SAVE_KEY, JSON.stringify(invalid));
      expect(loadSave(store)).toBeNull();
    }
    h.guest.shutdown();
    const fresh = boot(7, 2, 134, { ...record, coins: -1 });
    fresh.start();
    expect(fresh.state).toMatchObject({ coins: 0, energy: 80, day: 1, moment: 0 });
  });
  it('rejects actions and replies after the ending', () => {
    const h = boot(1);
    h.start();
    h.tap('Q');
    h.tap('Q');
    h.tap('Q');
    h.step((ctx) => {
      expect(activity(ctx, 'work')).toBe(false);
      expect(beginTalk(ctx, 0)).toBe(false);
      expect(reply(ctx, 0)).toBe(false);
    });
    expect(h.state.coins).toBe(0);
  });
  it('restarts via R with fresh calendar, attributes, relationships and inventory', () => {
    const h = boot(1);
    h.start();
    talk(h);
    h.step((ctx) => {
      activity(ctx, 'work');
    });
    h.tap('Q');
    h.tap('Q');
    expect(h.state.ended).toBe(true);
    h.tap('R');
    h.step();
    expect(h.state).toMatchObject({
      ended: false,
      day: 1,
      moment: 0,
      actions: 2,
      coins: 0,
      mood: 50,
      kindness: 0,
      closeness: [0, 0, 0, 0],
    });
  });
  it('publishes bars and people, and exposes all three reply choices', () => {
    const h = boot();
    h.start();
    const out = h.step((ctx) => {
      beginTalk(ctx, 1);
    });
    expect(out.hud).toContain('"mood"');
    expect(out.hud).toContain('"energy"');
    expect(out.ui).toContain('Brook: stranger');
    expect(out.ui).toContain('Listen and encourage');
    expect(out.ui).toContain('Dismiss their idea');
    expect(out.ui).toContain('Share a story');
  });
});
