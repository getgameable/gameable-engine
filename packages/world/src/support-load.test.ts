import type { EngineContext } from '@gameable/core';
import { createPhysicsWorld, loadJolt } from '@gameable/physics-jolt';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Scene,
} from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';
import { world, type WorldService } from './module';

// DOM labels are unrelated to collision validation; the loader and Jolt are real.
vi.mock('./labels.js', () => ({
  createWorldLabels: () => ({ visible: false, update() {}, dispose() {} }),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('moves a hole spawn before loaded, logs it, and rechecks an edited world on reload', async () => {
  vi.stubGlobal('document', { baseURI: 'https://cdn.example/games/g1/0.0.9/site/index.html' });
  const physics = createPhysicsWorld(await loadJolt());
  const geometry = new BufferGeometry();
  // A floor only on the positive-x side; the requested origin has no support.
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute([0.4, 0, -4, 0.4, 0, 4, 4, 0, 4, 0.4, 0, -4, 4, 0, 4, 4, 0, -4], 3),
  );
  const material = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, material);
  const scene = new Group();
  scene.add(mesh);
  const doc = {
    version: 1,
    id: 'hole',
    name: 'Hole',
    kind: 'open',
    place: {
      forms: { mesh: { file: 'place.glb' } },
      use: 'mesh',
      collision: { shape: 'mesh', file: 'collision.glb' },
      spawn: { position: [0, 3, 0], facing: 90 },
      walk: { shape: 'radius', centre: [0, 0, 0], radius: 2 },
    },
    things: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(doc)))),
  );
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const module = world();
  const context = {
    scene: new Scene(),
    renderer: {},
    assets: { add: vi.fn(), load: vi.fn(() => Promise.resolve({ scene })) },
    get(id: string) {
      if (id === 'physics') return physics;
      throw new Error('absent module');
    },
  } as unknown as EngineContext;
  const service = (await module.init(context)) as WorldService;
  const seen: number[] = [];
  service.onNotice((notice) => {
    if (notice.kind === 'loaded' && notice.list) seen.push(notice.list.spawn.x);
  });
  try {
    const loaded = await service.load('/worlds/dungeon/');
    expect(fetch).toHaveBeenCalledWith(
      'https://cdn.example/games/g1/0.0.9/site/worlds/dungeon/world.json',
    );
    expect(loaded.list.spawn).toMatchObject({ x: 0.5, z: 0, facing: 90 });
    expect(loaded.list.spawn.y).toBeCloseTo(0, 4);
    expect(seen).toEqual([0.5]);
    expect(loaded.list.walk.radius).toBeLessThan(2);
    expect(error).toHaveBeenCalledWith(
      '[world] the spawn at (0, 0) has no floor under it; moved it to (0.5, 0)',
    );
    // The manifest is re-read: validation must not be cached by world id.
    doc.place.spawn.position = [-0.5, 8, 0];
    const reloaded = await service.load('https://world.invalid/hole/');
    expect(reloaded.list.spawn.x).toBe(0.5);
    expect(reloaded.list.spawn.y).toBeCloseTo(0, 4);
    expect(error).toHaveBeenCalledWith(
      '[world] the spawn at (-0.5, 0) has no floor under it; moved it to (0.5, 0)',
    );
  } finally {
    module.dispose();
    physics.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it('keeps a room spawn on its authored storey under a solid roof', async () => {
  const floor = (y: number) => [-2, y, -2, -2, y, 2, 2, y, 2, -2, y, -2, 2, y, 2, 2, y, -2];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([...floor(0), ...floor(4)], 3));
  const material = new MeshBasicMaterial();
  const gltf = new Group();
  gltf.add(new Mesh(geometry, material));
  const physics = createPhysicsWorld(await loadJolt());
  const doc = {
    version: 1,
    id: 'room-under-roof',
    kind: 'room',
    place: {
      forms: { mesh: { file: 'place.glb' } },
      collision: { shape: 'mesh', file: 'collision.glb' },
      spawn: { position: [0, 0.2, 0], facing: 90 },
    },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json(doc))),
  );
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const module = world();
  const service = (await module.init({
    scene: new Scene(),
    renderer: {},
    assets: { add: vi.fn(), load: vi.fn(() => Promise.resolve({ scene: gltf })) },
    get(id: string) {
      if (id === 'physics') return physics;
      throw new Error('absent module');
    },
  } as unknown as EngineContext)) as WorldService;
  try {
    const loaded = await service.load('https://world.invalid/room-under-roof/');
    expect(loaded.list.spawn).toMatchObject({ x: 0, z: 0, facing: 90 });
    expect(loaded.list.spawn.y).toBeCloseTo(0);
    expect(error).not.toHaveBeenCalled();

    geometry.setAttribute('position', new Float32BufferAttribute(floor(4), 3));
    const unsupported = await service.load('https://world.invalid/room-roof-only/');
    expect(unsupported.list.spawn.y).toBeCloseTo(0.2);
    expect(error).toHaveBeenCalledWith('[world] the spawn at (0, 0) has no floor under it');
  } finally {
    module.dispose();
    physics.dispose();
    geometry.dispose();
    material.dispose();
  }
});
