// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bindSlots } from './slots';
import { createTouchControls, type TouchButton, type TouchControls } from './touch';

const open: TouchControls[] = [];
afterEach(() => {
  for (const t of open.splice(0)) t.dispose();
  vi.useRealTimers();
});

/**
 * A finger's pointer event, as the browser would send it.
 *
 * @param target Where it lands.
 * @param type The event.
 * @param id The pointer.
 * @param x Client x.
 * @param y Client y.
 */
function finger(target: Element, type: string, id: number, x: number, y: number): void {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: 'touch' },
    clientX: { value: x },
    clientY: { value: y },
  });
  target.dispatchEvent(e);
}

function make(buttons: TouchButton[] = [{ id: 'P', label: 'PUNCH', hold: 'power' }, { id: 'B', label: 'BLOCK' }]) {
  const root = document.createElement('div');
  root.innerHTML =
    '<div data-slot="stick"></div><div data-slot="buttons"></div><button data-slot="menu"></button><div data-slot="turn"></div>';
  document.body.append(root);
  const zone = root.querySelector<HTMLElement>('[data-slot="stick"]')!;
  zone.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 400,
    height: 400,
    right: 400,
    bottom: 400,
    x: 0,
    y: 0,
    toJSON: () => undefined,
  });
  const menus: number[] = [];
  const touch = createTouchControls(bindSlots(root), {
    buttons,
    onMenu: () => menus.push(1),
  });
  open.push(touch);
  return { root, zone, touch, menus };
}

describe('the touch controls', () => {
  it('reads the stick as a direction past a third of its reach, where the thumb lands', () => {
    const { zone, touch } = make();
    finger(zone, 'pointerdown', 7, 100, 300);
    expect(touch.state.x).toBe(0);
    finger(zone, 'pointermove', 7, 140, 300);
    expect(touch.state.x).toBe(1);
    finger(zone, 'pointermove', 7, 100, 260);
    expect(touch.state).toMatchObject({ x: 0, y: 1 });
    finger(zone, 'pointermove', 7, 100, 340);
    expect(touch.state.y).toBe(-1);
    finger(zone, 'pointerup', 7, 100, 340);
    expect(touch.state).toMatchObject({ x: 0, y: 0 });
  });

  it('holds a plain button while a finger is on it; a strike taps quick and holds with its modifier', () => {
    vi.useFakeTimers();
    const { root, touch } = make();
    const punch = root.querySelector<HTMLElement>('[data-button="P"]')!;
    const block = root.querySelector<HTMLElement>('[data-button="B"]')!;
    expect(punch.textContent).toBe('PUNCH');
    finger(block, 'pointerdown', 1, 0, 0);
    expect(touch.held('B')).toBe(true);
    finger(block, 'pointerup', 1, 0, 0);
    expect(touch.held('B')).toBe(false);
    // a tap: the quick press as the finger lifts, for a controller's shortest press
    finger(punch, 'pointerdown', 2, 0, 0);
    expect(touch.held('P')).toBe(false);
    vi.advanceTimersByTime(60);
    finger(punch, 'pointerup', 2, 0, 0);
    expect(touch.held('P')).toBe(true);
    expect(touch.held('power')).toBe(false);
    vi.advanceTimersByTime(60);
    expect(touch.held('P')).toBe(false);
    // a hold: the press with its modifier, until the finger lifts
    finger(punch, 'pointerdown', 3, 0, 0);
    vi.advanceTimersByTime(200);
    expect(touch.held('P')).toBe(true);
    expect(touch.held('power')).toBe(true);
    finger(punch, 'pointerup', 3, 0, 0);
    expect(touch.held('P')).toBe(false);
    expect(touch.held('power')).toBe(false);
  });

  it('keeps a shared modifier while another button still holds it', () => {
    vi.useFakeTimers();
    const { root, touch } = make([
      { id: 'P', label: 'PUNCH', hold: 'power' },
      { id: 'K', label: 'KICK', hold: 'power' },
    ]);
    const punch = root.querySelector<HTMLElement>('[data-button="P"]')!;
    const kick = root.querySelector<HTMLElement>('[data-button="K"]')!;
    finger(punch, 'pointerdown', 1, 0, 0);
    finger(kick, 'pointerdown', 2, 0, 0);
    vi.advanceTimersByTime(200);
    expect(touch.held('power')).toBe(true);
    finger(punch, 'pointerup', 1, 0, 0);
    expect(touch.held('P')).toBe(false);
    expect(touch.held('K')).toBe(true);
    expect(touch.held('power')).toBe(true);
    finger(kick, 'pointerup', 2, 0, 0);
    expect(touch.held('power')).toBe(false);
  });

  it('shows in a fight on a touch screen only, releases everything when the fight ends, and the menu button asks for the menu', () => {
    const { root, touch, menus } = make();
    touch.setFight(true);
    expect(root.classList.contains('on')).toBe(false);
    window.dispatchEvent(new Event('touchstart'));
    expect(touch.coarse).toBe(true);
    expect(root.classList.contains('on')).toBe(true);
    expect(document.body.classList.contains('touchscreen')).toBe(true);
    const block = root.querySelector<HTMLElement>('[data-button="B"]')!;
    finger(block, 'pointerdown', 1, 0, 0);
    touch.setFight(false);
    expect(touch.held('B')).toBe(false);
    expect(root.classList.contains('on')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
    expect(touch.coarse).toBe(false);
    root.querySelector<HTMLButtonElement>('[data-slot="menu"]')!.click();
    expect(menus).toEqual([1]);
  });
});
