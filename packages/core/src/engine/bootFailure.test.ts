/**
 * A boot that fails partway hands nothing out, so the engine itself must release what it already
 * set up: the modules whose init ran, the default loaders and the renderer, each exactly once, and
 * the caller still gets the original error. runSessions boots one engine per session, so a leak
 * here is a leak per failed session.
 */
import { afterEach, expect, it, vi } from 'vitest';

const renderer = vi.hoisted(() => {
  const backend: Record<string, boolean> = { isWebGPUBackend: true };
  return { init: vi.fn(), dispose: vi.fn(), setPixelRatio: vi.fn(), setSize: vi.fn(), backend };
});
const loaders = vi.hoisted(() => ({ dispose: vi.fn() }));
vi.mock('three/webgpu', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three/webgpu')>()),
  WebGPURenderer: vi.fn(function () {
    return renderer;
  }),
}));
vi.mock('@gameable/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gameable/assets')>()),
  createDefaultLoaders: vi.fn(() => ({ loaders: {}, dispose: loaders.dispose })),
}));

import { createEngine } from '../engine.js';
import { createHeadlessEngine } from '../headless.js';
import { installDiagnostics } from '../diagnostics/store.js';
import type { EngineModule } from '../module.js';

/**
 * @param id Module id.
 * @param order Run order.
 * @param init What init does.
 * @returns A module whose dispose is a spy.
 */
function module(id: string, order: number, init: () => void = () => undefined) {
  return { id, order, init: vi.fn(init), dispose: vi.fn() } satisfies EngineModule;
}

/** @returns A canvas stand-in good enough for boot (no drawing happens). */
function canvas(): HTMLCanvasElement {
  return Object.assign(new EventTarget(), { clientWidth: 0, clientHeight: 0 }) as HTMLCanvasElement;
}

afterEach(() => {
  installDiagnostics().reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  renderer.dispose.mockReset();
  renderer.backend = { isWebGPUBackend: true };
});

/** Quiet the boot report's console line and give the diagnostics store its window. */
function quiet(): void {
  vi.stubGlobal('window', globalThis);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

it('a module failing in init disposes the modules already initialised, the loaders and the renderer once', async () => {
  quiet();
  const error = new Error('physics wasm did not download');
  const first = module('first', -10);
  const failing = module('failing', 0, () => {
    throw error;
  });
  const later = module('later', 10);
  const boot = createEngine({
    canvas: canvas(),
    renderer: { splatBlend: 'pass' },
    modules: [later, failing, first],
  });
  await expect(boot).rejects.toMatchObject({ cause: error });
  expect(first.dispose).toHaveBeenCalledTimes(1);
  expect(failing.dispose).not.toHaveBeenCalled();
  expect(later.init).not.toHaveBeenCalled();
  expect(later.dispose).not.toHaveBeenCalled();
  expect(loaders.dispose).toHaveBeenCalledTimes(1);
  expect(renderer.dispose).toHaveBeenCalledTimes(1);
});

it('a module whose dispose throws during that cleanup does not replace the boot error', async () => {
  quiet();
  const error = new Error('init failed');
  const first = module('first', -10);
  first.dispose.mockImplementation(() => {
    throw new Error('dispose failed too');
  });
  const failing = module('failing', 0, () => {
    throw error;
  });
  await expect(
    createEngine({ canvas: canvas(), renderer: { splatBlend: 'pass' }, modules: [first, failing] }),
  ).rejects.toMatchObject({ cause: error });
  expect(first.dispose).toHaveBeenCalledTimes(1);
  // The renderer is still released after the module's dispose threw.
  expect(renderer.dispose).toHaveBeenCalledTimes(1);
});

it('a manifest that fails after the renderer is up releases the renderer once', async () => {
  quiet();
  const error = new Error('manifest offline');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(error));
  await expect(createEngine({ canvas: canvas(), manifest: '/manifest.json' })).rejects.toBe(error);
  expect(renderer.dispose).toHaveBeenCalledTimes(1);
  expect(loaders.dispose).not.toHaveBeenCalled();
});

it('a required WebGPU backend that fell back to WebGL releases the renderer once, not twice', async () => {
  quiet();
  renderer.backend = { isWebGLBackend: true };
  await expect(createEngine({ canvas: canvas(), renderer: { backend: 'webgpu' } })).rejects.toThrow(
    /webgpu' was required/,
  );
  expect(renderer.dispose).toHaveBeenCalledTimes(1);
});

it('a renderer whose dispose throws does not replace the boot error', async () => {
  quiet();
  const error = new Error('manifest offline');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(error));
  renderer.dispose.mockRejectedValueOnce(new Error('device already gone'));
  await expect(createEngine({ canvas: canvas(), manifest: '/manifest.json' })).rejects.toBe(error);
});

it('a booted engine still disposes everything once, on dispose', async () => {
  quiet();
  const only = module('only', 0);
  const engine = await createEngine({
    canvas: canvas(),
    renderer: { splatBlend: 'pass' },
    modules: [only],
  });
  expect(only.dispose).not.toHaveBeenCalled();
  expect(renderer.dispose).not.toHaveBeenCalled();
  await engine.dispose();
  expect(only.dispose).toHaveBeenCalledTimes(1);
  expect(loaders.dispose).toHaveBeenCalledTimes(1);
  expect(renderer.dispose).toHaveBeenCalledTimes(1);
});

it('a headless engine whose module fails in init disposes the modules already initialised', async () => {
  const error = new Error('init failed');
  const first = module('first', -10);
  const failing = module('failing', 0, () => {
    throw error;
  });
  await expect(createHeadlessEngine({ modules: [first, failing] })).rejects.toMatchObject({
    cause: error,
  });
  expect(first.dispose).toHaveBeenCalledTimes(1);
  expect(failing.dispose).not.toHaveBeenCalled();
});
