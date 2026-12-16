import { runInNewContext } from 'node:vm';
import { createAssetRegistry, createGltfLoader, parseManifest } from '@gameable/assets';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';

import { splat } from './module.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['splat', 'spz', false],
  ['splat', 'spz', true],
  ['gltf', 'gltf', false],
  ['gltf', 'gltf', true],
  ['gltf', 'glb', false],
  ['gltf', 'glb', true],
] as const)('reports rejected %s .%s downloads (foreign realm: %s)', async (type, ext, foreign) => {
  vi.useFakeTimers();
  const cause: unknown = foreign
    ? runInNewContext("new TypeError('Failed to fetch')")
    : new TypeError('Failed to fetch');
  const fetch = vi.fn().mockRejectedValue(cause);
  const dispatch = vi.fn<(event: CustomEvent) => boolean>(() => true);
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('dispatchEvent', dispatch);
  const gltf = createGltfLoader();
  const assets = createAssetRegistry({
    manifest: parseManifest({
      version: 1,
      baseUrl: 'https://game.test/',
      assets: [{ id: 'scene', type, src: `scene.${ext}` }],
    }),
    loaders: { gltf: gltf.load },
  });
  await splat().init({
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    renderer: {},
    assets,
  } as never);
  try {
    const pending = assets.load('scene');
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'GAMEABLE_ASSET_NETWORK',
      cause,
    });
    await vi.dynamicImportSettled();
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(assets.get('scene')).toBeUndefined();
    expect(dispatch.mock.calls.at(-1)?.[0].detail).toMatchObject({
      code: 'GAMEABLE_ASSET_NETWORK',
      assetId: 'scene',
      attempts: 3,
      url: `https://game.test/scene.${ext}`,
    });
  } finally {
    gltf.dispose();
  }
});
