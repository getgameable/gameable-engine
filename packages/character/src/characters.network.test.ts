// @vitest-environment jsdom
import type { Engine } from '@gameable/core';
import { installGameRuntime, SceneGraph } from '@gameable/core';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';
import { createCharacterBridge } from './characters';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  delete (window as Window & { __AOS_ERROR__?: string }).__AOS_ERROR__;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it.each([
  { cause: new TypeError('Failed to fetch'), network: true },
  { cause: new Error('wrapped', { cause: { code: 'GAMEABLE_ASSET_NETWORK' } }), network: true },
  { cause: new Error('invalid skeleton'), network: false },
])(
  'reports character network failures even with a game callback: $cause',
  async ({ cause, network }) => {
    dispose = installGameRuntime();
    const diagnostic = vi.fn();
    window.addEventListener('gameable:diagnostic', diagnostic);
    const scene = new Scene();
    const entry = {
      id: 'char.hero',
      type: 'character',
      src: '/hero.glb',
      rig: { backend: 'skinned' },
    };
    const engine = {
      scene,
      graph: new SceneGraph(scene),
      camera: new PerspectiveCamera(),
      renderer: {},
      ctx: { caps: { webgpu: true, characters: true } },
      assets: { idOf: () => entry.id, entry: () => entry, url: () => entry.src },
    } as unknown as Engine;
    const onLoadFailed = vi.fn<(info: { message: string }) => void>();
    const bridge = createCharacterBridge({
      engine,
      loading: false,
      motion: false,
      shadows: false,
      warn: vi.fn(),
      loadGltf: () => Promise.reject(cause),
      onLoadFailed,
    });
    try {
      bridge.spawn({
        entity: 1,
        bundle: 1,
        parent: scene,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      });
      await vi.waitFor(() => {
        expect(onLoadFailed).toHaveBeenCalledOnce();
      });
      expect(onLoadFailed.mock.calls[0][0].message).toContain(cause.message);
      if (network) {
        expect(diagnostic).toHaveBeenCalledOnce();
        expect((diagnostic.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
          code: 'GAMEABLE_ASSET_NETWORK',
          assetId: 'char.hero',
          entity: 1,
        });
        expect(document.querySelector('#error h2')?.textContent).toBe('Lost the connection');
        // The runtime was already notified when the game's UI callback ran.
        expect(diagnostic.mock.invocationCallOrder[0]).toBeLessThan(
          onLoadFailed.mock.invocationCallOrder[0],
        );
      } else {
        expect(diagnostic).not.toHaveBeenCalled();
        expect(document.querySelector('#error')).toBeNull();
      }
    } finally {
      bridge.dispose();
      window.removeEventListener('gameable:diagnostic', diagnostic);
    }
  },
);
