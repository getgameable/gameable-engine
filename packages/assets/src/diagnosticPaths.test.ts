import { afterEach, expect, it, vi } from 'vitest';
import { createAudioLoader, createGltfLoader } from './loaders';
import { loadManifest, ManifestError, parseManifest } from './manifest';
import { AssetError, createAssetRegistry } from './registry';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function capture() {
  const dispatch = vi.fn<(event: CustomEvent) => boolean>(() => true);
  vi.stubGlobal('dispatchEvent', dispatch);
  return () => dispatch.mock.calls.map(([event]) => event.detail as Record<string, unknown>);
}

function registry(type = 'audio', loader = createAudioLoader()) {
  return createAssetRegistry({
    manifest: parseManifest({
      version: 1,
      baseUrl: 'https://game.test/',
      assets: [{ id: 'file', type, src: 'file.bin' }],
    }),
    loaders: { [type]: loader },
  });
}

it('reports HTTP asset failures with id, URL and status while preserving AssetError', async () => {
  const details = capture();
  const assets = registry(
    'audio',
    createAudioLoader({ fetch: vi.fn().mockResolvedValue(new Response('', { status: 404 })) }),
  );
  await expect(assets.load('file')).rejects.toBeInstanceOf(AssetError);
  expect(details()).toEqual([
    {
      code: 'GAMEABLE_ASSET_LOAD_FAILED',
      severity: 'error',
      phase: 'asset',
      source: '@gameable/assets',
      assetId: 'file',
      url: 'https://game.test/file.bin',
      status: 404,
      message: 'A game file failed to load: file (404)',
    },
  ]);
});

it('reports non-HTTP failures and retains the original cause', async () => {
  const details = capture();
  const cause = new Error('invalid model');
  const assets = registry('gltf', vi.fn().mockRejectedValue(cause));
  await expect(assets.load('file')).rejects.toMatchObject({ name: 'AssetError', cause });
  expect(details()[0]).toMatchObject({
    code: 'GAMEABLE_ASSET_LOAD_FAILED',
    severity: 'error',
    phase: 'asset',
    assetId: 'file',
    url: 'https://game.test/file.bin',
    message: 'A game file failed to load: file (invalid model)',
  });
  expect(details()[0]).not.toHaveProperty('status');
});

it('reports missing loaders and unknown manifest ids without changing rejections', async () => {
  const details = capture();
  const assets = createAssetRegistry({
    manifest: parseManifest({
      version: 1,
      assets: [{ id: 'model', type: 'gltf', src: 'model.glb' }],
    }),
  });
  await expect(assets.load('model')).rejects.toBeInstanceOf(AssetError);
  await expect(assets.load('missing')).rejects.toBeInstanceOf(AssetError);
  expect(details()).toMatchObject([
    {
      code: 'GAMEABLE_ASSET_LOAD_FAILED',
      severity: 'error',
      phase: 'asset',
      assetId: 'model',
      url: 'model.glb',
    },
    { code: 'GAMEABLE_UNKNOWN_ASSET', severity: 'error', phase: 'asset', assetId: 'missing' },
  ]);
});

it('reports a failed manifest fetch as fatal and preserves ManifestError', async () => {
  const details = capture();
  await expect(
    loadManifest('https://game.test/assets.json', {
      fetch: vi.fn().mockResolvedValue(new Response('', { status: 404 })),
    }),
  ).rejects.toBeInstanceOf(ManifestError);
  expect(details()).toMatchObject([
    {
      code: 'GAMEABLE_MANIFEST_FAILED',
      severity: 'fatal',
      phase: 'boot',
      source: '@gameable/assets',
      url: 'https://game.test/assets.json',
      status: 404,
    },
  ]);
});

it('reports network manifest failures and rethrows the same error', async () => {
  const details = capture();
  const cause = new TypeError('network unavailable');
  await expect(
    loadManifest('https://game.test/assets.json', { fetch: vi.fn().mockRejectedValue(cause) }),
  ).rejects.toBe(cause);
  expect(details()[0]).toMatchObject({
    code: 'GAMEABLE_MANIFEST_FAILED',
    severity: 'fatal',
    phase: 'boot',
  });
});

