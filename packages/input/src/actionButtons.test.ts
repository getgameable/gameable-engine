// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { keyIndex } from './keycodes';
import { isDown, wasPressed, wasReleased } from './state';
import { input } from './module';
import type { HostContext } from '@gameable/core';

const pointer = (button: Element, type: string, pointerId = 1) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerType: 'touch', pointerId });
  button.dispatchEvent(event);
};

it('shows a declared touch button and fires through capture and the existing key lanes', () => {
  const module = input({ target: window, focused: true });
  const service = module.init({} as HostContext);
  const buttons = [{ label: 'FIRE', key: 'TouchButton0' }];
  const read = () => ({
    down: isDown(service.state, keyIndex('TouchButton0')),
    pressed: wasPressed(service.state, keyIndex('TouchButton0')),
    released: wasReleased(service.state, keyIndex('TouchButton0')),
  });
  try {
    service.bindTouchActions(buttons);
    const button = document.querySelector('.gameable-action-buttons button')!;
    expect(button.textContent).toBe('FIRE');
    pointer(button, 'pointerdown');
    module.fixedUpdate(1 / 60);
    expect(read()).toEqual({ down: true, pressed: true, released: false });
    module.fixedUpdate(1 / 60);
    expect(read().pressed).toBe(false);
    pointer(button, 'pointerup');
    module.fixedUpdate(1 / 60);
    expect(read()).toEqual({ down: false, pressed: false, released: true });
    // Even a short press between rendered frames survives until a fixed step.
    pointer(button, 'pointerdown');
    pointer(button, 'pointercancel');
    module.beginFrame();
    module.endFrame();
    module.fixedUpdate(1 / 60);
    expect(read()).toEqual({ down: false, pressed: true, released: true });
    pointer(button, 'pointerdown');
    pointer(button, 'pointerdown', 2);
    pointer(button, 'pointerup');
    module.fixedUpdate(1 / 60);
    expect(read().down).toBe(true);
    window.dispatchEvent(new Event('blur'));
    module.fixedUpdate(1 / 60);
    expect(read().down).toBe(false);
  } finally {
    module.dispose();
  }
  expect(document.querySelector('.gameable-action-buttons')).toBeNull();
});
