/**
 * Choose your fighter: player 1 big on one side and the opponent big on the
 * other, each in his own pose from the game's pictures (or the game's own
 * figure); both fighters' tale of the tape; the roster as a grid of tiles
 * tagged P1 and CPU (a rumble: a tag on each fighter in it); BACK, the 1V1 /
 * RUMBLE tabs and FIGHT. A pick by a click or a tap on a tile, or by the
 * keys and the controllers stepping across the grid (player 1 on one set,
 * the other on another). The kit draws and steps; what a pick means (whose
 * it is, who is in the rumble) is the game's rule.
 */
import { gameUrl } from '@gameable/assets';
import type { FigureOf, FigureView, PicturesOf } from './pictures';
import { createPictureFigure } from './pictures';
import type { Bound } from './slots';
import { cloneSlots, display, el, setText } from './slots';

/** One fighter on the roster. */
export interface RosterEntry {
  /** The fighter's id. */
  id: string;
  /** The fighter's name, as shown. */
  name: string;
  /** The tile's picture (head and shoulders). */
  tile?: string;
}

/** A fighter's tale of the tape. */
export interface Tape {
  /** The line above the bars (height, reach, weight). */
  line: string;
  /** The ratings as bars. */
  bars: { name: string; value: number; max?: number }[];
}

/** The tags on the tiles. */
export interface SelectTags {
  /** Player 1's tag. Default 'P1'. */
  p1?: string;
  /** The other side's tag one on one. Default 'CPU'. */
  other?: string;
  /** A fighter in a rumble. Default 'CPU'. */
  rumble?: string;
}

/** What the select screen shows. */
export interface SelectModel {
  /** Player 1's fighter and the opponent's. */
  pair: readonly [string, string];
  /** A rumble's fighters (player 1's first). */
  rumble?: readonly string[];
  /** Which tab. Default '1v1'. */
  tab?: '1v1' | 'rumble';
  /** The prompt (PICK PLAYER 1, PICK THE OPPONENT, 4 FIGHTERS IN THE RUMBLE). */
  picking?: string;
  /** The tags. */
  tags?: SelectTags;
  /** The other side is a person (the `pvp` class on its tile). */
  pvp?: boolean;
  /** The RUMBLE tab is offered. */
  rumbleOn?: boolean;
  /** That side was just picked: its figure makes the pick move. */
  picked?: 0 | 1;
  /** Draw the tale of the tape. Default: on the 1v1 tab. */
  tape?: boolean;
}

/** How a pick was made. */
export type PickHow = 'click' | 'step';

/** What the select screen tells the game. */
export interface SelectEvents {
  /**
   * A tile was picked: by a click or a tap (no side: the game says whose), or
   * by a step of a side's keys or controller.
   *
   * @param id The fighter.
   * @param side 0 or 1 for a step; undefined for a click.
   * @param how A click or a step.
   */
  onPick: (id: string, side: 0 | 1 | undefined, how: PickHow) => void;
  /** FIGHT. */
  onFight: () => void;
  /** BACK. */
  onBack: () => void;
  /**
   * A tab.
   *
   * @param tab The tab.
   */
  onTab: (tab: '1v1' | 'rumble') => void;
}

/** What the select screen needs. */
export interface SelectOptions extends SelectEvents {
  /** The roster, in the tiles' order. */
  roster: readonly RosterEntry[];
  /** Tiles to a row (the keys step across it). Default 6. */
  columns?: number;
  /** Where the fighters' pictures are. */
  pictures?: PicturesOf;
  /** A fighter's tale of the tape. */
  tape?: (id: string) => Tape | null;
  /** A game's own figure in the slots, instead of pictures. */
  figure?: FigureOf;
  /** A fighter's name by id, for one not on the roster (another form of a tile's fighter); the roster's names otherwise. */
  name?: (id: string) => string | undefined;
}

/** The select screen. */
export interface SelectScreen {
  /** The screen's root. */
  readonly element: HTMLElement;
  /**
   * Draw the state.
   *
   * @param model What to show.
   */
  set(model: SelectModel): void;
  /** The last model drawn. */
  readonly model: SelectModel | null;
  /**
   * A new roster: the tiles made again.
   *
   * @param roster The roster.
   */
  setRoster(roster: readonly RosterEntry[]): void;
  /** The tiles' ids, in order. */
  readonly ids: string[];
  /**
   * A side's pick moved across the grid: dx along a row (on into the next), dy up or down a column (round).
   *
   * @param side 0 or 1.
   * @param dx -1, 0 or 1.
   * @param dy -1, 0 or 1.
   * @returns The fighter stepped to (also sent as a pick), or null with no tiles.
   */
  step(side: 0 | 1, dx: number, dy: number): string | null;
  /** Shown. */
  show(): void;
  /** Hidden. */
  hide(): void;
  /** Whether the screen is up. */
  readonly shown: boolean;
}

