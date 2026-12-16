import { Group, PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { createCrowd } from './crowd.js';
import { loadGameableCharacter, type GameableCharacter } from './index.js';

vi.mock('./index.js', () => ({ loadGameableCharacter: vi.fn() }));
vi.mock('@gameable/splat', () => ({
  getGPUDevice: () => ({ limits: { maxStorageBufferBindingSize: 32 * 1024 * 1024 } }),
  createAnimatedSplat: () =>
    Promise.resolve({
      object3D: new Group(),
      nodes: { center: {}, covarianceA: {}, covarianceB: {}, color: {} },
      releaseCpuCopies: () => ({ waiting: 0 }),
      dispose: () => {},
    }),
  releaseStorageAttribute: () => {},
  releaseStorageCopies: () => ({ waiting: 0 }),
}));

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

function pendingLoad() {
  let reject!: (reason: Error) => void;
  const promise = new Promise<GameableCharacter>((_resolve, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

async function setup(targetFps?: number) {
  let now = 5000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const renderer = { domElement: { height: 900 } } as WebGPURenderer;
  const crowd = await createCrowd(renderer, {
    capacity: 1,
    maxMembers: 1,
    poseMB: 0,
    ...(targetFps === undefined ? {} : { targetFps }),
  });
  const camera = new PerspectiveCamera();
  crowd.update(0, camera);
  return {
    crowd,
    frame(ms: number) {
      now += ms;
      crowd.update(ms / 1000, camera);
    },
  };
}

describe('crowd frame sampling and load queue', () => {
  test.each([
    [undefined, 251],
    [2, 650],
  ])(
    'at %s FPS (default 30), ignores isolated hitches and thins under sustained slowdown above 250 ms',
    async (targetFps, interval) => {
      const { crowd, frame } = await setup(targetFps);
      for (let cycle = 0; cycle < 5; cycle++) {
        frame(1000);
        for (let i = 0; i < 20; i++) frame(16.7);
      }
      expect(crowd.stats().bias).toBe(0);

      for (let i = 0; i < 30; i++) frame(interval);
      expect(crowd.stats().bias).toBeGreaterThan(0);
      crowd.dispose();
    },
  );

  it('excludes in-flight and settling frames, including an interval crossing the deadline', async () => {
    const { crowd, frame } = await setup();
    const load = pendingLoad();
    const failure = new Error('load failed');
    vi.mocked(loadGameableCharacter).mockReturnValueOnce(load.promise);
    const add = expect(crowd.addCharacter('first')).rejects.toBe(failure);

    for (let i = 0; i < 30; i++) frame(251);
    expect(crowd.stats().bias).toBe(0);
    load.reject(failure);
    await add;

    for (let i = 0; i < 12; i++) frame(150);
    frame(201);
    frame(150);
    expect(crowd.stats().bias).toBe(0);
    for (let i = 0; i < 3; i++) frame(150);
    expect(crowd.stats().bias).toBeGreaterThan(0);
    crowd.dispose();
  });

  it('rejects an aborted waiter while the previous load is active and keeps later loads ordered', async () => {
    const { crowd } = await setup();
    const first = pendingLoad();
    const failure = new Error('load failed');
    const loader = vi.mocked(loadGameableCharacter);
    loader.mockReturnValueOnce(first.promise).mockRejectedValue(failure);
    const active = expect(crowd.addCharacter('first')).rejects.toBe(failure);
    const abort = new AbortController();
    const reason = new Error('cancelled');
    const waiting = crowd.addCharacter('second', { signal: abort.signal });
    const result = waiting.catch((error: unknown) => error);
    const last = expect(crowd.addCharacter('third')).rejects.toBe(failure);

    abort.abort(reason);
    // Let all queued microtasks run while the predecessor remains unresolved.
    const pending = Symbol('still pending');
    const settled = await Promise.race([
      result,
      new Promise<symbol>((resolve) =>
        setTimeout(() => {
          resolve(pending);
        }, 0),
      ),
    ]);
    const started = loader.mock.calls.map(([, url]) => url);
    first.reject(failure);
    await Promise.all([active, result, last]);

    expect(settled).toBe(reason);
    expect(started).toEqual(['first']);
    expect(loader.mock.calls.map(([, url]) => url)).toEqual(['first', 'third']);
    crowd.dispose();
  });
});
