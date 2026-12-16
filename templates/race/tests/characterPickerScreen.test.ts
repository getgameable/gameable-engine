// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseCharacter } from '../src/characterSelect';
import { openCharacterPicker } from '../src/characterPickerScreen';

vi.mock('gameable/net/page', async (importOriginal) => ({
  ...await importOriginal<typeof import('gameable/net/page')>(),
  fetchMyCharacters: () => Promise.resolve({ state: 'unavailable' }),
}));
const source = 'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('shared character picker', () => {
  it('preserves the ?test=1 skip and remembered choice', async () => {
    localStorage.setItem('gameable.look', source);
    await expect(chooseCharacter(new URLSearchParams('test=1'))).resolves.toBe(source);
    expect(document.querySelector('.character-select')).toBeNull();
  });

  it('keeps LOCK IN for initial choice and removes the screen on confirmation', async () => {
    localStorage.setItem('gameable.look', source);
    const result = openCharacterPicker(source);
    const lock = document.querySelector<HTMLButtonElement>('.gm-cta')!;
    expect(lock.textContent).toBe('LOCK IN');
    expect(lock.disabled).toBe(false);
    lock.click();
    await expect(result).resolves.toEqual({ kind: 'use', look: source });
    expect(document.querySelector('.character-select')).toBeNull();
  });

  it('aborting an overlay resolves Cancel and ignores a catalog arriving after disposal', async () => {
    const controller = new AbortController();
    const result = openCharacterPicker(source, { overlay: true, signal: controller.signal });
    const screen = document.querySelector('.character-overlay')!;
    controller.abort();
    await expect(result).resolves.toEqual({ kind: 'cancel' });
    expect(screen.isConnected).toBe(false);
    expect(screen.textContent).toContain('Loading your characters…');
    expect(document.querySelector('.character-overlay')).toBeNull();
  });

  it('Escape cancels the overlay without storing a choice', async () => {
    const result = openCharacterPicker(source, { overlay: true });
    document.querySelector('.character-overlay')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await expect(result).resolves.toEqual({ kind: 'cancel' });
    expect(localStorage.getItem('gameable.look')).toBeNull();
  });
});
