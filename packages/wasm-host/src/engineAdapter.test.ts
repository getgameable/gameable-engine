import { createAssetRegistry } from '@gameable/assets';
import { audio } from '@gameable/audio';
import { asAudioContext, createFakeAudioContext } from '@gameable/audio/testing';
import { SceneGraph } from '@gameable/core';
import type { Engine, EngineModule } from '@gameable/core';
import type {
  AddBodyCmd,
  EffectCmd,
  PostCmd,
  CameraState,
  Command,
  FrameOutput,
  HostFrameInput,
  Quat,
  Vec3,
} from '@gameable/sdk';
import {
  AnimationClip,
  AnimationMixer,
  NumberKeyframeTrack,
  BoxGeometry,
  Group,
  Mesh,
  PerspectiveCamera,
  Scene,
} from 'three/webgpu';
import type { MeshStandardNodeMaterial, Object3D } from 'three/webgpu';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createPhysicsWorld, loadJolt } from '@gameable/physics-jolt';

import { applyOutput } from './apply';
import { createEngineAdapter, createEngineHost, createHostLoop } from './engineAdapter';
import type { EngineAdapterHandle } from './engineAdapter';
import type { HudRenderer } from './hud';
import type { HostCharacters, HostCharacterSpawn } from './hostCharacters';
import type { Sandbox } from './sandbox';
import { retainedHeap } from './testing/collectGarbage';

/** Identity rotation and unit scale, reused by the helpers below. */
const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const ONE: Vec3 = { x: 1, y: 1, z: 1 };

/** One recorded physics call. */
interface PhysicsCall {
  method: string;
  args: readonly unknown[];
}

/**
 * Copy an argument that the adapter may reuse.
 *
 * @param value The argument as it was passed.
 * @returns A copy of an array-like argument; anything else unchanged.
 */
function snapshotArg(value: unknown): unknown {
  return Array.isArray(value) ? [...(value as unknown[])] : value;
}

/**
 * A physics service that records instead of simulating.
 *
 * @returns The fake, plus its recording.
 */
function fakePhysics(): Record<string, unknown> & { calls: PhysicsCall[] } {
  const calls: PhysicsCall[] = [];
  /**
   * Record one call.
   *
   * @param method Method name.
   * @param args Arguments.
   * @returns Nothing.
   */
  const record = (method: string, ...args: unknown[]): void => {
    // The adapter hands the same scratch arrays to every call, so a recording
    // that kept them by reference would show every call holding the last
    // call's numbers. Copy anything array-like on the way in.
    calls.push({ method, args: args.map(snapshotArg) });
  };
  return {
    calls,
    movingBodyCount: 0,
    addBody: (args: unknown) => {
      record('addBody', args);
    },
    removeBody: (id: number) => {
      record('removeBody', id);
    },
    setTransform: (...a: unknown[]) => {
      record('setTransform', ...a);
    },
    setVelocity: (...a: unknown[]) => {
      record('setVelocity', ...a);
    },
    applyImpulse: (...a: unknown[]) => {
      record('applyImpulse', ...a);
    },
    setEnabled: (...a: unknown[]) => {
      record('setEnabled', ...a);
    },
    moveCharacter: (...a: unknown[]) => {
      record('moveCharacter', ...a);
    },
    groundState: () => 'on-ground',
    readBodies: () => 0,
    drainContacts: () => 0,
    raycast: () => null,
    overlapSphereInto: () => 0,
    readBodyBounds: () => false,
    readBodyPose: () => false,
  };
}

/** A manifest entry as the fake registry stores it. */
interface FakeEntry {
  id: string;
  type: string;
  loaded?: unknown;
  url?: string;
}

/** What {@link makeEngine} hands back. */
interface Harness {
  engine: Engine;
  scene: Scene;
  camera: PerspectiveCamera;
  services: Map<string, unknown>;
  entries: FakeEntry[];
  loads: string[];
  /** Fire an engine event, the way `resize()` fires `engine:resize`. */
  emit: (type: string, payload: unknown) => void;
}

/**
 * Build the narrow slice of `Engine` the adapter actually uses.
 *
 * @param entries Manifest entries, in handle order.
 * @returns The harness.
 */
function makeEngine(entries: FakeEntry[] = []): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.1, 1000);
  const graph = new SceneGraph(scene);
  const services = new Map<string, unknown>();
  const loads: string[] = [];

  /**
   * Find an entry by id or handle.
   *
   * @param idOrHandle Asset id or 1-based handle.
   * @returns The entry, or undefined.
   */
  const find = (idOrHandle: string | number): FakeEntry | undefined =>
    typeof idOrHandle === 'number'
      ? entries[idOrHandle - 1]
      : entries.find((e) => e.id === idOrHandle);

  const assets = {
    url: (idOrHandle: string | number) => find(idOrHandle)?.url,
    resolve: (id: string) => entries.findIndex((e) => e.id === id) + 1,
    idOf: (handle: number) => entries[handle - 1]?.id,
    entry: (idOrHandle: string | number) => find(idOrHandle),
    get: (idOrHandle: string | number) => find(idOrHandle)?.loaded,
    load: (idOrHandle: string | number) => {
      const entry = find(idOrHandle);
      if (entry) loads.push(entry.id);
      return Promise.resolve(entry?.loaded);
    },
  };

  const listeners = new Map<string, ((payload: unknown) => void)[]>();
  const events = {
    on: (type: string, listener: (payload: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
      return () => {
        const index = list.indexOf(listener);
        if (index >= 0) list.splice(index, 1);
      };
    },
  };

  /**
   * Fire one engine event at whatever is listening.
   *
   * @param type Event name.
   * @param payload Event payload.
   * @returns Nothing.
   */
  const emit = (type: string, payload: unknown): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener(payload);
  };

  const engine = {
    scene,
    camera,
    graph,
    assets,
    events,
    renderer: { domElement: { width: 800, height: 600 }, getPixelRatio: () => 2 },
    ctx: { time: { timeScale: 1 }, config: { fixedHz: 60, fixedDt: 1 / 60 } },
    modules: {
      tryGet: (id: string) => services.get(id),
      fixedUpdateHooks: [] as { id: string }[],
    },
  } as unknown as Engine;

  return { engine, scene, camera, services, entries, loads, emit };
}

/**
 * A HUD renderer that records the JSON it is handed.
 *
 * @returns The fake renderer plus the payloads it saw.
 */
function fakeHud(): HudRenderer & { seen: string[] } {
  const seen: string[] = [];
  let model: unknown = null;
  return {
    seen,
    element: null as never,
    get model() {
      return model as never;
    },
    set(json) {
      if (json === undefined) return false;
      seen.push(json);
      model = JSON.parse(json);
      return true;
    },
    clear() {
      model = null;
    },
    dispose() {
      /* nothing to release */
    },
  };
}

/**
 * A minimal `add-body` payload.
 *
 * @param overrides Fields to change.
 * @returns The command payload.
 */
function addBodyCmd(overrides: Partial<AddBodyCmd> = {}): AddBodyCmd {
  return {
    body: 1,
    entity: 1,
    kind: 'dynamic',
    shape: { kind: 'capsule', halfExtents: { x: 0.3, y: 0.9, z: 0 } },
    position: { x: 0, y: 0, z: 0 },
    rotation: IDENTITY,
    mass: 60,
    friction: 0.5,
    restitution: 0,
    linearDamping: 0.05,
    angularDamping: 0.05,
    layer: { enemy: true },
    mask: { staticGeometry: true, player: true },
    flags: { reportContacts: true },
    ...overrides,
  };
}

/**
 * A camera record with sane defaults.
 *
 * @param overrides Fields to change.
 * @returns The camera state.
 */
function cameraState(overrides: Partial<CameraState> = {}): CameraState {
  return {
    mode: 'first-person',
    projection: 'perspective',
    position: { x: 0, y: 1.7, z: 0 },
    rotation: IDENTITY,
    target: undefined,
    fovYDeg: 75,
    near: 0.1,
    far: 1000,
    follow: undefined,
    armLength: 0,
    offset: { x: 0, y: 0, z: 0 },
    ...overrides,
  };
}

/**
 * One packed transform row: entity, flags, position, identity rotation, unit scale.
 *
 * @param entity Entity id.
 * @param flags Transform flags.
 * @param x World x.
 * @returns A stride-12 row ready for `applyTransforms`.
 */
function transformRow(entity: number, flags: number, x: number): Float32Array {
  const row = new Float32Array(12);
  row[0] = entity;
  row[1] = flags;
  row[2] = x;
  row[8] = 1; // qw
  row[9] = 1;
  row[10] = 1;
  row[11] = 1;
  return row;
}

/**
 * Spawn one entity with no asset.
 *
 * @param adapter The adapter under test.
 * @param entity Entity id.
 * @param position Where to put it.
 * @returns Nothing.
 */
function spawnAt(adapter: EngineAdapterHandle, entity: number, position: Vec3): void {
  adapter.spawn(entity, undefined, position, IDENTITY, ONE, { visible: true, name: 'thing' });
}

