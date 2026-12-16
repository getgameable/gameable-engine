// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createRoomsScreen } from './roomsScreen.js';
import { createStartMenu } from './startMenu.js';
import { createLoadingScreen } from './loadingScreen.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';
const ui = parseSettings(fixture).ui!;
afterEach(() => {
  document.body.replaceChildren();
});
it('closes a room list which arrives after disposal', async () => {
  let finish!: (list: {
    rooms: [];
    state: 'open';
    onChange: () => () => void;
    close: () => void;
  }) => void;
  const close = vi.fn();
  const join = vi.fn();
  const screen = createRoomsScreen({
    mount: document.body,
    version: '1.0.0',
    settings: ui.rooms!,
    join,
    load: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  screen.dispose();
  finish({ rooms: [], state: 'open', onChange: () => () => {}, close });
  await Promise.resolve();
  expect(close).toHaveBeenCalledOnce();
  expect(document.body.children).toHaveLength(0);
});
it('filters versions on every live update and disposes its subscription', async () => {
  let update = () => {};
  const off = vi.fn();
  const close = vi.fn();
  const join = vi.fn();
  const list = {
    rooms: [
      { code: 'ABCD', version: '1.0.0', players: 1, maxPlayers: 2, phase: 'lobby' },
      { code: 'EFGH', version: '2.0.0', players: 1, maxPlayers: 2, phase: 'lobby' },
    ],
    state: 'open' as const,
    onChange(fn: () => void) {
      update = fn;
      return off;
    },
    close,
  };
  const screen = createRoomsScreen({
    mount: document.body,
    version: '1.0.0',
    settings: ui.rooms!,
    join,
    load: () => Promise.resolve(list),
  });
  await Promise.resolve();
  expect(screen.element.textContent).toContain('ABCD');
  expect(screen.element.textContent).not.toContain('EFGH');
  screen.element.querySelector('button')!.click();
  expect(join).toHaveBeenCalledWith('ABCD');
  list.rooms[0].players = 2;
  update();
  expect(screen.element.querySelector('button')!.disabled).toBe(true);
  screen.dispose();
  screen.dispose();
  expect(off).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});
it.each(['click', 'Enter'])('validates room codes and joins without a form on %s', (via) => {
  const choose = vi.fn();
  const menu = createStartMenu({
    mount: document.body,
    settings: { ...ui.menu!, modes: ['solo', 'join'] },
    name: 'Default character',
    choose,
  });
  expect(menu.element.textContent).not.toContain('Find a race');
  const input = menu.element.querySelector('input')!;
  const join = menu.element.querySelector('input + button') as HTMLButtonElement;
  expect(input.form).toBeNull();
  expect(join.type).toBe('button');
  input.value = 'ab';
  input.dispatchEvent(new Event('input'));
  expect(join.disabled).toBe(true);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(choose).not.toHaveBeenCalled();
  input.value = 'abcd';
  input.dispatchEvent(new Event('input'));
  expect(input.value).toBe('ABCD');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
  expect(choose).not.toHaveBeenCalled();
  if (via === 'click') join.click();
  else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(choose).toHaveBeenCalledWith({ kind: 'join', code: 'ABCD' });
  const button = menu.element.querySelector('button')!;
  menu.dispose();
  button.click();
  expect(choose).toHaveBeenCalledOnce();
});
it('draws loading source and readiness through a replaceable renderer', () => {
  const screen = createLoadingScreen(document.body);
  screen.render({
    source: 'bundle',
    stage: 'Downloading',
    loaded: 1,
    total: 2,
    ready: false,
    failed: false,
  });
  expect(screen.element.textContent).toBe('Downloading 50%');
  screen.render({ source: 'round', stage: 'Waiting', ready: true, failed: false });
  expect(screen.element.hidden).toBe(true);
  screen.dispose();
});
