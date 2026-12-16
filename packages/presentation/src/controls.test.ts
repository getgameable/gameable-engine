// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createMatchHud } from './matchHud.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';
import { openCharacterScreen } from './characterScreen.js';
import { model } from './testing.js';

it('keeps the button mounted through model replacement, refreshes loads and disposes all actions', () => {
  const settings = parseSettings(fixture);
  const ready = vi.fn();
  let loading = true;
  const hud = createMatchHud({
    mount: document.body,
    hud: settings.ui!.hud!,
    controls: settings.ui!.controls!,
    loadingSeconds: 20,
    ready,
    character: () => (loading ? 'loading' : 'failed'),
  });
  const race = model();
  hud.set(JSON.stringify({ race }));
  const button = hud.element.querySelector('button')!;
  expect(button.hidden).toBe(true);
  loading = false;
  hud.refresh();
  expect(button.hidden).toBe(false);
  const observer = new MutationObserver(() => {});
  observer.observe(hud.element, { childList: true, subtree: true });
  race.seconds = 0.1;
  hud.set(JSON.stringify({ race }));
  race.roster[0].ready = true;
  hud.set(JSON.stringify({ race }));
  expect(hud.element.querySelector('button')).toBe(button);
  expect(button.textContent).toBe('CANCEL');
  expect(observer.takeRecords().flatMap((record) => [...record.removedNodes])).not.toContain(
    button,
  );
  observer.disconnect();
  button.click();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(ready).toHaveBeenCalledTimes(2);
  const input = document.createElement('input');
  hud.element.append(input);
  input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
  expect(ready).toHaveBeenCalledTimes(2);
  hud.set('{}');
  expect(hud.current).toBeNull();
  expect(button.hidden).toBe(true);
  hud.set(JSON.stringify({ race }));
  hud.clear();
  expect(button.hidden).toBe(true);
  void hud.dispose();
  void hud.dispose();
  button.click();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(ready).toHaveBeenCalledTimes(2);
  expect(hud.element.isConnected).toBe(false);
  expect(hud.set(JSON.stringify({ race }))).toBe(false);
});

it('suppresses Ready while the picker has button focus, including cancellation', async () => {
  const settings = parseSettings(fixture);
  const ready = vi.fn();
  const hud = createMatchHud({
    mount: document.body,
    hud: settings.ui!.hud!,
    controls: settings.ui!.controls!,
    loadingSeconds: 20,
    ready,
    character: () => 'ready',
  });
  hud.set(JSON.stringify({ race: model() }));
  const choice = openCharacterScreen({
    mount: document.body,
    settings: settings.ui!.characters!,
    overlay: true,
    load: () => Promise.resolve({ state: 'signed-out' }),
  });
  const picker = document.querySelector('[aria-modal="true"]')!;
  const pickerButton = picker.querySelector('button')!;
  pickerButton.focus();
  pickerButton.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  hud.element.querySelector('button')!.click();
  expect(ready).not.toHaveBeenCalled();
  picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect(choice).resolves.toEqual({ kind: 'cancel' });
  expect(ready).not.toHaveBeenCalled();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(ready).toHaveBeenCalledOnce();
  await hud.dispose();
});
