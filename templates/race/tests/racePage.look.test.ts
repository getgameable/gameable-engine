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
import type { CharacterBridge } from 'gameable/host/characters';
import { createNetClient, type RoomConnection, type RoomConnectionEvents } from 'gameable/net/client';
import { installRacePage } from '../src/racePage';
import { trackCharacterLoad } from '../src/characterLoad';
import { pageModel } from './pageModel';

vi.mock('../src/sfx', () => ({
  installSfx: () => () => Promise.resolve(), play: vi.fn(), unlock: vi.fn(),
}));
if (!('animate' in HTMLElement.prototype))
  Object.defineProperty(HTMLElement.prototype, 'animate', { value: () => ({}) });

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

it.each(['ready', 'failed'] as const)(
  'restarts the same entity load on a roster-only look change after an old %s character',
  async (previous) => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    let events: RoomConnectionEvents | undefined;
    const connection: RoomConnection = {
      state: 'open', room: 'KQTX',
      join: (_request, sink) => { events = sink; },
      sendInput: () => undefined, sendText: vi.fn(),
      reconnect: () => undefined, leave: () => undefined,
    };
    const net = createNetClient(connection);
    const changed = vi.fn();
    const off = net.onChange(changed);
    let frame: (event: { frame: number }) => void = () => undefined;
    const engine = {
      get: () => net, ctx: { caps: { webgpu: true } },
      events: { on: (_name: string, callback: typeof frame) => {
        frame = callback;
        return () => undefined;
      } },
    } as unknown as Engine;
    let ready = previous === 'ready';
    const bridge = { entryOf: () => ({ ready }) } as unknown as CharacterBridge;
    const characterLoad = trackCharacterLoad(() => bridge);
    const canvas = document.createElement('canvas');
    const hint = document.createElement('div');
    hint.id = 'hint';
    document.body.append(canvas, hint);
    const page = installRacePage(engine, {
      canvas, inputModule: {} as ReturnType<typeof input>, look: undefined,
      mode: { kind: 'join', code: 'KQTX' }, characters: bridge, characterLoad,
    });
    const model = pageModel();
    const show = (): void => { page.hud.set(JSON.stringify({ race: model })); };
    const status = (): string => {
      const element = document.querySelector<HTMLElement>('.race-controls [role="status"]');
      return element?.hidden ? '' : element?.textContent ?? '';
    };
    const players = (look: string) => [{ id: 0, name: 'You', connected: true, look }];
    try {
      net.start();
      events!.onText(JSON.stringify({
        t: 'welcome', room: 'KQTX', player: 0, entity: 1, secret: 'test', frame: 0,
        snapshot: { entities: [] }, players: players('https://app-origin.gameable.com/old.json'),
      }));
      if (previous === 'failed') characterLoad.onLoadFailed({ entity: 1 });
      show();
      clock.mockReturnValue(82_000);
      net.setLook('https://app-origin.gameable.com/new.json');
      const notifications = changed.mock.calls.length;
      events!.onText(JSON.stringify({
        t: 'players', players: players('https://app-origin.gameable.com/new.json'),
      }));
      // onChange describes connection state, not roster changes. The bridge polls looks.
      expect(changed).toHaveBeenCalledTimes(notifications);
      ready = false;
      frame({ frame: 1 });
      show();
      expect(status()).toBe('Loading your character…');
      expect(characterLoad.failed(1)).toBe(false);
      // Eight seconds after Use was the ORIGINAL deadline, not the new load's deadline.
      clock.mockReturnValue(90_001);
      show();
      expect(status()).toBe('Loading your character…');
      clock.mockReturnValue(96_000);
      ready = true;
      show();
      expect(document.querySelector<HTMLButtonElement>('.gm-cta')?.hidden).toBe(false);
      expect(status()).toBe('');
      // A subsequent look that really fails must still permit the stand-in.
      events!.onText(JSON.stringify({
        t: 'players', players: players('https://app-origin.gameable.com/bad.json'),
      }));
      ready = false;
      show();
      characterLoad.onLoadFailed({ entity: 1 });
      show();
      expect(status()).toContain('Your character could not load');
    } finally {
      off();
      await page.dispose();
    }
  },
);
