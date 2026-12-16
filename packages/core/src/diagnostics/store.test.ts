import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ensure } from './ensure.js';
import { installDiagnostics, type DiagnosticsTarget } from './store.js';
import { testDom } from './testDom.js';
import { DIAGNOSTIC_EVENT, type GameableDiagnostic } from './types.js';
import { observeGraphics } from './graphics.js';
import type { WebGPURenderer } from 'three/webgpu';

const detail: GameableDiagnostic = {
  code: 'GAMEABLE_ASSET_LOAD_FAILED',
  severity: 'error',
  message: 'A file failed.',
  assetId: 'world',
  source: '@gameable/assets',
};

function target(framed = false) {
  const events = new EventTarget();
  const postMessage = vi.fn();
  const t: DiagnosticsTarget = Object.assign(events, {
    console: { warn: vi.fn(), error: vi.fn() },
    performance: { now: vi.fn().mockReturnValue(12) },
    postMessage,
  });
  t.parent = framed
    ? { postMessage }
    : (t as DiagnosticsTarget & { postMessage: typeof postMessage });
  return { t, postMessage, events };
}

function emit(events: EventTarget, value: unknown) {
  const event = new Event(DIAGNOSTIC_EVENT);
  Object.assign(event, { detail: value });
  events.dispatchEvent(event);
}

describe('diagnostics store', () => {
  it('dedupes the same code+asset and counts it', () => {
    const { t, events } = target();
    const store = installDiagnostics(t);
    expect(installDiagnostics(t)).toBe(store);
    emit(events, detail);
    t.performance = { now: () => 24 };
    store.report(detail);
    expect(store.list()).toEqual([{ ...detail, count: 2, firstAt: 12, lastAt: 24 }]);
    store.report({ ...detail, assetId: 'other' });
    store.report({ ...detail, actor: 'enemy' });
    store.report({ ...detail, message: 'Different cause.' });
    expect(store.list()).toHaveLength(4);
    const copy = t.__gameableDiagnostics?.() ?? [];
    copy[0].message = 'mutated';
    expect(store.list()[0].message).toBe(detail.message);
  });

  it('keeps the newest 200', () => {
    const store = installDiagnostics(target().t);
    for (let i = 0; i < 201; i++) store.report({ ...detail, assetId: String(i) });
    expect(store.list()).toHaveLength(200);
    expect(store.list()[0].assetId).toBe('1');
    store.report({ ...detail, assetId: '1' });
    expect(store.list().at(-1)?.count).toBe(2);
    store.report({ ...detail, assetId: '201' });
    expect(store.list()[0].assetId).toBe('3');
  });

  it('ignores malformed details with one warning', () => {
    const { t, events } = target();
    const store = installDiagnostics(t);
    for (const value of [
      undefined,
      null,
      {},
      { ...detail, code: '' },
      { ...detail, message: '' },
      { ...detail, severity: 'bad' },
    ])
      emit(events, value);
    expect(store.list()).toEqual([]);
    expect(t.console?.warn).toHaveBeenCalledTimes(1);
  });

  it('posts to the parent only when framed', () => {
    for (const framed of [false, true]) {
      const { t, postMessage } = target(framed);
      const store = installDiagnostics(t);
      store.report(detail);
      store.report(detail);
      expect(postMessage).toHaveBeenCalledTimes(framed ? 2 : 0);
      if (framed)
        expect(postMessage).toHaveBeenLastCalledWith(
          { type: 'gameable:diagnostics', entry: store.list()[0] },
          '*',
        );
    }
  });

  it('isolates subscribers, unsubscribes, and resets', () => {
    const store = installDiagnostics(target().t);
    store.subscribe(() => {
      throw new Error('observer');
    });
    const notify = vi.fn();
    const unsubscribe = store.subscribe(notify);
    store.report(detail);
    expect(notify).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.report(detail);
    expect(notify).toHaveBeenCalledTimes(1);
    store.reset();
    expect(store.list()).toEqual([]);
  });
});

