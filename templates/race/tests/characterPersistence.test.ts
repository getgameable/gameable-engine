// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseCharacter } from '../src/characterSelect';
import { openCharacterPicker } from '../src/characterPickerScreen';
import { readLook, usePlayerLook } from '../src/playerLook';

vi.mock('gameable/net/page', async (importOriginal) => ({
  ...await importOriginal<typeof import('gameable/net/page')>(),
  fetchMyCharacters: () => Promise.resolve({ state: 'unavailable' }),
}));
const source = 'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto';
const other = 'https://app-origin.gameable.com/companion/public/avataros_main/reese/character.json?quality=auto';
const query = () => new URLSearchParams();

function button(label: string): HTMLButtonElement {
  return [...document.querySelectorAll('button')].find((item) => item.textContent === label)!;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('remembered character choice', () => {
  it('opens the picker on the first visit and waits for an explicit choice', async () => {
    const result = chooseCharacter(query());
    expect(document.querySelector('h1')?.textContent).toBe('Choose your character');
    expect(button('LOCK IN').disabled).toBe(true);
    await Promise.resolve();
    button('Play as the default character').click();
    await expect(result).resolves.toBeUndefined();
    expect(localStorage.getItem('gameable.look.choice')).toBe('default');
  });

  it.each(['click', 'Enter'])('remembers a pasted character via %s on later visits', async (via) => {
    const result = chooseCharacter(query());
    const input = document.querySelector('input')!;
    input.value = source;
    expect(input.form).toBeNull();
    expect(button('Use').type).toBe('button');
    if (via === 'click') button('Use').click();
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    button('LOCK IN').click();
    await expect(result).resolves.toBe(source);
    expect(localStorage.getItem('gameable.look')).toBe(source);
    await expect(chooseCharacter(query())).resolves.toBe(source);
    expect(document.querySelector('.character-select')).toBeNull();
  });

  it('remembers the default across later visits and preselects it when changing', async () => {
    usePlayerLook(undefined);
    await expect(chooseCharacter(query())).resolves.toBeUndefined();
    expect(document.querySelector('.character-select')).toBeNull();
    const changing = openCharacterPicker(undefined);
    expect(button('LOCK IN').disabled).toBe(false);
    button('LOCK IN').click();
    await expect(changing).resolves.toEqual({ kind: 'use', look: undefined });
  });

  it('replaces default with a character and a character with default', async () => {
    usePlayerLook(undefined);
    usePlayerLook(source);
    expect(localStorage.getItem('gameable.look.choice')).toBeNull();
    await expect(chooseCharacter(query())).resolves.toBe(source);
    usePlayerLook(undefined);
    expect(localStorage.getItem('gameable.look')).toBeNull();
    await expect(chooseCharacter(query())).resolves.toBeUndefined();
  });

  it.each([source, undefined])('gives a room link look precedence over saved %s', async (saved) => {
    usePlayerLook(saved);
    const linked = new URLSearchParams({ room: 'ABCD', look: other });
    expect(readLook(linked)).toBe(other);
    await expect(chooseCharacter(linked)).resolves.toBe(other);
    expect(document.querySelector('.character-select')).toBeNull();
    expect(localStorage.getItem('gameable.look')).toBe(other);
  });

  it.each([source, undefined])('opens the picker each load if storage throws for %s', async (look) => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('blocked'); });
    }
    expect(() => usePlayerLook(look)).not.toThrow();
    for (let visit = 0; visit < 2; visit++) {
      const result = chooseCharacter(query());
      expect(button('LOCK IN').disabled).toBe(true);
      await Promise.resolve();
      button('Play as the default character').click();
      await expect(result).resolves.toBeUndefined();
      expect(document.querySelector('.character-select')).toBeNull();
    }
  });
});
