// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { findOrMakeScreen } from './defaults';
import { bindSlots, cloneSlots } from './slots';

describe('slots', () => {
  it('binds every data-slot under a root, and stands in for the ones a page leaves out', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div data-slot="bar"></div><span data-slot="text"></span>';
    const b = bindSlots(root);
    expect(b.has('bar')).toBe(true);
    expect(b.slot('text').tagName).toBe('SPAN');
    const missing = b.slot('clock');
    missing.textContent = '57';
    expect(b.has('clock')).toBe(false);
    expect(b.slot('clock')).toBe(missing);
    expect(b.missing).toEqual(['clock']);
  });

  it("keeps a nested screen's slots to that screen", () => {
    const root = document.createElement('div');
    root.dataset.screen = 'fight';
    root.innerHTML =
      '<div data-slot="clock"></div><div data-screen="touch"><div data-slot="stick"></div></div>';
    const b = bindSlots(root);
    expect(b.has('clock')).toBe(true);
    expect(b.has('stick')).toBe(false);
  });

  it("clones a template and binds the clone's own slots", () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<div data-slot="tiles"><template data-slot="tile"><button><i data-slot="tile-name"></i></button></template></div>';
    const b = bindSlots(root);
    expect(b.has('tile')).toBe(false);
    const t = b.template('tile');
    expect(t).not.toBeNull();
    const row = cloneSlots(t!);
    row.slot('tile-name').textContent = 'REX';
    expect(row.root.tagName).toBe('BUTTON');
    expect(row.root.textContent).toBe('REX');
  });

  it("finds a page's screen, or makes the kit's default with the same slots", () => {
    const root = document.createElement('div');
    root.innerHTML = '<div data-screen="loading" id="mine"><div data-slot="bar"></div></div>';
    document.body.append(root);
    expect(findOrMakeScreen(root, 'loading').made).toBe(false);
    expect(findOrMakeScreen(root, 'loading').element.id).toBe('mine');
    const fight = findOrMakeScreen(root, 'fight');
    expect(fight.made).toBe(true);
    const b = bindSlots(fight.element);
    for (const name of [
      'p1-health',
      'p2-health',
      'clock',
      'banner-big',
      'p1-combo',
      'help',
      'pad-note',
    ])
      expect(b.has(name)).toBe(true);
    expect(document.head.querySelector('style[data-gameable-screens]')).not.toBeNull();
    root.remove();
  });
});
