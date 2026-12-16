/**
 * The "Made with Gameable" badge: the mint mark on black, the words in white,
 * one component every template and game shows the same way. The mark is the
 * brand kit's (`webapp/public/brand/icon-mint.png` in the studio), carried
 * here as a 64-pixel copy so the badge needs no file beside it. Plain DOM,
 * inline styles, no stylesheet.
 */

/** The brand mark, 64 by 64, as the studio's brand kit draws it. */
export const BADGE_MARK_DATA_URL =
  'data:image/png;base64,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';

/** Where the badge sits. */
export type BadgeCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** Options for {@link createBadge}. */
export interface BadgeOptions {
  /** The element to mount into. Defaults to `document.body`. */
  readonly container?: HTMLElement;
  /** Which corner of the page. Defaults to `'bottom-right'`. */
  readonly corner?: BadgeCorner;
  /** Where a click goes. Defaults to {@link BADGE_HREF}. */
  readonly href?: string;
  /** The distance from the edges, CSS pixels. Defaults to 16. */
  readonly edge?: number;
  /** Stacking order. Defaults to 30. */
  readonly zIndex?: number;
}

/** The badge. */
export interface Badge {
  /** The badge element (an anchor), or `null` when there is no DOM to mount into. */
  readonly element: HTMLAnchorElement | null;
  /** Take the badge off the page. */
  dispose(): void;
}

/** The words on the badge. */
export const BADGE_TEXT = 'Made with Gameable';

/** Where a click goes unless the page says otherwise. */
export const BADGE_HREF = 'https://gameable.inc/';

/**
 * Inline style of the badge: a black pill, the mark, white words in the UI
 * face. Literal colours on purpose: the badge has one look everywhere and no
 * stylesheet to read tokens from.
 */
const PILL_STYLE: readonly string[] = [
  'position:fixed',
  'display:inline-flex',
  'align-items:center',
  'gap:8px',
  'padding:7px 14px 7px 9px',
  'border-radius:999px',
  'background:#000',
  'color:#fff',
  'font:600 13px/1 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
  'letter-spacing:-0.01em',
  'text-decoration:none',
  'white-space:nowrap',
  'pointer-events:auto',
  'user-select:none',
  '-webkit-user-select:none',
  'box-shadow:0 8px 24px rgba(0,0,0,0.35)',
];

/**
 * Apply a list of declarations to an element.
 *
 * @param element The element.
 * @param declarations `property:value` strings.
 */
function applyStyle(element: HTMLElement, declarations: readonly string[]): void {
  for (const declaration of declarations) {
    const at = declaration.indexOf(':');
    element.style.setProperty(declaration.slice(0, at), declaration.slice(at + 1));
  }
}

/**
 * Put the badge on the page.
 *
 * @param options See {@link BadgeOptions}.
 *
 * @returns The badge; `dispose()` takes it off.
 *
 * @example
 * ```ts
 * import { createBadge } from 'gameable/core';
 *
 * const badge = createBadge({ corner: 'bottom-right' });
 * console.log(badge.element?.textContent); // 'Made with Gameable'
 * badge.dispose();
 * ```
 */
export function createBadge(options: BadgeOptions = {}): Badge {
  const doc =
    options.container?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
  if (doc === null) return { element: null, dispose: () => undefined };
  const container = options.container ?? doc.body;
  const corner = options.corner ?? 'bottom-right';
  const edge = String(options.edge ?? 16);

  const element = doc.createElement('a');
  element.className = 'aos-badge';
  element.href = options.href ?? BADGE_HREF;
  element.target = '_blank';
  element.rel = 'noreferrer';
  element.setAttribute('aria-label', BADGE_TEXT);
  applyStyle(element, PILL_STYLE);
  element.style.setProperty('z-index', String(options.zIndex ?? 30));
  // The corner, inside a phone's safe area.
  const vertical = corner.startsWith('top') ? 'top' : 'bottom';
  const horizontal = corner.endsWith('left') ? 'left' : 'right';
  element.style.setProperty(vertical, `calc(${edge}px + env(safe-area-inset-${vertical}, 0px))`);
  element.style.setProperty(
    horizontal,
    `calc(${edge}px + env(safe-area-inset-${horizontal}, 0px))`,
  );

  const mark = doc.createElement('img');
  mark.src = BADGE_MARK_DATA_URL;
  mark.width = 20;
  mark.height = 20;
  mark.alt = '';
  mark.draggable = false;
  applyStyle(mark, ['display:block', 'width:20px', 'height:20px']);
  element.appendChild(mark);
  element.appendChild(doc.createTextNode(BADGE_TEXT));
  container.appendChild(element);

  return {
    element,
    dispose(): void {
      element.remove();
    },
  };
}
