// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { createKeys, type Keys } from './keys';

const open: Keys[] = [];
afterEach(() => {
  for (const k of open.splice(0)) k.dispose();
});

function key(
  type: 'keydown' | 'keyup',
  code: string,
  init: KeyboardEventInit = {},
  target: EventTarget = window,
): void {
  target.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init }));
}

describe('keys', () => {
  it('knows a key held, a tap shorter than a frame, and a press taken once', () => {
    const keys = createKeys(window);
    open.push(keys);
    key('keydown', 'KeyJ');
    key('keyup', 'KeyJ');
    expect(keys.held('KeyJ')).toBe(false);
    expect(keys.tapped('KeyJ')).toBe(true);
    keys.clearTapped(['KeyJ']);
    expect(keys.tapped('KeyJ')).toBe(false);
    expect(keys.take('KeyJ')).toBe(true);
    expect(keys.take('KeyJ')).toBe(false);
    key('keydown', 'KeyK', { repeat: true });
    expect(keys.held('KeyK')).toBe(true);
    expect(keys.take('KeyK')).toBe(false);
  });

  it('forgets presses on clear and holds on blur, and never reads typing in a field', () => {
    const keys = createKeys(window);
    open.push(keys);
    key('keydown', 'Enter');
    keys.clear();
    expect(keys.take('Enter')).toBe(false);
    expect(keys.held('Enter')).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(keys.held('Enter')).toBe(false);
    const field = document.createElement('input');
    document.body.append(field);
    key('keydown', 'KeyA', {}, field);
    expect(keys.held('KeyA')).toBe(false);
    field.remove();
  });
});
