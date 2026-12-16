import { addItem, actors, applyEffect } from 'gameable';
import { describe, expect, it } from 'vitest';
import { boot } from './harness';
import { coins, incomePerSecond, multiplier, padState, state, workshop } from '../src/economy';
import { cycle, output, settings, upgradePrice } from '../src/content';

function buy() {
  const h = boot();
  h.place();
  h.action('pad0', 'press');
  return h;
}
function fund(h: ReturnType<typeof boot>, amount = 1000) {
  h.read(() => addItem(workshop(), 'coin', amount));
}

describe('workshop real guest loop', () => {
  it('starts with the settings coin stack and no production before Play', () => {
    const h = boot(false);
    h.place();
    h.action('pad0', 'press');
    h.step(300);
    expect(h.read(coins)).toBe(settings.startingCoins);
    expect(h.read(() => padState(0)).id).toBe('');
  });
  it('buys and places on a fixed pad, deducting price', () => {
    const h = buy();
    expect(h.read(coins)).toBe(75);
    expect(h.read(() => padState(0))).toMatchObject({ id: 'press', level: 1 });
    h.action('pad0', 'press');
    expect(h.read(coins)).toBe(75);
  });
  it('refuses purchases when short', () => {
    const h = buy();
    h.action('pad0', 'collector');
    expect(h.read(coins)).toBe(75);
    expect(h.read(() => padState(0)).collector).toBe(false);
    h.place('pad2');
    h.action('pad2', 'assembler');
    h.place('pad1');
    h.action('pad1', 'planter');
    expect(h.read(coins)).toBe(15);
    expect(h.read(() => padState(1)).id).toBe('');
  });
  it('checks range for page purchase actions', () => {
    const h = boot();
    h.action('pad0', 'press');
    expect(h.read(() => padState(0)).id).toBe('');
    expect(h.read(coins)).toBe(100);
  });
  it('cycles into output storage and caps full stores', () => {
    const h = buy();
    h.step(240);
    expect(h.read(() => padState(0)).store).toBe(10);
    h.read(() => padState(0)).store = 199;
    h.step(240);
    expect(h.read(() => padState(0)).store).toBe(200);
  });
  it('collects store output into the inventory stack', () => {
    const h = buy();
    h.step(240);
    h.action('pad0', 'collect');
    expect(h.read(coins)).toBe(85);
    expect(h.read(() => padState(0)).store).toBe(0);
  });
  it('preserves collected output when the coin stack is full', () => {
    const h = buy();
    fund(h, 70000);
    h.read(() => padState(0)).store = 100;
    h.action('pad0', 'collect');
    expect(h.read(coins)).toBe(65535);
    expect(h.read(() => padState(0)).store).toBe(100);
  });
  it('supports E interaction on an authored build pad', () => {
    const h = boot();
    h.place();
    h.tap('E');
    expect(h.read(() => padState(0)).id).toBe('press');
    h.step(240);
    h.tap('E');
    expect(h.read(coins)).toBe(85);
  });
  it('applies output, cycle and price curves and refuses above max level', () => {
    const h = buy();
    fund(h);
    h.action('pad0', 'upgrade');
    expect(h.read(() => padState(0)).level).toBe(2);
    expect(output('press', 2)).toBe(20);
    expect(cycle('press', 2)).toBeCloseTo(3.2);
    expect(upgradePrice('press', 2)).toBe(60);
    h.action('pad0', 'upgrade');
    const before = h.read(coins);
    h.action('pad0', 'upgrade');
    expect(h.read(() => padState(0)).level).toBe(3);
    expect(h.read(coins)).toBe(before);
  });
  it('collector upgrade automatically banks each cycle and cannot be bought twice', () => {
    const h = buy();
    fund(h, 100);
    h.action('pad0', 'collector');
    const before = h.read(coins);
    h.action('pad0', 'collector');
    expect(h.read(coins)).toBe(before);
    h.step(240);
    expect(h.read(coins)).toBe(before + 10);
    expect(h.read(() => padState(0)).store).toBe(0);
  });
  it('refuses rebirth until the coin target is met', () => {
    const h = buy();
    h.action('rebirth', '');
    expect(h.read(state).rebirths).toBe(0);
    expect(h.read(() => padState(0)).id).toBe('press');
  });
  it('ends the run by rebirthing, resets the plot and restarts with a permanent effect', () => {
    const h = buy();
    fund(h);
    h.action('pad0', 'guard');
    h.action('rebirth', '');
    expect(h.read(coins)).toBe(100);
    expect(h.read(state).rebirths).toBe(1);
    expect(h.read(multiplier)).toBe(2);
    expect(h.read(() => padState(0))).toMatchObject({
      id: '',
      level: 0,
      store: 0,
      guard: false,
      collector: false,
    });
    h.action('pad0', 'press');
    h.step(240);
    expect(h.read(() => padState(0)).store).toBe(20);
  });
  it('successive rebirths add one permanent multiplier each', () => {
    const h = boot();
    fund(h);
    h.action('rebirth', '');
    fund(h);
    h.action('rebirth', '');
    expect(h.read(multiplier)).toBe(3);
    expect(h.read(state).rebirths).toBe(2);
  });
  it('pays elapsed offline income directly and only once per timestamp', () => {
    const h = buy();
    h.read(state).lastSave = 1000;
    h.action('offline', '11000');
    expect(h.read(coins)).toBe(100);
    expect(h.read(state).away).toBe(25);
    h.action('offline', '11000');
    expect(h.read(coins)).toBe(100);
  });
  it('caps offline earnings and clamps a backwards clock to zero', () => {
    const h = buy();
    h.read(state).lastSave = 1000;
    h.action('offline', '7201000');
    expect(h.read(state).away).toBe(9000);
    h.action('offline', '1000');
    expect(h.read(state).away).toBe(0);
  });
  it('reports nominal income per second using current curves and multiplier', () => {
    const h = buy();
    expect(h.read(incomePerSecond)).toBe(2.5);
    fund(h);
    h.action('pad0', 'upgrade');
    expect(h.read(incomePerSecond)).toBe(6.25);
    expect(h.hud().income).toBe(6.25);
  });
  it('keeps full stores intact when a guard protects them', () => {
    const h = buy();
    fund(h);
    h.action('pad0', 'guard');
    h.read(() => padState(0)).store = 100;
    const b = h.bodies.find((b) => b.entity === h.guest.state.player)!;
    b.x = 10;
    b.z = 10;
    h.step(1800);
    expect(h.read(state).stolen).toBe(0);
    expect(h.read(() => padState(0)).store).toBeGreaterThanOrEqual(100);
  });
  it('blocks theft while the player defends the pad', () => {
    const h = buy();
    h.read(() => padState(0)).store = 100;
    h.step(1800);
    expect(h.read(state).stolen).toBe(0);
  });
  it('walks the rival to a distant unguarded store and steals part', () => {
    const h = buy();
    h.read(() => padState(0)).store = 100;
    const b = h.bodies.find((b) => b.entity === h.guest.state.player)!;
    b.x = 10;
    b.z = 10;
    const rival = h.read(() => actors.named('rival')!);
    const before = rival.position.x;
    h.step(1800);
    expect(h.read(state).stolen).toBeGreaterThan(0);
    expect(rival.position.x).toBeLessThan(before);
    expect(
      h.commands.some((c) => c.tag === 'move-character' && c.val.desiredVelocity.x !== 0),
    ).toBe(true);
  });
  it('uses the registered rebirth effect rather than a second income system', () => {
    const h = boot();
    expect(h.read(() => applyEffect(workshop(), 'workshop.rebirth'))).toBe(true);
    expect(h.read(multiplier)).toBe(2);
  });
});
