// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installGameRuntime, resetGameFailure } from './gameRuntime.js';
import { installGameFailure, showGameFailure } from './gameFailure.js';
import { DIAGNOSTIC_EVENT } from './types.js';

const page = window as Window & { __AOS_ERROR__?: string };
let dispose: (() => void) | undefined;
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};
const title = (): string | null | undefined => document.querySelector('#error h2')?.textContent;
const network = (): Error =>
  Object.assign(new Error('download stopped'), { code: 'GAMEABLE_ASSET_NETWORK' });
const emit = (code: string): void => {
  window.dispatchEvent(
    new CustomEvent(DIAGNOSTIC_EVENT, {
      detail: {
        code,
        message: 'download stopped',
        assetId: 'world',
        url: '/world',
        phase: 'asset',
      },
    }),
  );
};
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
});

it('installs once, preserves existing text, and shares the retry line with game code', () => {
  vi.useFakeTimers();
  page.__AOS_ERROR__ = 'earlier\n';
  dispose = installGameRuntime();
  expect(installGameRuntime()).toBe(dispose);
  expect(page.__AOS_ERROR__).toBe('earlier\n');
  const otherDispose = installGameFailure();
  emit('GAMEABLE_ASSET_RETRYING');
  vi.advanceTimersByTime(1500);
  expect(document.querySelectorAll('.gm-reconnecting')).toHaveLength(1);
  emit('GAMEABLE_ASSET_RETRIED');
  expect(document.querySelector('.gm-reconnecting')).toBeNull();
  otherDispose();
});

it('uses the diagnostic as the network signal and retains it after a crash', () => {
  document.body.innerHTML = '<div id="status">Loading</div>';
  dispose = installGameRuntime();
  emit('GAMEABLE_ASSET_NETWORK');
  expect(title()).toBe('Lost the connection');
  expect(document.querySelector('pre')?.textContent).toContain('world\n/world');
  expect(document.getElementById('status')?.style.display).toBe('none');
  showGameFailure('later crash');
  expect(title()).toBe('Lost the connection');
  expect(document.querySelector('pre')?.textContent).toContain('later crash');
});

it('handles only network uncaught errors and never prevents default', () => {
  dispose = installGameRuntime();
  for (const reason of [new Error('benign'), 'benign']) {
    const event = new Event('unhandledrejection', { cancelable: true });
    Object.assign(event, { reason });
    window.dispatchEvent(event);
    expect(title()).toBeUndefined();
    expect(event.defaultPrevented).toBe(false);
  }
  window.dispatchEvent(new ErrorEvent('error', { error: new Error('benign') }));
  expect(title()).toBeUndefined();
  for (const type of ['unhandledrejection', 'error']) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { reason: network(), error: network() });
    window.dispatchEvent(event);
    expect(title()).toBe('Lost the connection');
    expect(event.defaultPrevented).toBe(false);
  }
});

it('coalesces an old fail() into one card with one copy of the text', async () => {
  document.body.innerHTML =
    '<div id="error" style="display:none"></div><div id="status">Loading</div>';
  dispose = installGameRuntime();
  const box = document.getElementById('error')!;
  const replace = vi.spyOn(box, 'replaceChildren');
  page.__AOS_ERROR__ = `${page.__AOS_ERROR__ ?? ''}old failure\n`;
  box.textContent = 'old failure';
  box.classList.add('visible');
  await flush();
  expect(replace).toHaveBeenCalledTimes(1);
  expect(document.querySelector('pre')?.textContent).toBe('old failure\n');
  expect(page.__AOS_ERROR__).toBe('old failure\n');
  expect(title()).toBe('The game hit a problem');
  expect(document.getElementById('status')?.style.display).toBe('none');
});

it.each([
  'Failed to fetch',
  'NetworkError',
  'Load failed',
  'ERR_INTERNET',
  'ERR_NETWORK',
  'network error',
  'GAMEABLE_ASSET_NETWORK',
  'Aborted(both async and sync fetching of the wasm failed)',
])('classifies legacy text %s as network', async (text) => {
  dispose = installGameRuntime();
  page.__AOS_ERROR__ = text;
  await flush();
  expect(title()).toBe('Lost the connection');
});

