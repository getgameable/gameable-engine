import { beforeEach as beforeStart, afterEach as afterStart } from 'vitest';
import { createEvents as startEvents, type Engine as StartEngine, type EngineEventMap as StartEvents } from 'gameable/core';
import { attachStart } from 'gameable/host/testing';
import { startGame } from 'gameable/host';
let detachStart: () => void;
beforeStart(() => { detachStart = attachStart({ events: startEvents<StartEvents>(), running: true } as StartEngine, []); });
afterStart(() => { detachStart(); });
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPublicRooms } from 'gameable/host/features';
import { roomsEndpoint, type LiveRoomList, type PublicRoom } from 'gameable/net/page';
import { chooseCharacter } from '../src/characterSelect';
import { openCharacterPicker } from '../src/characterPickerScreen';
import { GAME_NAME } from '../src/session';
import { chooseStart } from '../src/startMenu';

vi.mock('../src/characterSelect', () => ({
  chooseCharacter: vi.fn(), selectedCharacterName: (look: string | undefined) => look ?? 'Default',
}));
vi.mock('../src/characterPickerScreen', () => ({ openCharacterPicker: vi.fn() }));
vi.mock('gameable/host/features', () => ({ listPublicRooms: vi.fn(), clientFeatures: vi.fn() }));

function fakeList() {
  const listeners = new Set<() => void>();
  const list = {
    rooms: [] as PublicRoom[],
    state: 'open' as LiveRoomList['state'],
    onChange: vi.fn((fn: () => void) => {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    }),
    close: vi.fn(() => { list.state = 'closed'; }),
  };
  function update(rooms: PublicRoom[], state: LiveRoomList['state'] = 'open'): void {
    list.rooms = rooms;
    list.state = state;
    listeners.forEach((fn) => { fn(); });
  }
  return { list, listeners, update };
}
let live: ReturnType<typeof fakeList>;

