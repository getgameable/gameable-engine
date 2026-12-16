import { describe, expect, it, vi } from 'vitest';
import { createAssetRegistry, parseManifest } from '@gameable/assets';
import { createPhysicsWorld, loadJolt, type PhysicsService } from '@gameable/physics-jolt';

import { guestLogCode, HostQueries } from './HostQueries';

const FILTER = { layers: { enemy: true }, solidOnly: true } as const;

/**
 * The three physics calls the queries make, each overridable.
 *
 * @param overrides Replacement members.
 * @returns A physics stand-in.
 */
function fakePhysics(overrides: Partial<Record<string, unknown>> = {}): PhysicsService {
  return {
    raycast: () => null,
    overlapSphereInto: () => 0,
    overlapShapeContactsInto: () => 0,
    readBodyBounds: () => false,
    ...overrides,
  } as unknown as PhysicsService;
}

const assets = createAssetRegistry({
  manifest: parseManifest({ version: 1, assets: [] }),
  loaders: {},
});

describe('HostQueries', () => {
  it('caps overlap-sphere at maxOverlaps, whatever the physics found', () => {
    const physics = fakePhysics({
      overlapSphereInto: (_c: unknown, _r: unknown, _m: unknown, out: Uint32Array) => {
        // The buffer handed in is the pool, sized by the option.
        for (let i = 0; i < out.length; i += 1) out[i] = i + 1;
        return 10;
      },
    });
    const host = new HostQueries(physics, (body) => body * 100, assets, { maxOverlaps: 3 });

    const hits = host.overlapSphere({ x: 0, y: 0, z: 0 }, 2, FILTER, 8);
    expect(hits.map((h) => h.body)).toEqual([1, 2, 3]);
    expect(hits.map((h) => h.entity)).toEqual([100, 200, 300]);
    // A smaller per-call limit wins over the pool size.
    expect(host.overlapSphere({ x: 0, y: 0, z: 0 }, 2, FILTER, 2)).toHaveLength(2);
  });

  it('asks a physics resolver again until it answers', () => {
    let registered: PhysicsService | null = null;
    const host = new HostQueries(
      () => registered,
      () => 4,
      assets,
    );
    const ray = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 10, FILTER] as const;

    expect(host.raycast(...ray)).toBeNull();
    registered = fakePhysics({
      raycast: () => ({ body: 2, px: 0, py: 0, pz: -3, nx: 0, ny: 0, nz: 1, distance: 3 }),
    });
    expect(host.raycast(...ray)).toMatchObject({ body: 2, entity: 4, distance: 3 });
  });
});

