// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { screensEvents, screensHud } from './hudRenderer';
import { createScreens, type Screens } from './screens';

const ROSTER = ['rex', 'max', 'brock', 'kai', 'elio', 'bill'].map((id) => ({
  id,
  name: id.toUpperCase(),
}));

const open: Screens[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.dispose();
});

function key(code: string): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true }));
}

function pad(pressed: number[]): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({
    pressed: pressed.includes(i),
    touched: false,
    value: 0,
  }));
  return {
    index: 0,
    connected: true,
    axes: [0, 0],
    buttons,
    id: 'pad',
    mapping: 'standard',
    timestamp: 0,
  } as unknown as Gamepad;
}

describe('the screen kit', () => {
  it('makes every screen a page lacks, with the default markup, and takes it off on dispose', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div data-screen="loading"><div data-slot="bar"></div></div>';
    document.body.append(root);
    const screens = createScreens({
      root,
      roster: ROSTER,
      loop: false,
      modes: [{ id: 'cpu', label: 'SINGLE PLAYER' }],
    });
    open.push(screens);
    expect(screens.made).toEqual(['select', 'versus', 'fight', 'touch', 'pause']);
    expect(screens.missing.loading).toContain('text');
    expect(root.querySelectorAll('[data-screen]').length).toBe(6);
    expect(root.querySelectorAll('[data-screen="select"] .gs-tile').length).toBe(6);
    expect(screens.loading.modeIds).toEqual(['cpu']);
    screens.dispose();
    open.pop();
    expect(root.querySelectorAll('[data-screen]').length).toBe(1);
    root.remove();
  });

  it("shows one full screen at a time, and the fight's HUD under the versus screen", () => {
    const root = document.createElement('div');
    document.body.append(root);
    const screens = createScreens({ root, roster: ROSTER, loop: false });
    open.push(screens);
    const el = (name: string): HTMLElement =>
      root.querySelector<HTMLElement>(`[data-screen="${name}"]`)!;
    expect(screens.shown).toBe('loading');
    expect(el('fight').style.display).toBe('none');
    screens.show('select');
    expect(el('loading').classList.contains('gone')).toBe(true);
    expect(el('select').style.display).toBe('');
    screens.fight(true);
    screens.show('versus');
    screens.versus.show('rex', ['max']);
    expect(el('select').style.display).toBe('none');
    expect(el('versus').style.display).toBe('');
    expect(el('fight').style.display).toBe('');
    expect(screens.fighting).toBe(true);
    screens.show('none');
    expect(el('versus').style.display).toBe('none');
    root.remove();
  });

  it('routes the keys and a controller to the screen that is up', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const lines: string[] = [];
    let pressed: number[] = [];
    const screens = createScreens({
      root,
      roster: ROSTER,
      columns: 3,
      loop: false,
      modes: [
        { id: 'cpu', label: 'SINGLE' },
        { id: 'watch', label: 'WATCH' },
      ],
      on: screensEvents((line) => lines.push(line)),
      navigator: { getGamepads: () => [pad(pressed)] },
    });
    open.push(screens);
    // the loading screen: nothing until ready, then the modes by the keys
    key('Enter');
    screens.update(0);
    expect(lines).toEqual([]);
    screens.loading.set({ frac: 1, text: '', ready: true });
    key('ArrowDown');
    key('Enter');
    screens.update(0);
    expect(lines).toEqual(['screens:mode:watch']);
    // the select screen: player 1 on the letters, the other on the arrows, a controller's ok fights
    screens.show('select');
    screens.select.set({ pair: ['rex', 'max'] });
    key('KeyD');
    key('ArrowDown');
    screens.update(0);
    expect(lines.slice(1)).toEqual(['screens:pick:max:0:step', 'screens:pick:elio:1:step']);
    pressed = [0];
    screens.update(0);
    expect(lines.at(-1)).toBe('screens:fight');
    pressed = [];
    screens.update(0);
    key('Escape');
    screens.update(0);
    expect(lines.at(-1)).toBe('screens:back:select');
    // the versus screen: back out; the fight: the menu
    screens.show('versus');
    screens.versus.show('rex', ['max']);
    pressed = [1];
    screens.update(0);
    expect(lines.at(-1)).toBe('screens:back:versus');
    pressed = [];
    screens.update(0);
    screens.show('none');
    screens.fight(true);
    key('Escape');
    screens.update(0);
    expect(lines.at(-1)).toBe('screens:menu');
    // the versus screen took itself down into the fight: the game's own keys reach the game (nothing cleared)
    screens.show('versus');
    screens.versus.show('rex', ['max']);
    screens.versus.hide(true);
    key('KeyF');
    screens.update(0);
    expect(screens.shown).toBe('none');
    expect(screens.keys.take('KeyF')).toBe(true);
    root.remove();
  });

  it("is driven as a HUD renderer by a script game's model", () => {
    const root = document.createElement('div');
    document.body.append(root);
    const screens = createScreens({ root, loop: false });
    open.push(screens);
    const hud = screensHud(screens);
    expect(hud.set(undefined)).toBe(false);
    expect(
      hud.set(
        JSON.stringify({
          screens: {
            roster: ROSTER,
            modes: [{ id: 'cpu', label: 'SINGLE PLAYER' }],
            loading: { frac: 1, text: 'READY', ready: true },
            show: 'select',
            select: { pair: ['rex', 'max'], picking: 'PICK PLAYER 1' },
          },
        }),
      ),
    ).toBe(true);
    expect(screens.shown).toBe('select');
    expect(screens.select.ids.length).toBe(6);
    expect(root.querySelector('[data-screen="select"] [data-slot="picking"]')!.textContent).toBe(
      'PICK PLAYER 1',
    );
    hud.set(
      JSON.stringify({
        screens: {
          show: 'versus',
          versus: { p1: 'rex', others: ['max'], frac: 0.5 },
          fight: true,
        },
      }),
    );
    expect(screens.versus.shown).toBe(true);
    expect(screens.fighting).toBe(true);
    expect(root.querySelector('[data-screen="versus"] [data-slot="text"]')!.textContent).toBe(
      'LOADING THE FIGHTERS 50%',
    );
    hud.set(
      JSON.stringify({
        screens: {
          versus: null,
          show: 'none',
          hud: {
            p1: { name: 'REX', health: 0.25 },
            p2: { name: 'MAX', health: 1 },
            clock: '12',
          },
          callout: { side: 0, text: 'COUNTER', seq: 1 },
        },
      }),
    );
    expect(screens.versus.shown).toBe(false);
    expect(root.querySelector('[data-screen="fight"] [data-slot="clock"]')!.textContent).toBe('12');
    screens.update(0);
    expect(root.querySelector('[data-screen="fight"] [data-slot="p1-combo"]')!.innerHTML).toBe(
      '<small>COUNTER</small>',
    );
    hud.set(JSON.stringify({ screens: { pause: { title: 'STRINGS', groups: [] } } }));
    expect(screens.pause.shown).toBe(true);
    hud.clear();
    expect(screens.pause.shown).toBe(false);
    expect(screens.fighting).toBe(false);
    root.remove();
  });
});
