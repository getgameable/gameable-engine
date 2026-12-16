// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { findOrMakeScreen } from './defaults';
import { createHud } from './hud';
import { bindSlots } from './slots';

describe('the HUD', () => {
  it("draws the bars, the pips, the clock and the banner on the kit's default markup", () => {
    const root = document.createElement('div');
    document.body.append(root);
    const { element } = findOrMakeScreen(root, 'fight');
    const b = bindSlots(element);
    const t = 0;
    const hud = createHud(b, { now: () => t });
    hud.set({
      p1: { name: 'REX STONE', health: 0.5, pips: 2, won: 1 },
      p2: { name: 'MAX STONE', health: 1, pips: 2, won: 0 },
      clock: '57',
      banner: { big: 'ROUND 1', sub: 'FIGHT' },
      help: 'Esc menu',
    });
    expect(b.slot('p1-health').style.width).toBe('50%');
    expect(b.slot('p1-lag').style.width).toBe('50%');
    expect(b.slot('p1-pips').childElementCount).toBe(2);
    expect(b.slot('p1-pips').children[0].classList.contains('on')).toBe(true);
    expect(b.slot('p1-pips').children[1].classList.contains('on')).toBe(false);
    expect(b.slot('clock').textContent).toBe('57');
    expect(b.slot('banner-big').textContent).toBe('ROUND 1');
    expect(b.slot('banner').style.opacity).toBe('1');
    expect(b.slot('help').textContent).toBe('Esc menu');
    hud.set({
      p1: { name: 'REX STONE', health: 0.5 },
      p2: { name: 'MAX STONE', health: 1 },
      banner: null,
    });
    expect(b.slot('banner').style.opacity).toBe('0');
    expect(b.slot('p1-pips').childElementCount).toBe(0);
    root.remove();
  });

  it("holds a combo's count a moment after it ends, and a callout beside it", () => {
    const root = document.createElement('div');
    root.innerHTML = '<div data-slot="p1-combo"></div><div data-slot="pad-note"></div>';
    let t = 0;
    const hud = createHud(bindSlots(root), { now: () => t });
    const combo = root.querySelector<HTMLElement>('[data-slot="p1-combo"]')!;
    const side = { name: 'A', health: 1 };
    hud.set({ p1: { ...side, combo: 3 }, p2: side });
    hud.update(t);
    expect(combo.innerHTML).toBe('3 HITS');
    expect(combo.style.opacity).toBe('1');
    t = 500;
    hud.set({ p1: { ...side, combo: 0 }, p2: side });
    hud.update(t);
    expect(combo.innerHTML).toBe('3 HITS');
    t = 1100;
    hud.update(t);
    expect(Number(combo.style.opacity)).toBeLessThan(1);
    t = 1300;
    hud.update(t);
    expect(combo.innerHTML).toBe('');
    hud.callout(0, 'COUNTER');
    hud.callout(-2 as 0 | 1, 'NOBODY');
    hud.update(t);
    expect(combo.innerHTML).toBe('<small>COUNTER</small>');
    t = 2400;
    hud.update(t);
    expect(combo.innerHTML).toBe('');
    hud.note('CONTROLLER 1 CONNECTED');
    const note = root.querySelector<HTMLElement>('[data-slot="pad-note"]')!;
    expect(note.classList.contains('on')).toBe(true);
    t = 6000;
    hud.update(t);
    expect(note.classList.contains('on')).toBe(false);
    hud.show(false);
    expect(root.style.display).toBe('none');
  });
});
