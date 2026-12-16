/**
 * The pause screen: the move list. Groups of rows, each a move's name, its
 * keys as caps, and what it ends with; a row not yet found is locked, with
 * its first key and a hint.
 */
import type { Bound } from './slots';
import { cloneSlots, display, el, setText } from './slots';

/** One cap of a key sequence. */
export interface KeyCap {
  /** The cap's words (a key, 'in the air', '+'). */
  text: string;
  /** Drawn as a note beside the keys, not as a cap. */
  note?: boolean;
}

/** One move. */
export interface PauseRow {
  /** The move's name ('? ? ?' when locked). */
  name: string;
  /** Its keys, step by step; each step one or more caps. */
  keys: KeyCap[][];
  /** What it ends with, or the hint when locked. */
  ends?: string;
  /** Not found yet: the keys shown are the first step only, then '› …'. */
  locked?: boolean;
}

/** The move list. */
export interface PauseModel {
  /** The title (the fighter's name). */
  title: string;
  /** A line under it ('3 of 12 found · F to fight on'). */
  sub?: string;
  /** The groups, in order. */
  groups: { name: string; rows: PauseRow[] }[];
}

/** The pause screen. */
export interface PauseScreen {
  /** The screen's root. */
  readonly element: HTMLElement;
  /**
   * The move list, shown.
   *
   * @param model The list.
   */
  show(model: PauseModel): void;
  /** Hidden. */
  hide(): void;
  /** Whether the list is up. */
  readonly shown: boolean;
}

/**
 * A key sequence as markup: `<b>` a cap, `<i>` a note, `<i>›</i>` between steps.
 *
 * @param keys The steps.
 * @param locked A locked row: the steps given, then '› …'.
 * @returns The markup.
 *
 * @example
 * ```ts
 * import { keyCapsHtml } from 'gameable/screens';
 *
 * console.log(keyCapsHtml([[{ text: 'J' }], [{ text: 'K' }]])); // '<b>J</b><i>›</i><b>K</b>'
 * ```
 */
export function keyCapsHtml(keys: KeyCap[][], locked = false): string {
  const esc = (s: string): string =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const steps = keys.map((step) =>
    step.map((c) => (c.note ? `<i>${esc(c.text)}</i>` : `<b>${esc(c.text)}</b>`)).join(''),
  );
  return steps.join('<i>›</i>') + (locked ? '<i>› …</i>' : '');
}

/**
 * The pause screen on a bound root.
 *
 * @param bound The screen's slots: `pause-title`, `pause-sub`, `pause-list` and the templates `pause-group`, `pause-row`.
 * @returns The screen.
 *
 * @example
 * ```ts
 * import { bindSlots, createPauseScreen } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="pause-title"></div><div data-slot="pause-list"></div>';
 * const pause = createPauseScreen(bindSlots(root));
 * pause.show({ title: 'REX STONE · STRINGS', groups: [{ name: 'BOXING', rows: [{ name: 'One-two', keys: [[{ text: 'J' }], [{ text: 'J' }]] }] }] });
 * console.log(pause.shown, root.textContent?.includes('One-two')); // true true
 * ```
 */
export function createPauseScreen(bound: Bound): PauseScreen {
  const root = bound.root;
  const doc = root.ownerDocument;
  const title = bound.slot('pause-title');
  const sub = bound.slot('pause-sub');
  const list = bound.slot('pause-list');
  const groupT = bound.template('pause-group');
  const rowT = bound.template('pause-row');
  let shown = false;
  let heldPause: { push(reason: string): void; pop(reason: string): void } | undefined;
  display(root, false);
  return {
    element: root,
    show(model) {
      setText(title, model.title);
      setText(sub, model.sub ?? '');
      for (const child of [...list.children])
        if (!(child instanceof HTMLTemplateElement)) child.remove();
      for (const g of model.groups) {
        if (groupT) {
          const b = cloneSlots(groupT);
          setText(b.slot('group-name'), g.name);
          list.appendChild(b.root);
        } else el(doc, 'div', 'gs-group ml-group', list, g.name);
        for (const r of g.rows) {
          const html = keyCapsHtml(r.keys, r.locked);
          if (rowT) {
            const b = cloneSlots(rowT);
            b.root.classList.toggle('locked', !!r.locked);
            setText(b.slot('row-name'), r.name);
            b.slot('row-keys').innerHTML = html;
            setText(b.slot('row-ends'), r.ends ?? '');
            list.appendChild(b.root);
          } else {
            const row = el(doc, 'div', `gs-row ml-row${r.locked ? ' locked' : ''}`, list);
            el(doc, 'span', 'ml-name', row, r.name);
            el(doc, 'span', 'gs-keys ml-keys', row).innerHTML = html;
            el(doc, 'span', 'gs-ends ml-ends', row, r.ends ?? '');
          }
        }
      }
      if (!shown) {
        heldPause = (globalThis as { __gameable?: { pause?: typeof heldPause } }).__gameable?.pause;
        heldPause?.push('menu');
      }
      shown = true;
      display(root, true);
    },
    hide() {
      if (shown) heldPause?.pop('menu');
      heldPause = undefined;
      shown = false;
      display(root, false);
    },
    get shown() {
      return shown;
    },
  };
}
