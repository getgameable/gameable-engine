// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { bootPinnedPlayer } from './frameBoot';
import type { FrameMessage } from './frameProtocol';
import type { MyCharactersResult } from 'gameable/net/page';
import { openCharacterScreen } from '../../../packages/presentation/src/characterScreen';
import { parseSettings } from '../../../packages/presentation/src/settings';
import fixture from '../../../packages/presentation/src/fixtures/race.json';
vi.mock('./frameBoot', () => ({ bootPinnedPlayer: vi.fn() }));

it('handshakes, emits RAF heartbeats, and accepts start/stop only from the exact parent', async () => {
  const postMessage = vi.fn<(message: FrameMessage, targetOrigin: string) => void>();
  const parent = { postMessage } as unknown as Window;
  const parentSpy = vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
  let frame!: FrameRequestCallback;
  const request = vi.fn((callback: FrameRequestCallback) => {
    frame = callback;
    return 7;
  });
  const cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  history.replaceState(
    null,
    '',
    '#game=tiny-game&version=1.0.0&mode=solo&parent=https%3A%2F%2Fplay.test',
  );
  document.body.innerHTML = '<main id="player"></main>';
  const dispose = vi.fn();
  let fail!: (error: Error) => void;
  const done = new Promise<never>((_resolve, reject) => {
    fail = reject;
  });
  vi.mocked(bootPinnedPlayer).mockResolvedValue({ dispose, done });
  const send = (type: string, origin = 'https://play.test', source = parent) =>
    window.dispatchEvent(new MessageEvent('message', { source, origin, data: { type } }));
  try {
    await import('./frame');
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'gameable:frame:v1:ready' },
      'https://play.test',
    );
    frame(0);
    frame(499);
    expect(postMessage).toHaveBeenCalledTimes(1);
    frame(500);
    frame(999);
    frame(1000);
    expect(
      postMessage.mock.calls.filter(([data]) => data.type === 'gameable:frame:v1:heartbeat'),
    ).toHaveLength(2);
    send('gameable:parent:v1:start', 'https://evil.test');
    send('gameable:parent:v1:start', 'https://play.test', window);
    send('gameable:parent:v2:start');
    expect(bootPinnedPlayer).not.toHaveBeenCalled();
    send('gameable:parent:v1:start');
    send('gameable:parent:v1:start');
    await Promise.resolve();
    expect(bootPinnedPlayer).toHaveBeenCalledOnce();
    expect(bootPinnedPlayer).toHaveBeenCalledWith(
      expect.objectContaining({
        frameHref: location.href,
        mount: document.querySelector('#player'),
      }),
    );
    const callbacks = vi.mocked(bootPinnedPlayer).mock.calls[0][0];
    callbacks.onRoom!('ABCD');
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'gameable:frame:v1:room', code: 'ABCD' },
      'https://play.test',
    );
    const copied = callbacks.copyLink!('ABCD');
    const copyRequest = postMessage.mock.calls.find(
      ([data]) => data.type === 'gameable:frame:v1:copy',
    )![0];
    expect(copyRequest).toMatchObject({ code: 'ABCD' });
    const reply = (origin: string) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          source: parent,
          origin,
          data: {
            type: 'gameable:parent:v1:copied',
            id: 'id' in copyRequest ? copyRequest.id : -1,
            ok: true,
          },
        }),
      );
    reply('https://evil.test');
    reply('https://play.test');
    await expect(copied).resolves.toBeUndefined();
    callbacks.openStudio!();
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'gameable:frame:v1:studio' },
      'https://play.test',
    );
    for (const state of ['signed-out', 'unavailable'] as const) {
      const controller = new AbortController();
      const choice = openCharacterScreen({
        mount: document.body,
        settings: parseSettings(fixture).ui!.characters!,
        load: callbacks.loadCharacters,
        openStudio: callbacks.openStudio,
        signal: controller.signal,
      });
      const request = postMessage.mock.calls
        .filter(([data]) => data.type === 'gameable:frame:v1:characters')
        .at(-1)![0];
      const reply = (result: unknown, origin = 'https://play.test') =>
        window.dispatchEvent(
          new MessageEvent('message', {
            source: parent,
            origin,
            data: {
              type: 'gameable:parent:v1:characters',
              id: 'id' in request ? request.id : -1,
              result,
            },
          }),
        );
      reply({ state }, 'https://evil.test');
      reply({ state: 'invalid' });
      await Promise.resolve();
      expect(document.body.textContent).toContain('Loading your characters');
      reply({ state });
      await Promise.resolve();
      expect(document.body.textContent).toContain(
        state === 'signed-out' ? 'Sign in to pick one' : 'Your characters could not be loaded',
      );
      document.querySelector<HTMLAnchorElement>('a')!.click();
      expect(postMessage).toHaveBeenLastCalledWith(
        { type: 'gameable:frame:v1:studio' },
        'https://play.test',
      );
      controller.abort();
      await choice;
    }
    const cancelledCatalog = callbacks.loadCharacters!();
    const catalogueCancelled = expect(cancelledCatalog).resolves.toEqual({
      state: 'unavailable',
    } satisfies MyCharactersResult);
    const cancelledCopy = callbacks.copyLink!('ABCD');
    const cancelled = expect(cancelledCopy).rejects.toThrow('Game stopped');
    fail(new Error('guest failed'));
    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith(
        { type: 'gameable:frame:v1:error', message: 'guest failed' },
        'https://play.test',
      ),
    );
    send('gameable:parent:v1:stop', 'https://evil.test');
    expect(dispose).not.toHaveBeenCalled();
    send('gameable:parent:v1:stop');
    expect(dispose).toHaveBeenCalledOnce();
    await cancelled;
    await catalogueCancelled;
    await expect(callbacks.loadCharacters!()).resolves.toEqual({ state: 'unavailable' });
    expect(cancel).toHaveBeenCalledWith(7);
    const count = postMessage.mock.calls.length;
    frame(2000);
    expect(postMessage).toHaveBeenCalledTimes(count);
  } finally {
    parentSpy.mockRestore();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  }
});
