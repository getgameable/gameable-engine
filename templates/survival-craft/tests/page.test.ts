import { afterEach, expect, it, vi } from 'vitest';
import type { Engine } from 'gameable/core';
import type { Sandbox } from 'gameable/host';
import type { GameEvent } from 'gameable';
import { installCampPage } from '../src/page';
import { SAVE_KEY } from '../src/save';
import { buildSave } from '../src/persistence';
import { boot } from './harness';
afterEach(() => vi.unstubAllGlobals());
it('page hands data to the guest, saves HUD data, and keeps New run cleared through pagehide', () => {
  const e = boot();
  let raw = '';
  e.run((ctx) => {
    raw = JSON.stringify(buildSave(ctx));
  });
  e.guest.shutdown();
  const data = new Map([[SAVE_KEY, raw]]);
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const windowEvents = Object.assign(new EventTarget(), { localStorage: storage });
  const button = Object.assign(new EventTarget(), { className: '', textContent: '' });
  const reload = vi.fn();
  vi.stubGlobal('window', windowEvents);
  vi.stubGlobal('document', { createElement: () => button, body: { append: () => {} } });
  vi.stubGlobal('location', { reload });
  const callbacks: ((event: { frame: number }) => void)[] = [];
  const engine = {
    events: {
      on: (_name: string, callback: (event: { frame: number }) => void) => {
        callbacks.push(callback);
      },
    },
  };
  const adapter = { events: [] as GameEvent[], hudModel: { save: raw } };
  installCampPage(engine as unknown as Engine, { dead: false } as Sandbox, adapter, null);
  expect(adapter.events).toEqual([
    {
      tag: 'ui',
      val: {
        kind: 'submit',
        id: 'survival-craft:load',
        value: raw,
        target: '',
        x: 0,
        y: 0,
      },
    },
  ]);
  data.clear();
  callbacks[0]({ frame: 300 });
  expect(data.get(SAVE_KEY)).toBe(raw);
  button.dispatchEvent(new Event('click'));
  expect(reload).toHaveBeenCalledOnce();
  windowEvents.dispatchEvent(new Event('pagehide'));
  callbacks[0]({ frame: 600 });
  expect(data.has(SAVE_KEY)).toBe(false);
});