const ZERO = { x: 0, y: 0, z: 0 };
const ROTATION = { x: 0, y: 0, z: 0, w: 1 };
const SHAPE = { kind: 'box' as const, halfExtents: { x: 1, y: 2, z: 3 } };
const PART_BASE = 1 << 30;
it('casts shapes with layers and excludes mapped ragdoll entities and bodies', () => {
  let calls = 0;
  const physics = fakePhysics({
    castShape: (
      shape: unknown,
      _p: unknown,
      q: unknown,
      _d: unknown,
      _distance: number,
      mask: number,
    ) => {
      expect(shape).toEqual({ kind: 'box', halfExtents: [1, 2, 3] });
      expect(q).toEqual([0, 0, 0, 1]);
      expect(mask).toBe(8);
      calls += 1;
      return { body: PART_BASE + calls, px: 0, py: 0, pz: 2, nx: 0, ny: 0, nz: -1, distance: 1 };
    },
  });
  const host = new HostQueries(physics, (body) => (body === PART_BASE + 1 ? 42 : 9), assets);
  const hit = host.shapeCast(SHAPE, ZERO, ROTATION, { x: 0, y: 0, z: 2 }, 10, {
    ...FILTER,
    excludeEntity: 42,
  });
  expect(hit).toMatchObject({ body: PART_BASE + 2, entity: 9, distance: 2.001 });
  calls = 0;
  expect(
    host.shapeCast(SHAPE, ZERO, ROTATION, { x: 0, y: 0, z: 1 }, 10, {
      ...FILTER,
      excludeBody: PART_BASE + 1,
    })?.body,
  ).toBe(PART_BASE + 2);
});
it('overlaps shapes with mapped entities, exclusions, result caps and pooled records', () => {
  const physics = fakePhysics({
    overlapShapeInto: (_s: unknown, _p: unknown, _q: unknown, mask: number, ids: Uint32Array) => {
      expect(mask).toBe(8);
      ids.set([PART_BASE, PART_BASE + 1, 3, 4]);
      return 4;
    },
  });
  const host = new HostQueries(physics, (body) => (body >= PART_BASE ? 42 : 9), assets);
  const hits = host.overlapShape(
    SHAPE,
    ZERO,
    ROTATION,
    { ...FILTER, excludeEntity: 42, excludeBody: 3 },
    1,
  );
  expect(hits.map((hit) => [hit.body, hit.entity])).toEqual([[4, 9]]);
  const first = hits[0];
  expect(host.overlapShape(SHAPE, ZERO, ROTATION, FILTER, 1)[0]).toBe(first);
});
it('reads joint values in radians and returns null without a world', () => {
  const host = new HostQueries(
    fakePhysics({ jointValue: (joint: number, axis: number) => (joint === 1 ? axis + 0.5 : null) }),
    () => 0,
    assets,
  );
  expect(host.jointValue(1, 3)).toBe(3.5);
  expect(host.jointValue(2, 0)).toBeNull();
  const absent = new HostQueries(
    () => null,
    () => 0,
    assets,
  );
  expect(absent.jointValue(1, 0)).toBeNull();
  expect(absent.shapeCast(SHAPE, ZERO, ROTATION, ZERO, 1, FILTER)).toBeNull();
  expect(absent.overlapShape(SHAPE, ZERO, ROTATION, FILTER, 1)).toEqual([]);
});

it('keeps sphere and shape overlap records in separate pools', () => {
  const physics = fakePhysics({
    overlapSphereInto: (_p: unknown, _r: unknown, _m: unknown, ids: Uint32Array) => {
      ids[0] = 1;
      return 1;
    },
    overlapShapeInto: (_s: unknown, _p: unknown, _q: unknown, _m: unknown, ids: Uint32Array) => {
      ids[0] = 2;
      return 1;
    },
  });
  const host = new HostQueries(physics, (body) => body, assets);
  const sphere = host.overlapSphere(ZERO, 1, FILTER, 1);
  const shape = host.overlapShape(SHAPE, ZERO, ROTATION, FILTER, 1);
  expect(sphere[0].body).toBe(1);
  expect(shape[0].body).toBe(2);
  expect(sphere[0]).not.toBe(shape[0]);
});

it('uses the deepest contact on the other body, with bounds fallback only without contacts', () => {
  const physics = fakePhysics({
    overlapShapeInto: (_s: unknown, _p: unknown, _q: unknown, _m: unknown, ids: Uint32Array) => {
      ids.set([1, 2]);
      return 2;
    },
    overlapShapeContactsInto: (
      _s: unknown,
      _p: unknown,
      _q: unknown,
      _m: unknown,
      rows: Float64Array,
      _f: unknown,
      points: Float64Array,
    ) => {
      rows.set([1, -1, 0, 0, 0.05, 1, -1, 0, 0, 0.1]);
      points.set([0.25, 1, 3, 0.2, 1, 3]);
      return 2;
    },
    readBodyBounds: (_body: number, out: Float32Array) => {
      out[6] = 2;
      return true;
    },
  });
  const host = new HostQueries(physics, (body) => body, assets);
  expect(host.overlapShape(SHAPE, ZERO, ROTATION, FILTER, 2)).toEqual([
    { body: 1, entity: 1, point: { x: 0.2, y: 1, z: 3 }, depth: 0.1 },
    { body: 2, entity: 2, point: { x: 2, y: 0, z: 0 }, depth: 0 },
  ]);
});

