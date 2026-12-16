import { onStart, startGame } from 'gameable/host';
import { roomMode, type RoomListLoader, type RoomMode } from 'gameable/net/page';
import { listPublicRooms } from 'gameable/host/features';
import { chooseCharacter, selectedCharacterName } from './characterSelect';
import { openCharacterPicker } from './characterPickerScreen';
import { usePlayerLook } from './playerLook';
import { createOpenRaces } from './startRaces';
import './race.css';

/** Choices made before loading the engine or joining a room. */
export interface RaceStart {
  look: string | undefined;
  mode: RoomMode;
}

/** @param query Page parameters. @param list Live public races. @returns Choices, with the menu removed. */
export async function chooseStart(
  query: URLSearchParams,
  list: RoomListLoader = listPublicRooms,
): Promise<RaceStart> {
  // Start can arrive before the engine exists. Keep the remembered look and
  // use Play Solo when no room choice was made, through the same Play handler.
  const picking = new AbortController();
  let chosen: RoomMode = { kind: 'solo' };
  let open: (() => void) | undefined;
  const menuReady = new Promise<void>((resolve) => { open = resolve; });
  let play: (() => void) | undefined;
  const offStart = onStart(async () => {
    picking.abort();
    await menuReady;
    play?.();
  });
  let look = await chooseCharacter(query, picking.signal);
  const mode = roomMode(query);
  if (query.has('room') || mode.kind !== 'solo') {
    offStart();
    open?.();
    return { look, mode };
  }
  return new Promise((resolve) => {
    const screen = document.createElement('section');
    screen.className = 'character-select player-look start-menu';
    const playing = document.createElement('p');
    const name = document.createElement('span');
    const change = document.createElement('button');
    change.type = 'button';
    change.textContent = 'Change character';
    function showName(): void {
      name.textContent = `Playing as ${selectedCharacterName(look)} · `;
    }
    showName();
    playing.append(name, change);
    change.addEventListener('click', () => {
      screen.hidden = true;
      void openCharacterPicker(look, { signal: picking.signal }).then((choice) => {
        if (choice.kind === 'use') {
          look = choice.look;
          usePlayerLook(look);
          showName();
        }
        screen.hidden = false;
        change.focus();
      });
    });
    const title = document.createElement('h1');
    title.textContent = 'How do you want to play?';
    const modes = document.createElement('div');
    modes.className = 'start-modes';
    function finish(mode: RoomMode): void {
      chosen = mode;
      void startGame({ reason: 'player' });
    }
    play = () => {
      offStart();
      races.close();
      screen.remove();
      resolve({ look, mode: chosen });
    };
    for (const [label, kind] of [
      ['Find a race', 'quick'], ['Create Room', 'new'], ['Play Solo', 'solo'],
    ] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => { finish({ kind }); });
      if (kind === 'quick') {
        button.className = 'gm-cta';
        const primary = document.createElement('div');
        const hint = document.createElement('small');
        hint.textContent = 'Joins an open race, or starts one';
        primary.append(button, hint);
        modes.append(primary);
      } else modes.append(button);
    }
    const races = createOpenRaces((code) => { finish({ kind: 'join', code }); }, list);
    const codeTitle = document.createElement('h2');
    codeTitle.textContent = 'Have a code?';
    // Hosted Play frames disable form submission.
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Join by code');
    group.className = 'start-join';
    const code = document.createElement('input');
    code.name = 'room-code';
    code.placeholder = 'Room code';
    code.setAttribute('aria-label', 'Room code');
    code.autocomplete = 'off';
    code.minLength = 4;
    code.maxLength = 8;
    code.autocapitalize = 'characters';
    code.pattern = '[A-Za-z0-9]{4,8}';
    const join = document.createElement('button');
    join.type = 'button';
    join.textContent = 'Join';
    join.disabled = true;
    code.addEventListener('input', () => {
      code.value = code.value.toUpperCase();
      join.disabled = !/^[A-Z0-9]{4,8}$/.test(code.value);
    });
    join.addEventListener('click', () => {
      if (/^[A-Z0-9]{4,8}$/.test(code.value)) finish({ kind: 'join', code: code.value });
    });
    code.onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      if (!event.repeat) join.click();
    };
    group.append(code, join);
    screen.append(playing, title, modes, races.element, codeTitle, group);
    document.body.append(screen);
    modes.querySelector('button')?.focus();
    open?.();
  });
}
