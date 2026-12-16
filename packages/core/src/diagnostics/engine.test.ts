import { afterEach, expect, it, vi } from 'vitest';

const renderer = vi.hoisted(() => ({ init: vi.fn(), backend: { isWebGPUBackend: true } }));
vi.mock('three/webgpu', async (importOriginal) => ({
  ...(await importOriginal<typeof import('three/webgpu')>()),
  WebGPURenderer: vi.fn(function () {
    return renderer;
  }),
}));

import { createEngine } from '../engine.js';
import { Engine as EngineHost } from '../engine/Engine.js';
import { installDiagnostics } from './store.js';

// This is also the compatibility contract for wasm-host's fallback onDead handler.
import { testDom } from './testDom.js';

afterEach(() => {
  installDiagnostics().reset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('createEngine reports GAMEABLE_BOOT_FAILED and rethrows when the renderer fails to init', async () => {
  vi.stubGlobal('window', globalThis);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new Error('adapter refused');
  renderer.init.mockRejectedValueOnce(error);
  await expect(createEngine({ canvas: new EventTarget() as HTMLCanvasElement })).rejects.toBe(
    error,
  );
  expect(installDiagnostics().list()).toEqual([
    expect.objectContaining({
      code: 'GAMEABLE_BOOT_FAILED',
      severity: 'fatal',
      phase: 'boot',
      message: 'The game could not start: adapter refused',
    }),
  ]);
});

it('showErrorOverlay still shows the card with data-aos-error', async () => {
  const overlayPath = '../../../wasm-host/src/adapter/errorOverlay.js';
  const { showErrorOverlay } = (await import(overlayPath)) as {
    showErrorOverlay(message: string): void;
  };
  const { doc, body } = testDom();
  vi.stubGlobal('document', doc);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  showErrorOverlay('the guest died');
  expect(body.children[0].attributes.has('data-aos-error')).toBe(true);
  expect(body.children[0].textContent).toContain('the guest died');
  expect(installDiagnostics().list()[0].phase).toBe('guest');
});

it('reports a rejected manifest resolution as a boot failure', async () => {
  vi.stubGlobal('window', globalThis);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new Error('manifest offline');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(error));
  renderer.init.mockResolvedValueOnce(undefined);
  await expect(
    createEngine({ canvas: new EventTarget() as HTMLCanvasElement, manifest: '/manifest.json' }),
  ).rejects.toBe(error);
  expect(installDiagnostics().list()[0]).toMatchObject({
    code: 'GAMEABLE_BOOT_FAILED',
    message: 'The game could not start: manifest offline',
  });
});

it('reports a rejected EngineHost.create as a boot failure', async () => {
  vi.stubGlobal('window', globalThis);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new Error('module init failed');
  vi.spyOn(EngineHost, 'create').mockRejectedValueOnce(error);
  renderer.init.mockResolvedValueOnce(undefined);
  await expect(
    createEngine({ canvas: new EventTarget() as HTMLCanvasElement, loaders: {} }),
  ).rejects.toBe(error);
  expect(installDiagnostics().list()[0]).toMatchObject({
    code: 'GAMEABLE_BOOT_FAILED',
    message: 'The game could not start: module init failed',
  });
});

it('observes graphics during boot and removes observers after a rejected boot', async () => {
  vi.stubGlobal('window', globalThis);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const canvas = new EventTarget();
  const error = new Error('initialization lost its device');
  renderer.init.mockImplementationOnce(() => {
    canvas.dispatchEvent(new Event('webglcontextlost'));
    return Promise.reject(error);
  });
  await expect(createEngine({ canvas: canvas as HTMLCanvasElement })).rejects.toBe(error);
  expect(
    installDiagnostics()
      .list()
      .map((entry) => entry.code),
  ).toEqual(['GAMEABLE_GRAPHICS_LOST', 'GAMEABLE_BOOT_FAILED']);
  canvas.dispatchEvent(new Event('webglcontextlost'));
  expect(installDiagnostics().list()[0].count).toBe(1);
});