function button(label: string): HTMLButtonElement {
  return [...document.querySelectorAll('button')].find((item) => item.textContent === label)!;
}
async function menu() {
  const result = chooseStart(new URLSearchParams());
  await Promise.resolve();
  return { result, input: document.querySelector<HTMLInputElement>('[name="room-code"]')! };
}
function enterCode(input: HTMLInputElement, code: string): void {
  input.value = code;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  live = fakeList();
  vi.mocked(listPublicRooms).mockResolvedValue(live.list);
  vi.mocked(chooseCharacter).mockResolvedValue('Ada');
  vi.mocked(openCharacterPicker).mockResolvedValue({ kind: 'use', look: 'Tove' });
});
afterEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('start menu', () => {
  it('capture uses the same Play handler with the remembered character and Solo default', async () => {
    const { result } = await menu();
    void startGame({ reason: 'capture' });
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'solo' } });
    expect(document.querySelector('.start-menu')).toBeNull();
    expect(live.list.close).toHaveBeenCalledOnce();
  });

  it.each([['Find a race', 'quick'], ['Create Room', 'new'], ['Play Solo', 'solo']])(
    '%s returns %s and removes the screen', async (label, kind) => {
      const { result } = await menu();
      expect(document.querySelector('h1')?.textContent).toBe('How do you want to play?');
      expect([...document.querySelectorAll('.start-modes button')].map((item) => item.textContent))
        .toEqual(['Find a race', 'Create Room', 'Play Solo']);
      expect(document.body.textContent).toContain('Playing as Ada · Change character');
      button(label).click();
      await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind } });
      expect(document.querySelector('.character-select')).toBeNull();
      expect(live.list.close).toHaveBeenCalledOnce();
      expect(live.listeners.size).toBe(0);
    },
  );

  it('validates four to eight letters/digits and upper-cases Join', async () => {
    const { result, input } = await menu();
    expect(input.placeholder).toBe('Room code');
    expect(input.form).toBeNull();
    expect(button('Join').type).toBe('button');
    expect(button('Join').disabled).toBe(true);
    for (const code of ['ABC', 'ABCDEFGHI', 'AB-C', 'AB C']) {
      enterCode(input, code);
      expect(button('Join').disabled).toBe(true);
    }
    enterCode(input, 'ab12cd34');
    expect(input.value).toBe('AB12CD34');
    expect(button('Join').disabled).toBe(false);
    button('Join').click();
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'join', code: 'AB12CD34' } });
    expect(document.querySelector('.start-menu')).toBeNull();
    expect(live.list.close).toHaveBeenCalledOnce();
  });

  it('Enter joins a valid code and ignores an invalid one', async () => {
    const { result, input } = await menu();
    enterCode(input, 'abc');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(document.querySelector('.start-menu')).not.toBeNull();
    enterCode(input, 'kqtx');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'join', code: 'KQTX' } });
  });

  it.each([
    ['kqtx', { kind: 'join', code: 'KQTX' }], ['new', { kind: 'new' }],
    ['quick', { kind: 'quick' }], ['', { kind: 'solo' }],
  ])('?room=%s skips mode buttons after choosing a character', async (code, mode) => {
    const query = new URLSearchParams({ room: code });
    await expect(chooseStart(query)).resolves.toEqual({ look: 'Ada', mode });
    expect(chooseCharacter).toHaveBeenCalledWith(query, expect.any(AbortSignal));
    expect(document.querySelector('.start-menu')).toBeNull();
    expect(listPublicRooms).not.toHaveBeenCalled();
  });

  it('waits for the character picker before showing modes', async () => {
    let select: (look: string | undefined) => void = () => undefined;
    vi.mocked(chooseCharacter).mockImplementation(() => new Promise((resolve) => { select = resolve; }));
    const result = chooseStart(new URLSearchParams());
    expect(document.querySelector('.start-menu')).toBeNull();
    select('Ada');
    await Promise.resolve();
    button('Play Solo').click();
    await result;
  });

  it.each(['Tove', undefined])('Change character persists %s and applies it to the menu result', async (look) => {
    vi.mocked(openCharacterPicker).mockResolvedValue({ kind: 'use', look });
    const { result } = await menu();
    button('Change character').click();
    await Promise.resolve();
    expect(vi.mocked(openCharacterPicker).mock.calls[0]?.[0]).toBe('Ada');
    expect(vi.mocked(openCharacterPicker).mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(document.body.textContent).toContain(`Playing as ${look ?? 'Default'} · Change character`);
    expect(localStorage.getItem('gameable.look')).toBe(look ?? null);
    expect(localStorage.getItem('gameable.look.choice')).toBe(look === undefined ? 'default' : null);
    expect(live.list.close).not.toHaveBeenCalled();
    expect(listPublicRooms).toHaveBeenCalledOnce();
    button('Play Solo').click();
    await expect(result).resolves.toEqual({ look, mode: { kind: 'solo' } });
  });

  it('opens the race catalog at the page endpoint and orders its sections', async () => {
    const { result } = await menu();
    expect(listPublicRooms).toHaveBeenCalledWith(GAME_NAME, roomsEndpoint(location.href));
    expect([...document.querySelectorAll('.start-menu h1, .start-menu h2')]
      .map((item) => item.textContent))
      .toEqual(['How do you want to play?', 'Open races', 'Have a code?']);
    expect(document.querySelector('.start-modes small')?.textContent)
      .toBe('Joins an open race, or starts one');
    button('Play Solo').click();
    await result;
  });

  it('shows live rows with player counts, phase words, and only the expected mode buttons', async () => {
    const href = location.href;
    const { result } = await menu();
    live.update(['lobby', 'loading', 'countdown', 'racing', 'results'].map((phase, index) => ({
      code: `ROOM${String(index)}`, players: 2, maxPlayers: 12, phase,
    })));
    const rows = [...document.querySelectorAll('.start-races [data-part=row]')];
    expect(rows.map((row) => row.querySelector('[data-cell=code]')?.textContent))
      .toEqual(['ROOM0', 'ROOM1', 'ROOM2', 'ROOM3', 'ROOM4']);
    expect(rows.map((row) => row.querySelector('[data-cell=seats]')?.textContent))
      .toEqual(Array<string>(5).fill('2 / 12 players'));
    expect(rows.map((row) => row.querySelector('[data-cell=phase]')?.textContent)).toEqual([
      'In the lobby', 'In the lobby', 'Racing — join to watch',
      'Racing — join to watch', 'Racing — join to watch',
    ]);
    expect([...document.querySelectorAll('.start-modes button, .start-races button, .start-join button')]
      .map((item) => item.textContent))
      .toEqual(['Find a race', 'Create Room', 'Play Solo', ...Array<string>(6).fill('Join')]);
    live.update([{ code: 'NEXT', players: 1, maxPlayers: 12, phase: 'lobby' }]);
    expect(document.querySelectorAll('.start-races [data-part=row]')).toHaveLength(1);
    const join = document.querySelector<HTMLButtonElement>('.start-races button')!;
    join.click();
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'join', code: 'NEXT' } });
    expect(document.querySelector('.start-menu')).toBeNull();
    expect(live.list.close).toHaveBeenCalledOnce();
    expect(live.listeners.size).toBe(0);
    expect(location.href).toBe(href);
  });

  it('disables a full room with Full and enables Join when a seat opens', async () => {
    const { result } = await menu();
    live.update([{ code: 'FULL', players: 12, maxPlayers: 12, phase: 'lobby' }]);
    expect(button('Full').disabled).toBe(true);
    button('Full').click();
    expect(document.querySelector('.start-menu')).not.toBeNull();
    live.update([{ code: 'FULL', players: 11, maxPlayers: 12, phase: 'lobby' }]);
    expect(document.querySelector<HTMLButtonElement>('.start-races button')?.disabled).toBe(false);
    button('Play Solo').click();
    await result;
  });

  it('shows the empty state', async () => {
    const { result } = await menu();
    expect(document.querySelector('.start-races [role=status]')?.textContent)
      .toBe('No open races right now. Find a race starts one.');
    button('Play Solo').click();
    await result;
  });

  it('shows loading and closes a list that arrives after resolving', async () => {
    let loaded: (list: LiveRoomList) => void = () => undefined;
    const load = vi.fn(() => new Promise<LiveRoomList>((resolve) => { loaded = resolve; }));
    const result = chooseStart(new URLSearchParams(), load);
    await Promise.resolve();
    expect(document.querySelector('.start-races [role=status]')?.textContent)
      .toBe('Looking for races…');
    button('Find a race').click();
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'quick' } });
    loaded(live.list);
    await Promise.resolve();
    expect(live.list.close).toHaveBeenCalledOnce();
    expect(live.list.onChange).not.toHaveBeenCalled();
  });

  it('shows a load error while code Join still works', async () => {
    vi.mocked(listPublicRooms).mockRejectedValue(new Error('offline'));
    const { result, input } = await menu();
    expect(document.querySelector('.start-races [role=status]')?.textContent)
      .toBe("Can't see open races right now.");
    enterCode(input, 'kqtx');
    button('Join').click();
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'join', code: 'KQTX' } });
  });

  it('shows a lost connection as an error and clears stale races', async () => {
    const { result } = await menu();
    const rooms = [{ code: 'KQTX', players: 2, maxPlayers: 12, phase: 'racing' }];
    live.update(rooms);
    live.update(rooms, 'closed');
    expect(document.querySelector('.start-races [role=status]')?.textContent)
      .toBe("Can't see open races right now.");
    expect(document.querySelectorAll('.start-races [data-part=row]')).toHaveLength(0);
    button('Create Room').click();
    await expect(result).resolves.toEqual({ look: 'Ada', mode: { kind: 'new' } });
  });

  it('unsubscribes and closes the socket when the menu is removed', async () => {
    await menu();
    document.querySelector('.start-menu')!.remove();
    await Promise.resolve();
    expect(live.list.close).toHaveBeenCalledOnce();
    expect(live.listeners.size).toBe(0);
  });

  it('closes a list that loads after the menu is removed', async () => {
    let loaded: (list: LiveRoomList) => void = () => undefined;
    vi.mocked(listPublicRooms).mockImplementation(() =>
      new Promise<LiveRoomList>((resolve) => { loaded = resolve; }));
    await menu();
    document.querySelector('.start-menu')!.remove();
    loaded(live.list);
    await Promise.resolve();
    expect(live.list.close).toHaveBeenCalledOnce();
    expect(live.list.onChange).not.toHaveBeenCalled();
  });
});


it('a published site invite skips the mode menu and joins the fragment room', async () => {
  const fragment = new URLSearchParams({
    'gameable-parent': 'https://play.example',
    'gameable-rooms': 'https://play.example/services/rooms/',
    'gameable-game': 'published-race',
    'gameable-version': '1.2.3',
    'gameable-room': 'YEFV',
  });
  vi.stubGlobal('window', { parent: {} });
  vi.stubGlobal('location', new URL(`https://cdn.example/site/index.html#${fragment}`));
  try {
    await expect(chooseStart(new URLSearchParams())).resolves.toEqual({ look: 'Ada', mode: { kind: 'join', code: 'YEFV' } });
    expect(document.querySelector('.start-menu')).toBeNull();
    expect(listPublicRooms).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
