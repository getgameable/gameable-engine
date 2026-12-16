import type { Engine } from '@gameable/core';
import type { AosrigSplatBundle } from '@gameable/character';
import { SceneGraph } from '@gameable/core';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCharacterBridge } from './characters';

// Stop after the package fetch: no GPU work is needed to check its source.
vi.mock('@gameable/character', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gameable/character')>();
  return {
    ...actual,
    loadAosrigSplatBundle: vi.fn(() => Promise.reject(new Error('stop after load'))),
    releaseSharedClips: vi.fn(),
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('character source override', () => {
  it("ignores a despawned look's late rejection but reports the replacement's real failure", async () => {
    const character = await import('@gameable/character');
    let rejectOld: (cause: Error) => void = () => undefined;
    let rejectNew: (cause: Error) => void = () => undefined;
    vi.mocked(character.loadAosrigSplatBundle)
      .mockImplementationOnce(
        () =>
          new Promise<AosrigSplatBundle>((_resolve, reject) => {
            rejectOld = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<AosrigSplatBundle>((_resolve, reject) => {
            rejectNew = reject;
          }),
      );
    const scene = new Scene();
    const entry = {
      id: 'char.p0',
      type: 'character',
      src: '/stock/character.json',
      rig: { backend: 'aosrig-splat' },
    };
    const engine = {
      scene,
      graph: new SceneGraph(scene),
      camera: new PerspectiveCamera(),
      renderer: {},
      ctx: { caps: { webgpu: true, characters: true } },
      assets: { idOf: () => entry.id, entry: () => entry, url: () => entry.src },
    } as unknown as Engine;
    let look = 'https://example.com/old/character.json';
    const failed = vi.fn();
    const warn = vi.fn();
    const bridge = createCharacterBridge({
      engine,
      srcOf: () => look,
      loading: false,
      motion: false,
      shadows: false,
      warn,
      onLoadFailed: failed,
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
        expect(character.loadAosrigSplatBundle).toHaveBeenCalledTimes(1);
      });
      look = 'https://example.com/new/character.json';
      bridge.update(0);
      await vi.waitFor(() => {
        expect(character.loadAosrigSplatBundle).toHaveBeenCalledTimes(2);
      });
      rejectOld(new Error('old load cancelled'));
      // Let the old boot's catch and finally complete while the new load remains pending.
      await Promise.resolve();
      await Promise.resolve();
      expect(failed).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      expect(bridge.entryOf(1)?.ready).toBe(false);
      rejectNew(new Error('new load failed'));
      await vi.waitFor(() => {
        expect(failed).toHaveBeenCalledOnce();
      });
      expect(failed).toHaveBeenCalledWith({
        entity: 1,
        bundleId: 'char.p0',
        message: expect.stringContaining('new load failed') as string,
      });
    } finally {
      bridge.dispose();
    }
  });

  it('reloads changed sources, including default reset, without replacing the entity parent', async () => {
    const character = await import('@gameable/character');
    const scene = new Scene();
    const graph = new SceneGraph(scene);
    const entry = {
      id: 'char.p2',
      type: 'character',
      src: '/stock/character.json',
      rig: { backend: 'aosrig-splat' },
    };
    const stock = 'https://assets.example.com/stock/character.json';
    let look: string | undefined = 'https://example.com/first/character.json';
    const engine = {
      scene,
      graph,
      camera: new PerspectiveCamera(),
      renderer: {},
      ctx: { caps: { webgpu: true, characters: true } },
      assets: { idOf: () => entry.id, entry: () => entry, url: () => stock },
    } as unknown as Engine;
    const failed = vi.fn();
    const bridge = createCharacterBridge({
      engine,
      srcOf: () => look,
      loading: false,
      motion: false,
      shadows: false,
      warn: () => undefined,
      onLoadFailed: failed,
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
        expect(failed).toHaveBeenCalledTimes(1);
      });
      const first = scene.getObjectByName('character:1');
      scene.position.set(3, 4, 5);
      bridge.update(0);
      expect(scene.getObjectByName('character:1')).toBe(first);
      expect(character.loadAosrigSplatBundle).toHaveBeenCalledTimes(1);
      look = 'https://example.com/second/character.json';
      bridge.update(0);
      await vi.waitFor(() => {
        expect(failed).toHaveBeenCalledTimes(2);
      });
      expect(first?.parent).toBeNull();
      const second = scene.getObjectByName('character:1');
      expect(second?.parent).toBe(scene);
      expect(second?.position.x).toBe(first?.position.x);
      expect(scene.position.toArray()).toEqual([3, 4, 5]);
      expect(character.loadAosrigSplatBundle).toHaveBeenLastCalledWith(
        look,
        undefined,
        expect.any(Object),
      );
      bridge.update(0);
      expect(scene.getObjectByName('character:1')).toBe(second);
      expect(character.loadAosrigSplatBundle).toHaveBeenCalledTimes(2);
      look = undefined;
      bridge.update(0);
      await vi.waitFor(() => {
        expect(failed).toHaveBeenCalledTimes(3);
      });
      expect(character.loadAosrigSplatBundle).toHaveBeenLastCalledWith(
        stock,
        undefined,
        expect.any(Object),
      );
    } finally {
      bridge.dispose();
    }
  });
  it.each([true, false])(
    'loads the override or the resolved manifest URL: %s',
    async (override) => {
      const character = await import('@gameable/character');
      const scene = new Scene();
      const manifestUrl = 'https://assets.example.com/stock/character.json';
      const look = 'https://example.com/player/character.json';
      const entry = {
        id: 'char.p2',
        type: 'character',
        src: '/stock/character.json',
        rig: { backend: 'aosrig-splat' },
      };
      const engine = {
        scene,
        camera: new PerspectiveCamera(),
        graph: new SceneGraph(scene),
        renderer: {},
        ctx: { caps: { webgpu: true, characters: true } },
        assets: { idOf: () => entry.id, entry: () => entry, url: () => manifestUrl },
      } as unknown as Engine;
      const srcOf = vi.fn(() => (override ? look : undefined));
      const failed = vi.fn();
      const bridge = createCharacterBridge({
        engine,
        srcOf,
        loading: false,
        motion: false,
        shadows: false,
        warn: () => undefined,
        onLoadFailed: failed,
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
          expect(failed).toHaveBeenCalledOnce();
        });
        expect(srcOf).toHaveBeenCalledWith('char.p2');
        expect(character.loadAosrigSplatBundle).toHaveBeenCalledWith(
          override ? look : manifestUrl,
          undefined,
          expect.any(Object),
        );
      } finally {
        bridge.dispose();
      }
    },
  );
});
