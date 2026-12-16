// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { ParentRooms } from './parentRooms.js';

afterEach(() => vi.useRealTimers());

it('accepts clipboard replies only from the named parent with a matching request and boolean result', async () => {
  const origin = 'https://play.example';
  const postMessage = vi.fn();
  const parent = { postMessage } as unknown as Window;
  const win = {
    parent,
    addEventListener: window.addEventListener.bind(window),
    removeEventListener: window.removeEventListener.bind(window),
  } as unknown as Window;
  const bridge = new ParentRooms(origin, win);
  const pending = bridge.copy('YEFV');
  const id = (postMessage.mock.calls[0][0] as { id: number }).id;
  const settled = vi.fn();
  void pending.then(settled);
  const send = (data: unknown, from = origin, source: Window = parent) =>
    window.dispatchEvent(new MessageEvent('message', { origin: from, source, data }));
  const answer = { type: 'gameable:parent:v1:copied', id, ok: true };
  send(answer, 'https://evil.example');
  send(answer, origin, window);
  send({ ...answer, id: id + 1 });
  send({ ...answer, ok: 'yes' });
  send({ ...answer, type: 'gameable:parent:v2:copied' });
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();
  send(answer);
  await expect(pending).resolves.toBeUndefined();
  bridge.dispose();
});

it('cleans up refused, timed out and disposed clipboard requests', async () => {
  vi.useFakeTimers();
  const postMessage = vi.fn();
  const parent = { postMessage } as unknown as Window;
  const win = {
    parent,
    addEventListener: window.addEventListener.bind(window),
    removeEventListener: window.removeEventListener.bind(window),
  } as unknown as Window;
  const remove = vi.spyOn(win, 'removeEventListener');
  const bridge = new ParentRooms('https://play.example', win);
  const refused = bridge.copy('YEFV');
  const failed = expect(refused).rejects.toThrow('Clipboard refused');
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: 'https://play.example',
      source: parent,
      data: {
        type: 'gameable:parent:v1:copied',
        id: (postMessage.mock.calls[0][0] as { id: number }).id,
        ok: false,
      },
    }),
  );
  await failed;
  const timed = expect(bridge.copy('YEFV')).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(5000);
  await timed;
  const disposed = expect(bridge.copy('YEFV')).rejects.toThrow('Game stopped');
  bridge.dispose();
  await disposed;
  expect(remove).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});
