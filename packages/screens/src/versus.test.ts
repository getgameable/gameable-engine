// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { bindSlots } from './slots';
import { createVersusScreen } from './versus';

const PAGE = `<div data-slot="p1-name"></div><div data-slot="p2-name"></div><div data-slot="more"></div>
<div data-slot="text"></div><div data-slot="bar"></div><div data-slot="spinner"></div><button data-slot="back"></button>`;

describe('the versus screen', () => {
  it('names both sides over two lines, says the rest of a rumble, and reports the load', () => {
    const root = document.createElement('div');
    root.innerHTML = PAGE;
    let t = 1000;
    const backs: number[] = [];
    const versus = createVersusScreen(bindSlots(root), {
      name: (id) => id.toUpperCase().replace('-', ' '),
      onBack: () => backs.push(1),
      now: () => t,
    });
    expect(root.style.display).toBe('none');
    versus.show('rex-stone', ['max-stone', 'brock', 'kai']);
    expect(versus.shown).toBe(true);
    expect(versus.shownAt).toBe(1000);
    expect(root.querySelector('[data-slot="p1-name"]')!.innerHTML).toBe('REX<br>STONE');
    expect(root.querySelector('[data-slot="more"]')!.textContent).toBe('+ BROCK, KAI');
    expect(root.querySelector('[data-slot="text"]')!.textContent).toBe('LOADING THE FIGHTERS 0%');
    versus.progress(0.5, false, '');
    expect(root.querySelector('[data-slot="text"]')!.textContent).toBe('LOADING THE FIGHTERS 50%');
    expect(root.querySelector<HTMLElement>('[data-slot="bar"]')!.style.width).toBe('50%');
    expect(root.querySelector<HTMLElement>('[data-slot="back"]')!.style.display).toBe('none');
    versus.progress(0.9, true, '');
    expect(root.querySelector('[data-slot="text"]')!.textContent).toBe('THE FIGHTERS ARE READY');
    expect(root.querySelector<HTMLElement>('[data-slot="bar"]')!.style.width).toBe('100%');
    expect(root.querySelector<HTMLElement>('[data-slot="spinner"]')!.style.visibility).toBe(
      'hidden',
    );
    versus.progress(0.3, false, 'KAI LONG');
    expect(root.querySelector('[data-slot="text"]')!.textContent).toBe('KAI LONG DID NOT LOAD');
    expect(root.querySelector<HTMLElement>('[data-slot="back"]')!.style.display).toBe('');
    root.querySelector<HTMLButtonElement>('[data-slot="back"]')!.click();
    expect(backs).toEqual([1]);
    t = 1600;
    vi.useFakeTimers();
    versus.hide();
    expect(root.classList.contains('gone')).toBe(true);
    vi.advanceTimersByTime(600);
    expect(root.style.display).toBe('none');
    vi.useRealTimers();
  });
});
