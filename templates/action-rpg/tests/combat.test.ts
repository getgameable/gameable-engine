import {
  actors,
  canActivate,
  countItem,
  equipped,
  equipItem,
  getAttribute,
  Health,
  query,
  Enemy,
  setAttributeBase,
} from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot, chooseAndPlay } from './harness';
import { state } from '../src/state';
import { combat } from '../src/combat';
import { give } from '../src/equipment';
import { damageDone } from '../src/stats';
import { run } from '../src/run';
import { applyHit } from '../src/systems/hits';

function play() {
  const h = boot();
  chooseAndPlay(h);
  return h;
}
function hero() {
  return actors.of(state.hero)!;
}
function placeFoe(h: ReturnType<typeof boot>) {
  const e = h.run(() => {
    const entity = query(h.guest.state.world, [Enemy, Health])[0];
    setAttributeBase(actors.of(entity)!, 'maxHealth', 1000);
    setAttributeBase(actors.of(entity)!, 'health', 1000);
    return entity;
  });
  const body = h.body(e),
    player = h.body(state.hero);
  body.x = player.x;
  body.z = player.z - 1;
  h.step(30);
  return e;
}
describe('Ember Court real guest loop', () => {
  it('selects the user cast and starts the first wave', () => {
    const h = play();
    expect(h.hud()?.phase).toBe('play');
    expect(run.wave).toBe(1);
    expect(h.hud()?.enemies).toBe(2);
  });
  it('clamps health and mana to authored maxima and zero', () => {
    const h = play();
    h.run(() => {
      setAttributeBase(hero(), 'health', 500);
      setAttributeBase(hero(), 'mana', 500);
    });
    h.step();
    h.run(() => {
      expect(getAttribute(hero(), 'health')).toBe(100);
      expect(getAttribute(hero(), 'mana')).toBe(100);
      setAttributeBase(hero(), 'mana', -4);
    });
    h.run(() => expect(getAttribute(hero(), 'mana')).toBe(0));
  });
  it('clamps against changed max attributes', () => {
    const h = play();
    h.run(() => {
      setAttributeBase(hero(), 'maxHealth', 75);
      setAttributeBase(hero(), 'maxMana', 30);
    });
    h.step(2);
    h.run(() => {
      expect(getAttribute(hero(), 'health')).toBe(75);
      expect(getAttribute(hero(), 'mana')).toBe(30);
    });
  });
  it('applies the damage formula through the shared hit effect', () => {
    const h = play();
    h.run((ctx) => {
      const foe = query(ctx.world, [Enemy, Health])[0];
      setAttributeBase(hero(), 'attackPower', 20);
      setAttributeBase(actors.of(foe)!, 'defensePower', 5);
      applyHit(ctx, foe, { dx: 0, dz: -1, damage: 10, strength: 'small', source: state.hero });
      expect(Health.current[foe]).toBe(20);
      expect(damageDone(10, 20, 0)).toBe(200);
    });
  });
  it('chains three landed melee hits inside the hit window', () => {
    const h = play();
    const foe = placeFoe(h);
    for (let step = 1; step <= 3; step++) {
      h.tap('KeyJ');
      h.step(42);
      expect(combat.step).toBe(step);
    }
    h.run(() => expect(getAttribute(actors.of(foe)!, 'health')).toBeLessThan(1000 - 24 * 3));
  });
  it('does not chain missed swings', () => {
    const h = play();
    h.tap('KeyJ');
    h.step(42);
    h.tap('KeyJ');
    expect(combat.step).toBe(1);
  });
  it('resets the combo outside the window', () => {
    const h = play();
    placeFoe(h);
    h.tap('KeyJ');
    h.step(110);
    h.tap('KeyJ');
    expect(combat.step).toBe(1);
  });
  it('spends mana and blocks skills with a shared cooldown tag until expiry', () => {
    const h = play();
    h.tap('KeyK');
    h.run(() => {
      expect(getAttribute(hero(), 'mana')).toBe(80);
      expect(canActivate(hero(), 'flare')).toBe(false);
      expect(canActivate(hero(), 'frost')).toBe(false);
    });
    h.tap('KeyK');
    h.run(() => expect(getAttribute(hero(), 'mana')).toBe(80));
    h.step(245);
    h.run(() => expect(canActivate(hero(), 'flare')).toBe(true));
  });
  it('blocks a skill with insufficient mana', () => {
    const h = play();
    h.run(() => setAttributeBase(hero(), 'mana', 19));
    h.tap('KeyK');
    h.run(() => {
      expect(getAttribute(hero(), 'mana')).toBe(19);
      expect(canActivate(hero(), 'flare')).toBe(false);
    });
  });
  it('drinks and consumes a potion from the equipped slot', () => {
    const h = play();
    h.run(() => setAttributeBase(hero(), 'health', 20));
    h.tap('KeyH');
    h.run(() => {
      expect(getAttribute(hero(), 'health')).toBe(60);
      expect(countItem(hero(), 'potion')).toBe(1);
      expect(equipped(hero(), 'potion1')).toBe('potion');
    });
  });
  it('equipping a weapon changes real melee damage', () => {
    const h = play();
    h.tap('KeyJ');
    const before = combat.damage;
    h.step(100);
    h.run(() => {
      give(hero(), 'hammer');
      equipItem(hero(), 'weapon1', 'hammer');
    });
    h.tap('KeyJ');
    expect(combat.damage).toBeGreaterThan(before);
  });
  it('equipping a different skill changes the fired ability', () => {
    const h = play();
    h.run(() => {
      give(hero(), 'frost');
      equipItem(hero(), 'skill1', 'frost');
    });
    h.tap('KeyK');
    h.run(() => {
      expect(canActivate(hero(), 'frost')).toBe(false);
      expect(getAttribute(hero(), 'mana')).toBe(80);
    });
  });
});
