// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bindTouchButtons } from './touchButtons';

afterEach(() => {
  document.body.replaceChildren();
});

/**
 * Dispatch a pointer event on an element (jsdom has no PointerEvent: a MouseEvent carrying a pointer id does).
 *
 * @param element The button.
 * @param type The event type.
 */
function pointer(element: HTMLElement, type: string): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: 7 });
  element.dispatchEvent(event);
  return event;
}

/** A frame's worth of waiting (jsdom has no animation frames: the binding falls back to a short timer). */
const frame = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40));

describe('bindTouchButtons', () => {
  it('presses the key while the finger holds the button, with the held class, and lets go on up or cancel', async () => {
    const brake = document.createElement('div');
    const kick = document.createElement('div');
    document.body.append(brake, kick);
    const press = vi.fn<(key: string, down: boolean) => void>();
    const buttons = bindTouchButtons({ press }, [
      { element: brake, key: 'Space' },
      { element: kick, key: 'KeyJ' },
    ]);
    const down = pointer(brake, 'pointerdown');
    expect(down.defaultPrevented).toBe(true);
    expect(press).toHaveBeenLastCalledWith('Space', true);
    expect(brake.classList.contains('down')).toBe(true);
    // (a second finger on the other button: its own key, the first still held)
    pointer(kick, 'pointerdown');
    expect(press).toHaveBeenLastCalledWith('KeyJ', true);
    expect(brake.classList.contains('down')).toBe(true);
    await frame();
    pointer(brake, 'pointerup');
    expect(press).toHaveBeenLastCalledWith('Space', false);
    expect(brake.classList.contains('down')).toBe(false);
    pointer(kick, 'pointercancel');
    expect(press).toHaveBeenLastCalledWith('KeyJ', false);
    expect(press).toHaveBeenCalledTimes(4);
    // (a long press opens no menu)
    expect(pointer(brake, 'contextmenu').defaultPrevented).toBe(true);
    buttons.dispose();
  });

  it('holds a tap shorter than a frame to the next frame, so a reader of the frame sees the key down once', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const press = vi.fn<(key: string, down: boolean) => void>();
    const buttons = bindTouchButtons({ press }, [{ element, key: 'KeyJ' }]);
    pointer(element, 'pointerdown');
    pointer(element, 'pointerup');
    // (the release waits)
    expect(press).toHaveBeenCalledTimes(1);
    expect(press).toHaveBeenLastCalledWith('KeyJ', true);
    expect(element.classList.contains('down')).toBe(true);
    await frame();
    expect(press).toHaveBeenCalledTimes(2);
    expect(press).toHaveBeenLastCalledWith('KeyJ', false);
    expect(element.classList.contains('down')).toBe(false);
    // (a press that outlives the frame lets go at once)
    pointer(element, 'pointerdown');
    await frame();
    pointer(element, 'pointerup');
    expect(press).toHaveBeenCalledTimes(4);
    expect(press).toHaveBeenLastCalledWith('KeyJ', false);
    buttons.dispose();
  });

  it('lets a held key go when the capture is lost or the binding is disposed, and listens no more after', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const press = vi.fn<(key: string, down: boolean) => void>();
    const buttons = bindTouchButtons({ press }, [{ element, key: 'KeyE' }], { downClass: 'held' });
    pointer(element, 'pointerdown');
    expect(element.classList.contains('held')).toBe(true);
    await frame();
    pointer(element, 'lostpointercapture');
    expect(press).toHaveBeenLastCalledWith('KeyE', false);
    expect(element.classList.contains('held')).toBe(false);
    pointer(element, 'pointerdown');
    expect(press).toHaveBeenCalledTimes(3);
    buttons.dispose();
    expect(press).toHaveBeenLastCalledWith('KeyE', false);
    pointer(element, 'pointerdown');
    expect(press).toHaveBeenCalledTimes(4);
  });
});
