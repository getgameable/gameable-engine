import type { EngineContext } from '@gameable/core';
import { createPhysicsWorld, loadJolt } from '@gameable/physics-jolt';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';
import { world, WORLD_BODY_BASE, type WorldService } from './module.js';
import { boxWorldGlb } from './testing/boxWorld.js';

vi.mock('./labels.js', () => ({
  createWorldLabels: () => ({ visible: false, update() {}, dispose() {} }),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const address = 'https://world.invalid/test/';
const tile = { file: 'tile.glb', min: [-5, 0, -5], max: [5, 1, 5], triangles: 12 };
const tiled = (files = [tile]) => ({
  shape: 'mesh',
  file: 'combined.glb',
  tiles: { files },
});
const record = (id: string, collision?: object, use: 'mesh' | 'splat' = 'mesh') => ({
  version: 1,
  id,
  kind: 'open',
  place: {
    forms: { [use]: { file: use === 'mesh' ? 'visual.glb' : 'visual.sog' } },
    use,
    collision,
    spawn: { position: [1, 3, 0] },
  },
  things: [],
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function start(
  fetchFile: (url: string) => Promise<Response> | Response,
  loadAsset: (id: string) => Promise<unknown> = () => Promise.resolve({ scene: new Group() }),
  splat?: object,
) {
  vi.stubGlobal('fetch', vi.fn(fetchFile));
  const physics = createPhysicsWorld(await loadJolt());
  const addBody = vi.spyOn(physics, 'addBody');
  const addGuard = vi.spyOn(physics, 'addCharacterStepGuard');
  const scene = new Scene();
  const existing = new Group();
  scene.add(existing);
  const module = world();
  const service = (await module.init({
    scene,
    renderer: {},
    assets: { add: vi.fn(), load: vi.fn(loadAsset) },
    get(id: string) {
      if (id === 'physics') return physics;
      if (id === 'splat' && splat !== undefined) return splat;
      throw new Error('absent module');
    },
  } as unknown as EngineContext)) as WorldService;
  const loaded = vi.fn();
  service.onNotice((notice) => {
    if (notice.kind === 'loaded') loaded(notice.list);
  });
  return {
    service,
    module,
    physics,
    scene,
    existing,
    loaded,
    addBody,
    addGuard,
    floor: (x = 1, z = 0) => physics.raycast([x, 12, z], [0, -1, 0], 30, 0xffff),
    dispose() {
      module.dispose();
      physics.dispose();
    },
  };
}

it('uses tiled collision for spawn support and leaves holes open', async () => {
  const h = await start((url) =>
    url.endsWith('world.json')
      ? Response.json(record('tiled', tiled()))
      : url.endsWith('/tile.glb')
        ? new Response(boxWorldGlb())
        : new Response(null, { status: 404 }),
  );
  try {
    const loaded = await h.service.load(address);
    expect(loaded.list.spawn.y).toBeCloseTo(1);
    expect(h.floor()?.py).toBeCloseTo(1);
    expect(h.floor(8)).toBeNull();
    expect(h.addBody).toHaveBeenCalled();
    for (const [body] of h.addBody.mock.calls) expect(body.shape).toBe('mesh');
    h.service.unload();
    expect(h.floor()).toBeNull();
  } finally {
    h.dispose();
  }
});

it.each([
  { name: 'missing collision', collision: undefined, height: 0 },
  { name: 'an explicit plane', collision: { shape: 'plane', height: -3 }, height: -3 },
])('keeps the floor for $name', async ({ collision, height }) => {
  const h = await start(() => Response.json(record('floor', collision)));
  try {
    await h.service.load(address);
    expect(h.floor()?.py).toBeCloseTo(height);
    expect(h.addBody).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: WORLD_BODY_BASE, shape: 'box' }),
    );
  } finally {
    h.dispose();
  }
});

it.each([
  {
    name: 'with SOG source axes',
    sourceRotation: [0, 0, 2, 0],
    flipY: false,
    raw: [-2, -3, 5],
    expected: [4, 7, 10],
  },
  {
    name: 'with SOG source axes and a shared X flip',
    sourceRotation: [0, 0, 2, 0],
    flipY: true,
    raw: [-2, -3, 5],
    expected: [4, -5, -10],
  },
  {
    name: 'with legacy shared axes',
    sourceRotation: undefined,
    flipY: true,
    raw: [2, 3, 5],
    expected: [4, -5, -10],
  },
])(
  'aligns the splat and collider $name',
  async ({ sourceRotation, flipY, raw, expected: [x, y, z] }) => {
    const visual = new Group();
    const geometry = new BoxGeometry().translate(2, 3, 5);
    const material = new MeshBasicMaterial();
    const collider = new Group();
    collider.add(new Mesh(geometry, material));
    const doc = record('aligned-splat', { shape: 'mesh', file: 'collision.glb' }, 'splat');
    const h = await start(
      () =>
        Response.json({
          ...doc,
          place: {
            ...doc.place,
            forms: { splat: { file: 'visual.sog', sourceRotation } },
            fileTransform: { scale: 2, floorOffset: 1, flipY },
            spawn: { position: [x, y + 1, z] },
          },
        }),
      () => Promise.resolve({ scene: collider }),
      {
        loaded: new Map(),
        addBuilt(_id: string, _options: unknown, setup: (object: Group) => void) {
          setup(visual);
          return Promise.resolve(visual);
        },
      },
    );
    try {
      await h.service.load(address);
      const point = new Vector3(raw[0], raw[1], raw[2]).applyMatrix4(visual.matrixWorld);
      expect(point.toArray()).toEqual([x, y, z]);
      expect(h.floor(x, z)?.py).toBeCloseTo(y + 1);
    } finally {
      h.dispose();
      geometry.dispose();
      material.dispose();
    }
  },
);

it('removes installed tile bodies on visual failure and ignores a late tile after reload', async () => {
  const visual = deferred<unknown>();
  const lateTile = deferred<Response>();
  const broken = record('broken', tiled([tile, { ...tile, file: 'late.glb' }]));
  const retry = record('retry', { shape: 'plane', height: -3 });
  const h = await start(
    (url) => {
      if (url.endsWith('/tile.glb')) return new Response(boxWorldGlb());
      if (url.endsWith('/late.glb')) return lateTile.promise;
      return Response.json(url.includes('/retry/') ? retry : broken);
    },
    (id) => (id.includes('broken') ? visual.promise : Promise.resolve({ scene: new Group() })),
  );
  try {
    const loading = h.service.load(address);
    const error = new Error('visual failed');
    await vi.waitFor(() => {
      expect(h.floor()?.py).toBeCloseTo(1);
    });
    expect(fetch).toHaveBeenCalledWith(address + 'late.glb');
    const worldRoot = h.scene.getObjectByName('world:broken');
    expect(worldRoot?.userData.xrHideAsGroup).toBe(true);
    const installed = h.addBody.mock.calls.length;

    visual.reject(error);
    await expect(loading).rejects.toBe(error);
    expect(h.service.current).toBeNull();
    expect(h.scene.children).toEqual([h.existing]);
    expect(h.floor()).toBeNull();
    expect(h.loaded).not.toHaveBeenCalled();

    const loaded = await h.service.load(address + 'retry/');
    lateTile.resolve(new Response(boxWorldGlb()));
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(h.service.current).toBe(loaded);
    expect(h.floor()?.py).toBeCloseTo(-3);
    expect(h.addBody).toHaveBeenCalledTimes(installed + 1);
    expect(h.loaded).toHaveBeenCalledExactlyOnceWith(loaded.list);
  } finally {
    h.dispose();
  }
});

it.each(['asset pending', 'compile pending'])(
  'tears down on collision failure with the splat %s and keeps the next world',
  async (stage) => {
    const asset = deferred<unknown>();
    const compile = deferred<undefined>();
    const collision = deferred<Response>();
    const visual = new Group();
    const broken = record(
      'broken',
      { shape: 'heightfield', file: 'heights.bin', columns: 2, rows: 2 },
      'splat',
    );
    const retry = record('retry', { shape: 'plane', height: -3 });
    const addBuilt = vi.fn(
      async (_id: string, _options: unknown, place: (object: Group) => void) => {
        h.scene.add(visual);
        place(visual);
        await compile.promise;
        visual.visible = true;
        return visual;
      },
    );
    const loadAsset = vi.fn((id: string) =>
      id.includes('broken') ? asset.promise : Promise.resolve({ scene: new Group() }),
    );
    const h = await start(
      (url) => {
        if (url.endsWith('/heights.bin')) return collision.promise;
        return Response.json(url.includes('/retry/') ? retry : broken);
      },
      loadAsset,
      { loaded: new Map(), addBuilt },
    );
    try {
      const loading = h.service.load(address);
      await vi.waitFor(() => {
        expect(loadAsset).toHaveBeenCalledTimes(1);
      });
      if (stage === 'compile pending') {
        asset.resolve(undefined);
        await vi.waitFor(() => {
          expect(visual.parent).toBe(h.scene);
        });
      }

      collision.resolve(new Response(null, { status: 503 }));
      await expect(loading).rejects.toThrow('the height map did not load (503)');
      expect(h.service.current).toBeNull();
      expect(h.scene.children).toEqual([h.existing]);
      expect(h.floor()).toBeNull();
      expect(h.loaded).not.toHaveBeenCalled();

      const loaded = await h.service.load(address + 'retry/');
      const children = [...h.scene.children];
      asset.resolve(undefined);
      compile.resolve(undefined);
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      expect(addBuilt).toHaveBeenCalledTimes(stage === 'compile pending' ? 1 : 0);
      expect(visual.parent).toBeNull();
      expect(h.scene.children).toEqual(children);
      expect(h.scene.getObjectByName('world-place')).toBeDefined();
      expect(h.service.current).toBe(loaded);
      expect(h.floor()?.py).toBeCloseTo(-3);
      expect(h.loaded).toHaveBeenCalledExactlyOnceWith(loaded.list);
    } finally {
      h.dispose();
    }
  },
);

it('warms the small tile ring and unregisters its character guard on each unload', async () => {
  const requested: string[] = [];
  const h = await start((url) => {
    requested.push(url);
    return url.endsWith('world.json')
      ? Response.json(
          record(
            'tiled',
            tiled([tile, { ...tile, file: 'distant.glb', min: [15, 0, -5], max: [25, 1, 5] }]),
          ),
        )
      : new Response(boxWorldGlb());
  });
  const release = vi.fn();
  h.addGuard.mockReturnValue(release);
  try {
    await h.service.load(address);
    expect(requested).not.toContain(address + 'distant.glb');
    expect(h.addGuard).toHaveBeenCalledOnce();
    expect(release).not.toHaveBeenCalled();
    h.service.unload();
    expect(release).toHaveBeenCalledOnce();
    await h.service.load(address);
    expect(h.addGuard).toHaveBeenCalledTimes(2);
    h.service.unload();
    expect(release).toHaveBeenCalledTimes(2);
  } finally {
    h.dispose();
  }
});

it.each(['before the world loads', 'after the world loads'])(
  'brings in the ground under a character held out of the simulation %s',
  async (when) => {
    const requested: string[] = [];
    const h = await start((url) => {
      requested.push(url);
      return url.endsWith('world.json')
        ? Response.json(
            record(
              'tiled',
              tiled([tile, { ...tile, file: 'placed.glb', min: [75, 0, 5], max: [85, 1, 15] }]),
            ),
          )
        : new Response(boxWorldGlb());
    });
    // A game holds its hero at a start a person placed 80 m from the package's own, its body
    // out of the simulation until a ray down from the start finds a floor.
    const hold = (): void => {
      h.physics.addBody({
        id: 7,
        shape: 'capsule',
        dims: [0.35, 0.8],
        position: [80, 4, 9],
        rotation: [0, 0, 0, 1],
        mass: 70,
        kind: 'character',
        layer: 1,
        mask: 0xffff,
        friction: 0.5,
        restitution: 0,
      });
      h.physics.setEnabled(7, false);
    };
    try {
      if (when === 'before the world loads') {
        hold();
        await h.service.load(address);
        // (in with the start's own ground: there the moment the game is told of the world)
        expect(requested).toContain(address + 'placed.glb');
      } else {
        await h.service.load(address);
        expect(requested).not.toContain(address + 'placed.glb');
        hold();
        h.module.fixedUpdate?.(1 / 60);
        expect(requested).toContain(address + 'placed.glb');
      }
    } finally {
      h.dispose();
    }
  },
);

it.each([
  { name: 'the shape the package names', pointShape: 'size-aware', calls: [['size-aware']] },
  { name: 'nothing when the package names none', pointShape: undefined, calls: [] },
])("sets the place's points to $name, before their drawing is built", async (row) => {
  const visual = Object.assign(new Group(), { setPointShape: vi.fn() });
  let shapeAtBuild: unknown[][] | null = null;
  const doc = record('shaped', undefined, 'splat');
  const h = await start(
    () =>
      Response.json({
        ...doc,
        place: {
          ...doc.place,
          forms: { splat: { file: 'visual.sog', pointShape: row.pointShape } },
        },
      }),
    undefined,
    {
      loaded: new Map(),
      addBuilt(_id: string, _options: unknown, setup: (object: Group) => void) {
        setup(visual);
        // addBuilt compiles after the setup: the shape must be in by then.
        shapeAtBuild = [...visual.setPointShape.mock.calls];
        return Promise.resolve(visual);
      },
    },
  );
  try {
    await h.service.load(address);
    expect(visual.setPointShape.mock.calls).toEqual(row.calls);
    expect(shapeAtBuild).toEqual(row.calls);
  } finally {
    h.dispose();
  }
});

it("warns, and draws three's point, when a place without the switch is given a shape", async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const visual = new Group();
  const doc = record('linear', undefined, 'splat');
  const h = await start(
    () =>
      Response.json({
        ...doc,
        place: { ...doc.place, forms: { splat: { file: 'visual.sog', pointShape: 'studio' } } },
      }),
    undefined,
    {
      loaded: new Map(),
      addBuilt(_id: string, _options: unknown, setup: (object: Group) => void) {
        setup(visual);
        return Promise.resolve(visual);
      },
    },
  );
  try {
    await h.service.load(address);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/"linear" asks for "studio" points/));
  } finally {
    h.dispose();
  }
});