describe('createEngineAdapter', () => {
  let harness: Harness;
  let adapter: EngineAdapterHandle;
  let warnings: string[];

  beforeEach(() => {
    harness = makeEngine();
    warnings = [];
    adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: (m) => warnings.push(m),
    });
  });

  it('forwards effect and post to an optional vfx sink', () => {
    const effect = vi.fn();
    const setPost = vi.fn();
    const page = createEngineAdapter(harness.engine, { hud: false, vfx: { effect, setPost } });
    const command: EffectCmd = {
      action: 'play',
      effect: 7,
      preset: 'magic',
      position: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 1, z: 0 },
      entity: 5,
      scale: 2,
      intensity: 3,
      tint: { x: 4, y: 5, z: 6 },
    };
    const settings: PostCmd = {
      reset: true,
      bloom: 0.5,
      toneMapping: 'aces',
      tint: { x: 1, y: 2, z: 3 },
      fogColor: { x: 4, y: 5, z: 6 },
    };
    page.effect(command);
    page.setPost(settings);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(effect).toHaveBeenCalledWith(command);
    expect(setPost).toHaveBeenCalledTimes(1);
    expect(setPost).toHaveBeenCalledWith(settings);
    page.dispose();
  });

  it('warns only once across effect and post without the vfx feature', () => {
    const command: EffectCmd = {
      action: 'play',
      effect: 7,
      preset: 'magic',
      position: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 1, z: 0 },
      entity: 5,
      scale: 2,
      intensity: 3,
      tint: { x: 4, y: 5, z: 6 },
    };
    adapter.effect(command);
    adapter.setPost({ reset: true });
    adapter.effect(command);
    expect(warnings).toEqual([
      'gameable: effect/set-post needs the vfx feature: defineGame({ features: { vfx: true } })',
    ]);
  });

  it('puts a spawned entity under the graph root at its transform', () => {
    spawnAt(adapter, 1, { x: 1, y: 2, z: 3 });
    const object = harness.engine.graph.get(1);
    expect(object).toBeDefined();
    expect(object?.parent).toBe(harness.engine.graph.root);
    expect(object?.position.toArray()).toEqual([1, 2, 3]);
    expect(object?.name).toBe('thing');
  });

  it('despawns an entity and forgets its slot', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.despawn(1);
    expect(harness.engine.graph.get(1)).toBeUndefined();
    expect(adapter.transforms.has(1)).toBe(false);
  });

  it('gives a body-having entity a placeholder sized from its shape', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.addBody(addBodyCmd());
    const object = harness.engine.graph.get(1) as Object3D;
    const mesh = object.children[0] as Mesh;
    expect(mesh.name).toBe('aos:placeholder');
    // Capsule: radius 0.3, cylinder section 2 * 0.9.
    const parameters = (mesh.geometry as unknown as { parameters: Record<string, number> })
      .parameters;
    expect(parameters.radius).toBeCloseTo(0.3);
    expect(parameters.height).toBeCloseTo(1.8);
  });

  it('add-body on body 0 only draws the placeholder: no body, no physics warning', () => {
    // A room's authority sends body 0 to tell a page an asset-less entity's
    // shape; the page has no physics module and must make no body.
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.addBody(
      addBodyCmd({ body: 0, shape: { kind: 'box', halfExtents: { x: 1, y: 2, z: 3 } } }),
    );
    const object = harness.engine.graph.get(1) as Object3D;
    const mesh = object.children[0] as Mesh;
    expect(mesh.name).toBe('aos:placeholder');
    const parameters = (mesh.geometry as unknown as { parameters: Record<string, number> })
      .parameters;
    expect(parameters.width).toBeCloseTo(2);
    expect(parameters.height).toBeCloseTo(4);
    expect(parameters.depth).toBeCloseTo(6);
    expect(warnings).toEqual([]);
  });

  it('draws nothing for an asset-less entity by default', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    expect(harness.engine.graph.get(1)?.children).toHaveLength(0);
  });

  it('draws a unit box for an asset-less entity when asked to', () => {
    const sketch = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      placeholders: 'always',
      warn: () => undefined,
    });
    sketch.spawn(2, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    expect(harness.engine.graph.get(2)?.children).toHaveLength(1);
  });

  it('draws nothing at all when placeholders are off', () => {
    const strict = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      placeholders: 'never',
      warn: () => undefined,
    });
    strict.spawn(3, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    strict.addBody(addBodyCmd({ body: 3, entity: 3 }));
    expect(harness.engine.graph.get(3)?.children).toHaveLength(0);
  });

  it('translates add-body into the physics module vocabulary', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.addBody(
      addBodyCmd({ kind: 'fixed', shape: { kind: 'box', halfExtents: { x: 1, y: 2, z: 3 } } }),
    );

    const call = physics.calls.find((c) => c.method === 'addBody');
    expect(call).toBeDefined();
    const args = call?.args[0] as Record<string, unknown>;
    expect(args.kind).toBe('static');
    expect(args.shape).toBe('box');
    expect(args.dims).toEqual([1, 2, 3]);
    // enemy is bit 3, staticGeometry bit 1, player bit 2.
    expect(args.layer).toBe(0b1000);
    expect(args.mask).toBe(0b0110);
  });

  describe('a body fitted to its model', () => {
    /**
     * A model whose one mesh is a box of the given size standing on its origin.
     *
     * @param w Width, metres.
     * @param h Height, metres.
     * @param d Depth, metres.
     * @returns A loaded gltf, as the asset registry holds one.
     */
    function standingBox(w: number, h: number, d: number): { scene: Object3D } {
      const scene = new Group();
      const mesh = new Mesh(new BoxGeometry(w, h, d));
      mesh.position.y = h / 2;
      scene.add(mesh);
      return { scene };
    }

    /**
     * The bounds of the points the last fitted `addBody` was handed.
     *
     * @param physics The fake physics.
     * @returns min xyz then max xyz.
     */
    function fittedBounds(physics: ReturnType<typeof fakePhysics>): number[] {
      const call = physics.calls.filter((c) => c.method === 'addBody').at(-1);
      const args = call?.args[0] as { shape: string; points: Float32Array };
      expect(args.shape).toBe('convex');
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < args.points.length; i += 3) {
        for (let a = 0; a < 3; a += 1) {
          min[a] = Math.min(min[a], args.points[i + a]);
          max[a] = Math.max(max[a], args.points[i + a]);
        }
      }
      return [...min, ...max].map((n) => Math.round(n * 1000) / 1000);
    }

    /**
     * A fixed box body fitted to asset 1.
     *
     * @returns The command.
     */
    const fittedCmd = (): AddBodyCmd =>
      addBodyCmd({
        body: 4,
        kind: 'fixed',
        shape: { kind: 'box', halfExtents: { x: 1, y: 1, z: 1 }, asset: 1 },
      });

    it('starts as the guest box and is rebuilt from the model at the next step', () => {
      const engineWithModel = makeEngine([
        { id: 'house', type: 'gltf', loaded: standingBox(4, 3, 6) },
      ]);
      const physics = fakePhysics();
      engineWithModel.services.set('physics', physics);
      const page = createEngineAdapter(engineWithModel.engine, { hud: false, ui: false });
      page.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.addBody(fittedCmd());

      const first = physics.calls.find((c) => c.method === 'addBody')?.args[0] as {
        shape: string;
        dims: number[];
      };
      expect(first.shape).toBe('box');
      expect(first.dims).toEqual([1, 1, 1]);

      page.beginFixedStep();
      expect(physics.calls.filter((c) => c.method === 'removeBody').map((c) => c.args[0])).toEqual([
        4,
      ]);
      expect(fittedBounds(physics)).toEqual([-2, 0, -3, 2, 3, 3]);
    });

    it('is fitted again, scaled, when the entity is scaled', () => {
      const engineWithModel = makeEngine([
        { id: 'house', type: 'gltf', loaded: standingBox(2, 2, 2) },
      ]);
      const physics = fakePhysics();
      engineWithModel.services.set('physics', physics);
      const page = createEngineAdapter(engineWithModel.engine, { hud: false, ui: false });
      page.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.addBody(fittedCmd());
      page.beginFixedStep();
      const fits = (): number => physics.calls.filter((c) => c.method === 'removeBody').length;
      expect(fits()).toBe(1);

      // The same scale again changes nothing; a new one fits again.
      page.applyTransforms(transformRow(1, 0, 0), 1);
      page.beginFixedStep();
      expect(fits()).toBe(1);
      const row = transformRow(1, 0, 0);
      row[9] = 3;
      row[10] = 0.5;
      page.applyTransforms(row, 1);
      page.beginFixedStep();
      expect(fits()).toBe(2);
      expect(fittedBounds(physics)).toEqual([-3, 0, -1, 3, 1, 1]);
    });

    it('waits for a model that is not resident, then fits', async () => {
      const model = standingBox(1, 1, 1);
      const entries: FakeEntry[] = [{ id: 'house', type: 'gltf' }];
      const engineWithModel = makeEngine(entries);
      const physics = fakePhysics();
      engineWithModel.services.set('physics', physics);
      const page = createEngineAdapter(engineWithModel.engine, { hud: false, ui: false });
      page.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.addBody(fittedCmd());
      page.beginFixedStep();
      expect(physics.calls.filter((c) => c.method === 'removeBody')).toHaveLength(0);
      entries[0].loaded = model;
      await Promise.resolve();
      await Promise.resolve();
      page.beginFixedStep();
      expect(fittedBounds(physics)).toEqual([-0.5, 0, -0.5, 0.5, 1, 0.5]);
    });

    it("follows the entity's own model to a new one", () => {
      const engineWithModel = makeEngine([
        { id: 'hut', type: 'gltf', loaded: standingBox(1, 1, 1) },
        { id: 'hall', type: 'gltf', loaded: standingBox(8, 5, 8) },
      ]);
      const physics = fakePhysics();
      engineWithModel.services.set('physics', physics);
      const page = createEngineAdapter(engineWithModel.engine, { hud: false, ui: false });
      page.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.addBody(fittedCmd());
      page.beginFixedStep();
      page.setAsset(1, 2);
      page.beginFixedStep();
      expect(fittedBounds(physics)).toEqual([-4, 0, -4, 4, 5, 4]);
    });

    it('collides as drawn in a real physics world, and reports where it collides', async () => {
      const engineWithModel = makeEngine([
        { id: 'house', type: 'gltf', loaded: standingBox(1, 1, 1) },
      ]);
      const world = createPhysicsWorld(await loadJolt());
      engineWithModel.services.set('physics', world);
      const page = createEngineAdapter(engineWithModel.engine, { hud: false, ui: false });
      // A unit model stretched to a 4 x 2 x 1 house after its spawn, over a tiny stand-in box.
      page.spawn(1, 1, { x: 10, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.addBody(
        addBodyCmd({
          body: 4,
          kind: 'fixed',
          position: { x: 10, y: 0, z: 0 },
          shape: { kind: 'box', halfExtents: { x: 0.25, y: 0.25, z: 0.25 }, asset: 1 },
        }),
      );
      const row = transformRow(1, 0, 10);
      row[9] = 4;
      row[10] = 2;
      page.applyTransforms(row, 1);
      page.beginFixedStep();

      // The roof is two metres up across the whole stretched width, not the stand-in's.
      expect(world.raycast([11.8, 5, 0], [0, -1, 0], 10, 0xffff)?.py).toBeCloseTo(2, 1);
      expect(world.raycast([12.3, 5, 0], [0, -1, 0], 10, 0xffff)).toBeNull();
      // And the wireframe's bounds stand on the ground where the body is.
      const bounds = new Float32Array(13);
      expect(world.readBodyBounds(4, bounds, 0)).toBe(true);
      expect(bounds[0]).toBeCloseTo(-2, 1);
      expect(bounds[1]).toBeCloseTo(0, 1);
      expect(bounds[4]).toBeCloseTo(2, 1);
      expect(bounds[6]).toBeCloseTo(10, 4);
      world.dispose();
    });

    it('builds a mesh body from the triangles of a fixed body asked for one', () => {
      const engineWithModel = makeEngine([
        { id: 'arch', type: 'gltf', loaded: standingBox(2, 2, 2) },
      ]);
      const physics = fakePhysics();
      engineWithModel.services.set('physics', physics);
      const page = createEngineAdapter(engineWithModel.engine, { hud: false, ui: false });
      page.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.addBody(
        addBodyCmd({
          body: 4,
          kind: 'fixed',
          shape: { kind: 'mesh', halfExtents: { x: 1, y: 1, z: 1 }, asset: 1 },
        }),
      );
      page.beginFixedStep();
      const args = physics.calls.filter((c) => c.method === 'addBody').at(-1)?.args[0] as {
        shape: string;
        indices: Uint32Array;
      };
      expect(args.shape).toBe('mesh');
      expect(args.indices).toHaveLength(36);
    });
  });

  it('maps a jump request onto an upward desired velocity', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    adapter.moveCharacter(7, { x: 1, y: 0, z: 2 }, true, false, 45);
    const call = physics.calls.find((c) => c.method === 'moveCharacter');
    expect(call?.args[1]).toEqual([1, 5, 2]);
  });

  it('leaves an explicit vertical velocity alone', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    adapter.moveCharacter(7, { x: 0, y: 9, z: 0 }, true, false, 45);
    const call = physics.calls.find((c) => c.method === 'moveCharacter');
    expect(call?.args[1]).toEqual([0, 9, 0]);
  });

  it('warns once when a command needs a module that is not registered', () => {
    adapter.removeBody(3);
    adapter.removeBody(4);
    expect(warnings.filter((w) => w.includes('remove-body'))).toHaveLength(1);
  });

  it('dedupes warnings on the key, not on the text they would have had', () => {
    // Two different entities, two different clips: one message, because the
    // key is the command and the message is never built the second time.
    adapter.setAnim(1, 'jump', false, 1, 0, 1);
    adapter.setAnim(2, 'fall', true, 1, 0, 1);
    const seen = warnings.filter((w) => w.includes('set-anim'));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('"jump"');
  });

  it('warns once per character command when there is no bridge', () => {
    adapter.spawnCharacter(1, 2, { x: 0, y: 0, z: 0 }, IDENTITY);
    adapter.setCharacterState(1, 'idle', { x: 0, y: 0, z: 0 }, true);
    adapter.lookAt(1, undefined, 1);
    const characterWarnings = warnings.filter((w) => w.includes('createCharacterBridge'));
    expect(characterWarnings).toHaveLength(3);
    expect(characterWarnings[0]).toContain('spawn-character');
  });

  it('interpolates between the previous and current transform', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    const row = new Float32Array(12);
    row[0] = 1;
    row[1] = 1; // POSITION
    row[2] = 10;
    row[8] = 1; // qw
    row[9] = 1;
    row[10] = 1;
    row[11] = 1;

    adapter.beginFixedStep();
    adapter.applyTransforms(row, 1);
    adapter.interpolate(0.5);
    expect(harness.engine.graph.get(1)?.position.x).toBeCloseTo(5);
    adapter.interpolate(1);
    expect(harness.engine.graph.get(1)?.position.x).toBeCloseTo(10);
  });

  it('snaps rather than interpolating on a teleport', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    const row = new Float32Array(12);
    row[0] = 1;
    row[1] = 1 | 16; // POSITION | TELEPORT
    row[2] = 10;
    row[8] = 1;
    row[9] = 1;
    row[10] = 1;
    row[11] = 1;

    adapter.beginFixedStep();
    adapter.applyTransforms(row, 1);
    adapter.interpolate(0);
    expect(harness.engine.graph.get(1)?.position.x).toBeCloseTo(10);
  });

  it('ignores the destroyed transform flag: despawn is a command, not a flag', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    const row = new Float32Array(12);
    row[0] = 1;
    row[1] = 32; // DESTROYED, which `packing.ts` never sets
    adapter.applyTransforms(row, 1);
    expect(harness.engine.graph.get(1)).toBeDefined();
  });

  it('snaps camera cuts for one step and resumes interpolation on the next', () => {
    adapter.setCamera(cameraState({ position: { x: 0, y: 0, z: 0 } }));
    adapter.beginFixedStep();
    adapter.setCamera(cameraState({ position: { x: 10, y: 0, z: 0 }, cameraCut: true }));
    adapter.interpolate(0);
    expect(harness.camera.position.x).toBe(10);
    adapter.beginFixedStep();
    adapter.setCamera(cameraState({ position: { x: 20, y: 0, z: 0 } }));
    adapter.interpolate(0.5);
    expect(harness.camera.position.x).toBe(15);
  });

  it('uses an explicit previous camera pose unless the frame is a cut', () => {
    const previousTransform = { position: { x: 4, y: 0, z: 0 }, rotation: IDENTITY };
    adapter.setCamera(cameraState({ position: { x: 10, y: 0, z: 0 }, previousTransform }));
    adapter.interpolate(0.5);
    expect(harness.camera.position.x).toBe(7);
    adapter.setCamera(
      cameraState({ position: { x: 20, y: 0, z: 0 }, previousTransform, cameraCut: true }),
    );
    adapter.interpolate(0);
    expect(harness.camera.position.x).toBe(20);
  });

  it('drives the engine camera and hides the entity it is inside', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.setCamera(cameraState({ follow: 1, fovYDeg: 90, position: { x: 4, y: 1, z: 2 } }));
    adapter.interpolate(1);
    expect(harness.camera.fov).toBe(90);
    expect(harness.camera.position.toArray()).toEqual([4, 1, 2]);
    expect(harness.engine.graph.get(1)?.visible).toBe(false);

    adapter.setCamera(cameraState({ mode: 'third-person', follow: 1 }));
    expect(harness.engine.graph.get(1)?.visible).toBe(true);
  });

  it('puts a third-person camera on a spring arm behind the entity it follows', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.setCamera(
      cameraState({
        mode: 'third-person',
        follow: 1,
        // A yaw of zero looks down -Z, so the boom swings out to +Z.
        rotation: IDENTITY,
        armLength: 4,
        offset: { x: 0, y: 1.5, z: 0 },
      }),
    );
    adapter.interpolate(1);
    expect(harness.camera.position.x).toBeCloseTo(0);
    expect(harness.camera.position.y).toBeCloseTo(1.5);
    expect(harness.camera.position.z).toBeCloseTo(4);
  });

  it('swings the arm round with the yaw the guest asked for', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    // quatFromYawPitch(pi/2, 0): looking down -X, so the boom is out on +X.
    const halfTurn = Math.SQRT1_2;
    adapter.setCamera(
      cameraState({
        mode: 'third-person',
        follow: 1,
        rotation: { x: 0, y: halfTurn, z: 0, w: halfTurn },
        armLength: 4,
        offset: { x: 0, y: 1.5, z: 0 },
      }),
    );
    adapter.interpolate(1);
    expect(harness.camera.position.x).toBeCloseTo(4);
    expect(harness.camera.position.z).toBeCloseTo(0);
  });

  it('pulls the arm in when the probe finds a wall', () => {
    const physics = fakePhysics();
    // Two metres of clear line, then something solid.
    physics.raycast = () => ({ body: 9, px: 0, py: 0, pz: 0, nx: 0, ny: 0, nz: 1, distance: 2 });
    harness.services.set('physics', physics);
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.setCamera(
      cameraState({
        mode: 'third-person',
        follow: 1,
        rotation: IDENTITY,
        armLength: 4,
        offset: { x: 0, y: 1.5, z: 0 },
      }),
    );
    adapter.interpolate(1);
    // 2 m to the hit, less the 0.15 m padding the rig leaves.
    expect(harness.camera.position.z).toBeCloseTo(1.85);
  });

  it('follows the entity as it moves, one probe per frame', () => {
    const physics = fakePhysics();
    let probes = 0;
    physics.raycast = () => {
      probes += 1;
      return null;
    };
    harness.services.set('physics', physics);
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    const camera = cameraState({
      mode: 'third-person',
      follow: 1,
      rotation: IDENTITY,
      armLength: 4,
      offset: { x: 0, y: 1.5, z: 0 },
    });
    adapter.setCamera(camera);

    const row = new Float32Array(12);
    row[0] = 1;
    row[1] = 1; // POSITION
    row[4] = -6; // z
    row[8] = 1; // qw
    row[9] = 1;
    row[10] = 1;
    row[11] = 1;
    adapter.beginFixedStep();
    adapter.applyTransforms(row, 1);
    adapter.setCamera(camera);
    adapter.interpolate(1);

    expect(harness.camera.position.z).toBeCloseTo(-2);
    expect(probes).toBe(2);
  });

  it('remembers what the character commands asked for', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    expect(adapter.animationOf(1)).toBeNull();

    adapter.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
    adapter.setCharacterState(1, 'run', { x: 3, y: 0, z: -4 }, false);
    adapter.setAnim(1, 'jump', false, 1.25, 120, 0.5);

    const state = adapter.animationOf(1);
    expect(state?.bundle).toBe(7);
    expect(state?.state).toBe('run');
    expect(state?.velocity).toEqual({ x: 3, y: 0, z: -4 });
    expect(state?.grounded).toBe(false);
    expect(state?.clip).toBe('jump');
    expect(state?.looping).toBe(false);
    expect(state?.speed).toBeCloseTo(1.25);
    expect(state?.weight).toBeCloseTo(0.5);

    adapter.despawn(1);
    expect(adapter.animationOf(1)).toBeNull();
  });

  it.fails.each(['set-expression', 'look-at', 'say'] as const)(
    'records %s intent without a character bridge',
    (command) => {
      spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
      if (command === 'set-expression') adapter.setExpression(1, 'arkit52', new Float32Array(52));
      else if (command === 'look-at') adapter.lookAt(1, { x: 1, y: 2, z: 3 }, 1);
      else adapter.say(1, 'hello', undefined, undefined);
      // engine promise broken: the characters option promises all six commands are recorded, but this intent is dropped.
      expect(adapter.animationOf(1)).not.toBeNull();
    },
  );

  describe('with a character bridge', () => {
    /**
     * A bridge that records every call, so the adapter's half of the wiring can
     * be asserted without a GPU. `characters.test.ts` tests the real one.
     *
     * @returns The fake bridge and its log.
     */
    function fakeBridge(): HostCharacters<Object3D> & {
      calls: string[];
      spawns: HostCharacterSpawn<Object3D>[];
    } {
      const calls: string[] = [];
      const spawns: HostCharacterSpawn<Object3D>[] = [];
      return {
        calls,
        spawns,
        clipEnds: [],
        hit: (entity, request) => {
          calls.push(`hit:${String(entity)}:${String(request.strength)}`);
          return null;
        },
        recover: (entity) => calls.push(`recover:${String(entity)}`),
        spawn: (request) => {
          calls.push('spawn');
          spawns.push(request);
        },
        setState: (entity, state) => calls.push(`setState:${String(entity)}:${state}`),
        setClipWeights: (entity) => calls.push(`setClipWeights:${String(entity)}`),
        setExpression: (entity, space) => calls.push(`setExpression:${String(entity)}:${space}`),
        lookAt: (entity, target) =>
          calls.push(`lookAt:${String(entity)}:${target === undefined ? 'none' : 'point'}`),
        say: (entity, text) => calls.push(`say:${String(entity)}:${text}`),
        update: (dt) => calls.push(`update:${dt.toFixed(4)}`),
        despawn: (entity) => calls.push(`despawn:${String(entity)}`),
        entryOf: () => null,
        dispose: () => calls.push('dispose'),
      };
    }

    let bridge: ReturnType<typeof fakeBridge>;
    let bridged: EngineAdapterHandle;

    beforeEach(() => {
      bridge = fakeBridge();
      bridged = createEngineAdapter(harness.engine, {
        hud: false,
        ui: false,
        characters: bridge,
        warn: (message) => warnings.push(message),
      });
    });

    it('says the game has stepped only once a fixed step has run, never from a frame drawn before it', () => {
      const said: string[] = [];
      const told = fakeBridge();
      told.stepped = () => said.push('stepped');
      told.update = () => said.push('update');
      const a = createEngineAdapter(harness.engine, {
        hud: false,
        ui: false,
        characters: told,
        warn: (message) => warnings.push(message),
      });
      a.update(0.016, 0);
      a.update(0.016, 0);
      expect(said).toEqual(['update', 'update']);
      a.beginFixedStep();
      a.update(0.016, 0);
      expect(said).toEqual(['update', 'update', 'stepped', 'update']);
    });

    it('says the fight set once it is read, and where a strike meets the other body at the top of the step after it was said', () => {
      let set: { name: string; json: string } | null = null;
      let touching = false;
      const fight = fakeBridge();
      fight.setFight = () => true;
      fight.fightSet = () => set;
      fight.fightContact = (_attacker, _target, out) => {
        if (!touching) return false;
        out.zone = 1;
        out.x = 0.1;
        out.y = 1.2;
        out.z = 0.05;
        out.leg = -1;
        return true;
      };
      const a = createEngineAdapter(harness.engine, {
        hud: false,
        ui: false,
        characters: fight,
        warn: (message) => warnings.push(message),
      });
      const tags = (): string[] => a.events.map((e) => e.tag);
      a.beginFixedStep();
      expect(tags()).toEqual([]);
      set = { name: 'fight-v1', json: '{"strikes":[]}' };
      a.beginFixedStep();
      expect(a.events.filter((e) => e.tag === 'fight-set')).toHaveLength(1);
      expect(a.events[0]).toMatchObject({
        tag: 'fight-set',
        val: { name: 'fight-v1', json: '{"strikes":[]}' },
      });
      a.events.length = 0;
      a.beginFixedStep();
      expect(tags()).toEqual([]);
      // a strike said this step at a target: the contact is looked for at the top of the next step, once
      a.fightState({
        entity: 1,
        on: true,
        place: { x: -0.45, y: 0, z: 0 },
        yaw: Math.PI / 2,
        base: {
          name: '',
          looped: false,
          rate: 1,
          fade: 0,
          hold: -1,
          start: -1,
          end: -1,
          frames: -1,
          upper: '',
        },
        crouched: false,
        guardUp: false,
        fists: '',
        mirrored: false,
        facing: 1,
        grounded: true,
        crouch: false,
        guard: 0,
        posture: true,
        look: undefined,
        lookWeight: 0,
        strike: { id: 'jab', frame: 5, speed: 1, extra: 0, aim: undefined, aimWeight: 1 },
        turning: 0,
        frozen: false,
        held: false,
        bounce: 0.7,
        target: 2,
        reach: 1.93,
        bulk: 1.15,
        blend: -1,
        arc: -1,
        jumpDir: 0,
        flip: false,
        squash: 0,
        pitch: 0,
        squashReset: false,
        recoil: 0,
        anchor: 0,
        turnTo: 0,
        reset: false,
      });
      touching = true;
      a.beginFixedStep();
      expect(a.events).toHaveLength(1);
      expect(a.events[0]).toMatchObject({
        tag: 'fight-contact',
        val: { entity: 1, target: 2, zone: 1, point: { x: 0.1, y: 1.2, z: 0.05 }, leg: -1 },
      });
      a.events.length = 0;
      a.beginFixedStep();
      expect(tags()).toEqual([]);
      a.dispose();
    });

    it('routes every character command to the bridge and warns about none of them', () => {
      spawnAt(bridged, 1, { x: 4, y: 0, z: 0 });
      bridged.spawnCharacter(1, 7, { x: 4, y: 0, z: 0 }, IDENTITY);
      bridged.setCharacterState(1, 'run', { x: 3, y: 0, z: -4 }, false);
      bridged.setClipWeights(1, ['walk'], [1], 1);
      bridged.setExpression(1, 'arkit52', new Float32Array(52));
      bridged.lookAt(1, { x: 0, y: 1.6, z: 0 }, 1);
      bridged.say(1, 'hello', undefined, undefined);

      expect(bridge.calls).toEqual([
        'spawn',
        'setState:1:run',
        'setClipWeights:1',
        'setExpression:1:arkit52',
        'lookAt:1:point',
        'say:1:hello',
      ]);
      expect(warnings.filter((w) => w.includes('createCharacterBridge'))).toEqual([]);
    });

    it("moves a carried walker at its take's own speed over the ground, up and down the game's", () => {
      const physics = fakePhysics();
      harness.services.set('physics', physics);
      let carried = true;
      bridge.carriedVelocity = (entity, out) => {
        bridge.calls.push(`carried:${String(entity)}`);
        out[0] = 0.4;
        out[1] = 1.1;
        return carried;
      };
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.addBody(addBodyCmd({ entity: 1, body: 5 }));
      bridged.moveCharacter(5, { x: 3, y: -2, z: 0 }, false, false, 45);
      let move = physics.calls.filter((c) => c.method === 'moveCharacter').at(-1);
      expect(move?.args[0]).toBe(5);
      const velocity = Array.from(move?.args[1] as ArrayLike<number>);
      expect(velocity[0]).toBeCloseTo(0.4, 6);
      expect(velocity[1]).toBeCloseTo(-2, 6);
      expect(velocity[2]).toBeCloseTo(1.1, 6);
      expect(bridge.calls).toContain('carried:1');
      // no take has this one: it moves exactly as asked
      carried = false;
      bridged.moveCharacter(5, { x: 3, y: 0, z: 0 }, false, false, 45);
      move = physics.calls.filter((c) => c.method === 'moveCharacter').at(-1);
      expect(Array.from(move?.args[1] as ArrayLike<number>)[0]).toBeCloseTo(3, 6);
      // a body that is no character's is never asked about
      bridge.calls.length = 0;
      bridged.moveCharacter(9, { x: 1, y: 0, z: 0 }, false, false, 45);
      expect(bridge.calls).toEqual([]);
    });

    it('hands the movement commands to the bridge, and says what it cannot do as the event', () => {
      const said: string[] = [];
      bridge.setMotion = (entity, how) => {
        said.push(
          `motion:${String(entity)}:${String(how.on)}:${String(how.set)}:${String(how.carry)}:${String(how.stop)}`,
        );
        return true;
      };
      bridge.motionFailed = (entity, name, reason) => {
        said.push(`failed:${String(entity)}:${name}:${reason}`);
      };
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.setCharacterMotion({
        entity: 1,
        on: true,
        set: 'shared',
        carry: false,
        responsiveness: 0.9,
        naturalness: -1,
      });
      // which kind of stop it makes from a run: handed on when the game says one, and gone
      // again from the next command that says none (the bridge then keeps what it has)
      bridged.setCharacterMotion({
        entity: 1,
        on: true,
        carry: true,
        responsiveness: -1,
        naturalness: -1,
        stop: 'hard',
      });
      bridged.setCharacterMotion({
        entity: 1,
        on: true,
        carry: true,
        responsiveness: -1,
        naturalness: -1,
      });
      // a bridge with no walk to a spot and no actions: the game hears `failed`, never silence
      bridged.walkCharacterTo(1, { x: 1, y: 0, z: 2 }, undefined, 0, false);
      bridged.faceCharacter(1, 1.5, false);
      bridged.doCharacterAction({ entity: 1, action: 'hurdle', plain: false });
      bridged.stopCharacterWalk(1);
      bridged.cancelCharacterAction(1);
      expect(said).toEqual([
        'motion:1:true:shared:false:undefined',
        'motion:1:true:undefined:true:hard',
        'motion:1:true:undefined:true:undefined',
        'failed:1:walk:not-available',
        'failed:1:face:not-available',
        'failed:1:hurdle:not-available',
      ]);
      // with them: the walk begun, the action's object as the bridge takes it, a refusal said
      said.length = 0;
      bridge.walkTo = (...asked) => {
        const [entity, target, facing, pace, quick, stop, start] = asked;
        // (how it is begun is said only when the bridge was handed it: a seventh argument)
        said.push(
          `walk:${String(entity)}:${String(target.x)},${String(target.z)}:${String(facing)}:${String(pace)}:${String(quick)}:${String(stop)}${asked.length > 6 ? `:${String(start)}` : ''}`,
        );
        return true;
      };
      bridge.stopWalk = (entity) => {
        said.push(`stop:${String(entity)}`);
        return true;
      };
      bridge.doAction = (entity, name, target, how) => {
        said.push(
          `do:${String(entity)}:${name}:${String(target?.id)}:${String(target?.z)}:${String(how?.plain)}`,
        );
        return name === 'jump'
          ? { ok: false, reason: 'busy', words: 'still in the air' }
          : { ok: true, reason: '', words: '' };
      };
      bridge.cancelAction = (entity) => {
        said.push(`cancel:${String(entity)}`);
        return true;
      };
      bridge.faceTo = (entity, facing, quick) => {
        said.push(`face:${String(entity)}:${String(facing)}:${String(quick)}`);
        return true;
      };
      bridged.walkCharacterTo(1, { x: 1, y: 0, z: 2 }, 1.5, 1.2, true);
      // (this one walk's own kind of stop)
      bridged.walkCharacterTo(1, { x: 1, y: 0, z: 2 }, undefined, 3.4, false, 'hard');
      // (and how it is begun, when the game states it: handed to the bridge as its seventh
      // argument; the two walks above reach the bridge with six, as they always did)
      bridged.walkCharacterTo(1, { x: 1, y: 0, z: 2 }, undefined, 3.4, false, undefined, 'moving');
      bridged.faceCharacter(1, 0.5, true);
      bridged.stopCharacterWalk(1);
      bridged.doCharacterAction({
        entity: 1,
        action: 'hurdle',
        object: {
          id: 9,
          position: { x: 0, y: 0, z: 4 },
          yaw: 0,
          height: 0.6,
          width: 1.2,
          depth: 0.05,
        },
        plain: true,
      });
      bridged.doCharacterAction({ entity: 1, action: 'jump', plain: false });
      bridged.cancelCharacterAction(1);
      expect(said).toEqual([
        'walk:1:1,2:1.5:1.2:true:undefined',
        'walk:1:1,2:undefined:3.4:false:hard',
        'walk:1:1,2:undefined:3.4:false:undefined:moving',
        'face:1:0.5:true',
        'stop:1',
        'do:1:hurdle:9:4:true',
        'do:1:jump:undefined:undefined:undefined',
        'failed:1:jump:busy',
        'cancel:1',
      ]);
      expect(warnings.filter((w) => w.includes('createCharacterBridge'))).toEqual([]);
    });

    it('says why the movement system will not move a character that sits on something', () => {
      const said: string[] = [];
      let seated = true;
      bridge.motionFailed = (entity, name, reason) => {
        said.push(`failed:${String(entity)}:${name}:${reason}`);
      };
      // (the bridge refuses a walk and a turn while the character sits, and says the word)
      bridge.walkTo = () => !seated;
      bridge.faceTo = () => !seated;
      bridge.motionRefusal = () => (seated ? 'seated' : null);
      bridge.doAction = () =>
        seated
          ? { ok: false, reason: 'seated', words: 'it sits' }
          : { ok: true, reason: '', words: '' };
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.walkCharacterTo(1, { x: 1, y: 0, z: 2 }, undefined, 0, false);
      bridged.faceCharacter(1, 1.5, false);
      bridged.doCharacterAction({ entity: 1, action: 'jump', plain: false });
      expect(said).toEqual([
        'failed:1:walk:seated',
        'failed:1:face:seated',
        'failed:1:jump:seated',
      ]);
      // off its seat: nothing is refused, nothing is said
      seated = false;
      said.length = 0;
      bridged.walkCharacterTo(1, { x: 1, y: 0, z: 2 }, undefined, 0, false);
      bridged.faceCharacter(1, 1.5, false);
      bridged.doCharacterAction({ entity: 1, action: 'jump', plain: false });
      expect(said).toEqual([]);
    });

    it('hands the bridge the entity object and still records the intent', () => {
      spawnAt(bridged, 1, { x: 4, y: 0, z: 0 });
      bridged.spawnCharacter(1, 7, { x: 4, y: 0, z: 0 }, IDENTITY);
      bridged.setCharacterState(1, 'run', { x: 3, y: 0, z: -4 }, false);

      const request = bridge.spawns[0];
      expect(request.entity).toBe(1);
      expect(request.bundle).toBe(7);
      expect(request.parent?.name).toBe('thing');
      // The recorded intent is still there: it is what `animationOf` publishes
      // and what the third-person e2e suite asserts locomotion through.
      expect(bridged.animationOf(1)?.state).toBe('run');
    });

    it('drops the placeholder once the bridge says the head is on screen', () => {
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.addBody(addBodyCmd({ entity: 1, body: 1 }));
      const root = harness.scene.getObjectByName('thing');
      expect(root?.children.some((c) => c.name === 'aos:placeholder')).toBe(true);

      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      bridge.spawns[0].onAttached?.();
      expect(root?.children.some((c) => c.name === 'aos:placeholder')).toBe(false);
    });

    it('passes a live body ownership predicate to the character ground query', () => {
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      spawnAt(bridged, 2, { x: 2, y: 0, z: 0 });
      bridged.addBody(addBodyCmd({ entity: 1, body: 11 }));
      bridged.addBody(addBodyCmd({ entity: 2, body: 12 }));
      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      const owns = bridge.spawns[0].ownsBody!;
      expect(owns(11)).toBe(true);
      expect(owns(12)).toBe(false);
      expect(owns(99)).toBe(false);
      bridged.removeBody(11);
      expect(owns(11)).toBe(false);
    });

    it.each([
      ['capsule', { x: 0.35, y: 0.8, z: 0 }, -1.15],
      ['sphere', { x: 0.5, y: 0, z: 0 }, -0.5],
      ['box', { x: 1, y: 2, z: 3 }, -2],
      ['cylinder', { x: 0.4, y: 0.6, z: 0 }, -1],
    ] as const)('passes the %s ground offset to the bridge', (shape, halfExtents, expected) => {
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.addBody(addBodyCmd({ entity: 1, body: 1, shape: { kind: shape, halfExtents } }));
      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      expect(bridge.spawns[0].groundOffset).toBeCloseTo(expected, 6);
    });

    it('puts replicated character feet at the capsule bottom and drops the loading bean', () => {
      spawnAt(bridged, 1, { x: 0, y: 3.15, z: 0 });
      bridged.addBody(
        addBodyCmd({
          entity: 1,
          body: 0,
          shape: { kind: 'capsule', halfExtents: { x: 0.35, y: 0.8, z: 0 } },
        }),
      );
      const root = harness.engine.graph.get(1);
      expect(root?.getObjectByName('aos:placeholder')).toBeDefined();
      bridged.spawnCharacter(1, 7, { x: 0, y: 3.15, z: 0 }, IDENTITY);
      const request = bridge.spawns[0];
      const drawnFeet = request.position.y + (request.groundOffset ?? 0);
      const capsuleBottom = 3.15 - 0.35 - 0.8;
      expect(Math.abs(drawnFeet - capsuleBottom)).toBeLessThan(0.02);
      expect(drawnFeet).toBeCloseTo(2, 6);
      request.onAttached?.();
      expect(root?.getObjectByName('aos:placeholder')).toBeUndefined();
    });

    it('passes a zero ground offset for an entity with no body', () => {
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      expect(bridge.spawns[0].groundOffset).toBe(0);
    });

    it('passes a zero ground offset for a shape whose origin it cannot guess', () => {
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.addBody(
        addBodyCmd({
          entity: 1,
          body: 1,
          shape: { kind: 'plane', halfExtents: { x: 1, y: 1, z: 1 } },
        }),
      );
      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      expect(bridge.spawns[0].groundOffset).toBe(0);
    });

    it('sends set-material-param to the bridge once the placeholder is gone', () => {
      const tinted: string[] = [];
      bridge.setMaterialParam = (entity, name, value) => {
        tinted.push(`${String(entity)}:${name}:${JSON.stringify(value)}`);
        return true;
      };
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.addBody(addBodyCmd({ entity: 1, body: 1 }));

      const red = { tag: 'color', val: { r: 1, g: 0, b: 0, a: 1 } } as const;
      // While the capsule is still there the adapter tints it itself.
      bridged.setMaterialParam(1, 'color', red);
      expect(tinted).toEqual([]);

      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      bridge.spawns[0].onAttached?.();
      bridged.setMaterialParam(1, 'color', red);
      expect(tinted).toEqual(['1:color:{"tag":"color","val":{"r":1,"g":0,"b":0,"a":1}}']);
    });

    it.fails('plays a requested clip through a ready character provider', () => {
      const visual = new Group();
      const mixer = new AnimationMixer(visual);
      const clip = new AnimationClip('wave', 1, [
        new NumberKeyframeTrack('.position[x]', [0, 1], [0, 10]),
      ]);
      const play = (): void => {
        mixer.clipAction(clip).play();
      };
      bridge.setState = (_entity, state) => {
        if (state === 'wave') play();
      };
      bridge.setClipWeights = (_entity, clips) => {
        if (clips.includes('wave')) play();
      };
      bridge.update = (dt) => {
        mixer.update(dt);
      };
      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      bridge.spawns[0].parent?.add(visual);
      bridge.spawns[0].onAttached?.();
      try {
        bridged.setAnim(1, 'wave', false, 1, 0, 1);
        bridged.update(0.05, 0.5);
        // engine promise broken: setAnim only records intent, even with a ready animation provider.
        expect(visual.position.x).toBeCloseTo(0.5);
      } finally {
        mixer.stopAllAction();
        mixer.uncacheRoot(visual);
        bridged.dispose();
      }
    });

    it('advances the bridge from update and releases it on despawn and dispose', () => {
      spawnAt(bridged, 1, { x: 0, y: 0, z: 0 });
      bridged.spawnCharacter(1, 7, { x: 0, y: 0, z: 0 }, IDENTITY);
      bridged.update(1 / 60, 0.5);
      expect(bridge.calls).toContain('update:0.0167');

      bridged.despawn(1);
      expect(bridge.calls).toContain('despawn:1');
      bridged.dispose();
      expect(bridge.calls).toContain('dispose');
    });
  });

  it('forwards a teleport to physics and snaps the entity that body drives', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.addBody(addBodyCmd({ body: 5, entity: 1 }));

    // Applied in frame order: transforms, then this frame's commands.
    adapter.beginFixedStep();
    adapter.applyTransforms(transformRow(1, 1, 9), 1);
    adapter.setBodyTransform(5, { x: 9, y: 0, z: 0 }, IDENTITY, true);

    const call = physics.calls.find((c) => c.method === 'setTransform');
    expect(call?.args[0]).toBe(5);
    expect(call?.args[1]).toEqual([9, 0, 0]);
    expect(call?.args[3]).toBe(true);

    // Snapped: the entity's own slot forgot where it came from, so the visual
    // arrives rather than sliding across the level over the next frame.
    adapter.interpolate(0);
    expect(harness.engine.graph.get(1)?.position.x).toBeCloseTo(9);
  });

  it('leaves the entity interpolating when the move is not a teleport', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.addBody(addBodyCmd({ body: 5, entity: 1 }));

    adapter.beginFixedStep();
    adapter.applyTransforms(transformRow(1, 1, 9), 1);
    adapter.setBodyTransform(5, { x: 9, y: 0, z: 0 }, IDENTITY, false);
    expect(physics.calls.find((c) => c.method === 'setTransform')?.args[3]).toBe(false);
    adapter.interpolate(0);
    expect(harness.engine.graph.get(1)?.position.x).toBeCloseTo(0);
  });

  it('hands every physics call its own numbers, not the previous ones', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    adapter.setBodyVelocity(1, { x: 1, y: 2, z: 3 }, undefined);
    adapter.setBodyVelocity(2, { x: 4, y: 5, z: 6 }, undefined);
    const calls = physics.calls.filter((c) => c.method === 'setVelocity');
    expect(calls[0].args[1]).toEqual([1, 2, 3]);
    expect(calls[1].args[1]).toEqual([4, 5, 6]);
  });

  it('copies camera.target instead of retaining the pooled guest object', () => {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    const target: Vec3 = { x: 0, y: 0, z: -10 };
    adapter.setCamera(cameraState({ position: { x: 0, y: 0, z: 0 }, target }));
    // The guest rewrites its pooled Vec3 the moment the tick is over.
    target.x = 1000;
    target.z = 1000;
    adapter.interpolate(1);
    // Looking down -Z: the camera's forward is -Z, so its quaternion is identity.
    expect(harness.camera.quaternion.x).toBeCloseTo(0);
    expect(harness.camera.quaternion.y).toBeCloseTo(0);
    expect(harness.camera.quaternion.z).toBeCloseTo(0);
    expect(Math.abs(harness.camera.quaternion.w)).toBeCloseTo(1);
  });

  it('warns once about the fields no module implements, and never silently', () => {
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    adapter.moveCharacter(7, { x: 0, y: 0, z: 0 }, false, true, 70);
    adapter.moveCharacter(7, { x: 0, y: 0, z: 0 }, false, true, 70);
    expect(warnings.filter((w) => w.includes('crouch'))).toHaveLength(1);
    expect(warnings.filter((w) => w.includes('maxSlopeDeg'))).toHaveLength(1);

    // A game that asks for the defaults is not asking for anything.
    warnings.length = 0;
    const plain = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: (m) => warnings.push(m),
    });
    plain.moveCharacter(7, { x: 0, y: 0, z: 0 }, false, false, 45);
    expect(warnings).toEqual([]);
  });

  it('passes stop fades directly to the audio service', () => {
    const stops: number[][] = [];
    harness.services.set('audio', {
      music: { drain: () => undefined },
      stop: (id: number, fadeMs: number) => stops.push([id, fadeMs]),
      setListener: () => undefined,
      ended: [],
    });
    adapter.stopSound(4, 250);
    adapter.stopSound(5, 250);
    expect(stops).toEqual([
      [4, 250],
      [5, 250],
    ]);
    expect(warnings).toEqual([]);
  });

  it('only moves the listener when the pose actually changed', () => {
    const poses: number[][] = [];
    harness.services.set('audio', {
      music: { drain: () => undefined },
      stop: () => undefined,
      setListener: (pos: number[]) => poses.push([...pos]),
      ended: [],
    });
    const zero: Vec3 = { x: 0, y: 0, z: 0 };
    adapter.setListener({ x: 0, y: 1.7, z: 0 }, IDENTITY, zero);
    adapter.setListener({ x: 0, y: 1.7, z: 0 }, IDENTITY, zero);
    expect(poses).toEqual([[0, 1.7, 0]]);
    adapter.setListener({ x: 1, y: 1.7, z: 0 }, IDENTITY, zero);
    expect(poses).toHaveLength(2);

    adapter.setListener({ x: 1, y: 1.7, z: 0 }, IDENTITY, { x: 0, y: 0, z: 3 });
    expect(warnings.filter((w) => w.includes('set-listener velocity'))).toHaveLength(1);
  });

  it('plays a decoded sound in the same turn the guest asked for it', () => {
    const buffer = { duration: 1 } as unknown as AudioBuffer;
    const played: unknown[] = [];
    const audioModule = {
      id: 'audio',
      init: () => undefined,
      decodeAsset: () => Promise.reject(new Error('should not be reached')),
      decodedAsset: (idOrHandle: string | number) => (idOrHandle === 3 ? buffer : undefined),
    };
    harness.services.set('audio', {
      music: { drain: () => undefined },
      play: (args: unknown) => played.push(args),
      stop: () => undefined,
      setListener: () => undefined,
      ended: [],
    });
    const sync = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: (m) => warnings.push(m),
      modules: [audioModule as never],
    });
    sync.playSound(1, 3, undefined, { x: 1, y: 2, z: 3 }, 1, 1, false, 'sfx');
    // No await: the voice exists already.
    expect(played).toHaveLength(1);
    expect((played[0] as { buffer: AudioBuffer }).buffer).toBe(buffer);
  });

  it('routes the HUD payload to the renderer', () => {
    const hud = fakeHud();
    const withHud = createEngineAdapter(harness.engine, { hud, ui: false, warn: () => undefined });
    withHud.setHud('{"text":{"ammo":1}}');
    withHud.setHud(undefined);
    expect(hud.seen).toEqual(['{"text":{"ammo":1}}']);
    expect(withHud.hudModel).toEqual({ text: { ammo: 1 } });
  });

  it("lets the local player's own camera and HUD win over the frame's for that step", () => {
    const hud = fakeHud();
    const page = createEngineAdapter(harness.engine, {
      hud,
      ui: false,
      localPlayer: 2,
      warn: () => undefined,
    });
    const cam = (fovYDeg: number): CameraState => ({
      mode: 'first-person',
      projection: 'perspective',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      target: undefined,
      fovYDeg,
      near: 0.1,
      far: 1000,
      follow: undefined,
      armLength: 0,
      offset: { x: 0, y: 0, z: 0 },
    });
    const frame = (commands: Command[]): FrameOutput => ({
      transforms: new Float32Array(12),
      commands,
      localCommands: [],
      camera: cam(50),
      hud: '{"text":{"frame":1}}',
    });
    page.beginFixedStep();
    applyOutput(
      page,
      frame([
        { tag: 'set-player-camera', val: { player: 2, camera: cam(90) } },
        { tag: 'set-player-hud', val: { player: 2, hud: '{"text":{"mine":1}}' } },
      ]),
    );
    expect(harness.camera.fov).toBe(90);
    expect(hud.seen).toEqual(['{"text":{"mine":1}}']);

    // The next step without the commands falls back to the frame's.
    page.beginFixedStep();
    applyOutput(page, frame([]));
    expect(harness.camera.fov).toBe(50);
    expect(hud.seen.at(-1)).toBe('{"text":{"frame":1}}');
  });

  it('reads `localPlayer` fresh when it is a function, for a seat not known until a room joins', () => {
    // A room page's seat is assigned after `createEngineAdapter` runs, so the
    // option must be able to track it instead of freezing in at 0 (seat
    // 0 happened to match that default and stole the camera gate; any
    // other seat happened to mismatch it and never did).
    let seat = -1; // no seat yet, as before a room's welcome
    const page = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      localPlayer: () => seat,
      warn: () => undefined,
    });
    const cam = (fovYDeg: number): CameraState => ({
      mode: 'first-person',
      projection: 'perspective',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      target: undefined,
      fovYDeg,
      near: 0.1,
      far: 1000,
      follow: undefined,
      armLength: 0,
      offset: { x: 0, y: 0, z: 0 },
    });
    const frame = (commands: Command[]): FrameOutput => ({
      transforms: new Float32Array(12),
      commands,
      localCommands: [],
      camera: cam(50),
      hud: undefined,
    });
    // Before the room assigns a seat, nobody's `set-player-camera` is "mine".
    page.beginFixedStep();
    applyOutput(page, frame([{ tag: 'set-player-camera', val: { player: 0, camera: cam(90) } }]));
    expect(harness.camera.fov).toBe(50);

    // The room assigns seat 1: that player's own camera now wins...
    seat = 1;
    page.beginFixedStep();
    applyOutput(page, frame([{ tag: 'set-player-camera', val: { player: 1, camera: cam(90) } }]));
    expect(harness.camera.fov).toBe(90);

    // ...and seat 0's camera, which an option frozen at the default 0 would
    // have kept matching, no longer does.
    page.beginFixedStep();
    applyOutput(page, frame([{ tag: 'set-player-camera', val: { player: 0, camera: cam(90) } }]));
    expect(harness.camera.fov).toBe(50);
  });

  it('scales simulated time', () => {
    adapter.setTimeScale(0.25);
    expect((harness.engine.ctx.time as unknown as { timeScale: number }).timeScale).toBe(0.25);
  });

  it('starts a load for an asset that is not resident, and queues the event', async () => {
    const withAsset = makeEngine([{ id: 'rock', type: 'gltf' }]);
    const a = createEngineAdapter(withAsset.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    a.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    expect(withAsset.loads).toEqual(['rock']);
    // The placeholder is up immediately, before the bytes exist.
    expect(withAsset.engine.graph.get(1)?.children).toHaveLength(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(a.events[0]).toEqual({ tag: 'asset-loaded', val: { asset: 1, name: 'rock' } });
  });

  it('clones the loaded glTF scene', () => {
    const loaded = { scene: new Scene() };
    loaded.scene.name = 'rock-scene';
    const withAsset = makeEngine([{ id: 'rock', type: 'gltf', loaded }]);
    const a = createEngineAdapter(withAsset.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    a.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    const child = withAsset.engine.graph.get(1)?.children[0];
    expect(child?.name).toBe('rock-scene');
    expect(child).not.toBe(loaded.scene);
  });
});

describe('createEngineHost', () => {
  it('reports the entity behind a raycast hit', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    physics.raycast = () => ({ body: 5, px: 1, py: 2, pz: 3, nx: 0, ny: 1, nz: 0, distance: 4 });
    harness.services.set('physics', physics);

    adapter.spawn(9, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    adapter.addBody(addBodyCmd({ body: 5, entity: 9 }));

    const host = createEngineHost(harness.engine, adapter, { seed: 7 });
    const hit = host.raycast({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 100, {
      layers: { enemy: true },
      solidOnly: true,
    });
    expect(hit?.entity).toBe(9);
    expect(hit?.distance).toBe(4);
    expect(host.seed()).toBe(7);
  });

  it('re-casts past an excluded entity', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    let call = 0;
    physics.raycast = () => {
      call += 1;
      return call === 1
        ? { body: 1, px: 0, py: 0, pz: -1, nx: 0, ny: 0, nz: 1, distance: 1 }
        : { body: 2, px: 0, py: 0, pz: -6, nx: 0, ny: 0, nz: 1, distance: 5 };
    };
    harness.services.set('physics', physics);

    for (const [entity, body] of [
      [1, 1],
      [2, 2],
    ]) {
      adapter.spawn(entity, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      adapter.addBody(addBodyCmd({ body, entity }));
    }

    const host = createEngineHost(harness.engine, adapter);
    const hit = host.raycast({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 100, {
      layers: { enemy: true },
      solidOnly: true,
      excludeEntity: 1,
    });
    expect(hit?.entity).toBe(2);
    // Distance accumulates across the retry: 1 + epsilon + 5.
    expect(hit?.distance).toBeCloseTo(6, 2);
  });

  it('pools batch hits and overlap hits: valid until the next call', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    physics.raycast = () => ({ body: 5, px: 1, py: 2, pz: 3, nx: 0, ny: 1, nz: 0, distance: 4 });
    harness.services.set('physics', physics);
    const host = createEngineHost(harness.engine, adapter);

    const filter = { layers: { enemy: true }, solidOnly: true } as const;
    const rays = [
      { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 }, maxDistance: 10, filter },
      { origin: { x: 1, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 }, maxDistance: 10, filter },
    ];
    const first = host.raycastBatch(rays);
    expect(first).toHaveLength(2);
    // Each ray gets its own slot, not one shared record read twice.
    expect(first[0]).not.toBe(first[1]);
    expect(first[0]?.distance).toBe(4);

    // Parity with `raycast`: the guest may scribble on what it is handed, and
    // the next call hands the same objects back, rewritten.
    const scribbled = first[0];
    if (scribbled) scribbled.distance = -1;
    const second = host.raycastBatch(rays);
    expect(second[0]).toBe(scribbled);
    expect(second[0]?.distance).toBe(4);
    expect(second).toBe(first);
  });

  it('pools overlap-sphere results the same way', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    physics.overlapSphereInto = (_c: unknown, _r: unknown, _m: unknown, out: Uint32Array) => {
      out[0] = 5;
      out[1] = 6;
      return 2;
    };
    harness.services.set('physics', physics);
    const host = createEngineHost(harness.engine, adapter);

    const filter = { layers: { enemy: true }, solidOnly: true } as const;
    const first = host.overlapSphere({ x: 0, y: 0, z: 0 }, 3, filter, 8);
    expect(first.map((h) => h.body)).toEqual([5, 6]);
    first[0].body = 999;
    const second = host.overlapSphere({ x: 0, y: 0, z: 0 }, 3, filter, 8);
    expect(second[0].body).toBe(5);
    expect(second).toBe(first);
  });

  it('resolves manifest ids and describes them', () => {
    const harness = makeEngine([{ id: 'env.arena', type: 'splat', loaded: {} }]);
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const host = createEngineHost(harness.engine, adapter);
    const handle = host.resolveId('env.arena');
    expect(handle).toBe(1);
    expect(host.describe(1)).toMatchObject({ name: 'env.arena', kind: 'splat', ready: true });
    expect(host.resolveId('nope')).toBe(0);
  });
});

