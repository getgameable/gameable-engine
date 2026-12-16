import { beforeEach as beforeStart, afterEach as afterStart } from 'vitest';
import { createEvents as startEvents, type Engine as StartEngine, type EngineEventMap as StartEvents } from 'gameable/core';
import { attachStart } from 'gameable/host/testing';
let detachStart: () => void;
beforeStart(() => { detachStart = attachStart({ events: startEvents<StartEvents>(), running: true } as StartEngine, []); });
afterStart(() => { detachStart(); });
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { Engine } from 'gameable/core';
import type { input } from 'gameable/input';
import type { NetState } from 'gameable/net/client';
import { installRacePage } from '../src/racePage';
import { trackCharacterLoad } from '../src/characterLoad';
import { pageModel } from './pageModel';

vi.mock('../src/sfx', () => ({
  installSfx: () => () => Promise.resolve(),
  play: vi.fn(),
  unlock: vi.fn(),
}));
if (!('animate' in HTMLElement.prototype))
  Object.defineProperty(HTMLElement.prototype, 'animate', { value: () => ({}) });

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

it.each([
  ['idle', 'Rejoin'],
  ['idle', 'Back to menu'],
  ['version', 'Rejoin'],
  ['version', 'Back to menu'],
])('offers recovery after %s: %s ends the boot without navigation', async (reason, action) => {
  const canvas = document.createElement('canvas');
  const hint = document.createElement('div');
  hint.id = 'hint';
  document.body.append(canvas, hint);
  const listeners = new Set<() => void>();
  const look = 'https://app-origin.gameable.com/current/character.json';
  const net = {
    state: 'joined' as NetState,
    room: 'KQTX',
    closeReason: '',
    localPlayer: 0,
    players: [{ id: 0, name: 'Me', connected: true, look }],
    setLook: vi.fn(),
    send: vi.fn(),
    onChange: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  const requestPointerLock = vi.fn();
  const engine = {
    get: () => net,
    events: { on: () => () => undefined },
  } as unknown as Engine;
  const page = installRacePage(engine, {
    canvas,
    inputModule: { service: { requestPointerLock } } as unknown as ReturnType<typeof input>,
    look: undefined,
    mode: { kind: 'quick' },
    characters: undefined,
    characterLoad: trackCharacterLoad(() => undefined),
  });
  const buttons = (): HTMLButtonElement[] => [
    ...document.querySelectorAll<HTMLButtonElement>('.race-closed button'),
  ];
  try {
    page.hud.set(JSON.stringify({ race: pageModel() }));
    const ready = document.querySelector<HTMLButtonElement>('.race-hud .gm-cta')!;
    expect(document.querySelector<HTMLElement>('.race-closed')!.hidden).toBe(true);
    net.state = 'reconnecting';
    for (const listener of listeners) listener();
    expect(document.querySelector<HTMLElement>('.race-closed')!.hidden).toBe(true);
    net.state = 'closed';
    net.closeReason = reason;
    for (const listener of listeners) listener();
    const screen = document.querySelector<HTMLElement>('.race-closed')!;
    expect(screen.hidden).toBe(false);
    expect(screen.textContent).not.toContain('reload');
    if (reason === 'idle')
      expect(screen.querySelector('[role="alert"]')!.textContent).toBe(
        'You were away too long and left the race.',
      );
    expect(buttons().map((button) => button.textContent)).toEqual(['Back to menu', 'Rejoin']);
    expect(document.querySelector('.race-hud, .lobby-character')).toBeNull();
    ready.click();
    canvas.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    expect(net.send).not.toHaveBeenCalled();
    expect(requestPointerLock).not.toHaveBeenCalled();
    const href = location.href;
    const button = buttons().find((button) => button.textContent === action)!;
    button.click();
    await expect(page.left).resolves.toBeUndefined();
    expect(page.rejoin).toEqual(
      action === 'Rejoin' ? { look, mode: { kind: 'join', code: 'KQTX' } } : undefined,
    );
    expect(location.href).toBe(href);
    await page.dispose();
    button.click();
    expect(listeners.size).toBe(0);
    expect(document.querySelector('.race-closed')).toBeNull();
  } finally {
    await page.dispose();
  }
});
