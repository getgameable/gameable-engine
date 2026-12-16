import { supplies, fire, night } from './scenario';
import { actors, countItem, endPhase, getAttribute, setAttributeBase, Transform } from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot } from './harness';
import { build } from '../src/building';
import { craft, eat, refuel } from '../src/crafting';

import { Creature } from '../src/actors/Creature';
import { NavigationModifier } from 'gameable';
import { burning, named } from '../src/state';
describe('Ember Clearing real guest loop', () => {
  it('meals require a lit station within range', () => {
    const e = boot();
    supplies(e);
    e.run((ctx) => expect(e.read(() => craft(ctx, 'meal'))).toBe(false));
    fire(e);
    e.place(7, 0);
    e.run((ctx) => expect(e.read(() => craft(ctx, 'meal'))).toBe(false));
    e.place(0, 2);
    e.run((ctx) => expect(e.read(() => craft(ctx, 'meal'))).toBe(true));
  });
  it('eating consumes food and restores hunger', () => {
    const e = boot();
    fire(e);
    e.run((ctx) => {
      craft(ctx, 'meal');
      setAttributeBase(e.camp(), 'hunger', 20);
      expect(e.read(() => eat())).toBe(true);
    });
    expect(e.read(() => countItem(e.camp(), 'meal'))).toBe(0);
    expect(e.read(() => getAttribute(e.camp(), 'hunger'))).toBe(60);
  });
  it('fire burns fuel and wood refills it; empty fire stops protecting', () => {
    const e = boot();
    fire(e);
    e.step(120);
    const fuel = e.read(() => Number(e.camp().state.fuel));
    const wood = e.read(() => countItem(e.camp(), 'wood'));
    e.run((ctx) => expect(e.read(() => refuel(ctx))).toBe(true));
    expect(e.read(() => Number(e.camp().state.fuel))).toBeGreaterThan(fuel + 19);
    expect(e.read(() => countItem(e.camp(), 'wood'))).toBe(wood - 1);
    e.run(() => {
      e.camp().state.fuel = 0.01;
    });
    e.step();
    expect(e.read(() => burning())).toBe(false);
  });
  it('wall placement snaps and creates physics and navigation blockers', () => {
    const e = boot();
    supplies(e);
    e.run((ctx) => craft(ctx, 'wall'));
    e.place(4.3, 0.2);
    e.run((ctx) => expect(e.read(() => build(ctx, 'wall'))).toBe(true));
    const wall = e.read(() => named('wall:4:0')!);
    expect(e.read(() => wall.position.x)).toBe(4);
    expect(e.read(() => wall.position.z)).toBe(0);
    expect(e.read(() => wall.class.spec.components.root.collision)).toBe('BlockAll');
    expect(e.read(() => actors.ofClass(NavigationModifier).length)).toBeGreaterThan(0);
  });
  it('rejects duplicate and outside-camp wall placements', () => {
    const e = boot();
    supplies(e);
    e.run((ctx) => {
      craft(ctx, 'wall');
      craft(ctx, 'wall');
    });
    e.place(4, 0);
    e.run((ctx) => expect(e.read(() => build(ctx, 'wall'))).toBe(true));
    e.run((ctx) => expect(e.read(() => build(ctx, 'wall'))).toBe(false));
    e.place(20, 0);
    e.run((ctx) => expect(e.read(() => build(ctx, 'wall'))).toBe(false));
    expect(e.read(() => countItem(e.camp(), 'wall'))).toBe(1);
  });
  it('spawns creatures only at night and despawns them by day', () => {
    const e = boot();
    e.step(120);
    expect(e.read(() => actors.ofClass(Creature))).toHaveLength(0);
    night(e);
    e.step(125);
    expect(e.read(() => actors.ofClass(Creature).length)).toBeGreaterThan(0);
    e.run(endPhase);
    e.step();
    expect(e.read(() => actors.ofClass(Creature))).toHaveLength(0);
  });
  it('creatures avoid the burning camp and cannot hurt a sheltered hero', () => {
    const e = boot();
    fire(e);
    night(e);
    e.step(125);
    const creature = e.read(() => actors.ofClass(Creature)[0]);
    expect(e.read(() => creature)).toBeDefined();
    e.run((ctx) => creature.setPosition(ctx, { x: 3, y: 1.15, z: 0 }));
    e.step(60);
    expect(
      e.read(() => Math.hypot(Transform.x[creature.entity], Transform.z[creature.entity])),
    ).toBeGreaterThanOrEqual(4);
    expect(e.read(() => getAttribute(e.camp(), 'health'))).toBe(100);
  });
});
