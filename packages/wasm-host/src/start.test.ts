import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvents, type Engine, type EngineEventMap } from '@gameable/core';
import type { GameEvent } from '@gameable/sdk';

// A fresh page for each case; no browser gestures or animation-frame guesses.
beforeEach(() => {
  vi.resetModules();
});

async function page() {
  const api = await import('./start');
  const events = createEvents<EngineEventMap>();
  const queue: GameEvent[] = [];
  const detach = api.attachStart({ events, running: true } as Engine, queue);
  const frame = (): void => {
    events.emit('engine:frame', { frame: 1, dtReal: 1 / 60, alpha: 0, substeps: 1 });
  };
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  return { ...api, events, queue, detach, frame, flush };
}

describe('shared page Play', () => {
  it('runs registrations in order, preserving the first player gesture, then sends one event', async () => {
    const p = await page();
    const order: string[] = [];
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    p.onStart(async ({ reason }) => {
      order.push(reason);
      await waiting;
      order.push('done');
    });
    p.onStart(() => {
      order.push('second');
    });
    const cancelled = p.onStart(() => {
      order.push('removed');
    });
    cancelled();
    const first = p.startGame();
    expect(order).toEqual(['player']);
    await p.startGame({ reason: 'capture' });
    expect(p.queue).toEqual([]);
    release();
    await p.flush();
    expect(order).toEqual(['player', 'done', 'second']);
    expect(p.queue).toEqual([{ tag: 'start', val: { reason: 'player' } }]);
    let resolved = false;
    void first.then(() => {
      resolved = true;
    });
    p.frame();
    await p.flush();
    expect(resolved).toBe(false);
    p.frame();
    await first;
    expect(resolved).toBe(true);
    await p.startGame();
    expect(p.queue).toHaveLength(1);
    p.detach();
  });

  it('publishes alongside existing page tools, with a read-only started flag, and works without handlers', async () => {
    const editor = {};
    const holder = globalThis as { __gameable?: object };
    holder.__gameable = { editor };
    const p = await page();
    const global = holder.__gameable as {
      editor: object;
      startGame: typeof p.startGame;
      readonly started: boolean;
    };
    expect(global.editor).toBe(editor);
    expect(global.startGame).toBe(p.startGame);
    expect(global.started).toBe(false);
    expect(Object.getOwnPropertyDescriptor(global, 'started')?.set).toBeUndefined();
    const done = global.startGame({ reason: 'playtest' });
    await p.flush();
    expect(global.started).toBe(true);
    expect(p.queue).toEqual([{ tag: 'start', val: { reason: 'playtest' } }]);
    p.frame();
    p.frame();
    await done;
    p.detach();
    expect(global.started).toBe(false);
  });

  it('passes capture to Play without requesting pointer lock or synthesizing a click', async () => {
    const p = await page();
    const requestPointerLock = vi.fn();
    const click = vi.fn();
    p.onStart(({ reason }) => {
      if (reason === 'player') requestPointerLock();
    });
    vi.stubGlobal('document', { querySelector: () => ({ requestPointerLock, click }) });
    try {
      const done = p.startGame({ reason: 'capture' });
      await p.flush();
      p.frame();
      p.frame();
      await done;
      expect(requestPointerLock).not.toHaveBeenCalled();
      expect(click).not.toHaveBeenCalled();
      expect(p.queue).toEqual([{ tag: 'start', val: { reason: 'capture' } }]);
    } finally {
      vi.unstubAllGlobals();
      p.detach();
    }
  });

  it('waits for a host and includes registrations made during boot', async () => {
    const api = await import('./start');
    const done = api.startGame({ reason: 'capture' });
    await Promise.resolve();
    const late = vi.fn();
    api.onStart(late);
    const p = pageWithoutReset(api);
    await p.flush();
    expect(late).toHaveBeenCalledWith({ reason: 'capture' });
    expect(p.queue).toHaveLength(1);
    p.frame();
    p.frame();
    await done;
    p.detach();
  });

  it('waits for async page boot before sending start or taking the two rendered frames', async () => {
    const api = await import('./start');
    const events = createEvents<EngineEventMap>();
    const queue: GameEvent[] = [];
    const detach = api.attachStart({ events, running: false } as Engine, queue);
    const done = api.startGame({ reason: 'capture' });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    const hideTitle = vi.fn();
    api.onStart(hideTitle);
    expect(queue).toEqual([]);
    events.emit('engine:start', undefined);
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(hideTitle).toHaveBeenCalledWith({ reason: 'capture' });
    expect(queue).toEqual([{ tag: 'start', val: { reason: 'capture' } }]);
    events.emit('engine:frame', { frame: 1, dtReal: 1 / 60, alpha: 0, substeps: 1 });
    events.emit('engine:frame', { frame: 2, dtReal: 1 / 60, alpha: 0, substeps: 1 });
    await done;
    detach();
  });

  it('runs duplicate registrations once each and does not retry failed Play callbacks', async () => {
    const p = await page();
    const same = vi.fn();
    p.onStart(same);
    p.onStart(same);
    p.onStart(() => {
      throw new Error('Play failed');
    });
    await expect(p.startGame()).rejects.toThrow('Play failed');
    await p.startGame();
    expect(same).toHaveBeenCalledTimes(2);
    expect(p.queue).toEqual([]);
    p.detach();
  });

  it('does not deliver a disposed host’s pending Play to its replacement', async () => {
    const p = await page();
    let release: () => void = () => undefined;
    p.onStart(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = p.startGame();
    p.detach();
    const next: GameEvent[] = [];
    const off = p.attachStart({ events: p.events, running: true } as Engine, next);
    release();
    await pending;
    expect(next).toEqual([]);
    off();
  });

  it('removes its frame listener on disposal and starts a new host run', async () => {
    const p = await page();
    const first = p.startGame();
    await p.flush();
    p.detach();
    await first;
    expect(p.events.listenerCount('engine:frame')).toBe(0);
    const detach = p.attachStart({ events: p.events, running: true } as Engine, p.queue);
    const second = p.startGame();
    await p.flush();
    p.frame();
    p.frame();
    await second;
    expect(p.queue).toHaveLength(2);
    detach();
  });
});

function pageWithoutReset(api: typeof import('./start')) {
  const events = createEvents<EngineEventMap>();
  const queue: GameEvent[] = [];
  const detach = api.attachStart({ events, running: true } as Engine, queue);
  const frame = (): void => {
    events.emit('engine:frame', { frame: 1, dtReal: 1 / 60, alpha: 0, substeps: 1 });
  };
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  return { events, queue, detach, frame, flush };
}

it('cancels a menu start before any engine attached, so a failed boot can return to the menu', async () => {
  vi.resetModules();
  const api = await import('./start');
  const first = vi.fn();
  const offFirst = api.onStart(first);
  const pending = api.startGame();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  api.resetStart();
  offFirst();
  const next = vi.fn();
  const offNext = api.onStart(next);
  await pending;
  expect(next).not.toHaveBeenCalled();
  const page = pageWithoutReset(api);
  const start = api.startGame();
  await page.flush();
  page.frame();
  page.frame();
  await start;
  expect(next).toHaveBeenCalledOnce();
  expect(page.queue).toHaveLength(1);
  offNext();
  page.detach();
});

it('does not run the next menu handler when a boot waiting for engine:start is cancelled', async () => {
  vi.resetModules();
  const api = await import('./start');
  const events = createEvents<EngineEventMap>();
  api.attachStart({ events, running: false } as Engine, []);
  const pending = api.startGame();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  api.resetStart();
  const next = vi.fn();
  const off = api.onStart(next);
  await pending;
  expect(next).not.toHaveBeenCalled();
  expect(events.listenerCount('engine:start')).toBe(0);
  off();
});
