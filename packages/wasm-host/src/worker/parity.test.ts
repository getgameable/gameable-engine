import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { physics } from '@gameable/physics-jolt';
import type { Engine } from '@gameable/core';
import type { EngineAdapterHandle } from '../engineAdapter';
import type { WasmSandboxOptions } from '../sandbox';
import { createHostLoop } from '../adapter/HostLoop';
import { createMockHost } from '@gameable/test-harness';
import { createServerAdapter } from '../server/createServerAdapter';
import { testWorker } from './workerTesting';

it('tiny wasm game has identical transforms for 120 ticks with and without guestWorker', async () => {
  const buildUrl = new URL('../../../../fixtures/tiny-game/scripts/build.mjs', import.meta.url);
  const { buildTinyGame } = (await import(buildUrl.href)) as {
    buildTinyGame(options: { quiet: boolean }): { guestDir: string; guestEntry: string };
  };
  const fixture = buildTinyGame({ quiet: true });
  const getCoreBytes = async (path: string) =>
    new Uint8Array(await readFile(`${fixture.guestDir}/${path}`));
  const source: WasmSandboxOptions = {
    mode: 'wasm',
    guestModuleUrl: pathToFileURL(fixture.guestEntry).href,
    getCoreBytes,
    getCoreModule: async (path) => WebAssembly.compile(await getCoreBytes(path)),
    host: createMockHost(),
  };
  const worker = await testWorker(source);
  // The actual browser worker entry runs in a real thread; only the browser port is adapted.
  let booted = false;
  let constructions = 0;
  class BrowserWorker {
    constructor() {
      constructions++;
    }
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: { preventDefault(): void; message: string }) => void) | null = null;
    onmessageerror = null;
    postMessage(request: { payload: unknown; sequence: number }) {
      void worker.request(request.payload).then(
        (payload) => {
          this.onmessage?.({ data: { ...request, payload } } as MessageEvent);
          if (request.sequence === 0) booted = true;
        },
        (error: unknown) => this.onerror?.({ preventDefault() {}, message: String(error) }),
      );
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', BrowserWorker);
  const manifest = {
    version: 1,
    assets: [
      { id: 'arena', type: 'splat', src: 'a.spz' },
      { id: 'enemy-capsule', type: 'gltf', src: 'e.glb' },
      { id: 'shot', type: 'audio', src: 's.wav' },
    ],
  };
  const engines = await Promise.all(
    [0, 1].map(() => createHeadlessEngine({ manifest, modules: [physics()] })),
  );
  const loops: ReturnType<typeof createHostLoop>[] = [];
  try {
    const adapters = engines.map((engine) => createServerAdapter(engine.get('physics')));
    let completed = 0;
    let failure: Error | null = null;
    const guestRows: number[][] = [[], []];
    for (let index = 0; index < adapters.length; index++) {
      const apply = adapters[index].applyTransforms.bind(adapters[index]);
      adapters[index].applyTransforms = (rows, count) => {
        if (index === 0 || completed % 2 === 0)
          guestRows[index] = Array.from(rows.subarray(0, count * 12));
        apply(rows, count);
        if (index === 1) completed++;
      };
    }
    adapters[1].addBody = () => {}; // presentation bodies never simulate on the page
    for (let i = 0; i < 2; i++) {
      const engine = Object.assign(engines[i], {
        renderer: { domElement: { width: 800, height: 600 } },
      }) as unknown as Engine;
      const adapter = Object.assign(adapters[i], {
        clipEnds: null,
        beginFixedStep: () => {
          adapters[i].beginTick();
        },
        update() {},
        entityOfBody: (body: number) => adapters[i].world.entityOfBody(body),
      });
      // A real page host uses this same query implementation over its adapter.
      const { createServerHost } = await import('../server/ServerHost');
      const host = createServerHost(engines[i].get('physics'), engines[i].assets, adapters[i]);
      const loop = createHostLoop(
        engine,
        { ...source, host },
        adapter as unknown as EngineAdapterHandle,
        {
          guestWorker: i === 1,
          workerPhysics: { wasmUrl: import.meta.resolve('jolt-physics/jolt-physics.wasm.wasm') },
          playtest: false,
          editor: false,
          onDead: (error) => {
            failure = error;
          },
        },
      );
      loops.push(loop);
      await loop.init(engine.ctx);
      expect(constructions).toBe(i);
    }
    // Wait for boot without submitting or advancing a simulation tick.
    await vi.waitFor(
      () => {
        if (failure) throw failure;
        // The real worker sends its boot acknowledgement before the first dispatch.
        expect(booted).toBe(true);
      },
      { timeout: 15_000 },
    );
    for (let frame = 0; frame < 120; frame++) {
      loops[0].fixedUpdate!(1 / 60);
      engines[0].modules.fixedUpdateHooks[0].fixedUpdate!(1 / 60);
      loops[1].fixedUpdate!(1 / 60);
      await vi.waitFor(
        () => {
          if (failure) throw failure;
          expect(completed).toBe((frame + 1) * 2);
        },
        { timeout: 2_000, interval: 1 },
      );
      const poses = (index: number) =>
        [...adapters[index].world.entities.values()].map((r) => [
          r.entity,
          ...r.position,
          ...r.rotation,
          ...r.scale,
        ]);
      expect(guestRows[1]).toEqual(guestRows[0]);
      expect(poses(1)).toEqual(poses(0));
    }
  } finally {
    loops.forEach((loop) => {
      loop.dispose();
    });
    await Promise.all(engines.map((engine) => engine.dispose()));
    await worker.dispose();
    vi.unstubAllGlobals();
  }
}, 180_000);