it('reports a real capsule contact on a long wall face and its 0.1 m depth', async () => {
  const world = createPhysicsWorld(await loadJolt());
  try {
    world.addBody({
      id: 1,
      shape: 'box',
      dims: [0.5, 3, 5],
      position: [0.75, 2, 0],
      kind: 'static',
      layer: 8,
      rotation: [0, 0, 0, 1],
      mass: 0,
      mask: 0xffff,
      friction: 0.5,
      restitution: 0,
      flags: {},
    });
    const host = new HostQueries(Object.assign(world, { debugWireframe() {} }), () => 9, assets);
    const hits = host.overlapShape(
      { kind: 'capsule', halfExtents: { x: 0.35, y: 0.55, z: 0.35 } },
      { x: 0, y: 1, z: 3 },
      ROTATION,
      FILTER,
      8,
    );
    expect(hits).toHaveLength(1);
    expect(hits[0].depth).toBeCloseTo(0.1, 4);
    expect(hits[0].point.x).toBeCloseTo(0.25, 4);
    expect(hits[0].point.z).toBeCloseTo(3, 4);
  } finally {
    world.dispose();
  }
});

it.each(['plane', 'convex-hull', 'mesh', 'height-field', '__proto__'])(
  'refuses unsupported query kind %s with one warning',
  (kind) => {
    const castShape = vi.fn();
    const overlapShapeInto = vi.fn();
    const log = vi.fn();
    const host = new HostQueries(fakePhysics({ castShape, overlapShapeInto }), () => 0, assets, {
      log,
    });
    // Malformed guest data must also be refused at runtime, despite the SDK union.
    const shape = { kind, halfExtents: ZERO } as unknown as Parameters<HostQueries['shapeCast']>[0];
    for (let i = 0; i < 2; i += 1) {
      expect(host.shapeCast(shape, ZERO, ROTATION, { x: 0, y: 0, z: 1 }, 10, FILTER)).toBeNull();
      expect(host.overlapShape(shape, ZERO, ROTATION, FILTER, 10)).toEqual([]);
    }
    expect(castShape).not.toHaveBeenCalled();
    expect(overlapShapeInto).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'warn',
      expect.stringContaining('Unsupported query-shape'),
    );
  },
);