describe('fatal cards and ensure', () => {
  beforeEach(() => {
    installDiagnostics().reset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    installDiagnostics().reset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a fatal entry renders one card with Reload and Copy details; a second fatal reuses it', async () => {
    const { doc, body, location, clipboard } = testDom();
    const { t } = target();
    Object.assign(t, { document: doc, location, navigator: { clipboard } });
    const store = installDiagnostics(t);
    store.report({ ...detail, severity: 'fatal', phase: 'asset' });
    const card = body.children[0];
    expect(card.attributes.has('data-aos-error')).toBe(true);
    expect(card.textContent).toContain('A game file failed to load');
    expect(card.children.slice(2).map((c) => c.textContent)).toEqual(['Reload', 'Copy details']);
    card.children[2].onclick?.();
    expect(location.reload).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 25; i++) store.report({ ...detail, message: String(i) });
    store.report({
      ...detail,
      code: 'GAMEABLE_NEXT',
      severity: 'fatal',
      phase: 'boot',
      message: 'Next failure.',
    });
    expect(body.children).toEqual([card]);
    expect(card.textContent).toContain('The game could not start');
    expect(card.textContent).toContain('Next failure.');
    card.children[3].onclick?.();
    await Promise.resolve();
    const payload = JSON.parse(clipboard.writeText.mock.calls[0][0]) as {
      code: string;
      url: string;
      recent: unknown[];
      at: string;
    };
    expect(payload.code).toBe('GAMEABLE_NEXT');
    expect(payload.url).toBe(location.href);
    expect(payload.recent).toHaveLength(20);
    expect(Number.isNaN(Date.parse(payload.at))).toBe(false);
    clipboard.writeText.mockRejectedValueOnce(new Error('denied'));
    card.children[3].onclick?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(doc.execCommand).toHaveBeenCalledWith('copy');
    expect(body.children).toHaveLength(1);
  });

  it('ensure reports once per code and returns the condition', () => {
    expect(ensure('yes', 'GAMEABLE_OK', 'OK')).toBe(true);
    expect(ensure(0, 'GAMEABLE_ENSURE_TEST', 'First')).toBe(false);
    expect(
      ensure(null, 'GAMEABLE_ENSURE_TEST', 'Second', { actor: 'other', severity: 'fatal' }),
    ).toBe(false);
    expect(installDiagnostics().list()).toEqual([
      expect.objectContaining({
        code: 'GAMEABLE_ENSURE_TEST',
        severity: 'warning',
        source: '@gameable/core',
        message: 'First',
        count: 2,
      }),
    ]);
  });

  it('a webglcontextlost on the canvas shows the graphics card and dispose removes observers', () => {
    const { doc, body } = testDom();
    vi.stubGlobal('document', doc);
    const canvas = new EventTarget();
    const original = vi.fn();
    const renderer = { onDeviceLost: original } as unknown as WebGPURenderer;
    const detach = observeGraphics(canvas as HTMLCanvasElement, renderer);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(body.children[0].textContent).toContain('Graphics were lost');
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(installDiagnostics().list().at(-1)?.code).toBe('GAMEABLE_GRAPHICS_RESTORED');
    renderer.onDeviceLost({ api: 'WebGPU', message: 'lost', reason: null, originalEvent: null });
    expect(original).toHaveBeenCalledTimes(1);
    expect(installDiagnostics().list().at(-1)?.count).toBe(2);
    detach();
    expect(renderer.onDeviceLost).toBe(original);
    canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(installDiagnostics().list().at(-1)?.count).toBe(2);
  });
});

it('preserves download attempts when parsing and forwarding to the studio', () => {
  const { t, events, postMessage } = target(true);
  const store = installDiagnostics(t);
  emit(events, { ...detail, attempts: 3 });
  expect(store.list()[0]).toMatchObject({ attempts: 3 });
  expect(postMessage).toHaveBeenCalledWith(
    {
      type: 'gameable:diagnostics',
      entry: expect.objectContaining({ attempts: 3 }) as unknown,
    },
    '*',
  );
});
