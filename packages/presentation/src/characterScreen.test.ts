// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { openCharacterScreen } from './characterScreen.js';
import { characterSelection, characterPanel, canChangeCharacter } from './characterModel.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';
const settings = parseSettings(fixture).ui!.characters!;
afterEach(() => {
  document.body.replaceChildren();
});
it('distinguishes no selection and default, gates lobby swaps', () => {
  expect(characterSelection().selected).toBe(false);
  expect(characterPanel(null)).toBe('loading');
  expect(characterPanel({ state: 'ok', characters: [] })).toBe('empty');
  expect(canChangeCharacter('lobby', false)).toBe(true);
  expect(canChangeCharacter('lobby', false, true)).toBe(false);
  expect(canChangeCharacter('lobby', true)).toBe(false);
  expect(canChangeCharacter('racing', false)).toBe(false);
});
it('settles abort immediately and ignores a late catalog', async () => {
  let finish!: (value: { state: 'unavailable' }) => void;
  const signal = new AbortController();
  const choice = openCharacterScreen({
    mount: document.body,
    settings,
    signal: signal.signal,
    load: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  signal.abort();
  await expect(choice).resolves.toEqual({ kind: 'cancel' });
  finish({ state: 'unavailable' });
  await Promise.resolve();
  expect(document.body.children).toHaveLength(0);
});
it('locks an explicit default and restores overlay focus on Escape', async () => {
  const load = () => Promise.resolve({ state: 'signed-out' as const });
  const choice = openCharacterScreen({ mount: document.body, settings, load });
  const buttons = [...document.querySelectorAll('button')];
  expect(buttons.find((b) => b.textContent === 'LOCK IN')!.disabled).toBe(true);
  buttons.find((b) => b.textContent === 'Play as the default character')!.click();
  buttons.find((b) => b.textContent === 'LOCK IN')!.click();
  await expect(choice).resolves.toEqual({
    kind: 'use',
    look: undefined,
    name: 'Default character',
  });
  const focus = document.createElement('button');
  document.body.append(focus);
  focus.focus();
  const overlay = openCharacterScreen({ mount: document.body, settings, load, overlay: true });
  document.querySelector('section')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await expect(overlay).resolves.toEqual({ kind: 'cancel' });
  expect(document.activeElement).toBe(focus);
});
it.each(['click', 'Enter'])('validates and selects a link without a form on %s', async (via) => {
  const choice = openCharacterScreen({
    mount: document.body,
    settings,
    load: () => Promise.resolve({ state: 'signed-out' }),
  });
  await Promise.resolve();
  const input = document.querySelector('input')!;
  const use = document.querySelector('input + button') as HTMLButtonElement;
  const lock = [...document.querySelectorAll('button')].find((b) => b.textContent === 'LOCK IN')!;
  expect(input.form).toBeNull();
  expect(use.type).toBe('button');
  input.value = 'https://unknown.test/someone/hero';
  use.click();
  expect(input.validity.customError).toBe(true);
  expect(lock.disabled).toBe(true);
  input.value = ' https://app.gameable.com/avataros_main/tove ';
  input.dispatchEvent(new Event('input'));
  expect(input.validity.valid).toBe(true);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
  expect(lock.disabled).toBe(true);
  if (via === 'click') use.click();
  else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(lock.disabled).toBe(false);
  lock.click();
  await expect(choice).resolves.toMatchObject({
    kind: 'use',
    look: 'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto',
  });
});
it('honors disabled paste and default policies', async () => {
  const controller = new AbortController();
  const choice = openCharacterScreen({
    mount: document.body,
    settings: { ...settings, allowPaste: false, allowDefault: false },
    signal: controller.signal,
    load: () => Promise.resolve({ state: 'unavailable' }),
  });
  await Promise.resolve();
  expect(document.querySelector('input')).toBeNull();
  expect(document.body.textContent).not.toContain('Play as the default');
  controller.abort();
  await choice;
});

it('does not lock in a prior look while waiting for a host or when guests are disabled', async () => {
  const controller = new AbortController();
  const choice = openCharacterScreen({
    mount: document.body,
    settings: { ...settings, allowDefault: false },
    previous: 'https://app-origin.gameable.com/companion/public/me/tove/character.json',
    signal: controller.signal,
    load: () => Promise.resolve({ state: 'ok', characters: [], choice: 'guest' }),
  });
  const lock = [...document.querySelectorAll('button')].find((b) => b.textContent === 'LOCK IN')!;
  expect(lock.disabled).toBe(true);
  await Promise.resolve();
  expect(lock.disabled).toBe(true);
  controller.abort();
  await expect(choice).resolves.toEqual({ kind: 'cancel' });
});

it('returns the catalog display name with the confirmed canonical look', async () => {
  const choice = openCharacterScreen({
    mount: document.body,
    settings,
    load: () =>
      Promise.resolve({
        state: 'ok',
        characters: [
          { name: 'Tove', link: 'https://app-origin.gameable.com/companion/public/me/tove/character.json' },
        ],
      }),
  });
  await Promise.resolve();
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Tove')!.click();
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'LOCK IN')!.click();
  await expect(choice).resolves.toMatchObject({
    kind: 'use',
    name: 'Tove',
    look: 'https://app-origin.gameable.com/companion/public/me/tove/character.json',
  });
});

it('contains picker keys and pointer targets while keeping key releases available', async () => {
  const key = vi.fn();
  const up = vi.fn();
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', up);
  const controller = new AbortController();
  const choice = openCharacterScreen({
    mount: document.body,
    settings,
    overlay: true,
    signal: controller.signal,
    load: () => Promise.resolve({ state: 'signed-out' }),
  });
  const screen = document.querySelector('[aria-modal="true"]')!;
  expect(screen.parentElement!.className).toBe('gm-character-backdrop');
  expect(screen.contains(document.activeElement)).toBe(true);
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }),
  );
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }),
  );
  expect(key).not.toHaveBeenCalled();
  expect(up).toHaveBeenCalledOnce();
  controller.abort();
  await choice;
  expect(document.querySelector('.gm-character-backdrop')).toBeNull();
  window.removeEventListener('keydown', key);
  window.removeEventListener('keyup', up);
});

it('keeps direct catalog requests and studio links when no parent callbacks are supplied', async () => {
  const get = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ characters: [] }));
  vi.stubGlobal('fetch', get);
  const controller = new AbortController();
  try {
    const choice = openCharacterScreen({
      mount: document.body,
      settings,
      signal: controller.signal,
    });
    await vi.waitFor(() => {
      expect(document.querySelector('a')).not.toBeNull();
    });
    expect(get).toHaveBeenCalledWith(
      settings.endpoint,
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(document.querySelector('a')!.href).toBe(settings.studio);
    expect(document.querySelector('a')!.target).toBe('_blank');
    controller.abort();
    await choice;
  } finally {
    controller.abort();
    vi.unstubAllGlobals();
  }
});
