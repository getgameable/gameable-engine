// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import type { FigureOf } from './pictures';
import { createSelectScreen, type SelectOptions } from './select';
import { bindSlots } from './slots';

const ROSTER = ['rex', 'max', 'brock', 'kai', 'elio', 'bill', 'navid', 'lian'].map((id) => ({
  id,
  name: id.toUpperCase(),
  tile: `${id}.jpg`,
}));

function make(html: string, extra: Partial<SelectOptions> = {}) {
  const root = document.createElement('div');
  root.innerHTML = html;
  const picks: string[] = [];
  const events: string[] = [];
  const select = createSelectScreen(bindSlots(root), {
    roster: ROSTER,
    columns: 3,
    onPick: (id, side, how) =>
      picks.push(`${id}:${side === undefined ? '-' : String(side)}:${how}`),
    onFight: () => events.push('fight'),
    onBack: () => events.push('back'),
    onTab: (t) => events.push(`tab:${t}`),
    ...extra,
  });
  return { root, select, picks, events };
}

const PAGE = `
<div data-slot="tiles"><template data-slot="tile"><button class="tile"><img data-slot="tile-image" /><span data-slot="tile-tag"></span><span data-slot="tile-name"></span></button></template></div>
<div data-slot="picking"></div><div data-slot="p1-name"></div><div data-slot="p2-name"></div>
<div data-slot="tape"><template data-slot="tape-column"><div class="col"><div data-slot="tape-line"></div><div data-slot="tape-bars"><template data-slot="tape-bar"><div class="bar"><span data-slot="bar-name"></span><i data-slot="bar-fill"></i><span data-slot="bar-value"></span></div></template></div></div></template></div>
<button data-slot="back"></button><button data-slot="tab-1v1"></button><span data-slot="tab-sep"></span><button data-slot="tab-rumble"></button><button data-slot="fight"></button>`;

