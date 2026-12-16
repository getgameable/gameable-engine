/**
 * A page's own buttons as keys: each element held by a finger presses the key it stands for, through the service's
 * `press`, so the game reads a touch button exactly as it reads that key (held, pressed this step, released). Each
 * button follows its own finger (pointer capture), so two can be held at once; a tap shorter than a frame is held to
 * the next frame, so it is never lost; the element carries a class while held, for the page's own style; a long press
 * opens no context menu.
 *
 * @example
 * ```ts
 * import { bindTouchButtons, input } from 'gameable/input';
 *
 * const module = input({ touch: { sticks: 'left' } });
 * // once the engine has made the service:
 * const buttons = bindTouchButtons(module.service!, [
 *   { element: document.getElementById('brake')!, key: 'Space' },
 *   { element: document.getElementById('kick')!, key: 'KeyJ' },
 * ]);
 * buttons.dispose();
 * ```
 */
import type { InputService } from './module';

/** One button on the page and the key it presses. */
export interface TouchButton {
  /** The element a finger holds. */
  readonly element: HTMLElement;
  /** The key it stands for: a code or alias `keyIndex` accepts. */
  readonly key: string;
}

export interface TouchButtonsOptions {
  /** The class the element carries while held. Default `down`. */
  readonly downClass?: string;
}

/**
 * Wire buttons to the keys they stand for.
 *
 * @param service The input service (its `press`).
 * @param buttons The buttons and their keys.
 * @param options The held class.
 * @returns The binding, with its disposal (every listener removed, every held key let go).
 */
export function bindTouchButtons(
  service: Pick<InputService, 'press'>,
  buttons: readonly TouchButton[],
  options: TouchButtonsOptions = {},
): { dispose(): void } {
  const downClass = options.downClass ?? 'down';
  const undo: (() => void)[] = [];
  for (const { element, key } of buttons) {
    const win = element.ownerDocument.defaultView;
    const view = win ?? window;
    const nextFrame = (fn: () => void): number =>
      typeof view.requestAnimationFrame === 'function'
        ? view.requestAnimationFrame(fn)
        : view.setTimeout(fn, 16);
    const cancelFrame = (id: number): void => {
      if (typeof view.cancelAnimationFrame === 'function') view.cancelAnimationFrame(id);
      else view.clearTimeout(id);
    };
    let held = false;
    // A tap shorter than a frame still counts: a release inside the frame of its press waits for the next frame,
    // so every reader of the frame sees the key down once (a game reads its controls once a rendered frame while
    // the key's edges are published a simulation step at a time).
    let framePassed = true;
    let releaseWanted = false;
    let frame = 0;
    const hold = (on: boolean): void => {
      if (held === on) return;
      held = on;
      service.press(key, on);
      element.classList.toggle(downClass, on);
    };
    const release = (): void => {
      if (!held) return;
      if (framePassed) hold(false);
      else releaseWanted = true;
    };
    const down = (event: PointerEvent): void => {
      event.preventDefault();
      if (typeof element.setPointerCapture === 'function') {
        try {
          element.setPointerCapture(event.pointerId);
        } catch {
          // (a pointer already gone: the button is still pressed this once)
        }
      }
      hold(true);
      framePassed = false;
      releaseWanted = false;
      cancelFrame(frame);
      frame = nextFrame(() => {
        framePassed = true;
        if (releaseWanted) hold(false);
      });
    };
    const up = (event: Event): void => {
      event.preventDefault();
      release();
    };
    const lost = (): void => {
      release();
    };
    const menu = (event: Event): void => {
      event.preventDefault();
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    element.addEventListener('lostpointercapture', lost);
    element.addEventListener('contextmenu', menu);
    undo.push(() => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      element.removeEventListener('lostpointercapture', lost);
      element.removeEventListener('contextmenu', menu);
      cancelFrame(frame);
      hold(false);
    });
  }
  return {
    dispose() {
      for (const off of undo.splice(0)) off();
    },
  };
}