/**
 * A sandbox that returns a scripted frame.
 *
 * @param out What `tick` returns.
 * @returns The fake sandbox plus its recorded inputs.
 */
function fakeSandbox(out: FrameOutput): Sandbox & { inputs: HostFrameInput[]; inits: number } {
  const inputs: HostFrameInput[] = [];
  let inits = 0;
  return {
    mode: 'direct',
    get inputs() {
      return inputs;
    },
    get inits() {
      return inits;
    },
    init() {
      inits += 1;
    },
    tick(input: HostFrameInput) {
      inputs.push(input);
      return out;
    },
    shutdown() {
      /* nothing to release */
    },
    snapshot: () => new Uint8Array(0),
    restore: () => undefined,
    dead: false,
    error: null,
  } as unknown as Sandbox & { inputs: HostFrameInput[]; inits: number };
}

describe('createHostLoop', () => {
  /**
   * An empty, valid frame output.
   *
   * @returns The output.
   */
  function emptyOut(): FrameOutput {
    return {
      transforms: new Float32Array(12),
      localCommands: [],
      commands: [],
      camera: cameraState(),
      hud: undefined,
    };
  }

  it('the host can resume a paused game without a guest tick', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
    const sandbox = fakeSandbox(emptyOut());
    const tick = vi.spyOn(sandbox, 'tick');
    const loop = createHostLoop(harness.engine, sandbox, adapter, {
      init: false,
      playtest: false,
      editor: false,
    });
    void loop.init(harness.engine.ctx);
    adapter.pausePush('menu');
    adapter.pausePush('cutscene');
    loop.pause.pop('menu');
    expect(harness.engine.ctx.time.timeScale).toBe(0);
    loop.pause.pop('cutscene');
    expect(harness.engine.ctx.time.timeScale).toBe(1);
    expect(tick).not.toHaveBeenCalled();
    loop.dispose();
  });

  it('dispatches gameable:ready once after the first presented frame', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
    const loop = createHostLoop(harness.engine, fakeSandbox(emptyOut()), adapter, {
      init: false,
      playtest: false,
      editor: false,
    });
    const target = new EventTarget();
    const ready = vi.fn();
    target.addEventListener('gameable:ready', ready);
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('dispatchEvent', target.dispatchEvent.bind(target));
    try {
      void loop.init(harness.engine.ctx);
      loop.update?.(1 / 60, 0);
      expect(ready).not.toHaveBeenCalled();
      const frame = { frame: 1, dtReal: 1 / 60, alpha: 0, substeps: 1 };
      harness.emit('engine:frame', frame);
      expect(ready).toHaveBeenCalledTimes(1);
      harness.emit('engine:frame', frame);
      harness.emit('engine:frame', frame);
      expect(ready).toHaveBeenCalledTimes(1);
      // Starting the same loop again must not signal another readiness.
      void loop.init(harness.engine.ctx);
      harness.emit('engine:frame', frame);
      expect(ready).toHaveBeenCalledTimes(1);
    } finally {
      loop.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('does not dispatch readiness without a window or Event', () => {
    const dispatch = vi.fn();
    vi.stubGlobal('dispatchEvent', dispatch);
    try {
      for (const missing of ['window', 'Event']) {
        vi.stubGlobal('window', globalThis);
        vi.stubGlobal(missing, undefined);
        const harness = makeEngine();
        const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
        const loop = createHostLoop(harness.engine, fakeSandbox(emptyOut()), adapter, {
          init: false,
          playtest: false,
          editor: false,
        });
        void loop.init(harness.engine.ctx);
        expect(() => {
          harness.emit('engine:frame', {});
        }).not.toThrow();
        loop.dispose();
      }
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('initialises the sandbox with the engine configuration', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { seed: 3n });
    void loop.init(harness.engine.ctx);
    expect(sandbox.inits).toBe(1);
  });

  it('ticks the guest once per fixed step and advances the frame counter', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox(emptyOut());
    // The encoder deliberately reuses one record, so sample it during the tick.
    const seen: { frame: bigint; elapsed: number }[] = [];
    const original = sandbox.tick.bind(sandbox);
    sandbox.tick = (input: HostFrameInput) => {
      seen.push({ frame: input.frame, elapsed: input.elapsed });
      return original(input);
    };

    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);
    loop.fixedUpdate?.(1 / 60);
    loop.fixedUpdate?.(1 / 60);
    expect(seen).toHaveLength(2);
    expect(seen[0].frame).toBe(0n);
    expect(seen[1].frame).toBe(1n);
    expect(seen[1].elapsed).toBeCloseTo(2 / 60);
  });

  it('reports the guest dying exactly once', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox(emptyOut()) as Sandbox & { dead: boolean };
    const onDead = vi.fn();
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false, onDead });
    void loop.init(harness.engine.ctx);
    loop.fixedUpdate?.(1 / 60);
    (sandbox as unknown as { dead: boolean }).dead = true;
    loop.fixedUpdate?.(1 / 60);
    loop.fixedUpdate?.(1 / 60);
    expect(onDead).toHaveBeenCalledTimes(1);
  });

  it('forwards gamepads to the guest', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const pad = {
      index: 0,
      connected: true,
      buttons: 0b101,
      pressed: 0b100,
      released: 0,
      axes: new Float32Array([0.5, -0.25, 0, 0, 0, 0]),
    };
    harness.services.set('input', {
      state: {
        keysDown: new Uint32Array(8),
        keysPressed: new Uint32Array(8),
        keysReleased: new Uint32Array(8),
        mods: 0,
        mouse: {
          x: 0,
          y: 0,
          dx: 0,
          dy: 0,
          wheel: 0,
          buttons: 0,
          pressed: 0,
          released: 0,
          locked: false,
        },
        gamepads: [pad],
        focused: true,
      },
      consume: () => undefined,
    });

    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[0].input.gamepads).toHaveLength(1);
    expect(sandbox.inputs[0].input.gamepads[0].buttons).toBe(0b101);
    expect(sandbox.inputs[0].input.gamepads[0].axes[0]).toBeCloseTo(0.5);
  });

  it('sends the initial CSS viewport on tick zero and no resize on a quiet second tick', () => {
    const harness = makeEngine();
    Object.assign(harness.engine.renderer.domElement, {
      width: 1600,
      height: 800,
      clientWidth: 800,
      clientHeight: 400,
    });
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter);
    void loop.init(harness.engine.ctx);
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[0].events).toEqual([
      { tag: 'resized', val: { width: 800, height: 400, devicePixelRatio: 2 } },
    ]);
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[1].events).toEqual([]);
  });

  it('turns engine:resize into a resized event on the next tick', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);

    harness.emit('engine:resize', { width: 1280, height: 720 });
    // A drag fires the observer many times per step; the guest sees one event.
    harness.emit('engine:resize', { width: 1281, height: 721 });
    loop.fixedUpdate?.(1 / 60);

    const events = sandbox.inputs[0].events;
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      tag: 'resized',
      val: { width: 1281, height: 721, devicePixelRatio: 2 },
    });

    // The queue is drained, so a quiet step carries nothing.
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[1].events).toEqual([]);
  });

  it('reuses one event buffer rather than slicing the queue every step', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);

    adapter.events.push({ tag: 'asset-loaded', val: { asset: 1, name: 'a' } });
    loop.fixedUpdate?.(1 / 60);
    const firstBuffer = sandbox.inputs[0].events;
    expect(firstBuffer).toHaveLength(2);
    expect(firstBuffer[0].tag).toBe('resized');

    adapter.events.push({ tag: 'asset-loaded', val: { asset: 2, name: 'b' } });
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[1].events).toBe(firstBuffer);
    expect(sandbox.inputs[1].events[0]).toEqual({
      tag: 'asset-loaded',
      val: { asset: 2, name: 'b' },
    });
  });

  it('memoises the contact view per count', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    let contactCount = 1;
    physics.drainContacts = (out: Record<string, unknown>[]) => {
      for (let i = 0; i < contactCount; i += 1) {
        out[i] ??= {};
        Object.assign(out[i], {
          a: i + 1,
          b: 99,
          phase: 'begin',
          px: 0,
          py: 0,
          pz: 0,
          nx: 0,
          ny: 1,
          nz: 0,
          impulse: i,
        });
      }
      return contactCount;
    };
    harness.services.set('physics', physics);

    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);
    loop.fixedUpdate?.(1 / 60);
    const one = sandbox.inputs[0].contacts;
    contactCount = 2;
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[1].contacts).not.toBe(one);
    expect(sandbox.inputs[1].contacts).toHaveLength(2);
    contactCount = 1;
    loop.fixedUpdate?.(1 / 60);
    // Back to one contact: the very same view, not a fresh slice.
    expect(sandbox.inputs[2].contacts).toBe(one);
  });

  it('sizes the body buffer before reading, so growth never reads twice', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    let reads = 0;
    let rows = 40;
    physics.movingBodyCount = rows;
    physics.readBodies = (out: Float32Array) => {
      reads += 1;
      expect(out.length).toBeGreaterThanOrEqual(rows * 15);
      return rows;
    };
    harness.services.set('physics', physics);

    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false, maxBodies: 8 });
    void loop.init(harness.engine.ctx);
    // The rows arrive on the event now: physics runs after the game module.
    harness.emit('physics:stepped', { dt: 1 / 60, movingBodyCount: rows, contacts: 0 });
    loop.fixedUpdate?.(1 / 60);
    expect(reads).toBe(1);
    expect(sandbox.inputs[0].bodies).toHaveLength(40 * 15);

    rows = 500;
    physics.movingBodyCount = rows;
    harness.emit('physics:stepped', { dt: 1 / 60, movingBodyCount: rows, contacts: 0 });
    loop.fixedUpdate?.(1 / 60);
    expect(reads).toBe(2);
    expect(sandbox.inputs[1].bodies).toHaveLength(500 * 15);
  });

  it('ticks the guest before physics, so its commands land in the same step', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const order: string[] = [];
    const physics = fakePhysics();
    physics.movingBodyCount = 1;
    physics.readBodies = (out: Float32Array) => {
      order.push('readBodies');
      out[0] = 1;
      out[7] = 1;
      return 1;
    };
    physics.moveCharacter = () => {
      order.push('moveCharacter');
    };
    harness.services.set('physics', physics);

    const out: FrameOutput = {
      transforms: new Float32Array(12),
      localCommands: [],
      commands: [
        {
          tag: 'move-character',
          val: {
            body: 1,
            desiredVelocity: { x: 1, y: 0, z: 0 },
            jump: false,
            crouch: false,
            maxSlopeDeg: 45,
          },
        },
      ],
      camera: cameraState(),
      hud: undefined,
    };
    const sandbox = fakeSandbox(out);
    const original = sandbox.tick.bind(sandbox);
    sandbox.tick = (input) => {
      order.push('tick');
      return original(input);
    };
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);

    // The module registry sorts by `order`: input (-100), game (-50), physics
    // (0). This is that step, in that order.
    expect(loop.order).toBeLessThan(0);
    loop.fixedUpdate?.(1 / 60);
    harness.emit('physics:stepped', { dt: 1 / 60, movingBodyCount: 1, contacts: 0 });

    // The guest ran, its command reached physics, and only then did the step's
    // rows come back — so the move is simulated by the step it was asked in.
    expect(order).toEqual(['tick', 'moveCharacter', 'readBodies']);
  });

  it('writes body rows into the transform store without the guest carrying them', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    physics.movingBodyCount = 1;
    physics.readBodies = (rows: Float32Array) => {
      rows[0] = 7; // body id
      rows[1] = 2; // x
      rows[2] = 3; // y
      rows[3] = 4; // z
      rows[4] = 0;
      rows[5] = 0.7071068;
      rows[6] = 0;
      rows[7] = 0.7071068;
      return 1;
    };
    harness.services.set('physics', physics);

    const sandbox = fakeSandbox(emptyOut());
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);

    // An entity with a non-unit scale, driven by body 7.
    adapter.spawn(
      5,
      undefined,
      { x: 0, y: 0, z: 0 },
      IDENTITY,
      { x: 2, y: 2, z: 2 },
      { visible: true },
    );
    adapter.addBody(addBodyCmd({ body: 7, entity: 5 }));

    harness.emit('physics:stepped', { dt: 1 / 60, movingBodyCount: 1, contacts: 0 });

    const position = adapter.transforms.getPosition(5, [0, 0, 0]);
    const rotation = adapter.transforms.getQuaternion(5, [0, 0, 0, 0]);
    expect([...position]).toEqual([2, 3, 4]);
    expect(rotation[3]).toBeCloseTo(0.7071068, 5);

    // The scale is the guest's to own, and nothing touched it.
    adapter.update(1 / 60, 1);
    const object = harness.scene.getObjectByName('entity:5');
    expect(object?.scale.x).toBe(2);
    expect(object?.position.y).toBeCloseTo(3, 5);

    // And the guest still receives the row, one step old, as `bodies`.
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs[0].bodies).toHaveLength(15);
    expect(sandbox.inputs[0].bodies[2]).toBeCloseTo(3, 5);
  });

  it('preserves explicitly authored facing through physics without overriding its position', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    harness.services.set('physics', fakePhysics());
    adapter.spawn(1, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    adapter.addBody(addBodyCmd({ body: 7, entity: 1, kind: 'character' }));
    const rows = new Float32Array([7, 2, 3, 4, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
    adapter.beginFixedStep();
    // ROTATION only: turn the model by 180 degrees while the capsule moves.
    adapter.applyTransforms(new Float32Array([1, 2, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1]), 1);
    adapter.applyBodyRows(rows, 1);
    expect([...adapter.transforms.getPosition(1, [0, 0, 0])]).toEqual([2, 3, 4]);
    expect([...adapter.transforms.getQuaternion(1, [0, 0, 0, 0])]).toEqual([0, 1, 0, 0]);
    adapter.update(1 / 60, 1);
    expect(harness.scene.getObjectByName('entity:1')?.quaternion.y).toBe(1);
    // An ordinary physics rotation wins again on a step without guest intent.
    adapter.beginFixedStep();
    adapter.applyBodyRows(rows, 1);
    expect([...adapter.transforms.getQuaternion(1, [0, 0, 0, 0])]).toEqual([0, 0, 0, 1]);
    adapter.dispose();
  });

  it('does not apply the frame a dying guest returned', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const sandbox = fakeSandbox({
      transforms: new Float32Array(12),
      localCommands: [],
      commands: [],
      camera: cameraState({ fovYDeg: 33 }),
      hud: undefined,
    });
    const loop = createHostLoop(harness.engine, sandbox, adapter, {
      init: false,
      onDead: () => undefined,
    });
    void loop.init(harness.engine.ctx);
    (sandbox as unknown as { dead: boolean }).dead = true;
    loop.fixedUpdate?.(1 / 60);
    // The last live frame is still on screen; the inert frame never landed.
    expect(harness.camera.fov).not.toBe(33);
  });

  it('allocates nothing per fixed step once it is warm', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const physics = fakePhysics();
    harness.services.set('physics', physics);
    harness.services.set('audio', {
      music: { drain: () => undefined },
      play: () => undefined,
      stop: () => undefined,
      setListener: () => undefined,
      ended: [],
    });
    for (const entity of [1, 2, 3]) spawnAt(adapter, entity, { x: 0, y: 0, z: 0 });

    // One frame output, reused exactly as the guest reuses its own pools.
    const transforms = new Float32Array(3 * 12);
    for (let i = 0; i < 3; i += 1) {
      transforms[i * 12] = i + 1;
      transforms[i * 12 + 1] = 1; // POSITION
      transforms[i * 12 + 8] = 1; // qw
      transforms[i * 12 + 9] = 1;
      transforms[i * 12 + 10] = 1;
      transforms[i * 12 + 11] = 1;
    }
    const out: FrameOutput = {
      transforms,
      localCommands: [],
      commands: [
        {
          tag: 'move-character',
          val: {
            body: 1,
            desiredVelocity: { x: 1, y: 0, z: 0 },
            jump: false,
            crouch: false,
            maxSlopeDeg: 45,
          },
        },
        {
          tag: 'set-listener',
          val: {
            position: { x: 0, y: 1.7, z: 0 },
            rotation: IDENTITY,
            velocity: { x: 0, y: 0, z: 0 },
          },
        },
      ],
      camera: cameraState(),
      hud: undefined,
    };
    const sandbox = fakeSandbox(out);
    const loop = createHostLoop(harness.engine, sandbox, adapter, { init: false });
    void loop.init(harness.engine.ctx);

    /**
     * One representative fixed step, with entities that keep moving so the
     * transform store never settles into its early-out.
     *
     * @param tick The step number, used to vary the positions.
     * @returns Nothing.
     */
    const step = (tick: number): void => {
      for (let i = 0; i < 3; i += 1) transforms[i * 12 + 2] = tick * 0.01 + i;
      loop.fixedUpdate?.(1 / 60);
      adapter.update(1 / 60, 0.5);
      // The fake sandbox keeps every input it is handed; the real one does not.
      sandbox.inputs.length = 0;
      // Nor does the fake physics keep a copy of every `moveCharacter`: that
      // record alone retained ~190 bytes a step.
      physics.calls.length = 0;
    };

    // Warm up. The settling is longer than it looks: measured
    // with this test let run on for 24 windows of 1,500 steps (40 runs on two
    // trees), gains and give-backs of 140-200 KB run through steps 3,500 to
    // 15,500, about half the runs show one more pair (+162,816, then
    // -161,896) in steps 24,500-27,500, and after step 27,500 no window
    // moves more than 1 KB in any run. With a warm-up of 3,500 steps two of
    // the first three windows caught a gain in 7 of those 40 runs (median
    // 139-151 KB against the 128 KB bound), so the measured windows start
    // after step 30,000.
    for (let tick = 0; tick < 30000; tick += 1) step(tick);

    // Then three back-to-back windows of 1,500 steps, and the middle one of
    // the three readings is what counts. The settling occasionally lands
    // late: about one run in four, the first window retained ~145-170 KB and
    // the second gave ~145 KB back (observed: 170,288 then -144,176, then
    // 216), while settled windows held 0.2-7 KB. That one-off moves at most
    // one reading up and one down, so the median skips it; a real leak is in
    // every window and moves the median too. Not the minimum: the give-back
    // window is negative and would hide a leak.
    const retained: number[] = [];
    let tick = 30000;
    let previous = retainedHeap();
    for (let window = 0; window < 3; window += 1) {
      for (const end = tick + 1500; tick < end; tick += 1) step(tick);
      const now = retainedHeap();
      retained.push(now - previous);
      previous = now;
    }

    // Every reading follows a real collection, so only retained bytes count.
    // A settled window retains under 10 KB; 128 KB catches anything keeping
    // ~90 bytes a step.
    const median = [...retained].sort((a, b) => a - b)[1];
    expect(median, `retained per window: ${retained.join(', ')}`).toBeLessThan(128 * 1024);
  }, 30_000);

  it('is a module the engine can register', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    const loop: EngineModule = createHostLoop(harness.engine, fakeSandbox(emptyOut()), adapter, {
      init: false,
    });
    expect(loop.id).toBe('game');
    // After input (-100), before physics (0).
    expect(loop.order).toBe(-50);
  });
});

