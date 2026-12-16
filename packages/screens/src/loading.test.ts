// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { createLoadingScreen } from './loading';
import { bindSlots } from './slots';

function screen(html: string) {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

describe('the loading screen', () => {
  it('draws the bar and the words, and offers the modes only when ready', () => {
    const root = screen(
      '<div data-slot="bar"></div><div data-slot="text"></div><div data-slot="modes"></div>',
    );
    const chosen: string[] = [];
    const loading = createLoadingScreen(bindSlots(root), (id) => chosen.push(id));
    loading.modes([
      { id: 'cpu', label: 'SINGLE PLAYER' },
      { id: 'versus', label: 'MULTIPLAYER' },
      { id: 'training', label: 'TRAINING', small: true },
    ]);
    expect(loading.modeIds).toEqual(['cpu', 'versus', 'training']);
    loading.set({ frac: 0.42, text: 'LOADING THE GAME 42%', ready: false });
    expect(root.querySelector<HTMLElement>('[data-slot="bar"]')!.style.width).toBe('42%');
    expect(root.querySelector('[data-slot="text"]')!.textContent).toBe('LOADING THE GAME 42%');
    expect(root.classList.contains('loading')).toBe(true);
    loading.choose();
    expect(chosen).toEqual([]);
    loading.set({ frac: 1, text: 'THE GAME IS READY', ready: true });
    expect(root.classList.contains('loading')).toBe(false);
    loading.mark(loading.marked + 1);
    expect(loading.marked).toBe(1);
    loading.mark(-1);
    expect(loading.marked).toBe(2);
    expect(root.querySelectorAll('button.on').length).toBe(1);
    loading.choose();
    expect(chosen).toEqual(['training']);
    loading.choose(0);
    expect(chosen).toEqual(['training', 'cpu']);
  });

  it("keeps a page's own mode buttons, marks on the mouse and chooses on a click", () => {
    const root = screen(
      '<div data-slot="modes"><button data-mode="cpu" class="on">SINGLE</button><button data-mode="watch">WATCH</button></div>',
    );
    const chosen: string[] = [];
    const loading = createLoadingScreen(bindSlots(root), (id) => chosen.push(id));
    loading.set({ frac: 1, text: '', ready: true });
    const watch = root.querySelector<HTMLButtonElement>('[data-mode="watch"]')!;
    watch.dispatchEvent(new MouseEvent('mouseenter'));
    expect(loading.marked).toBe(1);
    watch.click();
    expect(chosen).toEqual(['watch']);
    loading.hideModes();
    expect(watch.style.display).toBe('none');
    loading.choose();
    expect(chosen).toEqual(['watch']);
  });

  it('hides with a fade or at once, and shows again', () => {
    const root = screen('<div data-slot="bar"></div>');
    const loading = createLoadingScreen(bindSlots(root), () => undefined);
    loading.hide();
    expect(root.classList.contains('gone')).toBe(true);
    expect(loading.shown).toBe(false);
    loading.show();
    expect(root.classList.contains('gone')).toBe(false);
    loading.hide(true);
    expect(root.style.display).toBe('none');
  });
});
