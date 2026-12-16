import { browseRows, roomsEndpoint, type LiveRoomList, type RoomListLoader } from 'gameable/net/page';
import { GAME_NAME } from './session';

/** @param join Select a listed race. @param load Open its live list. @returns The section and cleanup. */
export function createOpenRaces(join: (code: string) => void, load: RoomListLoader) {
  const element = document.createElement('section');
  element.className = 'start-races';
  element.setAttribute('aria-label', 'Open races');
  const title = document.createElement('h2');
  title.textContent = 'Open races';
  const body = document.createElement('div');
  body.className = 'start-race-list';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = 'Looking for races…';
  const rows = document.createElement('div');
  body.append(status, rows);
  element.append(title, body);

  let list: LiveRoomList | undefined;
  let off = (): void => undefined;
  let closed = false;
  const observer = new MutationObserver(() => {
    if (!element.isConnected) close();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  function close(): void {
    if (closed) return;
    closed = true;
    observer.disconnect();
    off();
    list?.close();
  }

  function render(): void {
    if (closed || !list) return;
    rows.replaceChildren();
    const data = browseRows(list.rooms);
    status.textContent = list.state === 'closed'
      ? "Can't see open races right now."
      : data.length === 0 ? 'No open races right now. Find a race starts one.' : '';
    status.hidden = status.textContent === '';
    if (list.state === 'closed') return;
    for (const room of data) {
      const row = document.createElement('div');
      row.dataset.part = 'row';
      const phase = ['countdown', 'racing', 'results'].includes(room.phase)
        ? 'Racing — join to watch' : 'In the lobby';
      for (const [cell, text] of [
        ['code', room.code],
        ['seats', `${room.seats.replace('/', ' / ')} players`],
        ['phase', phase],
      ] as const) {
        const span = document.createElement('span');
        span.dataset.cell = cell;
        span.textContent = text;
        row.append(span);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = room.full ? 'Full' : 'Join';
      button.disabled = room.full;
      button.addEventListener('click', () => { join(room.code); });
      row.append(button);
      rows.append(row);
    }
  }

  async function open(): Promise<void> {
    try {
      const loaded = await load(GAME_NAME, roomsEndpoint(location.href));
      if (closed || !element.isConnected) {
        loaded.close();
        close();
        return;
      }
      list = loaded;
      off = list.onChange(render);
      render();
    } catch {
      if (!closed) status.textContent = "Can't see open races right now.";
    }
  }
  void open();
  return { element, close };
}