describe('setTransformFromHost', () => {
  it('writes only the lanes the flags name, snaps on TELEPORT and shows on VISIBLE', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    adapter.spawn(
      4,
      undefined,
      { x: 0, y: 0, z: 0 },
      IDENTITY,
      { x: 2, y: 2, z: 2 },
      { visible: false },
    );
    const position = new Float32Array([1, 2, 3]);
    const rotation = new Float32Array([0, 1, 0, 0]);
    const scale = new Float32Array([9, 9, 9]);
    adapter.beginFixedStep();
    // POSITION | ROTATION: the scale lane is junk from another row and must not land.
    adapter.setTransformFromHost(4, 1 | 2, position, rotation, scale);
    expect([...adapter.transforms.getPosition(4, [0, 0, 0])]).toEqual([1, 2, 3]);
    expect([...adapter.transforms.getQuaternion(4, [0, 0, 0, 0])]).toEqual([0, 1, 0, 0]);
    adapter.update(1 / 60, 1);
    const root = harness.scene.getObjectByName('entity:4');
    expect(root?.scale.x).toBe(2);
    expect(root?.visible).toBe(false);
    // Interpolated from the step's start: half way at alpha 0.5.
    adapter.beginFixedStep();
    position[0] = 3;
    adapter.setTransformFromHost(4, 1, position, rotation, scale);
    adapter.update(1 / 60, 0.5);
    expect(root?.position.x).toBeCloseTo(2, 5);
    // TELEPORT snaps; VISIBLE shows; SCALE lands.
    adapter.beginFixedStep();
    position[0] = 10;
    adapter.setTransformFromHost(4, 1 | 4 | 8 | 16, position, rotation, scale);
    adapter.update(1 / 60, 0.5);
    expect(root?.position.x).toBe(10);
    expect(root?.scale.x).toBe(9);
    expect(root?.visible).toBe(true);
    // An entity the adapter does not know is ignored.
    adapter.setTransformFromHost(77, 1, position, rotation, scale);
    expect(adapter.transforms.has(77)).toBe(false);
    adapter.dispose();
  });
});

