// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installGameFailure, showGameFailure } from './gameFailure.js';
import { DIAGNOSTIC_EVENT } from './types.js';

const page = window as Window & { __AOS_ERROR__?: string };
let dispose: (() => void) | undefined;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete page.__AOS_ERROR__;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function emit(code: string, assetId = 'world'): void {
  window.dispatchEvent(
    new CustomEvent(DIAGNOSTIC_EVENT, {
      detail: { code, assetId, phase: 'asset', severity: 'info' },
    }),
  );
}

it('reuses #error for a network failure with plain language and native controls', () => {
  const box = document.createElement('div');
  box.id = 'error';
  document.body.append(box);
  showGameFailure(
    new Error('boot failed', {
      cause: Object.assign(new TypeError('Failed to fetch'), { attempts: 3 }),
    }),
  );
  expect(document.getElementById('error')).toBe(box);
  expect(box.getAttribute('role')).toBe('alert');
  expect(box.classList.contains('visible')).toBe(true);
  expect(box.querySelector('h2')?.textContent).toBe('Lost the connection');
  expect(box.querySelector('p')?.textContent).toBe(
    "The game couldn't finish downloading. Check your internet, then press Try again.",
  );
  expect(box.querySelector('button')?.textContent).toBe('Try again');
  expect(box.querySelector('button')?.tabIndex).toBe(0);
  expect(box.querySelector('details')?.open).toBe(false);
});

it('creates a generic failure card, appends the exact chain, and copies all details', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  showGameFailure(new Error('<img src=x>', { cause: new TypeError('bad model') }));
  const raw = 'Error: <img src=x>\ncaused by: bad model\n';
  expect(document.querySelector('h2')?.textContent).toBe('The game hit a problem');
  expect(document.querySelector('button')?.textContent).toBe('Reload');
  expect(document.querySelector('pre')?.textContent).toBe(raw);
  expect(document.querySelector('img')).toBeNull();
  expect(page.__AOS_ERROR__).toBe(raw);
  showGameFailure('another failure');
  expect(page.__AOS_ERROR__).toBe(`${raw}another failure\n`);
  expect(document.querySelector('pre')?.textContent).toBe(page.__AOS_ERROR__);
  document.querySelectorAll('button')[1].click();
  await Promise.resolve();
  expect(writeText).toHaveBeenCalledWith(page.__AOS_ERROR__);
  expect(document.querySelectorAll('#error')).toHaveLength(1);
});

it('reloads the page from either recovery button', () => {
  const reload = vi.fn();
  const target = { document, location: { reload } } as unknown as Window;
  for (const error of [new Error('broken'), { code: 'GAMEABLE_ASSET_NETWORK' }]) {
    showGameFailure(error, target);
    document.querySelector('button')?.click();
  }
  expect(reload).toHaveBeenCalledTimes(2);
});

it('limits chains to five entries, even for cycles', () => {
  const error = new Error('loop');
  error.cause = error;
  showGameFailure(error);
  expect(page.__AOS_ERROR__).toBe(`Error: loop\n${'caused by: loop\n'.repeat(4)}`);
});

it('shows retry status only after 1.5 seconds and hides immediately on recovery', () => {
  vi.useFakeTimers();
  dispose = installGameFailure();
  expect(installGameFailure()).toBe(dispose);
  emit('GAMEABLE_ASSET_RETRYING');
  vi.advanceTimersByTime(1499);
  expect(document.querySelector('[role="status"]')).toBeNull();
  // A second retry wait must not restart the delay.
  emit('GAMEABLE_ASSET_RETRYING');
  vi.advanceTimersByTime(1);
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Reconnecting…');
  emit('GAMEABLE_ASSET_RETRIED');
  expect(document.querySelector('[role="status"]')).toBeNull();
});

it('never flashes after quick recovery or a failure during the delay', () => {
  vi.useFakeTimers();
  dispose = installGameFailure();
  for (const code of ['GAMEABLE_ASSET_RETRIED', 'GAMEABLE_ASSET_NETWORK']) {
    emit('GAMEABLE_ASSET_RETRYING');
    vi.advanceTimersByTime(100);
    emit(code);
    vi.advanceTimersByTime(2000);
    expect(document.querySelector('[role="status"]')).toBeNull();
  }
});

it('tracks concurrent assets, clears on failure, and disposes pending timers', () => {
  vi.useFakeTimers();
  dispose = installGameFailure();
  emit('GAMEABLE_ASSET_RETRYING', 'a');
  emit('GAMEABLE_ASSET_RETRYING', 'b');
  vi.advanceTimersByTime(1500);
  emit('GAMEABLE_ASSET_RETRIED', 'a');
  expect(document.querySelector('[role="status"]')).not.toBeNull();
  emit('GAMEABLE_ASSET_NETWORK', 'b');
  expect(document.querySelector('[role="status"]')).toBeNull();
  emit('GAMEABLE_ASSET_RETRYING');
  showGameFailure(new Error('stopped'));
  vi.advanceTimersByTime(1500);
  expect(document.querySelector('[role="status"]')).toBeNull();
  emit('GAMEABLE_ASSET_RETRYING');
  dispose();
  vi.advanceTimersByTime(1500);
  expect(document.querySelector('[role="status"]')).toBeNull();
});