/**
 * The select screen on a bound root.
 *
 * @param bound The screen's slots.
 * @param options The roster, the pictures, the events.
 * @returns The screen.
 *
 * @example
 * ```ts
 * import { bindSlots, createSelectScreen } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="tiles"></div><div data-slot="picking"></div>';
 * const select = createSelectScreen(bindSlots(root), {
 *   roster: [{ id: 'rex', name: 'REX STONE' }, { id: 'max', name: 'MAX STONE' }],
 *   onPick: (id) => console.log('pick', id),
 *   onFight: () => undefined,
 *   onBack: () => undefined,
 *   onTab: () => undefined,
 * });
 * select.set({ pair: ['rex', 'max'], picking: 'PICK PLAYER 1' });
 * console.log(select.ids.length, select.step(0, 1, 0)); // 2 pick max \n 'max'
 * ```
 */
export function createSelectScreen(bound: Bound, options: SelectOptions): SelectScreen {
  const root = bound.root;
  const doc = root.ownerDocument;
  const columns = Math.max(1, options.columns ?? 6);
  const names = new Map<string, string>();
  const nameOf = (id: string): string => options.name?.(id) ?? names.get(id) ?? id;
  const tilesBox = bound.slot('tiles');
  const tileT = bound.template('tile');
  const tapeBox = bound.slot('tape');
  const columnT = bound.template('tape-column');
  const picking = bound.slot('picking');
  const nameL = bound.slot('p1-name');
  const nameR = bound.slot('p2-name');
  const tab1 = bound.slot('tab-1v1');
  const tabR = bound.slot('tab-rumble');
  const tabSep = bound.slot('tab-sep');
  bound.slot('back').onclick = () => {
    options.onBack();
  };
  bound.slot('fight').onclick = () => {
    options.onFight();
  };
  tab1.onclick = () => {
    options.onTab('1v1');
  };
  tabR.onclick = () => {
    options.onTab('rumble');
  };
  const figure = (side: 0 | 1): FigureView | null => {
    const slot = bound.slot(side === 0 ? 'p1-figure' : 'p2-figure');
    if (options.figure) return options.figure(slot, side, 'select');
    if (options.pictures)
      return createPictureFigure(slot, options.pictures, side === 0 ? 'right' : 'left', 'select');
    return null;
  };
  const left = figure(0);
  const right = figure(1);
  const tiles = new Map<string, { b: HTMLElement; tag: HTMLElement }>();
  let ids: string[] = [];
  let model: SelectModel | null = null;
  let shown = false;
  display(root, false);

  const setRoster = (roster: readonly RosterEntry[]): void => {
    for (const t of tiles.values()) t.b.remove();
    tiles.clear();
    names.clear();
    ids = [];
    for (const r of roster) {
      names.set(r.id, r.name);
      ids.push(r.id);
      let b: HTMLElement;
      let tag: HTMLElement;
      if (tileT) {
        const c = cloneSlots(tileT);
        b = c.root;
        const img = c.slot('tile-image');
        if (img instanceof HTMLImageElement) img.src = gameUrl(r.tile ?? '');
        setText(c.slot('tile-name'), r.name);
        tag = c.slot('tile-tag');
      } else {
        b = el(doc, 'button', 'gs-tile', null);
        const img = el(doc, 'img', '', b);
        img.alt = '';
        img.src = gameUrl(r.tile ?? '');
        tag = el(doc, 'span', 'gs-tag', b);
        el(doc, 'span', 'gs-tname', b, r.name);
      }
      b.dataset.id = r.id;
      b.addEventListener('click', () => {
        options.onPick(r.id, undefined, 'click');
      });
      tilesBox.appendChild(b);
      tiles.set(r.id, { b, tag });
    }
    // the kit's own grid gets its columns; a page's grid is its CSS's
    if (tilesBox.classList.contains('gs-tiles') && tilesBox.style.gridTemplateColumns === '')
      tilesBox.style.gridTemplateColumns = `repeat(${String(columns)}, minmax(0, 1fr))`;
  };
  setRoster(options.roster);

  const drawTape = (a: string, b: string): void => {
    const tapeOf = options.tape;
    if (!tapeOf) return;
    for (const child of [...tapeBox.children])
      if (!(child instanceof HTMLTemplateElement)) child.remove();
    for (const [id, side] of [
      [a, 'l'],
      [b, 'r'],
    ] as const) {
      const t = tapeOf(id);
      if (!t) continue;
      if (columnT) {
        const col = cloneSlots(columnT);
        col.root.classList.add(side);
        setText(col.slot('tape-line'), t.line);
        const bars = col.slot('tape-bars');
        const barT = col.template('tape-bar') ?? bound.template('tape-bar');
        for (const bar of t.bars) {
          const pct = `${String(Math.round((100 * bar.value) / (bar.max ?? 100)))}%`;
          if (barT) {
            const row = cloneSlots(barT);
            setText(row.slot('bar-name'), bar.name);
            row.slot('bar-fill').style.width = pct;
            setText(row.slot('bar-value'), String(bar.value));
            bars.appendChild(row.root);
          } else {
            const row = el(doc, 'div', 'gs-tbar', bars);
            el(doc, 'span', '', row, bar.name);
            el(doc, 'i', '', el(doc, 'span', 'gs-track', row)).style.width = pct;
            el(doc, 'span', '', row, String(bar.value));
          }
        }
        tapeBox.appendChild(col.root);
      } else {
        const col = el(doc, 'div', `gs-tcol ${side}`, tapeBox);
        el(doc, 'div', 'gs-tline', col, t.line);
        for (const bar of t.bars) {
          const row = el(doc, 'div', 'gs-tbar', col);
          el(doc, 'span', '', row, bar.name);
          el(doc, 'i', '', el(doc, 'span', 'gs-track', row)).style.width =
            `${String(Math.round((100 * bar.value) / (bar.max ?? 100)))}%`;
          el(doc, 'span', '', row, String(bar.value));
        }
      }
    }
  };

  return {
    element: root,
    set(m) {
      model = m;
      const [a, b] = m.pair;
      const tab = m.tab ?? '1v1';
      left?.show(a, m.picked === 0);
      right?.show(b, m.picked === 1);
      setText(nameL, nameOf(a));
      setText(nameR, nameOf(b));
      const tags = { p1: 'P1', other: 'CPU', rumble: 'CPU', ...m.tags };
      const inRumble = tab === 'rumble' ? new Set((m.rumble ?? []).slice(1)) : new Set<string>();
      const otherCls = m.pvp && tab === '1v1' ? 'p2' : 'cpu';
      for (const [id, t] of tiles) {
        const p1 = id === a;
        const p2 = tab === '1v1' ? id === b : inRumble.has(id);
        t.b.classList.toggle('p1', p1);
        t.b.classList.toggle('p2', p2 && !p1);
        t.b.classList.toggle('pvp', p2 && !p1 && otherCls === 'p2');
        t.tag.classList.toggle('p1', p1);
        t.tag.classList.toggle('p2', !p1 && p2 && otherCls === 'p2');
        t.tag.classList.toggle('cpu', !p1 && p2 && otherCls === 'cpu');
        const other = tab === 'rumble' ? tags.rumble : tags.other;
        // the same fighter for both: one tag says both
        setText(t.tag, p1 && p2 ? `${tags.p1} · ${other}` : p1 ? tags.p1 : p2 ? other : '');
      }
      setText(picking, m.picking ?? '');
      const tapeOn = m.tape ?? tab === '1v1';
      if ((tapeBox.style.visibility === 'hidden') === tapeOn)
        tapeBox.style.visibility = tapeOn ? '' : 'hidden';
      if (tapeOn) drawTape(a, b);
      tab1.classList.toggle('on', tab === '1v1');
      tabR.classList.toggle('on', tab === 'rumble');
      display(tabR, !!m.rumbleOn);
      display(tabSep, !!m.rumbleOn);
    },
    get model() {
      return model;
    },
    setRoster,
    get ids() {
      return ids;
    },
    step(side, dx, dy) {
      const n = ids.length;
      if (!n) return null;
      let at = Math.max(0, ids.indexOf(model?.pair[side] ?? ''));
      if (dx) at = (((at + dx) % n) + n) % n;
      if (dy) {
        const col = at % columns;
        const rows = Math.ceil((n - col) / columns);
        at = ((((Math.floor(at / columns) + dy) % rows) + rows) % rows) * columns + col;
      }
      const id = ids[at] as string | undefined;
      if (id === undefined) return null;
      options.onPick(id, side, 'step');
      return id;
    },
    show() {
      shown = true;
      display(root, true);
      left?.setPlaying(true);
      right?.setPlaying(true);
    },
    hide() {
      shown = false;
      display(root, false);
      left?.setPlaying(false);
      right?.setPlaying(false);
    },
    get shown() {
      return shown;
    },
  };
}