describe('setTransformFromHost and the first-person camera', () => {
  it('never shows the entity the first-person camera is inside', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    adapter.spawn(6, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
    adapter.setCamera(cameraState({ mode: 'first-person', follow: 6 }));
    const root = harness.scene.getObjectByName('entity:6');
    expect(root?.visible).toBe(false);
    const lanes = new Float32Array(4);
    adapter.setTransformFromHost(6, 8, lanes, lanes, lanes); // VISIBLE
    expect(root?.visible).toBe(false);
    adapter.dispose();
  });
});

it('forwards joint creation and motor units, and drops unknown body references once', () => {
  const h = makeEngine();
  const calls: unknown[][] = [];
  const physics = fakePhysics();
  physics.addJoint = (args: unknown) => {
    calls.push(['add', structuredClone(args)]);
    return true;
  };
  physics.removeJoint = (id: number) => {
    calls.push(['remove', id]);
    return true;
  };
  physics.setJointMotor = (...args: unknown[]) => {
    calls.push(['motor', ...args]);
    return true;
  };
  h.services.set('physics', physics);
  const warnings: string[] = [];
  const adapter = createEngineAdapter(h.engine, {
    hud: false,
    warn: (message) => warnings.push(message),
  });
  adapter.addBody({
    body: 2,
    entity: 5,
    kind: 'dynamic',
    shape: { kind: 'box', halfExtents: ONE },
    position: ONE,
    rotation: IDENTITY,
    mass: 1,
    friction: 0.5,
    restitution: 0,
    linearDamping: 0,
    angularDamping: 0,
    layer: {},
    mask: {},
    flags: {},
  });
  const args = {
    joint: 8,
    kind: 'distance' as const,
    bodyA: 2,
    anchor: ONE,
    anchorB: { x: 4, y: 5, z: 6 },
    axis: ONE,
    limitMin: 1,
    limitMax: 2,
    maxFriction: 0,
    axes: [],
  };
  adapter.addJoint(args);
  adapter.setJointMotor({ joint: 8, axis: 0, mode: 'velocity', target: 2, maxForce: 9 });
  adapter.removeJoint(8);
  expect(calls).toEqual([
    [
      'add',
      {
        id: 8,
        kind: 'distance',
        bodyA: 2,
        bodyB: null,
        anchor: [1, 1, 1],
        anchorB: [4, 5, 6],
        axis: [1, 1, 1],
        min: 1,
        max: 2,
        spring: undefined,
        maxFriction: 0,
        axes: [],
      },
    ],
    ['motor', 8, 0, 'velocity', 2, 9],
    ['remove', 8],
  ]);
  warnings.length = 0;
  adapter.addJoint({ ...args, bodyA: 999 });
  adapter.addJoint({ ...args, bodyB: 999 });
  expect(calls).toHaveLength(3);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain('unknown body');
  adapter.dispose();
});

