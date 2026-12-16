import { actors, countItem, getAttribute, Health, query, Enemy, setAttributeBase } from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot, chooseAndPlay } from './harness';
import { state } from '../src/state';
import { combat } from '../src/combat';
import { Boss } from '../src/actors/Boss';
import { buy, give, levels, power, upgrade } from '../src/equipment';
import { loot } from '../src/content';
import { run } from '../src/run';
import { snapshotProgress, restoreProgress } from '../src/persistence';

function play() {
  const h = boot();
  chooseAndPlay(h);
  return h;
}
function hero() {
  return actors.of(state.hero)!;
}
function clear(h: ReturnType<typeof boot>) {
  h.run((ctx) => {
    for (const e of query(ctx.world, [Enemy, Health])) setAttributeBase(actors.of(e)!, 'health', 0);
  });
  h.step(3);
}
describe('arena progression and persistence', () => {
  it('weighted loot uses the authored distribution', () => {
    const h = play();
    const counts: Record<string, number> = { '': 0, potion: 0, hammer: 0 };
    h.run((ctx) => {
      for (let i = 0; i < 10000; i++) counts[loot.pickWeighted(ctx.rng, 'weight').item]++;
    });
    expect(counts['']).toBeGreaterThan(counts.potion * 2);
    expect(counts.potion).toBeGreaterThan(counts.hammer);
    expect(counts.hammer).toBeGreaterThan(800);
  });
  it('clears waves in sequence and spawns bosses on waves five and ten', () => {
    const h = play();
    for (let wave = 1; wave <= 10; wave++) {
      h.run(() => {
        const bosses = actors.ofClass(Boss);
        expect(bosses.length).toBe(wave % 5 === 0 ? 1 : 0);
        if (bosses.length) expect(getAttribute(bosses[0], 'maxHealth')).toBe(300);
      });
      clear(h);
      expect(run.shop).toBe(true);
      expect(run.best).toBe(wave);
      if (wave < 10) {
        h.tell('next-wave');
        h.step(3);
        expect(run.wave).toBe(wave + 1);
      }
    }
  });
  it('awards token stacks once per defeated enemy', () => {
    const h = play();
    clear(h);
    h.run(() => expect(countItem(hero(), 'token')).toBe(20));
    h.step(10);
    h.run(() => expect(countItem(hero(), 'token')).toBe(20));
  });
  it('buys items with table prices and respects maxCount', () => {
    const h = play();
    clear(h);
    h.tell('buy:spear');
    h.step();
    h.run(() => {
      expect(countItem(hero(), 'token')).toBe(4);
      expect(countItem(hero(), 'spear')).toBe(1);
      give(hero(), 'token', 100);
      expect(buy(hero(), 'spear')).toBe(false);
      expect(countItem(hero(), 'token')).toBe(104);
    });
  });
  it('refuses purchases outside the shop and without funds', () => {
    const h = play();
    h.tell('buy:spear');
    h.step();
    h.run(() => {
      expect(countItem(hero(), 'spear')).toBe(0);
      expect(buy(hero(), 'spear')).toBe(false);
    });
  });
  it('upgrades along a curve and refuses beyond maxLevel', () => {
    const h = play();
    clear(h);
    const before = h.run(() => {
      give(hero(), 'token', 100);
      return power(hero(), 'blade');
    });
    h.tell('upgrade:blade');
    h.step();
    h.tell('upgrade:blade');
    h.step();
    h.run(() => {
      expect(levels(hero()).blade).toBe(3);
      expect(power(hero(), 'blade')).toBe(before * 2);
      const tokens = countItem(hero(), 'token');
      expect(upgrade(hero(), 'blade')).toBe(false);
      expect(countItem(hero(), 'token')).toBe(tokens);
    });
  });
  it('round-trips progress into a fresh guest including equipment levels and tokens', () => {
    const first = play();
    const saved = first.run(() => {
      give(hero(), 'token', 50);
      upgrade(hero(), 'blade');
      run.best = 4;
      return snapshotProgress()!;
    });
    const second = play();
    second.run(() => {
      expect(restoreProgress(JSON.parse(JSON.stringify(saved)) as typeof saved)).toBe(true);
      expect(snapshotProgress()).toEqual(saved);
    });
  });
  it('rejects an incompatible save and keeps a fresh load', () => {
    const h = play();
    const saved = h.run(() => snapshotProgress()!);
    saved.saveVersion = 2;
    saved.counts.token = 999;
    h.tell(`load:${JSON.stringify(saved)}`);
    h.step();
    h.run(() => expect(countItem(hero(), 'token')).toBe(0));
  });
  it('death ends the run and restart restores attributes and the first wave', () => {
    const h = play();
    h.run(() => setAttributeBase(hero(), 'health', 0));
    h.step(3);
    expect(h.hud()?.phase).toBe('dead');
    h.tell('retry');
    h.step(3);
    expect(h.hud()?.phase).toBe('play');
    h.run(() => expect(getAttribute(hero(), 'health')).toBe(100));
    expect(run.wave).toBe(1);
    expect(combat.step).toBe(0);
  });
});
