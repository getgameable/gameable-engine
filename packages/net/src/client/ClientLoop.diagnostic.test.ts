import { createHeadlessEngine } from '@gameable/core/headless';
import { createGameSlot } from '@gameable/wasm-host';
import { afterEach, expect, it, vi } from 'vitest';
import { createClientLoop } from './ClientLoop';
import { StubSandbox, testClientAdapter } from './clientTesting';
import { ScriptedNet } from './scriptedNet';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([false, true])(
  'reports default client death and respects a custom onDead=%s',
  async (custom) => {
    const dispatch = vi.fn<(event: CustomEvent<unknown>) => boolean>(() => true);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('dispatchEvent', dispatch);
    const sandbox = new StubSandbox();
    sandbox.failInit = new Error('bad options');
    const net = new ScriptedNet();
    net.welcome(0);
    const slot = createGameSlot();
    const engine = await createHeadlessEngine({ modules: [slot.module] });
    const onDead = vi.fn();
    try {
      await slot.attach(
        createClientLoop(engine, testClientAdapter(), net, sandbox, custom ? { onDead } : {}),
        engine.ctx,
      );
      engine.step(0);
      engine.step(20);
      engine.step(40);
      if (custom) {
        expect(onDead).toHaveBeenCalledExactlyOnceWith(sandbox.failInit);
        expect(dispatch).not.toHaveBeenCalled();
        expect(consoleError).not.toHaveBeenCalled();
      } else {
        expect(dispatch).toHaveBeenCalledOnce();
        expect(dispatch.mock.calls[0][0].detail).toEqual({
          code: 'GAMEABLE_CLIENT_STOPPED',
          severity: 'fatal',
          phase: 'client',
          source: '@gameable/net',
          message: 'The game lost its connection to the game room and stopped: bad options',
        });
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
          'gameable: the client loop died: bad options',
        );
      }
    } finally {
      await engine.dispose();
    }
  },
);
