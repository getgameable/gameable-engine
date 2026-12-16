/**
 * The buttons: "Enter VR" on a headset, "View in your room" on a phone, and the small set shown while a view is
 * on ("Place here", the view switch named after the next view, "Leave"). Inline styles in the Gameable look (STYLE.md: black pills, white
 * words, the mint accent), so a page needs no stylesheet. Plain words only, never a library's name.
 */

/** Words on the buttons; a page may change them (another language), never to a vendor's name. */
export interface XrWords {
  /** The headset button. Default "Enter VR". */
  readonly vr?: string;
  /** The phone button. Default "View in your room". */
  readonly ar?: string;
  /** The button that puts the content at the pointed spot. Default "Place here". */
  readonly place?: string;
  /** The button that leaves the view. Default "Leave". */
  readonly leave?: string;
  /**
   * The phone's line while it looks for the floor, before the content is placed. Default "Point at the floor"
   * (short: the old sentence ran off a 440 px wide phone and across the character).
   */
  readonly hint?: string;
  /** The views' names, on the view button and the panel. Defaults: "Table size", "Life size", "Over the shoulder", "Through the eyes". */
  readonly tabletop?: string;
  readonly lifeSize?: string;
  readonly overShoulder?: string;
  readonly throughEyes?: string;
}

/** The documented defaults of {@link XrWords}. */
export const XR_WORDS: Required<XrWords> = Object.freeze({
  vr: 'Enter VR',
  ar: 'View in your room',
  place: 'Place here',
  leave: 'Leave',
  hint: 'Point at the floor',
  tabletop: 'Table size',
  lifeSize: 'Life size',
  overShoulder: 'Over the shoulder',
  throughEyes: 'Through the eyes',
});

const PILL = [
  'display:inline-flex',
  'align-items:center',
  'justify-content:center',
  'gap:8px',
  'min-height:44px',
  'padding:10px 18px',
  'border:1px solid rgba(255,255,255,0.14)',
  'border-radius:999px',
  'background:#000',
  'color:#fff',
  'font:600 14px/1 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
  'letter-spacing:-0.01em',
  'cursor:pointer',
  'user-select:none',
  '-webkit-tap-highlight-color:transparent',
  'touch-action:manipulation',
  'pointer-events:auto',
  // A pill keeps its words on one line; the row wraps whole pills instead (a Quest's window is 1280 x 800).
  'white-space:nowrap',
];

const PRIMARY = ['background:#74ecc6', 'color:#0b0c0f', 'border-color:#74ecc6'];

const ROW = [
  'position:fixed',
  'left:50%',
  'transform:translateX(-50%)',
  'bottom:calc(20px + env(safe-area-inset-bottom, 0px))',
  'display:flex',
  'flex-wrap:wrap',
  'justify-content:center',
  'gap:8px 10px',
  'width:max-content',
  'max-width:calc(100vw - 32px)',
  'z-index:40',
  'pointer-events:none',
];

/**
 * Apply `property:value` declarations to an element.
 *
 * @param element The element.
 * @param declarations The declarations.
 */
function style(element: HTMLElement, declarations: readonly string[]): void {
  for (const d of declarations) {
    const at = d.indexOf(':');
    element.style.setProperty(d.slice(0, at), d.slice(at + 1));
  }
}

/**
 * Make one pill button.
 *
 * @param text Its words.
 * @param primary Mint (the one action the page wants), or black.
 * @returns The button.
 * @example
 * ```ts
 * import { pillButton } from 'gameable/xr';
 *
 * const button = pillButton('Enter VR', true);
 * document.body.append(button);
 * ```
 */
export function pillButton(text: string, primary = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  style(button, PILL);
  if (primary) style(button, PRIMARY);
  return button;
}

/**
 * A row of buttons: along the bottom of the page, centred, wrapping whole pills onto more rows when the window is
 * narrow (never a word per line), when it goes on the page itself (or the module's own overlay layer); inside a page's own row of controls (`display: contents`, its buttons flow with the page's) when
 * a container is given. Each button takes taps, the row itself none.
 *
 * @param container Where the row goes. Defaults to `document.body`.
 * @param inline True to flow inside the container instead of floating over the page.
 * @returns The row element.
 * @example
 * ```ts
 * import { buttonRow, pillButton } from 'gameable/xr';
 *
 * const row = buttonRow();
 * row.append(pillButton('Enter VR', true));
 * ```
 */
export function buttonRow(container: HTMLElement = document.body, inline = false): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'gameable-xr-buttons';
  if (inline) row.style.display = 'contents';
  else style(row, ROW);
  container.append(row);
  return row;
}