/** Minimal DOM for exercising the adapter's default retained UI. */
class UiTestElement {
  className = '';
  textContent: string | null = null;
  value = '';
  children: UiTestElement[] = [];
  parent: UiTestElement | null = null;
  declarations = new Map<string, string>();
  attributes = new Map<string, string>();
  listeners = new Map<string, EventListener>();
  style = {
    setProperty: (name: string, value: string): void => {
      this.declarations.set(name, value);
    },
  };
  append(...nodes: unknown[]): void {
    for (const node of nodes) {
      const child = node as UiTestElement;
      child.remove();
      child.parent = this;
      this.children.push(child);
    }
  }
  insertBefore(node: unknown, before: unknown): unknown {
    const child = node as UiTestElement;
    child.remove();
    child.parent = this;
    this.children.splice(this.children.indexOf(before as UiTestElement), 0, child);
    return child;
  }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: EventListener): void {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: string): void {
    this.listeners.delete(type);
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 800, bottom: 600 };
  }
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  focus(): void {}
}

/**
 * Install a tiny document for the duration of one adapter assertion.
 *
 * @param run Assertion that uses the default UI document.
 */
function withUiDocument(run: (container: UiTestElement) => void): void {
  const body = new UiTestElement();
  vi.stubGlobal('document', { body, createElement: () => new UiTestElement() });
  try {
    run(body);
  } finally {
    vi.unstubAllGlobals();
  }
}

const UI_PLAY = '{"nodes":[{"type":"button","id":"play","text":"Play"}]}';

describe('the adapter UI', () => {
  it('renders setUi above the HUD in its container, independently of player HUD ownership', () => {
    withUiDocument((container) => {
      const { engine } = makeEngine();
      const page = createEngineAdapter(engine, { hudContainer: container, localPlayer: 2 });
      page.setPlayerHud(2, '{"message":"Authority"}');
      page.setUi(UI_PLAY);
      page.setUi(undefined);
      expect(container.children.map((child) => child.className)).toEqual(['aos-hud', 'aos-ui']);
      expect((page.ui?.element as UiTestElement).children[0].textContent).toBe('Play');
      expect(page.uiModel).toEqual(JSON.parse(UI_PLAY));
      page.dispose();
    });
  });

  it('routes action metadata to input even with the UI renderer disabled', () => {
    const { engine, services } = makeEngine();
    const bindTouchActions = vi.fn();
    services.set('input', { bindTouchActions });
    const page = createEngineAdapter(engine, { hud: false, ui: false });
    const buttons = [{ label: 'FIRE', key: 'TouchButton0' }];
    page.setUi(JSON.stringify({ inputActions: buttons }));
    expect(bindTouchActions).toHaveBeenCalledWith(buttons);
    page.setUi(undefined);
    expect(bindTouchActions).toHaveBeenCalledTimes(1);
    page.dispose();
  });

  it('queues a DOM click for the next guest tick', () => {
    withUiDocument(() => {
      const { engine } = makeEngine();
      const page = createEngineAdapter(engine, { hud: false });
      page.setUi(UI_PLAY);
      const button = (page.ui?.element as UiTestElement).children[0];
      button.listeners.get('click')?.({
        type: 'click',
        clientX: 12,
        clientY: 34,
        detail: 1,
        stopPropagation() {},
      } as unknown as Event);
      const sandbox = fakeSandbox({
        transforms: new Float32Array(12),
        commands: [],
        localCommands: [],
        camera: cameraState(),
      });
      const loop = createHostLoop(engine, sandbox, page, { init: false });
      void loop.init(engine.ctx);
      loop.fixedUpdate?.(1 / 60);
      expect(sandbox.inputs[0].events).toContainEqual({
        tag: 'ui',
        val: { kind: 'click', id: 'play', target: '', value: '', x: 12, y: 34 },
      });
      expect(page.events).toEqual([]);
      page.dispose();
    });
  });

  it('can disable UI without creating DOM', () => {
    const page = createEngineAdapter(makeEngine().engine, { hud: false, ui: false });
    page.setUi(UI_PLAY);
    expect(page.ui).toBeNull();
    expect(page.uiModel).toBeNull();
    page.dispose();
  });

  it('disposes UI nodes and listeners with the HUD', () => {
    withUiDocument((container) => {
      const page = createEngineAdapter(makeEngine().engine);
      page.setUi(UI_PLAY);
      const button = (page.ui?.element as UiTestElement).children[0];
      page.dispose();
      expect(container.children).toEqual([]);
      expect(button.listeners.size).toBe(0);
      expect(page.uiModel).toBeNull();
    });
  });

  it('projects interpolated world positions and offsets in CSS pixels with one projector', () => {
    withUiDocument(() => {
      const { engine, camera } = makeEngine();
      Object.assign(engine.renderer.domElement, { clientWidth: 800, clientHeight: 600 });
      camera.position.set(0, 0, 5);
      camera.lookAt(0, 0, 0);
      const page = createEngineAdapter(engine, { hud: false });
      page.spawn(2, undefined, { x: 2, y: 0, z: 0 }, IDENTITY, ONE, { visible: true });
      page.spawn(1, undefined, { x: -2, y: 0, z: 0 }, IDENTITY, ONE, { visible: true, parent: 2 });
      page.setUi(
        '{"nodes":[{"type":"text","text":"Label","anchor":{"entity":1,"offset":[0,1,0]}},{"type":"text","text":"Fixed","anchor":{"position":[0,0,0]}},{"type":"text","text":"Missing","anchor":{"entity":99}}]}',
      );
      const place = vi.spyOn(page.ui!, 'place');
      page.update(1 / 60, 1);
      const elements = (page.ui?.element as UiTestElement).children;
      expect(elements[0].declarations.get('left')).toBe('400px');
      expect(Number.parseFloat(elements[0].declarations.get('top')!)).toBeLessThan(300);
      expect(elements[1].declarations.get('top')).toBe('300px');
      expect(elements[2].declarations.get('display')).toBe('none');
      page.update(1 / 60, 1);
      expect(place.mock.calls[0][0]).toBe(place.mock.calls[1][0]);
      page.despawn(1);
      page.update(1 / 60, 1);
      expect(elements[0].declarations.get('display')).toBe('none');
      page.dispose();
    });
  });
});

