import type { LiveRoomList } from '@gameable/net/page';
import { roomsModel } from './roomsModel.js';
import type { UISettings } from './settings.js';

/** One open room as the screen lists it. */
export type RoomsRow = ReturnType<typeof roomsModel>[number];

/** What the list is doing: looking for rooms, none to be had, none open, or some open. */
export type RoomsState = 'looking' | 'unavailable' | 'empty' | 'open';

/**
 * A game's own drawing of the room list (the slot): told the state and the rows at each change, disposed with the
 * screen. The kit keeps the transport and the model.
 */
export type RoomsDrawing = (hooks: {
  readonly doc: Document;
  readonly mount: HTMLElement;
  join(code: string): void;
}) => {
  readonly element?: HTMLElement;
  render(state: RoomsState, rows: readonly RoomsRow[]): void;
  dispose(): void;
};

/**
 * Subscribe to a replaceable transport and close late results after unmount.
 *
 * @param options Validated configuration and caller-owned host callbacks.
 * @param options.mount Caller-owned screen container.
 * @param options.version Immutable game version to browse.
 * @param options.settings Validated presentation settings.
 * @param options.load Open a replaceable catalog or room-list transport.
 * @param options.join Join the selected room code.
 * @param options.drawing The game's own drawing; without it, a row a room with its Join button.
 * @returns A live room-list screen and its transport cleanup.
 */
export function createRoomsScreen(options: {
  mount: HTMLElement;
  version: string;
  settings: NonNullable<UISettings['rooms']>;
  load(): Promise<LiveRoomList>;
  join(code: string): void;
  drawing?: RoomsDrawing;
}) {
  let closed = false;
  let list: LiveRoomList | undefined;
  let off: (() => void) | undefined;
  const view = (options.drawing ?? rowsWithButtons)({
    doc: options.mount.ownerDocument,
    mount: options.mount,
    join(code) {
      if (!closed) options.join(code);
    },
  });
  /**
   * Redraw the current transport state.
   */
  function render() {
    if (closed || !list) return;
    const rows = roomsModel(list.rooms, options.version, options.settings);
    if (list.state === 'closed') view.render('unavailable', []);
    else if (!rows.length) view.render('empty', []);
    else view.render('open', rows);
  }
  view.render('looking', []);
  void options
    .load()
    .then((loaded) => {
      if (closed) {
        loaded.close();
        return;
      }
      list = loaded;
      off = list.onChange(render);
      render();
    })
    .catch(() => {
      if (!closed) view.render('unavailable', []);
    });
  return {
    element: view.element ?? options.mount,
    dispose() {
      if (closed) return;
      closed = true;
      off?.();
      list?.close();
      view.dispose();
    },
  };
}

/**
 * The default drawing: a line a room with its Join button, or a word on why there is none.
 *
 * @param hooks The screen's hooks.
 * @returns The list's section and its disposal.
 */
function rowsWithButtons(hooks: Parameters<RoomsDrawing>[0]): ReturnType<RoomsDrawing> & {
  readonly element: HTMLElement;
} {
  const { doc } = hooks;
  const element = doc.createElement('section');
  element.setAttribute('aria-label', 'Open rooms');
  hooks.mount.append(element);
  return {
    element,
    render(state, rows) {
      element.replaceChildren();
      if (state !== 'open') {
        element.textContent =
          state === 'looking'
            ? 'Looking for rooms…'
            : state === 'unavailable'
              ? 'Rooms unavailable'
              : 'No open rooms';
        return;
      }
      for (const room of rows) {
        const row = doc.createElement('div');
        row.textContent = `${room.code} · ${room.seats} · ${room.label} `;
        const join = doc.createElement('button');
        join.textContent = room.full ? 'Full' : 'Join';
        join.disabled = room.full;
        join.onclick = () => {
          hooks.join(room.code);
        };
        row.append(join);
        element.append(row);
      }
    },
    dispose() {
      element.remove();
    },
  };
}
