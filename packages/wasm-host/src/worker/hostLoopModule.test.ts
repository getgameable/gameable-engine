import { afterEach, expect, it, vi } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { installDiagnostics, type Engine } from '@gameable/core';
import { createDirectSandbox } from '../sandbox';
import { createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame } from '@gameable/sdk';
import type { EngineAdapterHandle } from '../engineAdapter';
import { createHostLoop } from '../adapter/HostLoop';

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of cleanup.splice(0)) await dispose();
  vi.unstubAllGlobals();
});

it.each([false, true])('worker flag %s keeps character games on the page', async (guestWorker) => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  installDiagnostics().reset();
  const headless = await createHeadlessEngine();
  cleanup.push(() => headless.dispose());
  const engine = Object.assign(headless, {
    renderer: { domElement: { width: 800, height: 600 } },
  }) as unknown as Engine;
  const sandbox = createDirectSandbox({
    mode: 'direct',
    host: createMockHost(),
    game: defineGame({}),
  });
  const tick = vi.spyOn(sandbox, 'tick');
  const adapter = {
    usesCharacterPhysics: true,
    clipEnds: null,
    events: [],
    beginFixedStep() {},
    update() {},
    dispose() {},
    entityOfBody: () => 0,
    applyBodyRows() {},
    applyTransforms() {},
    setCamera() {},
    setHud() {},
    setUi() {},
  } as unknown as EngineAdapterHandle;
  const loop = createHostLoop(engine, sandbox, adapter, {
    guestWorker,
    playtest: false,
    editor: false,
  });
  await loop.init(engine.ctx);
  loop.fixedUpdate!(1 / 60);
  expect(tick.mock.calls[0][0].events).toEqual([
    { tag: 'resized', val: { width: 800, height: 600, devicePixelRatio: 1 } },
  ]);
  loop.fixedUpdate!(1 / 60);
  expect(tick.mock.calls[1][0].events).toEqual([]);
  expect(tick).toHaveBeenCalledTimes(2);
  expect(worker).not.toHaveBeenCalled();
  const warnings = installDiagnostics()
    .list()
    .filter((d) => d.code === 'GAMEABLE_GUEST_WORKER_UNSUPPORTED');
  expect(warnings).toHaveLength(guestWorker ? 1 : 0);
  if (guestWorker)
    expect(warnings[0]).toMatchObject({
      severity: 'warning',
      count: 1,
      message:
        'This game uses character physics that cannot run in the guest worker yet, so it runs on the page as before.',
    });
  loop.dispose();
});

it('without the flag a non-character game never constructs a worker', async () => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  const headless = await createHeadlessEngine();
  cleanup.push(() => headless.dispose());
  const engine = Object.assign(headless, {
    renderer: { domElement: { width: 1, height: 1 } },
  }) as unknown as Engine;
  const host = createMockHost();
  const sandbox = createDirectSandbox({ mode: 'direct', host, game: defineGame({}) });
  sandbox.init(createGameConfig());
  const adapter = {
    usesCharacterPhysics: false,
    events: [],
    dispose() {},
  } as unknown as EngineAdapterHandle;
  const loop = createHostLoop(engine, sandbox, adapter, {
    init: false,
    playtest: false,
    editor: false,
  });
  await loop.init(engine.ctx);
  expect(worker).not.toHaveBeenCalled();
  loop.dispose();
});