describe('audio assets loaded on first play', () => {
  it.each(['plain', 'position', 'entity', 'beat', 'stems'] as const)(
    'loads, decodes and plays %s audio, then plays cached audio synchronously',
    async (path) => {
      const { engine, services } = makeEngine();
      const bytes = new ArrayBuffer(16);
      let finishLoad!: (bytes: ArrayBuffer) => void;
      const load = vi.fn(
        () =>
          new Promise<ArrayBuffer>((resolve) => {
            finishLoad = resolve;
          }),
      );
      const assets = createAssetRegistry({
        manifest: {
          version: 1,
          baseUrl: '/assets/',
          assets: [{ id: 'sfx.waka', type: 'audio', src: 'waka.mp3' }],
        },
        loaders: { audio: load },
      });
      Object.assign(engine.assets, assets);
      const fake = createFakeAudioContext();
      const mod = audio({ context: asAudioContext(fake), unlockTarget: new EventTarget() });
      const service = mod.init({ ...engine.ctx, assets });
      services.set('audio', service);
      const play = vi.spyOn(service, 'play');
      const musicPlay = vi.spyOn(service.music, 'play');
      const warnings: string[] = [];
      const adapter = createEngineAdapter(engine, {
        hud: false,
        modules: [mod],
        warn: (message) => warnings.push(message),
      });
      adapter.spawn(7, undefined, { x: 3, y: 4, z: 5 }, IDENTITY, ONE, { visible: true });
      const position = { x: 3, y: 4, z: 5 };
      const issuePlay = (sound: number): void => {
        if (path === 'stems') {
          adapter.playMusic({
            tracks: [],
            stems: [1],
            stemGains: [1],
            bpm: 120,
            beatsPerBar: 4,
            firstBeat: 0,
            fadeMs: 0,
            start: 'now',
            looping: true,
            volume: 0.5,
          });
        } else if (path === 'beat') {
          adapter.playSoundOnBeat({
            sound,
            asset: 1,
            quantize: 'beat',
            subdivision: 1,
            volume: 0.5,
            bus: 'sfx',
          });
        } else {
          adapter.playSound(
            sound,
            1,
            path === 'entity' ? 7 : undefined,
            path === 'position' ? position : undefined,
            0.5,
            1,
            false,
            'sfx',
          );
        }
      };
      try {
        expect(assets.get(1)).toBeUndefined();
        issuePlay(10);
        position.x = 99;
        expect(play).not.toHaveBeenCalled();
        expect(musicPlay).not.toHaveBeenCalled();
        expect(load).toHaveBeenCalledTimes(1);
        finishLoad(bytes);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        expect(fake.decodeCalls).toEqual([bytes]);
        const buffer = mod.decodedAsset('sfx.waka');
        expect(buffer).toBeDefined();
        if (path === 'stems') {
          expect(musicPlay).toHaveBeenCalledWith(expect.objectContaining({ stems: [buffer] }));
        } else {
          expect(play).toHaveBeenCalledWith(
            expect.objectContaining({
              id: 10,
              buffer,
              volume: 0.5,
              ...(path === 'position' || path === 'entity' ? { pos: [3, 4, 5] } : {}),
            }),
          );
        }
        const playback = path === 'stems' ? musicPlay : play;
        expect(playback).toHaveBeenCalledTimes(1);
        issuePlay(11);
        expect(playback).toHaveBeenCalledTimes(2);
        expect(load).toHaveBeenCalledTimes(1);
        expect(fake.decodeCalls).toHaveLength(1);
        expect(warnings.filter((message) => message.includes('failed to decode'))).toEqual([]);
      } finally {
        adapter.dispose();
        mod.dispose();
      }
    },
  );
});

describe('music and audio contract mapping', () => {
  function setup(ready = true) {
    const harness = makeEngine([
      { id: 'theme', type: 'audio', url: '/theme.ogg' },
      { id: 'bass', type: 'audio', url: '/bass.ogg' },
    ]);
    const music = {
      play: vi.fn(),
      stop: vi.fn(),
      setLayer: vi.fn(),
      nextGridTime: vi.fn((): number | undefined => 12.5),
    };
    const audio = { music, play: vi.fn(), stop: vi.fn(), setBusFx: vi.fn(), setOcclusion: vi.fn() };
    harness.services.set('audio', audio);
    const buffer = {} as AudioBuffer;
    const pending: ((buffer: AudioBuffer) => void)[] = [];
    const decoder = {
      id: 'audio',
      decodedAsset: vi.fn(() => (ready ? buffer : undefined)),
      decodeAsset: vi.fn(() => new Promise<AudioBuffer>((resolve) => pending.push(resolve))),
    };
    const warnings: string[] = [];
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      modules: [decoder as unknown as EngineModule],
      warn: (message) => warnings.push(message),
    });
    return { adapter, audio, music, buffer, pending, warnings, decoder };
  }
  const command = () => ({
    tracks: [1, 2],
    stems: [] as number[],
    stemGains: [1, 0],
    bpm: 120,
    beatsPerBar: 0,
    firstBeat: 0.2,
    fadeMs: 500,
    start: 'bar' as const,
    looping: true,
    volume: 0.5,
  });

  it('streams registry urls and forwards effects, layers, occlusion, pitch and fades', () => {
    const { adapter, audio, music, buffer } = setup();
    adapter.playMusic(command());
    expect(music.play).toHaveBeenCalledWith({
      tracks: [{ url: '/theme.ogg' }, { url: '/bass.ogg' }],
      stemGains: [1, 0],
      grid: { bpm: 120, beatsPerBar: 4, firstBeat: 0.2 },
      fadeMs: 500,
      start: 'bar',
      loop: true,
      volume: 0.5,
    });
    expect(adapter.musicTracks).toEqual([1, 2]);
    expect(adapter.musicEventsEnabled).toBe(true);
    adapter.setMusicLayer({ layer: 1, gain: 0.5, fadeMs: 400 });
    expect(music.setLayer).toHaveBeenCalledWith(1, 0.5, 400);
    adapter.setBusFx({
      bus: 'ui',
      preset: 'cave',
      reverb: 0.5,
      lowpassHz: undefined,
      highpassHz: undefined,
      compressor: false,
      fadeMs: 200,
    });
    expect(audio.setBusFx).toHaveBeenCalledWith(
      'sfx',
      {
        preset: 'cave',
        reverb: 0.5,
        lowpassHz: undefined,
        highpassHz: undefined,
        compressor: false,
      },
      200,
    );
    adapter.setSoundOcclusion({ sound: 7, amount: 0.8, fadeMs: 100 });
    expect(audio.setOcclusion).toHaveBeenCalledWith(7, 0.8, 100);
    adapter.playSound(7, 1, undefined, undefined, 0.5, 1.5, false, 'ui');
    expect(audio.play).toHaveBeenCalledWith({
      id: 7,
      buffer,
      pos: undefined,
      volume: 0.5,
      pitch: 1.5,
      loop: false,
      bus: 'sfx',
    });
    adapter.stopSound(7, 100);
    expect(audio.stop).toHaveBeenCalledWith(7, 100);
    adapter.stopMusic(300);
    expect(music.stop).toHaveBeenCalledWith(300);
  });

  it('uses settled stems synchronously and copies the guest gains', () => {
    const { adapter, music, buffer, decoder } = setup();
    const cmd = command();
    cmd.stems = [1, 2];
    adapter.playMusic(cmd);
    cmd.stemGains[0] = 0;
    expect(music.play).toHaveBeenCalledWith(
      expect.objectContaining({ stems: [buffer, buffer], stemGains: [1, 0] }),
    );
    expect(decoder.decodeAsset).not.toHaveBeenCalled();
  });

  it('drops stale stem decodes after a stop or newer play', async () => {
    const { adapter, music, buffer, pending } = setup(false);
    const cmd = command();
    cmd.stems = [1, 2];
    adapter.playMusic(cmd);
    adapter.stopMusic(10);
    for (const finish of pending.splice(0)) finish(buffer);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(music.play).not.toHaveBeenCalled();
    adapter.playMusic(cmd);
    adapter.playMusic(command());
    for (const finish of pending.splice(0)) finish(buffer);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(music.play).toHaveBeenCalledTimes(1);
    expect(music.play.mock.calls[0][0]).toHaveProperty('tracks');
  });

  it('awaits all stems and retains command values across guest buffer reuse', async () => {
    const { adapter, music, buffer, pending } = setup(false);
    const cmd = command();
    cmd.stems = [1, 2];
    adapter.playMusic(cmd);
    cmd.stems[0] = 99;
    cmd.bpm = 60;
    cmd.stemGains[0] = 0;
    pending[0](buffer);
    await Promise.resolve();
    expect(music.play).not.toHaveBeenCalled();
    pending[1](buffer);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(music.play).toHaveBeenCalledWith(
      expect.objectContaining({
        stems: [buffer, buffer],
        stemGains: [1, 0],
        grid: { bpm: 120, beatsPerBar: 4, firstBeat: 0.2 },
      }),
    );
    expect(adapter.musicTracks).toEqual([1, 2]);
  });

  it('computes scheduling only when decode is ready and falls back with one warning', async () => {
    const { adapter, music, audio, pending, buffer, warnings } = setup(false);
    const cmd = {
      sound: 1,
      asset: 1,
      quantize: 'beat' as const,
      subdivision: 2,
      volume: 0.5,
      bus: 'sfx' as const,
    };
    adapter.playSoundOnBeat(cmd);
    cmd.sound = 99;
    expect(music.nextGridTime).not.toHaveBeenCalled();
    pending[0](buffer);
    await Promise.resolve();
    expect(music.nextGridTime).toHaveBeenCalledWith('beat', 2);
    expect(audio.play).toHaveBeenCalledWith({ id: 1, buffer, when: 12.5, volume: 0.5, bus: 'sfx' });
    music.nextGridTime.mockReturnValue(undefined);
    adapter.playSoundOnBeat(cmd);
    pending[1](buffer);
    await Promise.resolve();
    adapter.playSoundOnBeat(cmd);
    pending[2](buffer);
    await Promise.resolve();
    expect(warnings.filter((message) => message.includes('no music grid'))).toHaveLength(1);
    expect(audio.play).toHaveBeenLastCalledWith(expect.objectContaining({ when: undefined }));
  });

  it('deduplicates missing asset warnings', () => {
    const { adapter, music, warnings } = setup();
    const cmd = command();
    cmd.tracks = [99];
    adapter.playMusic(cmd);
    adapter.playMusic(cmd);
    expect(music.play).not.toHaveBeenCalled();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('99');
  });
});

describe('the proxy view', () => {
  it('draws the physics shapes as the wireframe, and only in the proxy view', () => {
    const page = globalThis as { __gameableView?: unknown };
    for (const view of ['proxy', 'full'] as const) {
      const harness = makeEngine();
      const scenes: unknown[] = [];
      harness.services.set('physics', {
        ...fakePhysics(),
        debugWireframe: (scene: unknown) => scenes.push(scene),
      });
      if (view === 'proxy') page.__gameableView = 'proxy';
      try {
        const adapter = createEngineAdapter(harness.engine, {
          hud: false,
          ui: false,
          warn: () => undefined,
        });
        adapter.moveCharacter(7, { x: 0, y: 0, z: 0 }, false, false, 45);
        expect(scenes).toEqual(view === 'proxy' ? [harness.scene] : []);
      } finally {
        delete page.__gameableView;
      }
    }
  });
});

it('reports ragdoll part owners and excludes every own part while other ragdolls block', async () => {
  const world = createPhysicsWorld(await loadJolt());
  const { engine, services } = makeEngine();
  services.set('physics', world);
  const adapter = createEngineAdapter(engine, { hud: false, ui: false });
  const host = createEngineHost(engine, adapter);
  try {
    const parts = Array.from({ length: 6 }, (_, i) => ({
      name: `part-${String(i)}`,
      parent: -1,
      mass: 1,
      shape: {
        kind: 'capsule' as const,
        a: [i * 0.5, 0.5, 0] as const,
        b: [i * 0.5, 1.5, 0] as const,
        radius: 0.15,
      },
      restPosition: [i * 0.5, 1, 0] as const,
      restRotation: [0, 0, 0, 1] as const,
      limit: null,
    }));
    const own = world.createRagdoll({ ownerEntity: 42, parts, layer: 1 << 8, mask: 0xffff });
    const other = world.createRagdoll({
      ownerEntity: 43,
      parts: [
        {
          ...parts[0],
          shape: { kind: 'capsule', a: [4, 0.5, 0], b: [4, 1.5, 0], radius: 0.15 },
          restPosition: [4, 1, 0],
        },
      ],
      layer: 1 << 8,
      mask: 0xffff,
    });
    const origin = { x: -1, y: 1, z: 0 },
      direction = { x: 1, y: 0, z: 0 };
    const filter = { layers: { debris: true }, solidOnly: true };
    expect(adapter.entityOfBody(own.partIds[0])).toBe(42);
    expect(host.raycast(origin, direction, 8, filter)).toMatchObject({
      body: own.partIds[0],
      entity: 42,
    });
    expect(host.raycast(origin, direction, 8, { ...filter, excludeEntity: 42 })).toMatchObject({
      body: other.partIds[0],
      entity: 43,
    });
    const shape = { kind: 'sphere' as const, halfExtents: { x: 0.2, y: 0, z: 0 } };
    expect(
      host.shapeCast(shape, origin, IDENTITY, direction, 8, { ...filter, excludeEntity: 42 }),
    ).toMatchObject({ body: other.partIds[0], entity: 43 });
    expect(host.overlapShape(shape, { x: 0, y: 1, z: 0 }, IDENTITY, filter, 8)[0]).toMatchObject({
      body: own.partIds[0],
      entity: 42,
    });
    expect(
      host.overlapShape(shape, { x: 0, y: 1, z: 0 }, IDENTITY, { ...filter, excludeEntity: 42 }, 8),
    ).toHaveLength(0);
    own.dispose();
    expect(adapter.entityOfBody(own.partIds[0])).toBe(0);
  } finally {
    adapter.dispose();
    world.dispose();
  }
});

it('dev rehydration teleports the rendered actor and its real physics body together', async () => {
  const { createGuest, defineActor, defineGame, spawnActor, box, Transform, RigidBody } =
    await import('@gameable/sdk');
  const { createMockHost, createGameConfig, createFrameInput } =
    await import('@gameable/test-harness');
  vi.stubEnv('DEV', true);
  vi.stubEnv('GAMEABLE_DEV_RELOAD', 'true');
  const cls = defineActor('ReloadRenderedActor', {
    components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
  });
  let entity = 0;
  const game = defineGame({
    init(ctx) {
      entity = spawnActor(ctx, cls, { position: { x: 0, y: 2, z: 0 } }).entity;
    },
  });
  const guest = createGuest(createMockHost(), game);
  const world = createPhysicsWorld(await loadJolt());
  const harness = makeEngine();
  harness.services.set('physics', world);
  const page = createEngineAdapter(harness.engine, { hud: false, ui: false });
  try {
    guest.init(createGameConfig());
    applyOutput(page, guest.tick(createFrameInput()));
    Transform.x[entity] = 12;
    Transform.y[entity] = 3;
    Transform.z[entity] = -8;
    const saved = guest.snapshot();
    // A fresh page constructs new host objects at the initial transform.
    page.removeBody(RigidBody.handle[entity]);
    page.despawn(entity);
    guest.init(createGameConfig());
    applyOutput(page, guest.tick(createFrameInput()));
    guest.rehydrateReload!(saved, (output) => {
      applyOutput(page, output);
    });
    page.update(1 / 60, 1);
    expect(harness.engine.graph.get(entity)?.position.toArray()).toEqual([12, 3, -8]);
    const pose = new Float32Array(7);
    expect(world.readBodyPose(RigidBody.handle[entity], pose, 0)).toBe(true);
    expect(Array.from(pose.subarray(0, 3))).toEqual([12, 3, -8]);
  } finally {
    guest.shutdown();
    page.dispose();
    world.dispose();
    vi.unstubAllEnvs();
  }
});