describe('the select screen', () => {
  it("makes the tiles from the roster on the page's template and tags the two picked", () => {
    const { root, select, picks } = make(PAGE);
    const tiles = [...root.querySelectorAll<HTMLElement>('button.tile')];
    expect(tiles.length).toBe(8);
    expect(tiles[0].querySelector('img')!.getAttribute('src')).toBe('rex.jpg');
    expect(tiles[0].textContent).toContain('REX');
    select.set({
      pair: ['rex', 'max'],
      picking: 'PICK PLAYER 1',
      tags: { p1: 'P1', other: 'CPU' },
    });
    expect(tiles[0].classList.contains('p1')).toBe(true);
    expect(tiles[1].classList.contains('p2')).toBe(true);
    expect(tiles[1].classList.contains('pvp')).toBe(false);
    expect(tiles[0].querySelector('[data-slot="tile-tag"]')!.textContent).toBe('P1');
    expect(tiles[1].querySelector('[data-slot="tile-tag"]')!.textContent).toBe('CPU');
    expect(tiles[1].querySelector('[data-slot="tile-tag"]')!.classList.contains('cpu')).toBe(true);
    expect(root.querySelector('[data-slot="picking"]')!.textContent).toBe('PICK PLAYER 1');
    expect(root.querySelector('[data-slot="p2-name"]')!.textContent).toBe('MAX');
    tiles[3].click();
    expect(picks).toEqual(['kai:-:click']);
    // the same fighter for both: one tag says both; a person on the other side: the pvp class
    select.set({ pair: ['rex', 'rex'], pvp: true, tags: { other: 'P2' } });
    expect(tiles[0].querySelector('[data-slot="tile-tag"]')!.textContent).toBe('P1 · P2');
    select.set({ pair: ['rex', 'max'], pvp: true, tags: { other: 'P2' } });
    expect(tiles[1].classList.contains('pvp')).toBe(true);
    expect(tiles[1].querySelector('[data-slot="tile-tag"]')!.classList.contains('p2')).toBe(true);
  });

  it("names a fighter off the roster by the game's own name", () => {
    const { root, select } = make(PAGE, {
      name: (id) => (id === 'max2' ? 'MAX STONE' : undefined),
    });
    select.set({ pair: ['rex', 'max2'] });
    expect(root.querySelector('[data-slot="p2-name"]')!.textContent).toBe('MAX STONE');
    expect(root.querySelector('[data-slot="p1-name"]')!.textContent).toBe('REX');
  });

  it("tags a rumble's fighters and hides the tape on that tab", () => {
    const { root, select } = make(PAGE);
    select.set({
      pair: ['rex', 'max'],
      rumble: ['rex', 'max', 'brock', 'kai'],
      tab: 'rumble',
      rumbleOn: true,
      picking: '4 FIGHTERS IN THE RUMBLE',
    });
    const tags = [...root.querySelectorAll('[data-slot="tile-tag"]')].map((t) => t.textContent);
    expect(tags).toEqual(['P1', 'CPU', 'CPU', 'CPU', '', '', '', '']);
    expect(root.querySelector<HTMLElement>('[data-slot="tape"]')!.style.visibility).toBe('hidden');
    expect(
      root.querySelector<HTMLElement>('[data-slot="tab-rumble"]')!.classList.contains('on'),
    ).toBe(true);
    expect(root.querySelector<HTMLElement>('[data-slot="tab-rumble"]')!.style.display).toBe('');
    select.set({ pair: ['rex', 'max'], rumbleOn: false });
    expect(root.querySelector<HTMLElement>('[data-slot="tab-rumble"]')!.style.display).toBe('none');
    expect(root.querySelector<HTMLElement>('[data-slot="tape"]')!.style.visibility).toBe('');
  });

  it('steps a side across the grid: along a row and on into the next, round a column', () => {
    const { select, picks } = make(PAGE);
    select.set({ pair: ['rex', 'max'] });
    // 3 to a row: rex max brock / kai elio bill / navid lian
    expect(select.step(0, 1, 0)).toBe('max');
    select.set({ pair: ['max', 'max'] });
    expect(select.step(0, 1, 0)).toBe('brock');
    select.set({ pair: ['brock', 'max'] });
    expect(select.step(0, 1, 0)).toBe('kai');
    select.set({ pair: ['rex', 'max'] });
    expect(select.step(0, -1, 0)).toBe('lian');
    // down the third column: brock, bill, then round to brock (only two rows have a third tile)
    select.set({ pair: ['brock', 'max'] });
    expect(select.step(0, 0, 1)).toBe('bill');
    select.set({ pair: ['bill', 'max'] });
    expect(select.step(0, 0, 1)).toBe('brock');
    select.set({ pair: ['rex', 'max'] });
    expect(select.step(1, 0, -1)).toBe('lian');
    expect(picks.at(-1)).toBe('lian:1:step');
  });

  it("draws the tale of the tape from the page's templates, and the buttons tell the game", () => {
    const { root, select, events } = make(PAGE, {
      tape: (id) => ({ line: `${id} line`, bars: [{ name: 'POWER', value: 80 }] }),
    });
    select.set({ pair: ['rex', 'max'] });
    const cols = [...root.querySelectorAll('[data-slot="tape"] .col')];
    expect(cols.length).toBe(2);
    expect(cols[0].classList.contains('l')).toBe(true);
    expect(cols[1].textContent).toContain('max line');
    expect(cols[0].querySelector<HTMLElement>('[data-slot="bar-fill"]')!.style.width).toBe('80%');
    root.querySelector<HTMLButtonElement>('[data-slot="fight"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-slot="tab-rumble"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-slot="back"]')!.click();
    expect(events).toEqual(['fight', 'tab:rumble', 'back']);
  });

  it("shows the picked fighter in a game's own figure, with the pick move on a pick", () => {
    const shown: string[] = [];
    const figure: FigureOf = (_slot, side) => ({
      show: (id, picked) => shown.push(`${String(side)}:${id}${picked ? '!' : ''}`),
      setPlaying: (on) => shown.push(`${String(side)}:${on ? 'play' : 'stop'}`),
      dispose: () => undefined,
    });
    const { select } = make('<div data-slot="p1-figure"></div><div data-slot="p2-figure"></div>', {
      figure,
    });
    select.set({ pair: ['rex', 'max'], picked: 0 });
    select.show();
    select.hide();
    expect(shown).toEqual(['0:rex!', '1:max', '0:play', '1:play', '0:stop', '1:stop']);
  });
});
