import { PerspectiveCamera, Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { splat, type SplatService } from './module.js';
import { parseSplat } from './static.js';

/**
 * One row of a `.splat` file at the origin.
 *
 * @returns The row's bytes.
 */
function splatRow(): Uint8Array {
  const row = new Uint8Array(32);
  const view = new DataView(row.buffer);
  view.setFloat32(12, 0.02, true);
  view.setFloat32(16, 0.02, true);
  view.setFloat32(20, 0.02, true);
  row.set([200, 150, 100, 255], 24);
  row.set([255, 128, 128, 128], 28);
  return row;
}

/**
 * The module over a fake engine context: a scene, a camera, a renderer that
 * records what it is asked to build, and a registry that takes the loader.
 *
 * @param failBuild
 * @returns The service and the fakes.
 */
async function boot(failBuild = false): Promise<{
  service: SplatService;
  scene: Scene;
  builds: { object: { visible: boolean }; visibleWhenAsked: boolean }[];
}> {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const builds: { object: { visible: boolean }; visibleWhenAsked: boolean }[] = [];
  const renderer = {
    compileAsync: (object: { visible: boolean }) => {
      builds.push({ object, visibleWhenAsked: object.visible });
      return failBuild ? Promise.reject(new Error('no card')) : Promise.resolve();
    },
  };
  const asset = await parseSplat(splatRow().buffer as ArrayBuffer, 'place.splat');
  const loaders = new Map<string, unknown>();
  const context = {
    scene,
    camera,
    renderer,
    assets: {
      registerLoader: (type: string, loader: unknown) => {
        loaders.set(type, loader);
      },
    },
  };
  const module = splat();
  const service = module.init(context as never) as SplatService;
  // The registry would call the loader; the test puts the asset straight in.
  (service.loaded as Map<string, unknown>).set('place', asset);
  return { service, scene, builds };
}

describe('the splat module', () => {
  it('adds a loaded asset to the scene, at once', async () => {
    const { service, scene, builds } = await boot();
    const object = service.add('place');
    expect(object.parent).toBe(scene);
    expect(object.visible).toBe(true);
    expect(service.added).toEqual([object]);
    expect(builds).toEqual([]);
  });

  it('addBuilt places the object, builds its drawing hidden, then shows it', async () => {
    const { service, scene, builds } = await boot();
    let placedVisible: boolean | null = null;
    const object = await service.addBuilt('place', undefined, (placed) => {
      placed.position.set(1, 2, 3);
      placedVisible = placed.visible;
    });
    expect(object.parent).toBe(scene);
    expect(object.position.x).toBe(1);
    // Hidden when placed, shown for the build's call (three builds what is visible), shown
    // for good once built.
    expect(placedVisible).toBe(false);
    expect(builds).toHaveLength(1);
    expect(builds[0].object).toBe(object);
    expect(builds[0].visibleWhenAsked).toBe(true);
    expect(object.visible).toBe(true);
  });

  it('addBuilt still shows the object when the build cannot run', async () => {
    const { service } = await boot(true);
    const object = await service.addBuilt('place');
    expect(object.visible).toBe(true);
  });
});

describe('the splat module in the proxy view', () => {
  it('fetches nothing and stands one transparent gaussian in for the asset', async () => {
    const loaders = new Map<
      string,
      (url: string, entry: unknown, context: unknown) => Promise<unknown>
    >();
    const context = {
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      renderer: { compileAsync: () => Promise.resolve() },
      assets: {
        registerLoader: (type: string, loader: never) => {
          loaders.set(type, loader);
        },
      },
    };
    const service = splat().init(context as never) as SplatService;
    const page = globalThis as { __gameableView?: unknown };
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (() => {
      fetched++;
      return Promise.reject(new Error('no network in the proxy view'));
    });
    page.__gameableView = 'proxy';
    try {
      const asset = (await loaders.get('splat')!(
        'https://cdn.test/place.spz',
        { id: 'place' },
        {
          registry: { urlFor: () => undefined },
        },
      )) as { count: number };
      expect(fetched).toBe(0);
      expect(asset.count).toBe(1);
      expect(service.loaded.get('place')).toBe(asset);
      // and it adds as any asset does
      expect(service.add('place').parent).toBe(context.scene);
    } finally {
      delete page.__gameableView;
      globalThis.fetch = realFetch;
    }
  });
});
