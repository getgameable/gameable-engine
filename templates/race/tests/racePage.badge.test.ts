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
import { createPageRoom, type RoomMode } from 'gameable/net/page';
import { installRacePage } from '../src/racePage';
import { trackCharacterLoad } from '../src/characterLoad';

vi.mock('../src/sfx', () => ({
  installSfx: () => () => Promise.resolve(), play: vi.fn(), unlock: vi.fn(),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

it.each<RoomMode>([{ kind: 'join', code: 'KQTX' }, { kind: 'solo' }])(
  'puts Leave after the badge contents and resolves this boot in $kind mode',
  async (mode) => {
    const listeners = new Set<() => void>();
    const net = {
      state: 'joined' as const, room: 'KQTX', closeReason: '', players: [],
      setLook: vi.fn(), send: vi.fn(),
      onChange: (fn: () => void) => {
        listeners.add(fn);
        return () => { listeners.delete(fn); };
      },
    };
    const engine = {
      get: () => net, events: { on: () => () => undefined },
    } as unknown as Engine;
    const canvas = document.createElement('canvas');
    const hint = document.createElement('div');
    hint.id = 'hint';
    document.body.append(canvas, hint);
    const page = installRacePage(engine, {
      canvas, inputModule: {} as ReturnType<typeof input>, look: undefined,
      mode, characters: undefined, characterLoad: trackCharacterLoad(() => undefined),
    });
    // Like bootRace: the page precedes the room client's badge.
    const room = createPageRoom({ net, mode, actions: false });
    const badge = document.querySelector<HTMLElement>('.aos-room')!;
    let bottom = 72;
    vi.spyOn(badge, 'getBoundingClientRect').mockImplementation(() => ({
      x: 16, y: 16, top: 16, left: 16, right: 400, bottom, width: 384, height: bottom - 16,
      toJSON: () => ({}),
    }));
    let resized: () => void = () => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback; }
      observe = vi.fn();
      disconnect = disconnect;
    });
    try {
      page.attachBadge(badge);
      expect([...badge.querySelectorAll('button')].map((button) => button.textContent)).toEqual(
        mode.kind === 'solo' ? ['Leave'] : ['Copy link', 'Leave'],
      );
      if (mode.kind === 'solo') expect(badge.textContent).toContain('Playing solo');
      const leave = badge.lastElementChild as HTMLButtonElement;
      expect(leave.textContent).toBe('Leave');
      expect(document.querySelector('.race-leave')).toBeNull();
      const hud = document.querySelector<HTMLElement>('.race-hud')!;
      expect(hud.style.getPropertyValue('--race-badge-bottom')).toBe('72px');
      bottom = 104; // The badge wraps when the window narrows.
      resized();
      expect(hud.style.getPropertyValue('--race-badge-bottom')).toBe('104px');
      bottom = 88;
      window.dispatchEvent(new Event('resize'));
      expect(hud.style.getPropertyValue('--race-badge-bottom')).toBe('88px');
      let left = false;
      void page.left.then(() => { left = true; });
      await Promise.resolve();
      expect(left).toBe(false);
      leave.click();
      await expect(page.left).resolves.toBeUndefined();
      expect(left).toBe(true);
      await page.dispose();
      expect(leave.isConnected).toBe(false);
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      await page.dispose();
      room.dispose();
    }
  },
);
