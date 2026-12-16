/**
 * The keyboard as a fighting game reads it: a key held now, a key pressed
 * since the game last looked (so a tap shorter than a frame still counts), and
 * a press taken once for a menu. Typing in a field is never a game key.
 */

/** The keys. */
export interface Keys {
  /**
   * Down now.
   *
   * @param code A `KeyboardEvent.code`.
   * @returns True while held.
   */
  held(code: string): boolean;
  /**
   * Down now, or pressed since the last `clearTapped` of it (a tap shorter than a frame counts).
   *
   * @param code A `KeyboardEvent.code`.
   * @returns True when held or tapped.
   */
  tapped(code: string): boolean;
  /**
   * The game has read these keys this frame: their taps are spent.
   *
   * @param codes The codes read.
   */
  clearTapped(codes: Iterable<string>): void;
  /**
   * A press (not a repeat) not yet taken: for menus and switches. Taking it spends it.
   *
   * @param code A `KeyboardEvent.code`.
   * @returns True once per press.
   */
  take(code: string): boolean;
  /** Forget every press waiting to be taken (a screen changed). */
  clear(): void;
  /** Stop listening. */
  dispose(): void;
}

/**
 * Listen to the keyboard.
 *
 * @param target Where to listen (the window).
 * @returns The keys.
 *
 * @example
 * ```ts
 * import { createKeys } from 'gameable/screens';
 *
 * const keys = createKeys(window);
 * window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' }));
 * console.log(keys.held('KeyJ'), keys.take('KeyJ'), keys.take('KeyJ')); // true true false
 * keys.dispose();
 * ```
 */
export function createKeys(target: Window | Document): Keys {
  const down = new Set<string>();
  const tapped = new Set<string>();
  const pressed = new Set<string>();
  const onDown = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]')) return;
    down.add(e.code);
    tapped.add(e.code);
    if (!e.repeat) pressed.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  };
  const onUp = (ev: Event): void => {
    down.delete((ev as KeyboardEvent).code);
  };
  const onBlur = (): void => {
    down.clear();
  };
  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  target.addEventListener('blur', onBlur);
  return {
    held: (code) => down.has(code),
    tapped: (code) => down.has(code) || tapped.has(code),
    clearTapped(codes) {
      for (const c of codes) tapped.delete(c);
    },
    take(code) {
      if (!pressed.has(code)) return false;
      pressed.delete(code);
      return true;
    },
    clear() {
      pressed.clear();
    },
    dispose() {
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      target.removeEventListener('blur', onBlur);
    },
  };
}
