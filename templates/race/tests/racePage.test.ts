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
import { installRacePage } from '../src/racePage';
import { trackCharacterLoad } from '../src/characterLoad';
import { pageModel } from './pageModel';

vi.mock('../src/sfx', () => ({
  installSfx: () => () => Promise.resolve(), play: vi.fn(), unlock: vi.fn(),
}));
if (!('animate' in HTMLElement.prototype))
  Object.defineProperty(HTMLElement.prototype, 'animate', { value: () => ({}) });

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

it('polls character readiness between HUD updates and removes all page listeners on dispose', async () => {
  const canvas = document.createElement('canvas');
  const hint = document.createElement('div');
  hint.id = 'hint';
  document.body.append(canvas, hint);
  const listeners = new Set<() => void>();
  const send = vi.fn();
  const net = {
    state: 'joined', room: 'KQTX', closeReason: '', players: [], setLook: vi.fn(), send,
    onChange: (fn: () => void) => {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
  let frame: (event: { frame: number }) => void = () => undefined;
  const offFrame = vi.fn();
  const engine = {
    get: () => net, ctx: { caps: { webgpu: true } },
    events: { on: (_name: string, callback: typeof frame) => { frame = callback; return offFrame; } },
  } as unknown as Engine;
  let ready = false;
  const bridge = { entryOf: () => ({ ready }) } as unknown as CharacterBridge;
  const requestPointerLock = vi.fn();
  const inputModule = { service: { requestPointerLock } } as unknown as ReturnType<typeof input>;
  const page = installRacePage(engine, {
    canvas, inputModule, look: undefined, mode: { kind: 'join', code: 'KQTX' }, characters: bridge,
    characterLoad: trackCharacterLoad(() => bridge),
  });
  expect(location.search).toBe('?room=KQTX');
  const model = pageModel();
  model.phase = 'loading';
  for (const row of model.roster) row.ready = true;
  page.hud.set(JSON.stringify({ race: model }));
  frame({ frame: 1 });
  expect(send).not.toHaveBeenCalled();
  ready = true;
  frame({ frame: 2 });
  frame({ frame: 3 });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('race-loaded', { round: 1 });
  canvas.click();
  expect(requestPointerLock).toHaveBeenCalledTimes(1);
  await page.dispose();
  canvas.click();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(requestPointerLock).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
  expect(offFrame).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
  expect(document.querySelector('.race-hud, .race-leave, .room-refusal, .lobby-character')).toBeNull();
  expect('__AOS_READY__' in window).toBe(false);
});