it('adopts #error inserted later, while leaving normal status alone', async () => {
  document.body.innerHTML = '<div id="status">Loading</div>';
  dispose = installGameRuntime();
  await flush();
  expect(document.getElementById('status')?.style.display).toBe('');
  const box = document.createElement('div');
  box.id = 'error';
  box.textContent = 'DOM failure';
  document.body.append(box);
  await flush();
  expect(title()).toBe('The game hit a problem');
  expect(document.querySelector('pre')?.textContent).toBe('DOM failure\n');
});

it('does not re-render or duplicate public showGameFailure writes', async () => {
  document.body.innerHTML = '<div id="error"></div>';
  dispose = installGameRuntime();
  const replace = vi.spyOn(document.getElementById('error')!, 'replaceChildren');
  showGameFailure(new Error('game code failure'));
  await flush();
  expect(replace).toHaveBeenCalledTimes(1);
  expect(page.__AOS_ERROR__).toBe('Error: game code failure\n');
});

it('posts failures to a parent and tolerates a disconnected parent', () => {
  const postMessage = vi.fn();
  vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
  dispose = installGameRuntime();
  showGameFailure('crash');
  expect(postMessage).toHaveBeenLastCalledWith(
    { type: 'gameable:failure', kind: 'crash', message: 'crash\n' },
    '*',
  );
  postMessage.mockImplementation(() => {
    throw new Error('disconnected');
  });
  expect(() => {
    emit('GAMEABLE_ASSET_NETWORK');
  }).not.toThrow();
  expect(title()).toBe('Lost the connection');
});

it('disposes observers/listeners/queued work and restores a writable data property', async () => {
  dispose = installGameRuntime();
  page.__AOS_ERROR__ = 'pending';
  dispose();
  expect(Object.getOwnPropertyDescriptor(page, '__AOS_ERROR__')).toEqual({
    configurable: true,
    enumerable: true,
    writable: true,
    value: 'pending',
  });
  emit('GAMEABLE_ASSET_NETWORK');
  page.__AOS_ERROR__ = 'after disposal';
  document.body.innerHTML = '<div id="error">after disposal</div>';
  await flush();
  expect(title()).toBeUndefined();
  const next = installGameRuntime();
  expect(next).not.toBe(dispose);
  dispose = next;
});

it.each(['class', 'style'])(
  'adopts an empty legacy error made visible through %s',
  async (attribute) => {
    document.body.innerHTML = '<div id="error" style="display:none"></div>';
    dispose = installGameRuntime();
    const box = document.getElementById('error')!;
    if (attribute === 'class') box.classList.add('visible');
    else box.style.display = 'block';
    await flush();
    expect(title()).toBe('The game hit a problem');
  },
);

it('coalesces legacy writes followed by an explicit public render', async () => {
  document.body.innerHTML = '<div id="error"></div>';
  dispose = installGameRuntime();
  const box = document.getElementById('error')!;
  const replace = vi.spyOn(box, 'replaceChildren');
  page.__AOS_ERROR__ = 'legacy failure\n';
  showGameFailure('extra details');
  await flush();
  expect(replace).toHaveBeenCalledTimes(1);
  expect(document.querySelector('pre')?.textContent).toBe('legacy failure\nextra details\n');
});

it('resetGameFailure clears the card and state but keeps adopting old error writes', async () => {
  document.body.innerHTML = '<div id="status">Loading</div><div id="error"></div>';
  dispose = installGameRuntime();
  page.__AOS_ERROR__ = 'TypeError: Failed to fetch\n';
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.querySelector('#error h2')?.textContent).toBe('Lost the connection');
  resetGameFailure();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.querySelector('#error h2')).toBeNull();
  expect(page.__AOS_ERROR__).toBeUndefined();
  expect(document.getElementById('status')?.style.display).toBe('');
  expect(Object.getOwnPropertyDescriptor(window, '__AOS_ERROR__')?.get).toBeTypeOf('function');
  page.__AOS_ERROR__ = 'Error: boom\n';
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.querySelector('#error h2')?.textContent).toBe('The game hit a problem');
  expect(document.querySelector('#error pre')?.textContent).not.toContain('Failed to fetch');
});

it('recognises an unhandled Emscripten fetch abort through its wrapper', () => {
  dispose = installGameRuntime();
  const event = new Event('unhandledrejection');
  Object.assign(event, {
    reason: new Error('module failed', {
      cause: new WebAssembly.RuntimeError(
        'Aborted(both async and sync fetching of the wasm failed)',
      ),
    }),
  });
  window.dispatchEvent(event);
  expect(title()).toBe('Lost the connection');
});