// A game that draws its own HUD turns the default one off with `{ hud: false }`
// and reads `adapter.hudModel` (the documented pattern). The model must still be
// kept: a title screen that waits on it otherwise never leaves.
describe('hudModel with { hud: false }', () => {
  it('keeps the model the guest sends', () => {
    const page = createEngineAdapter(makeEngine().engine, { hud: false, ui: false });
    expect(page.hudModel).toBeNull();
    page.setHud(JSON.stringify({ screen: 'title', day: 1 }));
    expect(page.hudModel).toEqual({ screen: 'title', day: 1 });
    page.setHud(JSON.stringify({ screen: 'play', day: 1 }));
    expect(page.hudModel).toEqual({ screen: 'play', day: 1 });
    page.dispose();
  });

  it('keeps the last good model over a malformed one and an empty frame', () => {
    const page = createEngineAdapter(makeEngine().engine, { hud: false, ui: false });
    page.setHud(JSON.stringify({ screen: 'title' }));
    page.setHud('{not json');
    page.setHud(undefined);
    expect(page.hudModel).toEqual({ screen: 'title' });
    page.dispose();
  });
});

describe('adapter option and handle promises', () => {
  it('grows the body lookup, warns once and forgets removed bodies', () => {
    const harness = makeEngine();
    harness.services.set('physics', fakePhysics());
    const warn = vi.fn();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      maxBodies: 2,
      warn,
    });
    try {
      expect(adapter.entityOfBody(999)).toBe(0);
      expect(adapter.bodyOfEntity(999)).toBeUndefined();
      spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
      spawnAt(adapter, 2, { x: 0, y: 0, z: 0 });
      adapter.addBody(addBodyCmd({ entity: 1, body: 5 }));
      adapter.addBody(addBodyCmd({ entity: 2, body: 19 }));
      expect(adapter.entityOfBody(5)).toBe(1);
      expect(adapter.entityOfBody(19)).toBe(2);
      expect(adapter.bodyOfEntity(2)).toBe(19);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('maxBodies');
      adapter.removeBody(19);
      expect(adapter.entityOfBody(19)).toBe(0);
      expect(adapter.bodyOfEntity(2)).toBeUndefined();
    } finally {
      adapter.dispose();
    }
  });

  it('hands loop defaults and overrides to init and can skip init', async () => {
    for (const options of [
      {},
      { seed: 7, devMode: false, options: '{"level":"two"}', order: 12 },
      { init: false },
    ]) {
      const harness = makeEngine();
      const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
      const sandbox = fakeSandbox({
        transforms: new Float32Array(),
        commands: [],
        localCommands: [],
        camera: cameraState(),
        hud: undefined,
      });
      const init = vi.spyOn(sandbox, 'init');
      const update = vi.spyOn(adapter, 'update');
      const loop = createHostLoop(harness.engine, sandbox, adapter, {
        ...options,
        playtest: false,
        editor: false,
      });
      await loop.init(harness.engine.ctx);
      expect(loop.order).toBe('order' in options ? 12 : -50);
      if ('init' in options) expect(init).not.toHaveBeenCalled();
      else
        expect(init).toHaveBeenCalledWith(
          expect.objectContaining({
            seed: 'seed' in options ? 7n : 0x5eed1234n,
            devMode: !('devMode' in options),
            options: 'options' in options ? '{"level":"two"}' : undefined,
            fixedHz: harness.engine.ctx.config.fixedHz,
            viewportWidth: harness.engine.renderer.domElement.width,
            viewportHeight: harness.engine.renderer.domElement.height,
          }),
        );
      loop.update?.(0.02, 0.4);
      expect(update).toHaveBeenCalledWith(0.02, 0.4);
      loop.dispose();
    }
  });
});

describe('optional adapter sinks', () => {
  it('forwards borrowed conversation, cutscene and thing commands, or warns once per missing sink', () => {
    const harness = makeEngine();
    const sinks = { conversation: vi.fn(), cutscene: vi.fn(), thing: vi.fn() };
    const enabled = createEngineAdapter(harness.engine, { ...sinks, hud: false, ui: false });
    const disabledWarn = vi.fn();
    const disabled = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: disabledWarn,
    });
    const commands: Command[] = [
      { tag: 'conversation', val: { entity: 1, action: 'start', character: 'guide', text: '' } },
      {
        tag: 'cutscene',
        val: { action: 'skip', asset: 0, fadeInMs: 0, fadeOutMs: 0, skippable: true, pause: true },
      },
      { tag: 'thing', val: { action: 'push', thing: 1, vector: { x: 1, y: 0, z: 0 } } },
    ];
    try {
      for (const command of commands) {
        const method = command.tag as keyof typeof sinks;
        // Each sink's contract is forwarding, so the command's shape is irrelevant here.
        (enabled[method] as (value: unknown) => void)(command.val);
        expect(sinks[method]).toHaveBeenCalledExactlyOnceWith(command.val);
        expect(sinks[method].mock.calls[0][0]).toBe(command.val);
        (disabled[method] as (value: unknown) => void)(command.val);
        (disabled[method] as (value: unknown) => void)(command.val);
      }
      expect(disabledWarn).toHaveBeenCalledTimes(3);
    } finally {
      enabled.dispose();
      disabled.dispose();
    }
  });

  it('makes unlit placeholders visible with one quarter emissive intensity', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      placeholders: 'always',
    });
    try {
      expect(adapter.hud).toBeNull();
      expect(adapter.ui).toBeNull();
      spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
      const material = (harness.engine.graph.get(1)?.children[0] as Mesh)
        .material as MeshStandardNodeMaterial;
      expect(material.emissive.r).toBeCloseTo(material.color.r * 0.25);
      expect(material.emissive.g).toBeCloseTo(material.color.g * 0.25);
      expect(material.emissive.b).toBeCloseTo(material.color.b * 0.25);
      expect(material).toHaveProperty('isMeshStandardNodeMaterial', true);
    } finally {
      adapter.dispose();
    }
  });
});

it('waits for solo saves before ticking and publishes optional page tools', async () => {
  vi.stubGlobal('__gameable', {});
  const harness = makeEngine();
  const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
  let loaded = (): void => {};
  const delayed = Object.assign(Object.create(adapter) as EngineAdapterHandle, {
    savesReady: new Promise<void>((resolve) => {
      loaded = resolve;
    }),
  });
  const sandbox = fakeSandbox({
    transforms: new Float32Array(),
    commands: [],
    localCommands: [],
    camera: cameraState(),
    hud: undefined,
  });
  const loop = createHostLoop(harness.engine, sandbox, delayed, { init: false });
  try {
    const page = (
      globalThis as { __gameable?: { editor?: unknown; playtest?: unknown; view?: unknown } }
    ).__gameable;
    expect(page?.editor).toBeDefined();
    expect(page?.playtest).toBeDefined();
    expect(page?.view).toBe(adapter.view);
    await loop.init(harness.engine.ctx);
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs).toHaveLength(0);
    loaded();
    await Promise.resolve();
    loop.fixedUpdate?.(1 / 60);
    expect(sandbox.inputs).toHaveLength(1);
  } finally {
    loop.dispose();
    vi.unstubAllGlobals();
  }

  vi.stubGlobal('__gameable', {});
  const other = makeEngine();
  const page = createEngineAdapter(other.engine, { hud: false, ui: false });
  const disabled = createHostLoop(other.engine, sandbox, page, {
    init: false,
    playtest: false,
    editor: false,
    view: false,
  });
  try {
    expect((globalThis as { __gameable?: { view?: unknown } }).__gameable?.view).toBeUndefined();
    expect(
      (globalThis as { __gameable?: { editor?: unknown } }).__gameable?.editor,
    ).toBeUndefined();
    expect(
      (globalThis as { __gameable?: { playtest?: unknown } }).__gameable?.playtest,
    ).toBeUndefined();
  } finally {
    disabled.dispose();
    vi.unstubAllGlobals();
  }
});

it('host rotations yield to post-step physics rows', () => {
  const harness = makeEngine();
  harness.services.set('physics', fakePhysics());
  const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
  try {
    spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
    adapter.addBody(addBodyCmd());
    adapter.beginFixedStep();
    adapter.setTransformFromHost(1, 2, [0, 0, 0], [0, 1, 0, 0], [1, 1, 1]);
    const rows = new Float32Array(15);
    rows[0] = 1;
    rows[7] = 1;
    adapter.applyBodyRows(rows, 1);
    expect(Array.from(adapter.transforms.getQuaternion(1, [0, 0, 0, 0]))).toEqual([0, 0, 0, 1]);
  } finally {
    adapter.dispose();
  }
});

it.each([false, true])(
  'consumes input edges itself only when no input module owns them (registered=%s)',
  async (registered) => {
    const harness = makeEngine();
    const state = {
      keysDown: new Uint32Array(8),
      keysPressed: new Uint32Array(8),
      keysReleased: new Uint32Array(8),
      mods: 0,
      mouse: {
        x: 0,
        y: 0,
        dx: 0,
        dy: 0,
        wheel: 0,
        buttons: 0,
        pressed: 0,
        released: 0,
        locked: false,
      },
      gamepads: [],
      focused: true,
    };
    const consume = vi.fn(() => {
      state.keysPressed[0] = 1;
    });
    harness.services.set('input', { state, consume });
    if (registered)
      (harness.engine.modules.fixedUpdateHooks as EngineModule[]).push({
        id: 'input',
        init() {},
        dispose() {},
      });
    const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
    const sandbox = fakeSandbox({
      transforms: new Float32Array(),
      commands: [],
      localCommands: [],
      camera: cameraState(),
      hud: undefined,
    });
    const loop = createHostLoop(harness.engine, sandbox, adapter, {
      init: false,
      editor: false,
      playtest: false,
    });
    try {
      await loop.init(harness.engine.ctx);
      if (registered) state.keysPressed[0] = 2;
      loop.fixedUpdate?.(1 / 60);
      expect(consume).toHaveBeenCalledTimes(registered ? 0 : 1);
      expect(sandbox.inputs[0].input.keys.pressed[0]).toBe(registered ? 2 : 1);
    } finally {
      loop.dispose();
    }
  },
);

it('host query defaults provide the documented seed, console prefix and 64 overlap slots', () => {
  const harness = makeEngine();
  const physics = fakePhysics();
  const overlap = vi.fn(
    (_center: unknown, _radius: unknown, _layers: unknown, out: Uint32Array) => {
      expect(out).toHaveLength(64);
      return 0;
    },
  );
  physics.overlapSphereInto = overlap;
  harness.services.set('physics', physics);
  const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const host = createEngineHost(harness.engine, adapter);
    expect(host.seed()).toBe(0x5eed1234);
    host.log('info', 'hello');
    expect(log).toHaveBeenCalledWith('[game] hello');
    host.overlapSphere({ x: 0, y: 0, z: 0 }, 1, { layers: {}, solidOnly: true }, 100);
    expect(overlap).toHaveBeenCalledOnce();
    const custom = vi.fn();
    const configured = createEngineHost(harness.engine, adapter, { seed: 7, log: custom });
    expect(configured.seed()).toBe(7);
    configured.log('info', 'custom');
    expect(custom).toHaveBeenCalledExactlyOnceWith('info', 'custom');
  } finally {
    log.mockRestore();
    adapter.dispose();
  }
});

it.fails.each(['linear', 'angular'] as const)(
  'leaves an undefined %s velocity unchanged in real physics',
  async (lane) => {
    const harness = makeEngine();
    const world = createPhysicsWorld(await loadJolt());
    harness.services.set('physics', world);
    const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
    try {
      spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
      adapter.addBody(addBodyCmd({ shape: { kind: 'box', halfExtents: { x: 1, y: 1, z: 1 } } }));
      adapter.setBodyVelocity(1, { x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 });
      adapter.setBodyVelocity(
        1,
        lane === 'linear' ? undefined : { x: 7, y: 8, z: 9 },
        lane === 'angular' ? undefined : { x: 7, y: 8, z: 9 },
      );
      const rows = new Float32Array(15);
      expect(world.readBodies(rows)).toBe(1);
      // engine promise broken: undefined velocity lanes are zeroed instead of left unchanged.
      expect(
        Array.from(rows.subarray(lane === 'linear' ? 8 : 11, lane === 'linear' ? 11 : 14)),
      ).toEqual(lane === 'linear' ? [1, 2, 3] : [4, 5, 6]);
    } finally {
      adapter.dispose();
      world.dispose();
    }
  },
);

it('view reports a spawned asset loading, loaded and failed with its reason', async () => {
  const harness = makeEngine([{ id: 'crate', type: 'gltf' }]);
  let fail: (error: Error) => void = () => {};
  const load = vi.spyOn(harness.engine.assets, 'load').mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  const adapter = createEngineAdapter(harness.engine, { hud: false, ui: false });
  try {
    adapter.spawn(1, 1, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, {
      visible: true,
      name: 'crate actor',
    });
    expect(adapter.view.drawStatus('crate actor')).toMatchObject({
      found: true,
      placeholder: true,
      asset: { handle: 1, name: 'crate', state: 'loading' },
    });
    fail(new Error('asset fetch failed'));
    await Promise.resolve();
    await Promise.resolve();
    expect(adapter.view.drawStatus(1).asset).toMatchObject({
      state: 'failed',
      error: 'Error: asset fetch failed',
    });
    harness.entries[0].loaded = { scene: new Mesh(new BoxGeometry()) };
    adapter.setAsset(1, 1);
    expect(adapter.view.drawStatus(1)).toMatchObject({
      placeholder: false,
      renderables: 1,
      asset: { state: 'loaded' },
    });
    expect(adapter.view.bounds('crate actor')).not.toBeNull();
  } finally {
    load.mockRestore();
    adapter.dispose();
  }
});

describe('runtime visibility', () => {
  it.each(['host', 'packed'] as const)(
    'combines game hiding with camera hiding through %s rows',
    (path) => {
      const harness = makeEngine();
      const adapter = createEngineAdapter(harness.engine, {
        hud: false,
        ui: false,
        warn: () => undefined,
      });
      spawnAt(adapter, 1, { x: 0, y: 0, z: 0 });
      const root = harness.engine.graph.get(1);
      const row = new Float32Array([1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
      const lanes = new Float32Array(4);
      const apply = (flags: number) => {
        if (path === 'host') adapter.setTransformFromHost(1, flags, lanes, lanes, lanes);
        else {
          row[1] = flags;
          adapter.applyTransforms(row, 1);
        }
      };
      apply(8 | 64);
      expect(root?.visible).toBe(false);
      apply(0);
      expect(root?.visible).toBe(false);
      apply(8); // old VISIBLE-only rows still show the entity
      expect(root?.visible).toBe(true);
      apply(64); // value bit without a visibility update is ignored
      expect(root?.visible).toBe(true);
      adapter.setCamera(cameraState({ mode: 'first-person', follow: 1 }));
      apply(8 | 64);
      adapter.setCamera(cameraState({ mode: 'third-person', follow: 1 }));
      expect(root?.visible).toBe(false);
      adapter.setCamera(cameraState({ mode: 'first-person', follow: 1 }));
      apply(8);
      expect(root?.visible).toBe(false);
      adapter.setCamera(cameraState({ mode: 'third-person', follow: 1 }));
      expect(root?.visible).toBe(true);
      adapter.dispose();
    },
  );

  it('preserves spawn-hidden state when leaving the first-person camera', () => {
    const harness = makeEngine();
    const adapter = createEngineAdapter(harness.engine, {
      hud: false,
      ui: false,
      warn: () => undefined,
    });
    adapter.spawn(1, undefined, { x: 0, y: 0, z: 0 }, IDENTITY, ONE, { visible: false });
    adapter.setCamera(cameraState({ mode: 'first-person', follow: 1 }));
    adapter.setCamera(cameraState({ mode: 'third-person', follow: 1 }));
    expect(harness.engine.graph.get(1)?.visible).toBe(false);
    adapter.dispose();
  });
});
