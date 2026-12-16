import { supplies, fire, night, node } from './scenario';
import { addItem, countItem, getAttribute, setAttributeBase } from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot } from './harness';

import { craft } from '../src/crafting';
import { harvest } from '../src/actors/Resource';

describe('Ember Clearing real guest loop', () => {
  it('restores warmth near the lit fire', () => {
    const e = boot();
    fire(e);
    night(e);
    e.run(() => setAttributeBase(e.camp(), 'warmth', 40));
    e.place(0, 2);
    e.step(125);
    expect(e.read(() => getAttribute(e.camp(), 'warmth'))).toBeGreaterThan(40);
  });
  it('zero warmth deals freezing damage', () => {
    const e = boot();
    night(e);
    e.place(7, 0);
    e.run(() => setAttributeBase(e.camp(), 'warmth', 0));
    e.step(125);
    expect(e.read(() => getAttribute(e.camp(), 'health'))).toBeLessThan(100);
  });
  it('nodes yield, deplete, refuse extra hits and respawn', () => {
    const e = boot({ daySeconds: 100 });
    e.run(() => {
      harvest(node());
      harvest(node());
      harvest(node());
    });
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(6);
    expect(e.read(() => node().state.hp)).toBe(0);
    e.run(() => expect(e.read(() => harvest(node()))).toBe(false));
    e.step(1801);
    e.run(() => expect(e.read(() => harvest(node()))).toBe(true));
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(8);
  });
  it('interacts with nearby nodes through the E key', () => {
    const e = boot();
    e.place(3, 2);
    e.tap('E');
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBeGreaterThan(0);
  });
  it('tool doubles gather yield', () => {
    const e = boot();
    supplies(e);
    e.run((ctx) => expect(e.read(() => craft(ctx, 'tool'))).toBe(true));
    const before = e.read(() => countItem(e.camp(), 'wood'));
    e.run(() => harvest(node()));
    expect(e.read(() => countItem(e.camp(), 'wood') - before)).toBe(4);
  });
  it('craft consumes recipe inputs atomically', () => {
    const e = boot();
    supplies(e);
    e.tap('1');
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(17);
    expect(e.read(() => countItem(e.camp(), 'stone'))).toBe(18);
    expect(e.read(() => countItem(e.camp(), 'tool'))).toBe(1);
  });
  it('short recipes refuse without consuming available inputs', () => {
    const e = boot();
    e.run(() => addItem(e.camp(), 'wood', 3));
    e.run((ctx) => expect(e.read(() => craft(ctx, 'tool'))).toBe(false));
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(3);
  });
});
