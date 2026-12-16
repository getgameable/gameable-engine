// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { createPauseScreen, keyCapsHtml, type PauseModel } from './pause';
import { bindSlots } from './slots';

const MODEL: PauseModel = {
  title: 'REX STONE · STRINGS',
  sub: '1 of 2 found · F to fight on',
  groups: [
    {
      name: 'BOXING',
      rows: [
        { name: 'One-two', keys: [[{ text: 'J' }], [{ text: 'J' }]], ends: 'a cross' },
        { name: '? ? ?', keys: [[{ text: 'K' }]], ends: 'try a kick first', locked: true },
      ],
    },
  ],
};

describe('the pause screen', () => {
  it("writes key caps as markup, notes beside them, and a locked row's tail", () => {
    expect(
      keyCapsHtml([[{ text: 'J' }], [{ text: ';' }, { text: '+', note: true }, { text: 'K' }]]),
    ).toBe('<b>J</b><i>›</i><b>;</b><i>+</i><b>K</b>');
    expect(keyCapsHtml([[{ text: '<' }]], true)).toBe('<b>&lt;</b><i>› …</i>');
  });

  it("draws the move list on the kit's own rows, or on the page's templates", () => {
    const plain = document.createElement('div');
    plain.innerHTML =
      '<div data-slot="pause-title"></div><div data-slot="pause-sub"></div><div data-slot="pause-list"></div>';
    const pause = createPauseScreen(bindSlots(plain));
    expect(plain.style.display).toBe('none');
    pause.show(MODEL);
    expect(pause.shown).toBe(true);
    expect(plain.style.display).toBe('');
    expect(plain.querySelector('[data-slot="pause-title"]')!.textContent).toBe(
      'REX STONE · STRINGS',
    );
    const rows = [...plain.querySelectorAll('[data-slot="pause-list"] .gs-row')];
    expect(rows.length).toBe(2);
    expect(rows[1].classList.contains('locked')).toBe(true);
    expect(rows[0].querySelector('.gs-keys')!.innerHTML).toBe('<b>J</b><i>›</i><b>J</b>');
    pause.show(MODEL);
    expect(plain.querySelectorAll('.gs-row').length).toBe(2);
    pause.hide();
    expect(plain.style.display).toBe('none');

    const page = document.createElement('div');
    page.innerHTML = `<div data-slot="pause-title"></div><div data-slot="pause-list">
      <template data-slot="pause-group"><h3 data-slot="group-name"></h3></template>
      <template data-slot="pause-row"><p><b data-slot="row-name"></b><span data-slot="row-keys"></span><em data-slot="row-ends"></em></p></template></div>`;
    createPauseScreen(bindSlots(page)).show(MODEL);
    expect(page.querySelector('h3')!.textContent).toBe('BOXING');
    const ps = [...page.querySelectorAll('p')];
    expect(ps.length).toBe(2);
    expect(ps[1].classList.contains('locked')).toBe(true);
    expect(ps[1].querySelector('em')!.textContent).toBe('try a kick first');
  });
});

it('the pause screen holds and releases only its menu reason', () => {
  const push = vi.fn(),
    pop = vi.fn();
  vi.stubGlobal('__gameable', { pause: { push, pop } });
  try {
    const root = document.createElement('div');
    root.innerHTML = '<div data-slot="pause-list"></div>';
    const screen = createPauseScreen(bindSlots(root));
    screen.show(MODEL);
    screen.show(MODEL);
    expect(push).toHaveBeenCalledExactlyOnceWith('menu');
    screen.hide();
    screen.hide();
    expect(pop).toHaveBeenCalledExactlyOnceWith('menu');
  } finally {
    vi.unstubAllGlobals();
  }
});
