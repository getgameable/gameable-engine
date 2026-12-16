import type { NetService } from 'gameable/net/client';
import { openCharacterPicker } from './characterPickerScreen';
import { usePlayerLook } from './playerLook';
import type { RaceModel } from './hudModel';

/** @param net Joined room. @param look Current look. @returns The lobby's character control. */
export function installLobbyCharacter(net: Pick<NetService, 'setLook'>, look: string | undefined) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'lobby-character';
  element.textContent = 'Change character';
  element.hidden = true;
  let picker: AbortController | undefined;
  let disposed = false;
  function change(): void {
    if (element.hidden || picker || disposed) return;
    document.exitPointerLock?.();
    picker = new AbortController();
    void openCharacterPicker(look, { overlay: true, signal: picker.signal }).then((choice) => {
      picker = undefined;
      if (disposed || element.hidden || choice.kind === 'cancel') return;
      look = choice.look;
      net.setLook(look);
      usePlayerLook(look);
      element.focus();
    });
  }
  element.addEventListener('click', change);
  return {
    element,
    update(model: RaceModel): void {
      const own = model.roster.find((row) => row.seat === model.me);
      element.hidden = model.phase !== 'lobby' || !own || own.ready || own.spectator;
      if (element.hidden) picker?.abort();
    },
    dispose(): void {
      disposed = true;
      picker?.abort();
      element.removeEventListener('click', change);
      element.remove();
    },
  };
}
