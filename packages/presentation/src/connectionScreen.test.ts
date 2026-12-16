// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createConnectionScreen, createErrorScreen } from './connectionScreen.js';
import { connectionModel, errorModel } from './connectionModel.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';
const settings = parseSettings(fixture).ui!.connection!;
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});
it('counts down once, offers retry at deadline and removes subscriptions/timers', () => {
  vi.useFakeTimers();
  let update = () => {};
  const off = vi.fn();
  const net = {
    state: 'closed',
    closeReason: 'full',
    onChange(fn: () => void) {
      update = fn;
      return off;
    },
  };
  const retry = vi.fn();
  const menu = vi.fn();
  const closeLobby = vi.fn();
  const screen = createConnectionScreen({
    mount: document.body,
    settings,
    net,
    allowRejoin: true,
    rejoin: retry,
    menu,
    closeLobby,
  });
  const button = screen.element.querySelector('button')!;
  expect(button.disabled).toBe(true);
  expect(closeLobby).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(10_000);
  update();
  expect(button.textContent).toContain('20s');
  vi.advanceTimersByTime(20_000);
  expect(button.disabled).toBe(false);
  button.click();
  expect(menu).toHaveBeenCalledOnce();
  net.closeReason = 'idle';
  update();
  expect(button.textContent).toBe('Rejoin');
  screen.dispose();
  screen.dispose();
  button.click();
  expect(menu).toHaveBeenCalledOnce();
  expect(off).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
it('bounds cyclic error chains and only offers configured rejoin reasons', () => {
  const error = new Error('broken');
  error.cause = error;
  expect(errorModel(error, 5)).toBe('broken');
  expect(connectionModel('closed', 'crashed', 0, 0, settings).rejoin).toBe(false);
  expect(connectionModel('closed', 'version', 0, 0, settings).rejoin).toBe(true);
});

it('separates fatal errors from configured warning visibility', () => {
  const screen = createErrorScreen({
    mount: document.body,
    settings: { warnings: false, causes: 1 },
  });
  screen.show('optional warning', 'warning');
  expect(screen.element.hidden).toBe(true);
  screen.show(new Error('fatal', { cause: new Error('cause') }), 'fatal');
  expect(screen.element.textContent).toContain('fatal\ncause');
  expect(screen.element.hidden).toBe(false);
  screen.dispose();
});