it('carries glTF failure URL and response status without replacing the loader error', async () => {
  const details = capture();
  const cause = Object.assign(new Error('model fetch failed'), {
    response: { status: 503, url: 'https://game.test/buffer.bin' },
  });
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new ArrayBuffer(8))));
  vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockRejectedValue(cause);
  const gltf = createGltfLoader();
  try {
    await expect(registry('gltf', gltf.load).load('file')).rejects.toMatchObject({ cause });
    expect(cause).toHaveProperty('url', 'https://game.test/file.bin');
    expect(details()[0]).toMatchObject({
      code: 'GAMEABLE_ASSET_LOAD_FAILED',
      severity: 'error',
      phase: 'asset',
      assetId: 'file',
      url: 'https://game.test/buffer.bin',
      status: 503,
    });
  } finally {
    gltf.dispose();
  }
});

it('reports exhausted connection failures in plain words and keeps the network cause', async () => {
  vi.useFakeTimers();
  try {
    const details = capture();
    const cause = new TypeError('Failed to fetch');
    const fetch = vi.fn().mockRejectedValue(cause);
    const assets = registry('audio', createAudioLoader({ fetch }));
    const pending = assets.load('file');
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'AssetError',
      code: 'GAMEABLE_ASSET_NETWORK',
      cause,
      message:
        'Lost the connection while loading "file" (tried 3 times). Check your internet, then reload the page.',
    });
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(cause).toHaveProperty('attempts', 3);
    expect(details()).toMatchObject([
      {
        code: 'GAMEABLE_ASSET_RETRYING',
        severity: 'info',
        assetId: 'file',
        url: 'https://game.test/file.bin',
        attempts: 1,
      },
      { code: 'GAMEABLE_ASSET_RETRYING', attempts: 2 },
      {
        code: 'GAMEABLE_ASSET_NETWORK',
        severity: 'error',
        assetId: 'file',
        url: 'https://game.test/file.bin',
        attempts: 3,
      },
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it('reports a recovered load once, including its attempt count', async () => {
  vi.useFakeTimers();
  try {
    const details = capture();
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('connection lost'))
      .mockResolvedValue(new Response('ok'));
    const assets = registry('audio', createAudioLoader({ fetch }));
    const pending = assets.load('file');
    await vi.runAllTimersAsync();
    await pending;
    await assets.load('file');
    expect(details()).toMatchObject([
      {
        code: 'GAMEABLE_ASSET_RETRYING',
        severity: 'info',
        assetId: 'file',
        url: 'https://game.test/file.bin',
        attempts: 1,
      },
      {
        code: 'GAMEABLE_ASSET_RETRIED',
        severity: 'info',
        assetId: 'file',
        url: 'https://game.test/file.bin',
        attempts: 2,
        message: 'A game file loaded after 2 tries: file',
      },
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the old 404 message and diagnostic code without retrying', async () => {
  const details = capture();
  const fetch = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
  await expect(registry('audio', createAudioLoader({ fetch })).load('file')).rejects.toMatchObject({
    message: 'failed to load "file" (audio)',
    cause: expect.objectContaining({ status: 404 }) as unknown,
  });
  expect(fetch).toHaveBeenCalledOnce();
  expect(details()[0]).toMatchObject({ code: 'GAMEABLE_ASSET_LOAD_FAILED', status: 404 });
  expect(details()[0]).not.toHaveProperty('attempts');
});

it('retries a hash-pinned download before invoking its loader', async () => {
  vi.useFakeTimers();
  try {
    const details = capture();
    const cause = new TypeError('Failed to fetch');
    const fetch = vi.fn().mockRejectedValue(cause);
    vi.stubGlobal('fetch', fetch);
    const loader = vi.fn(() => Promise.resolve('decoded'));
    const assets = createAssetRegistry({
      manifest: parseManifest({
        version: 1,
        assets: [{ id: 'pinned', type: 'audio', src: 'sound.ogg', sha256: 'a'.repeat(64) }],
      }),
      loaders: { audio: loader },
    });
    const pending = assets.load('pinned');
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'GAMEABLE_ASSET_NETWORK',
      cause,
    });
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(loader).not.toHaveBeenCalled();
    expect(details().at(-1)).toMatchObject({ attempts: 3, assetId: 'pinned' });
  } finally {
    vi.useRealTimers();
  }
});
