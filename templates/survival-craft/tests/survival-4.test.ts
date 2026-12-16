import { supplies, fire, night } from './scenario';
import {
  actors,
  NavigationModifier,
  applyDamage,
  countItem,
  endPhase,
  getAttribute,
  setAttributeBase,
  Transform,
} from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot } from './harness';
import { build } from '../src/building';
import { craft } from '../src/crafting';

import { named } from '../src/state';
import { buildSave } from '../src/persistence';
import { parseSave } from '../src/save';
import { Creature } from '../src/actors/Creature';
import { node } from './scenario';
import { harvest } from '../src/actors/Resource';
describe('Ember Clearing real guest loop', () => {
  it('damage causes half inventory loss once and morning camp respawn', () => {
    const e = boot();
    supplies(e, 9);
    night(e);
    e.place(7, 0);
    e.run((ctx) => applyDamage(ctx, e.camp(), 100));
    e.step();
    expect(e.read(() => e.camp().state.downed)).toBe(true);
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(4);
    e.step(5);
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(4);
    e.run(endPhase);
    e.step();
    expect(e.read(() => e.camp().state.downed)).toBe(false);
    expect(e.read(() => getAttribute(e.camp(), 'health'))).toBe(100);
    expect(e.read(() => Transform.x[e.guest.state.player])).toBe(0);
  });
  it('fresh guest applies game data and recreates walls, physics, navigation and creatures', () => {
    const e = boot();
    fire(e);
    e.run((ctx) => craft(ctx, 'wall'));
    e.place(4, 0);
    e.run((ctx) => build(ctx, 'wall'));
    e.run(() => harvest(node()));
    night(e);
    e.step(70);
    e.run(() => setAttributeBase(e.camp(), 'hunger', 42));
    let raw = '';
    e.run((ctx) => {
      raw = JSON.stringify(buildSave(ctx));
    });
    e.guest.shutdown();
    const next = boot({}, true, raw);
    let rebuilt = '';
    next.run((ctx) => {
      rebuilt = JSON.stringify(buildSave(ctx));
    });
    const saved = parseSave(raw)!,
      loaded = parseSave(rebuilt)!;
    expect(saved.creatures.length).toBeGreaterThan(0);
    for (let i = 0; i < saved.creatures.length; i++)
      for (let axis = 0; axis < 3; axis++)
        expect(loaded.creatures[i].position[axis]).toBeCloseTo(
          saved.creatures[i].position[axis],
          2,
        );
    expect(loaded.items).toEqual(saved.items);
    expect(loaded.stats).toEqual(saved.stats);
    expect(loaded.placed).toEqual(saved.placed);
    expect(loaded.nodes[0].hp).toBe(saved.nodes[0].hp);
    expect(loaded.nodes[0].remaining).toBeCloseTo(saved.nodes[0].remaining, 1);
    expect(loaded.phase).toBe(saved.phase);
    expect(loaded.night).toBe(saved.night);
    expect(loaded.phaseElapsed).toBeCloseTo(saved.phaseElapsed, 1);
    expect(loaded.fuel).toBeCloseTo(saved.fuel, 1);
    expect(loaded.player).toEqual(saved.player);
    expect(next.read(() => actors.ofClass(Creature).length)).toBe(saved.creatures.length);
    expect(next.read(() => actors.ofClass(NavigationModifier))).toHaveLength(1);
    const wall = next.read(() => named('wall:4:0')!);
    expect(wall.class.spec.components.root.collision).toBe('BlockAll');
    // A new body command proves the host receives normal construction effects.
    expect(
      next.commands.some(
        (command) => command.tag === 'add-body' && command.val.entity === wall.entity,
      ),
    ).toBe(true);
    next.step();
  });
});