it.each(['excludeEntity', 'excludeBody'] as const)(
  'filters its own capsule via %s and hits the wall on the first cast and ray',
  async (exclusion) => {
    const world = createPhysicsWorld(await loadJolt());
    try {
      const common = {
        rotation: [0, 0, 0, 1] as const,
        mass: 0,
        mask: 0xffff,
        layer: 8,
        friction: 0.5,
        restitution: 0,
        flags: {},
      };
      world.addBody({
        ...common,
        id: 1,
        shape: 'capsule',
        dims: [0.35, 0.55, 0],
        position: [0, 1, 0],
        kind: 'kinematic',
      });
      world.addBody({
        ...common,
        id: 2,
        shape: 'box',
        dims: [0.5, 3, 3],
        position: [1, 1, 0],
        kind: 'static',
      });
      const cast = vi.spyOn(world, 'castShape');
      const ray = vi.spyOn(world, 'raycast');
      const host = new HostQueries(
        Object.assign(world, { debugWireframe() {} }),
        (body) => (body === 1 ? 42 : 9),
        assets,
        {
          bodyOfEntity: (entity) => (entity === 42 ? 1 : undefined),
        },
      );
      const filter = { ...FILTER, [exclusion]: exclusion === 'excludeEntity' ? 42 : 1 };
      const hit = host.shapeCast(
        { kind: 'capsule', halfExtents: { x: 0.35, y: 0.55, z: 0.35 } },
        { x: 0, y: 1, z: 0 },
        ROTATION,
        { x: 1, y: 0, z: 0 },
        2,
        filter,
      );
      expect(hit?.body).toBe(2);
      expect(hit?.distance).toBeCloseTo(0.5 - 0.35, 4);
      expect(cast).toHaveBeenCalledTimes(1);
      expect(cast.mock.calls[0][6]).toMatchObject({ ignoreBody: 1, ignoreSensors: true });
      expect(host.raycast({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 2, filter)).toMatchObject({
        body: 2,
        distance: 0.5,
      });
      expect(ray).toHaveBeenCalledTimes(1);
    } finally {
      world.dispose();
    }
  },
);

it('emits guest warnings and errors even when a custom sink replaces the console', () => {
  const dispatch = vi.fn<(event: CustomEvent<unknown>) => boolean>(() => true);
  const sink = vi.fn();
  vi.stubGlobal('dispatchEvent', dispatch);
  try {
    const host = new HostQueries(fakePhysics(), () => 0, assets, { log: sink });
    host.log('warn', 'GAMEABLE_NO_FLOOR: Hero has no floor.');
    host.log('error', 'GAMEABLE_GUEST_THREW: update() threw: bad state');
    host.log('warn', 'Uncoded warning');
    host.log('info', 'Ready');
    expect(sink.mock.calls).toEqual([
      ['warn', 'GAMEABLE_NO_FLOOR: Hero has no floor.'],
      ['error', 'GAMEABLE_GUEST_THREW: update() threw: bad state'],
      ['warn', 'Uncoded warning'],
      ['info', 'Ready'],
    ]);
    expect(dispatch.mock.calls.map(([event]) => event.detail)).toEqual([
      {
        code: 'GAMEABLE_NO_FLOOR',
        severity: 'warning',
        phase: 'guest',
        source: '@gameable/sdk (guest)',
        message: 'GAMEABLE_NO_FLOOR: Hero has no floor.',
      },
      {
        code: 'GAMEABLE_GUEST_THREW',
        severity: 'error',
        phase: 'guest',
        source: '@gameable/sdk (guest)',
        message: 'GAMEABLE_GUEST_THREW: update() threw: bad state',
      },
      {
        code: 'GAMEABLE_GUEST_LOG',
        severity: 'warning',
        phase: 'guest',
        source: '@gameable/sdk (guest)',
        message: 'Uncoded warning',
      },
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps the default console output while reporting guest diagnostics', () => {
  const dispatch = vi.fn<(event: CustomEvent<unknown>) => boolean>(() => true);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('dispatchEvent', dispatch);
  try {
    const host = new HostQueries(fakePhysics(), () => 0, assets);
    host.log('warn', 'Warning');
    host.log('error', 'Error');
    host.log('debug', 'Debug');
    expect(warn).toHaveBeenCalledWith('[game] Warning');
    expect(error).toHaveBeenCalledWith('[game] Error');
    expect(log).toHaveBeenCalledWith('[game] Debug');
    expect(dispatch.mock.calls.map(([event]) => event.detail)).toMatchObject([
      { code: 'GAMEABLE_GUEST_LOG', severity: 'warning', phase: 'guest', message: 'Warning' },
      { code: 'GAMEABLE_GUEST_LOG', severity: 'error', phase: 'guest', message: 'Error' },
    ]);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

describe('guestLogCode', () => {
  it('codes the SDK guest messages by their unchanged wording', () => {
    // Exact texts from packages/sdk (assets.ts, guest/parts.ts, characterMovement.ts): other
    // readers match these words (game API boot check, sandbox fall detection), so they stay.
    expect(guestLogCode('asset "cube" is not in the manifest; add an entry for it')).toBe(
      'GAMEABLE_UNKNOWN_ASSET',
    );
    expect(guestLogCode('system[0] threw: Error: failure')).toBe('GAMEABLE_GUEST_THREW');
    expect(
      guestLogCode(
        '[physics] Hero fell out of the world at (0, -60, 0): there is no floor under (0, 0)',
      ),
    ).toBe('GAMEABLE_FELL_OUT_OF_WORLD');
    expect(guestLogCode('[level] Hero has no floor under it at (1, 2)')).toBe('GAMEABLE_NO_FLOOR');
    expect(guestLogCode('GAMEABLE_ACTOR_QUARANTINED Enemy "e1" (entity 4): threw 8 ticks')).toBe(
      'GAMEABLE_ACTOR_QUARANTINED',
    );
    expect(guestLogCode('just a game message')).toBe('GAMEABLE_GUEST_LOG');
  });
});
