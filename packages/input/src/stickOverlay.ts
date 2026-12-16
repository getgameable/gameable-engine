/**
 * The thumb sticks drawn on the page: a ring where the thumb landed and a knob
 * under it, in the Gameable look (a glass ring with a hairline, a mint knob),
 * following `state.touch` once a frame. It draws nothing until a thumb is on a
 * stick, takes no pointer events, and is the one piece of touch a template
 * would otherwise write for itself.
 */
import type { TouchState, TouchStick } from './touch';

/** Options for {@link createStickOverlay}. */
export interface StickOverlayOptions {
  /** The element the rings go in. Defaults to the document's body. */
  parent?: HTMLElement;
  /** The ring's radius, CSS pixels; the same as the touch layer's `reach`. Default 56. */
  reach?: number;
  /** The knob's diameter, CSS pixels. Default 44. */
  knob?: number;
  /** Stacking order. Default 20. */
  zIndex?: number;
}

/** A stick overlay. */
export interface StickOverlay {
  /** The two rings' root. */
  readonly element: HTMLElement;
  /** Move the rings to where the sticks are; hide the ones at rest. Once a frame. */
  update(touch: TouchState): void;
  /** Take the rings off the page. */
  dispose(): void;
}

/** The Gameable tokens the rings use (STYLE.md). */
const GLASS = 'rgba(28, 29, 34, 0.6)';
const BORDER = '#2e2f36';
const MINT = '#74ecc6';

/**
 * Apply a list of declarations to an element.
 *
 * @param element The element.
 * @param declarations `[property, value]` pairs.
 */
function style(element: HTMLElement, declarations: readonly (readonly [string, string])[]): void {
  for (const [property, value] of declarations) element.style.setProperty(property, value);
}

/**
 * One ring and its knob.
 *
 * @param doc The document.
 * @param reach The ring's radius.
 * @param knob The knob's diameter.
 *
 * @returns The ring (the knob is its child).
 */
function makeRing(
  doc: Document,
  reach: number,
  knob: number,
): { ring: HTMLElement; knob: HTMLElement } {
  const ring = doc.createElement('div');
  style(ring, [
    ['position', 'fixed'],
    ['left', '0'],
    ['top', '0'],
    ['width', `${String(reach * 2)}px`],
    ['height', `${String(reach * 2)}px`],
    ['margin', `${String(-reach)}px 0 0 ${String(-reach)}px`],
    ['border-radius', '50%'],
    ['background', GLASS],
    ['border', `1px solid ${BORDER}`],
    ['backdrop-filter', 'blur(10px)'],
    ['display', 'none'],
    ['pointer-events', 'none'],
    ['will-change', 'transform'],
  ]);
  const dot = doc.createElement('div');
  style(dot, [
    ['position', 'absolute'],
    ['left', '50%'],
    ['top', '50%'],
    ['width', `${String(knob)}px`],
    ['height', `${String(knob)}px`],
    ['margin', `${String(-knob / 2)}px 0 0 ${String(-knob / 2)}px`],
    ['border-radius', '50%'],
    ['background', MINT],
    ['opacity', '0.85'],
    ['will-change', 'transform'],
  ]);
  ring.appendChild(dot);
  return { ring, knob: dot };
}

/**
 * Draw the thumb sticks on the page.
 *
 * @param options See {@link StickOverlayOptions}.
 *
 * @returns The overlay; call `update(state.touch)` once a frame.
 *
 * @example
 * ```ts
 * import { createInputState, createStickOverlay } from 'gameable/input';
 *
 * const overlay = createStickOverlay({ reach: 56 });
 * overlay.update(createInputState().touch);
 * overlay.dispose();
 * ```
 */
export function createStickOverlay(options: StickOverlayOptions = {}): StickOverlay {
  const parent = options.parent ?? document.body;
  const doc = parent.ownerDocument;
  const reach = options.reach ?? 56;
  const knob = options.knob ?? 44;
  const element = doc.createElement('div');
  element.className = 'aos-sticks';
  style(element, [
    ['position', 'fixed'],
    ['inset', '0'],
    ['pointer-events', 'none'],
    ['z-index', String(options.zIndex ?? 20)],
  ]);
  const left = makeRing(doc, reach, knob);
  const right = makeRing(doc, reach, knob);
  element.appendChild(left.ring);
  element.appendChild(right.ring);
  parent.appendChild(element);
  let leftShown = false;
  let rightShown = false;

  /**
   * Place one ring and its knob from a stick, or hide it.
   *
   * @param stick The stick.
   * @param ring The ring and its knob.
   * @param ring.ring The ring element.
   * @param ring.knob The knob element inside it.
   * @param shown Whether the ring was shown last frame.
   *
   * @returns Whether the ring is shown now.
   */
  const place = (
    stick: TouchStick,
    ring: { ring: HTMLElement; knob: HTMLElement },
    shown: boolean,
  ): boolean => {
    if (!stick.active) {
      if (shown) ring.ring.style.display = 'none';
      return false;
    }
    if (!shown) ring.ring.style.display = 'block';
    ring.ring.style.transform = `translate(${stick.originX.toFixed(1)}px, ${stick.originY.toFixed(1)}px)`;
    const dx = Math.max(-reach, Math.min(reach, stick.touchX - stick.originX));
    const dy = Math.max(-reach, Math.min(reach, stick.touchY - stick.originY));
    ring.knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    return true;
  };

  return {
    element,
    update(touch) {
      leftShown = place(touch.left, left, leftShown);
      rightShown = place(touch.right, right, rightShown);
    },
    dispose() {
      element.remove();
    },
  };
}
