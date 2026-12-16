/**
 * The character bridge, against fake GPU parts.
 *
 * `createCharacterBridge` talks to three real packages, and two of the three
 * want a `GPUDevice`. What is worth testing here is not WebGPU — the character
 * showcase's e2e suite does that against a real adapter — but the *wiring*: a
 * command arrives, the animator's state changes, and the control vector that
 * reaches the rig backend is the one the animator produced. So the device, the
 * backend, the sink and the preview are fakes, and everything between them is
 * the real code, including the real ARKit-to-GNM map.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  ARKIT_EYE_BLINK_LEFT,
  FIGHT_MOTION_URL,
  blendLocomotion,
  createLocomotionBlend,
  type LocomotionIndex,
  RIDING_MOTION_URL,
  sortLocomotionClips,
} from '@gameable/animation';
import type { AosrigSplatLoadOptions } from '@gameable/character';
import type { Engine } from '@gameable/core';
import { SceneGraph, SPLAT_LAYER_FLAG } from '@gameable/core';
import type { Vec3 } from '@gameable/sdk';
import {
  AnimationClip,
  Bone,
  DirectionalLight,
  Group,
  type KeyframeTrack,
  Mesh,
  MeshStandardNodeMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three/webgpu';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClipEvents } from '../../wasm-host/src/adapter/ClipEvents';
import { createBundleFaceMapper } from './aosrigSplat/faceMapper';
import {
  aosMetaOf,
  locomotionIndexOf,
  type CharacterBridge,
  type CharacterBridgeOptions,
  type CharacterClipEnd,
  type CharacterSeat,
  type SeatSettle,
  type CharacterSpawnRequest,
  type SkinnedGltf,
} from './characters';

/** The `head_ext` layout of a truncated myra pack, as `gnmPack.parseAosRig` reports it. */
const LAYOUT = {
  dim: 68,
  exprDim: 64,
  gazeDim: 4,
  regions: [
    ['left_eye', 16],
    ['right_eye', 16],
    ['lower_face', 24],
    ['tongue', 7],
    ['pupils', 1],
  ] as [string, number][],
  reduced: { left_eye: 16, right_eye: 16, lower_face: 24, tongue: 7, pupils: 1 },
};

/** Vertices the fake rig claims; the sink allocation follows it. */
const VERTEX_COUNT = 128;

/** Every `setControls` the fake backend saw, newest last. */
const controlLog: Float32Array[] = [];
/** How many times the fake preview drew. */
let renders = 0;
/** How many sinks were built, and how many were disposed. */
let sinksMade = 0;
let sinksDisposed = 0;
/** True once the fake backend was disposed. */
let backendDisposed = false;
/** The last joint overrides the fake backend was handed. */
let jointLog: { joint: string; rotation: readonly number[] }[] = [];
/** How many times the fake backend was handed overrides at all. */
let jointPushes = 0;

/** What a swap does in order: the bridge's stages and the new runtime's compile. */
const swapTrace: string[] = [];
const exportedRuntimes: {
  render: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  blinkWeights: number[];
}[] = [];
/** The fallback skin's runtimes (the WebGL path), with the splat each was given. */
const webglRuntimes: {
  render: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  splat: unknown;
}[] = [];
/** The options every fallback splat was made with. */
const webglSinkOptions: { capacity?: number; pointShape?: string; colorSpace?: string }[] = [];
let exportFailure = false;
/** When set, the exported package carries the teeth's files; the options the runtime was given. */
let exportTeeth = false;
/** When set, the exported package carries a pose correction with this many new splats. */
let exportCorrectivePoints = 0;
/** When set, the exported package is version 2: this skeleton and these clips (soma.ts). */
let exportSoma: unknown = null;
/** When set, the version 2 package carries its body mesh (`body.glb`). */
let exportBody = false;
/** More of the exported package's descriptor (its `life`, `holds`, `animation`). */
let exportDescriptor: Record<string, unknown> = {};
/** More files the version 2 package carries. */
let exportFiles: [string, Uint8Array][] = [];
/** The capacity each fake sink was made with, in order. */
const sinkCapacities: number[] = [];
/** The options each fake sink was made with, in order. */
const sinkOptions: Record<string, unknown>[] = [];
/** Each fake sink's splat, in order: what the bridge asked of it. */
const fakeSplats: { copyDrawingFrom: ReturnType<typeof vi.fn>; fragmentAlpha: null }[] = [];
/** When set, the exported package carries its frozen mouth (`mouth.glb`), loaded when the host asks for it. */
let exportMouthMesh = false;
/** The look the exported package's character.json asks for, when it does. */
let exportLook: { pointShape?: string; blend?: string } | undefined;
/** Each fake sink's object, in order: the flag the bridge sets for the engine's splat layer lives on it. */
const fakeSinkObjects: Scene[] = [];
/** The arguments each bundle load was given. */
const loadCalls: unknown[][] = [];
/** Every failed character load the bridge reported on its own channel. */
const failures: { entity: number; bundleId: string; message: string }[] = [];
let mouthBuilt = true;
const exportOptions: {
  renderer?: unknown;
  webgl?: boolean;
  deform?: string;
  mouth?: { sink?: unknown; renderer: unknown; mode?: string };
  restPoints?: boolean;
}[] = [];

/** A recorder standing in for `createSplatShadows`'s system. */
interface FakeShadows {
  options: { quality?: string };
  characters: { key: object; character: { holder: Object3D; rig: Object3D; captured: unknown } }[];
  removed: object[];
  places: unknown[];
  casters: unknown[];
  quality: string;
  updates: number;
  disposed: boolean;
}
/** Every shadow system the bridge started, in order. */
const shadowSystems: FakeShadows[] = [];
/** Every key light a shadow system was given, in order (null: read it from the scene again). */
const keyLights: unknown[] = [];
/** What the fake capture-light fit returns. */
const FAKE_KEY = {
  direction: [0, 0.7071, 0.7071],
  azimuth: 0,
  elevation: 45,
  keyToFill: 2,
  shadowStrength: 0.5,
  confidence: 0.6,
};

vi.mock('@gameable/splat', () => ({
  acquireStorageGPUBuffer: () => ({}),
  releaseStorageAttribute: () => true,
  /**
   * The capture-light fit, answering one fixed light.
   *
   * @returns The light.
   */
  estimateKeyLightFromSurfels: () => FAKE_KEY,
  /**
   * A place's shadow sources: none.
   *
   * @returns An empty list.
   */
  shadowSourcesOf: () => [],
  /**
   * A place's light probe grid: the test's own reader, kept on the object.
   *
   * @param object The place.
   * @returns Its reader, or null.
   */
  lightProbesOf: (object: Object3D) => (object.userData.probes as object | undefined) ?? null,
  /**
   * The reader of a grid: the test's grid already is one, read at world points.
   *
   * @param grid The test's grid.
   * @returns The reader.
   */
  createPlaceLightProbes: (grid: {
    at: (x: number, y: number, z: number, out: Float32Array) => boolean;
  }) => ({
    at: (_m: unknown, x: number, y: number, z: number, out: Float32Array) => grid.at(x, y, z, out),
  }),
  /**
   * A shadow system that records what it is told.
   *
   * @param _renderer Unused.
   * @param _scene Unused.
   * @param options The options the bridge passed.
   * @returns The recorder.
   */
  createSplatShadows: (_renderer: unknown, _scene: unknown, options: { quality?: string }) => {
    const record: FakeShadows = {
      options,
      characters: [],
      removed: [],
      places: [],
      casters: [],
      quality: options.quality ?? 'auto',
      updates: 0,
      disposed: false,
    };
    shadowSystems.push(record);
    return {
      get quality() {
        return record.quality;
      },
      get info() {
        return { route: 'character', quality: record.quality };
      },
      setQuality: (quality: string) => {
        record.quality = quality;
      },
      addCharacter: (key: object, character: FakeShadows['characters'][number]['character']) => {
        record.characters.push({ key, character });
      },
      removeCharacter: (key: object) => {
        record.removed.push(key);
      },
      addPlace: (splat: unknown) => {
        record.places.push(splat);
      },
      removePlace: () => undefined,
      setKeyLight: (light: unknown) => {
        keyLights.push(light);
      },
      addCaster: (object: unknown) => {
        record.casters.push(object);
      },
      removeCaster: () => undefined,
      update: () => {
        record.updates += 1;
      },
      dispose: () => {
        record.disposed = true;
      },
    };
  },
  /**
   * A sink that records nothing but its lifetime.
   *
   * @returns The fake sink.
   */
  SPLAT_RENDER_ORDER: 0,
  /**
   * The fallback's dynamic splat: a sink that records its options and its lifetime, as the WebGPU one does.
   *
   * @param _renderer Unused.
   * @param options The options the bridge passed.
   * @returns The fake sink.
   */
  createWebglSkinnedSplat: (
    _renderer: unknown,
    options: { capacity?: number; pointShape?: string; colorSpace?: string },
  ) => {
    sinksMade += 1;
    webglSinkOptions.push({ ...options });
    const splat = { copyDrawingFrom: vi.fn(), fragmentAlpha: null };
    fakeSplats.push(splat);
    const object3D = new Scene();
    fakeSinkObjects.push(object3D);
    return {
      object3D,
      splat,
      setFragmentAlpha: vi.fn(),
      setGaussianSource: vi.fn(),
      setSortOrder: vi.fn(),
      sortViewMoved: () => false,
      setBoundingSphere: () => undefined,
      dispose: () => {
        sinksDisposed += 1;
      },
    };
  },
  createAnimatedSplat: (_renderer: unknown, options?: { capacity?: number }) => {
    sinksMade += 1;
    sinkCapacities.push(options?.capacity ?? -1);
    sinkOptions.push({ ...options });
    const splat = {
      copyDrawingFrom: vi.fn(),
      fragmentAlpha: null,
      setEnvironmentLighting: vi.fn(),
      setEnvironmentProbe: vi.fn(),
    };
    fakeSplats.push(splat);
    const object3D = new Scene();
    fakeSinkObjects.push(object3D);
    return Promise.resolve({
      object3D,
      splat,
      setFragmentAlpha: vi.fn(),
      capacity: 1024,
      /**
       * Hand out a slot range.
       *
       * @returns The whole range.
       */
      allocate: () => ({ offset: 0, count: VERTEX_COUNT }),
      free: () => undefined,
      markGaussiansChanged: () => undefined,
      setBoundingSphere: () => undefined,
      /**
       * Count the disposal.
       *
       * @returns Nothing.
       */
      dispose: () => {
        sinksDisposed += 1;
      },
    });
  },
}));

vi.mock('@gameable/character', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gameable/character')>();
  return {
    ...actual,
    /**
     * Samples for the capture-light fit (the fit itself is faked in the splat mock).
     *
     * @returns No samples.
     */
    capturedLightSamples: () => ({
      count: 0,
      normals: new Float32Array(0),
      luminance: new Float32Array(0),
      weights: new Float32Array(0),
      groups: new Uint16Array(0),
      medianGap: 0,
    }),
    loadAosrigSplatBundle: (...args: unknown[]) => {
      loadCalls.push(args);
      const options = args[2] as AosrigSplatLoadOptions | undefined;
      return Promise.resolve({
        descriptor: {
          splatCount: 128,
          bounds: { center: [0, 0.9, 0], radius: 0.9 },
          ...(exportSoma ? { version: 2 } : {}),
          ...(exportLook ? { look: exportLook } : {}),
          ...exportDescriptor,
        },
        files: exportSoma
          ? new Map([
              ...(exportBody ? [['body.glb', new Uint8Array(8)] as [string, Uint8Array]] : []),
              ...exportFiles,
            ])
          : new Map([['rig.glb', new Uint8Array(8)]]),
        ...(exportSoma ? { soma: exportSoma } : {}),
        ...(options?.blinkRows ? { blinkRows: options.blinkRows } : {}),
        ...(exportTeeth
          ? {
              teeth: {
                info: { points: 64, ply: 'teeth.ply', binding: 'teeth.bin' },
                ply: new Uint8Array(4),
                binding: new Uint8Array(4),
              },
            }
          : {}),
        ...(exportCorrectivePoints > 0
          ? { corrective: [{ info: { name: 'arms_up_90', points: exportCorrectivePoints } }] }
          : {}),
        ...(exportMouthMesh && (args[2] as { mouthMesh?: string } | undefined)?.mouthMesh !== 'off'
          ? { mouthMesh: { parts: [] } }
          : {}),
      });
    },
    createAosrigSplat: (options: {
      bundle: Parameters<typeof actual.createAosrigSplat>[0]['bundle'];
      renderer?: unknown;
      webgl?: boolean;
      deform?: string;
      mouth?: { sink: unknown; renderer: unknown };
    }) => {
      if (exportFailure) return Promise.reject(new Error('bad binding hash'));
      exportOptions.push(options);
      const mapper = createBundleFaceMapper(options.bundle, LAYOUT);
      const blinkWeights: number[] = [];
      const runtime = {
        blinkWeights,
        mapper: {
          ...mapper,
          map: (weights: Float32Array, out: Float32Array) => {
            blinkWeights.push(weights[ARKIT_EYE_BLINK_LEFT]);
            mapper.map(weights, out);
          },
        },
        mouth: options.mouth && mouthBuilt ? { enabled: true } : null,
        corrective: null,
        hiddenPoints: null,
        render: vi.fn(),
        dispose: vi.fn(),
        compile: vi.fn(() => {
          swapTrace.push('runtime.compile');
          return Promise.resolve();
        }),
      };
      exportedRuntimes.push(runtime);
      return Promise.resolve(runtime);
    },
    /**
     * The fallback skin's runtime: the same shape as the compute one, plus what the lab reads.
     *
     * @param options The package, the rig, the renderer and the splat the bridge passed.
     * @param options.splat The fallback splat.
     * @returns The fake runtime.
     */
    createWebglAosrigSplat: (options: { splat: unknown }) => {
      if (exportFailure) return Promise.reject(new Error('bad binding hash'));
      const runtime = {
        mapper: actual.createArkitToGnmMap(LAYOUT),
        mouth: null,
        corrective: null,
        hiddenPoints: null,
        stats: { sorts: 0, heads: 0, ready: true },
        sortIfViewMoved: vi.fn(),
        referenceCenters: () => Promise.resolve(new Float32Array(0)),
        render: vi.fn(),
        dispose: vi.fn(),
        splat: options.splat,
      };
      webglRuntimes.push(runtime);
      return Promise.resolve(runtime);
    },
    /**
     * Pretend the renderer handed over a device.
     *
     * @returns An empty object standing in for a `GPUDevice`.
     */
    prepareLiftDevice: () => ({}),
    /**
     * A tint of the right length, with no pack to read.
     *
     * @returns One packed colour per vertex.
     */
    jointTint: () => new Uint32Array(VERTEX_COUNT),
    GnmRigBackend: class {
      readonly kind = 'gnm' as const;
      readonly vertexCount = VERTEX_COUNT;
      readonly assets = { header: { headExt: LAYOUT }, vertexCount: VERTEX_COUNT };
      /**
       * Accept the init the bridge performs.
       *
       * @returns Resolves immediately.
       */
      init(): Promise<void> {
        return Promise.resolve();
      }
      /**
       * Record the control vector, copied because the bridge reuses it.
       *
       * @param controls The vector.
       *
       * @returns Nothing.
       */
      setControls(controls: Float32Array): void {
        controlLog.push(Float32Array.from(controls));
      }
      /**
       * Record the head-aim overrides, copied because the bridge reuses them.
       *
       * @param overrides One per aimed joint.
       *
       * @returns Nothing.
       */
      setJointOverrides(overrides: readonly { joint: string; rotation: number[] }[]): boolean {
        jointPushes += 1;
        jointLog = overrides.map((o) => ({ joint: o.joint, rotation: [...o.rotation] }));
        return true;
      }
      /**
       * Mark the backend disposed.
       *
       * @returns Nothing.
       */
      dispose(): void {
        backendDisposed = true;
      }
    },
    /**
     * A preview that forwards `setControls` and counts draws.
     *
     * @param options What the bridge asked for.
     *
     * @returns The fake preview.
     */
    createRigPreview: (options: {
      backend: { setControls(c: Float32Array): void; dispose(): void };
    }) =>
      Promise.resolve({
        backend: options.backend,
        /**
         * Forward to the backend, which is what the real preview does.
         *
         * @param controls The control vector.
         *
         * @returns Nothing.
         */
        setControls: (controls: Float32Array) => {
          options.backend.setControls(controls);
        },
        /**
         * Count the draw.
         *
         * @returns Nothing.
         */
        render: () => {
          renders += 1;
        },
        /**
         * Dispose the backend, which is what the real preview does.
         *
         * @returns Nothing.
         */
        dispose: () => {
          options.backend.dispose();
        },
      }),
  };
});

/** A manifest entry as the fake registry reports it. */
interface FakeEntry {
  id: string;
  type: string;
  src: string;
  rig?: {
    backend: string;
    pack?: string;
    height?: number;
    clips?: string[];
    look?: { pointShape?: string; blend?: string };
  };
}

/** What {@link makeEngine} hands back. */
interface Harness {
  engine: Engine;
  scene: Scene;
  warnings: string[];
  logs: string[];
}

/**
 * Build the smallest engine the bridge reads: assets, camera, scene and caps.
 *
 * @param entries Manifest entries, indexed from handle 1.
 * @param characters Whether the renderer supports characters.
 *
 * @returns The harness.
 */
function makeEngine(entries: FakeEntry[], characters = true): Harness {
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.1, 1000);
  const assets = {
    /**
     * Handle for an id, 1-based.
     *
     * @param id Manifest id.
     *
     * @returns The handle, or 0.
     */
    resolve: (id: string) => entries.findIndex((e) => e.id === id) + 1,
    /**
     * Id for a handle.
     *
     * @param handle The handle.
     *
     * @returns The id, or undefined.
     */
    idOf: (handle: number) => entries[handle - 1]?.id,
    /**
     * Entry for an id or handle.
     *
     * @param key Id or handle.
     *
     * @returns The entry, or undefined.
     */
    entry: (key: string | number) =>
      typeof key === 'number' ? entries[key - 1] : entries.find((e) => e.id === key),
    /**
     * URL for an id or handle; this manifest has no baseUrl.
     *
     * @param key Id or handle.
     *
     * @returns The URL, or undefined.
     */
    url: (key: string | number) =>
      typeof key === 'number' ? entries[key - 1]?.src : entries.find((e) => e.id === key)?.src,
  };
  const engine = {
    scene,
    camera,
    graph: new SceneGraph(scene),
    assets,
    renderer: {},
    ctx: { caps: { webgpu: characters, characters }, config: { splatBlend: 'characters' } },
  } as unknown as Engine;
  return { engine, scene, warnings: [], logs: [] };
}

/** The guide, with a GNM pack beside it. */
const GNM_ENTRY: FakeEntry = {
  id: 'char.guide',
  type: 'character',
  src: '/characters/guide/scene.json',
  rig: { backend: 'gnm', pack: '/generated/myra_head.e64.aosrig' },
};

/** The guide as it shipped before the pack: a rig this bridge cannot draw. */
const ORL_ENTRY: FakeEntry = {
  id: 'char.guide',
  type: 'character',
  src: '/characters/guide/scene.json',
  rig: { backend: 'orl' },
};

/** A skinned body, as the manifest declares one. */
const SKINNED_ENTRY: FakeEntry = {
  id: 'char.hero',
  type: 'character',
  src: '/assets/aosrig_v0.glb',
  rig: { backend: 'skinned' },
};

/** A bone the clips drive that head aim never touches, so the two are separable. */
const FREE_BONE = 'c_arm';

/**
 * A clip holding one bone at a fixed rotation about Y, with `extras.aos` on it.
 *
 * `GLTFLoader` copies a glTF animation's `extras` into `clip.userData`, so this
 * is exactly the shape the real exporter produces.
 *
 * @param name Clip name.
 * @param bone Bone the track drives.
 * @param angle Rotation in radians.
 * @param aos What `extras.aos` says about the clip.
 *
 * @returns The clip.
 */
function aosClip(name: string, bone: string, angle: number, aos: unknown): AnimationClip {
  const s = Math.sin(angle / 2);
  const c = Math.cos(angle / 2);
  const clip = new AnimationClip(name, 1, [
    new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [0, s, 0, c, 0, s, 0, c]),
  ]);
  clip.userData = { aos };
  return clip;
}

/**
 * A synthetic `aosrig_v0`: `root -> c_spine0 -> c_neck -> c_head`, plus one arm
 * bone off the spine, bound to a `SkinnedMesh`.
 *
 * Small enough to assert against, and named exactly as the real rig is, so
 * `profileFor` picks the aosrig profile from it the same way.
 *
 * @param skinned Whether to bind a `SkinnedMesh` at all; false is the "someone
 *   pointed a skinned entry at a static prop" case.
 *
 * @returns The scene and its animations, as a loader would return them.
 */
function makeSkinnedGltf(skinned = true): SkinnedGltf {
  const scene = new Object3D();
  scene.name = 'aosrig_v0';
  const chain = ['root', 'c_spine0', 'c_neck', 'c_head'];
  const bones: Bone[] = [];
  let parent: Object3D = scene;
  for (const name of chain) {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(0, 0.45, 0);
    parent.add(bone);
    bones.push(bone);
    parent = bone;
  }
  const arm = new Bone();
  arm.name = FREE_BONE;
  arm.position.set(0.2, 0, 0);
  bones[1].add(arm);
  bones.push(arm);

  if (skinned) {
    const mesh = new SkinnedMesh(undefined, new MeshStandardNodeMaterial());
    mesh.name = 'body';
    scene.add(mesh);
    mesh.bind(new Skeleton(bones));
  }
  scene.updateMatrixWorld(true);

  return {
    scene,
    animations: [
      aosClip('idle', 'c_spine0', 0, { speed: 0, loop: true, locomotion: true }),
      aosClip('walk', 'c_spine0', 0.5, { speed: 1.4, loop: true, locomotion: true }),
      aosClip('run', 'c_spine0', 1, { speed: 3.6, loop: true, locomotion: true }),
      aosClip('wave', FREE_BONE, 0.8, { loop: true, locomotion: false }),
    ],
  };
}

/**
 * A synthetic `aosrig_v0` with a whole body: the trunk, the neck and the head, both arms
 * with a hand of three knuckles, both legs with a foot and its ball, named as the real rig
 * is, standing on its origin and facing +z.
 *
 * @returns The scene and its one standing clip, as a loader would return them.
 */
function makeBodyGltf(): SkinnedGltf {
  const scene = new Object3D();
  scene.name = 'aosrig_v0';
  const bones: Bone[] = [];
  const add = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    bones.push(bone);
    return bone;
  };
  const hips = add('root', scene, 0, 0.95, 0);
  let spine: Bone = hips;
  for (const [name, y] of [
    ['c_spine0', 0.1],
    ['c_spine1', 0.12],
    ['c_spine2', 0.12],
    ['c_spine3', 0.14],
  ] as const) {
    spine = add(name, spine, 0, y, 0);
  }
  add('c_head', add('c_neck', spine, 0, 0.12, 0), 0, 0.1, 0);
  for (const [side, x] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    const collar = add(`${side}_clavicle`, spine, 0.03 * x, 0.06, 0);
    const upper = add(`${side}_uparm`, collar, 0.15 * x, 0, 0);
    const lower = add(`${side}_lowarm`, upper, 0.02 * x, -0.27, 0);
    const wrist = add(`${side}_wrist`, lower, 0, -0.26, 0.02);
    add(`${side}_index1`, wrist, 0, -0.085, 0.03);
    add(`${side}_middle1`, wrist, 0, -0.09, 0.005);
    add(`${side}_pinky1`, wrist, 0, -0.08, -0.03);
    const thigh = add(`${side}_upleg`, hips, 0.09 * x, -0.04, 0);
    const shin = add(`${side}_lowleg`, thigh, 0.01 * x, -0.42, 0.01);
    add(`${side}_ball`, add(`${side}_foot`, shin, 0, -0.41, -0.02), 0, -0.06, 0.13);
  }
  const mesh = new SkinnedMesh(undefined, new MeshStandardNodeMaterial());
  mesh.name = 'body';
  scene.add(mesh);
  mesh.bind(new Skeleton(bones));
  scene.updateMatrixWorld(true);
  return {
    scene,
    animations: [aosClip('idle', 'c_spine0', 0, { speed: 0, loop: true, locomotion: true })],
  };
}

/** A loader that counts its calls, so "one parse, three spawns" is observable. */
interface CountingLoader {
  /** The loader to hand the bridge. */
  load: (url: string) => Promise<SkinnedGltf>;
  /** URLs asked for, one entry per parse. */
  urls: string[];
}

/**
 * An injected `loadGltf` over one synthetic rig.
 *
 * @param skinned Whether the file has a `SkinnedMesh`.
 *
 * @returns The loader and its call log.
 */
function countingLoader(skinned = true): CountingLoader {
  const urls: string[] = [];
  return {
    urls,
    load: (url: string) => {
      urls.push(url);
      return Promise.resolve(makeSkinnedGltf(skinned));
    },
  };
}

/**
 * Build a bridge over a harness, importing the module fresh each time so the
 * mocks above are in place.
 *
 * @param harness From {@link makeEngine}.
 * @param extra Options merged over the defaults, such as an injected loader.
 *
 * @returns The bridge.
 */
async function makeBridge(
  harness: Harness,
  extra: Partial<CharacterBridgeOptions> = {},
): Promise<CharacterBridge> {
  // The bridge loads both heavy packages with `await import(...)` inside the
  // boot, so pull them into the module registry first: `settle()` then only has
  // to wait for promises, not for vitest to transform a package.
  await Promise.all([
    import('@gameable/character'),
    import('@gameable/splat'),
    import('three/addons/utils/SkeletonUtils.js'),
  ]);
  const { createCharacterBridge } = await import('./characters');
  return createCharacterBridge({
    engine: harness.engine,
    warn: (message) => harness.warnings.push(message),
    log: (message) => harness.logs.push(message),
    onLoadFailed: (info) => failures.push(info),
    ...extra,
  });
}

/**
 * Let every pending promise in an asynchronous boot resolve.
 *
 * A macrotask turn rather than a microtask one, because a boot now begins with
 * `await import(...)` and a module load is not a fixed number of microtasks.
 *
 * @returns Resolves once the boot has settled.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * Spawn entity 1 and wait for the asynchronous boot to finish.
 *
 * @param bridge The bridge.
 * @param parent Where the head hangs.
 *
 * @returns Resolves once the boot has settled.
 */
async function spawnAndSettle(bridge: CharacterBridge, parent: Scene): Promise<void> {
  bridge.spawn({
    entity: 1,
    bundle: 1,
    parent,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  });
  await settle();
}

/**
 * Spawn a skinned character and wait for its boot.
 *
 * @param bridge The bridge.
 * @param parent Where the body hangs.
 * @param extra Fields to override on the spawn request.
 *
 * @returns Resolves once the boot has settled.
 */
async function spawnSkinned(
  bridge: CharacterBridge,
  parent: Object3D,
  extra: Partial<CharacterSpawnRequest> = {},
): Promise<void> {
  bridge.spawn({
    entity: 1,
    bundle: 1,
    parent,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    ...extra,
  });
  await settle();
}

/**
 * A live bone of a spawned character's cloned rig.
 *
 * @param harness The harness whose scene holds the character.
 * @param entity The entity.
 * @param name The bone name.
 *
 * @returns The bone.
 */
function liveBone(harness: Harness, entity: number, name: string): Object3D {
  const holder = harness.scene.getObjectByName(`character:${String(entity)}`);
  const bone = holder?.getObjectByName(name);
  if (bone === undefined) throw new Error(`no bone "${name}" on entity ${String(entity)}`);
  return bone;
}

/**
 * A bone's local rotation, as an angle about Y.
 *
 * @param bone The bone.
 *
 * @returns The angle in radians.
 */
function boneYaw(bone: Object3D): number {
  return 2 * Math.atan2(bone.quaternion.y, bone.quaternion.w);
}

/** A vector with one ARKit channel raised. */
const JAW_OPEN = 17;

/**
 * A harness's warnings as one line.
 *
 * @param harness The harness.
 * @returns Every warning, space-joined.
 */
function warningsOf(harness: Harness): string {
  return harness.warnings.join(' ');
}

beforeEach(() => {
  exportedRuntimes.length = 0;
  webglRuntimes.length = 0;
  webglSinkOptions.length = 0;
  shadowSystems.length = 0;
  keyLights.length = 0;
  exportFailure = false;
  exportTeeth = false;
  mouthBuilt = true;
  exportCorrectivePoints = 0;
  exportSoma = null;
  exportBody = false;
  exportDescriptor = {};
  exportFiles = [];
  sinkCapacities.length = 0;
  sinkOptions.length = 0;
  fakeSplats.length = 0;
  fakeSinkObjects.length = 0;
  exportMouthMesh = false;
  exportLook = undefined;
  loadCalls.length = 0;
  failures.length = 0;
  exportOptions.length = 0;
  controlLog.length = 0;
  renders = 0;
  sinksMade = 0;
  sinksDisposed = 0;
  backendDisposed = false;
  jointLog = [];
  jointPushes = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        /**
         * The pack bytes; the fake backend never parses them.
         *
         * @returns Eight bytes.
         */
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      }),
    ),
  );
});

describe('createCharacterBridge', () => {
  // Load and transform the heavy packages `makeBridge` imports once, here, rather than in
  // whichever test runs first: that costs seconds on a busy machine, not milliseconds.
  beforeAll(async () => {
    await Promise.all([
      import('@gameable/character'),
      import('@gameable/splat'),
      import('three/addons/utils/SkeletonUtils.js'),
      import('./characters'),
    ]);
  }, 60_000);

  it('spawns a GNM head, parents it under the entity and tells the caller', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    let attached = 0;

    bridge.spawn({
      entity: 1,
      bundle: 1,
      parent: harness.scene,
      position: { x: 2, y: 0, z: 3 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      onAttached: () => {
        attached += 1;
      },
    });
    await settle();

    expect(attached, harness.warnings.join('\n')).toBe(1);
    const entry = bridge.entryOf(1);
    expect(entry?.kind).toBe('gnm-rig');
    expect(entry?.ready).toBe(true);
    expect(entry?.bundleId).toBe('char.guide');
    expect(entry?.controls?.length).toBe(LAYOUT.dim);
    expect(sinksMade).toBe(1);

    // The head hangs under the entity, raised to where a head goes.
    const holder = harness.scene.getObjectByName('character:1');
    expect(holder).toBeDefined();
    expect(holder?.position.y).toBeCloseTo(0.6, 5);
    // The command's world position minus the parent's is the local offset.
    expect(holder?.position.x).toBeCloseTo(2, 5);
    expect(holder?.position.z).toBeCloseTo(3, 5);
  });

  it('keeps the placeholder and fetches nothing in the proxy view', async () => {
    const page = globalThis as { __gameableView?: unknown };
    page.__gameableView = 'proxy';
    try {
      const harness = makeEngine([GNM_ENTRY]);
      const bridge = await makeBridge(harness);
      vi.mocked(fetch).mockClear();
      await spawnAndSettle(bridge, harness.scene);
      expect(vi.mocked(fetch)).not.toHaveBeenCalled();
      expect(bridge.entryOf(1)?.kind).toBe('placeholder');
      expect(harness.warnings.filter((w) => w.includes('proxy view'))).toHaveLength(1);
    } finally {
      delete page.__gameableView;
    }
  });

  it('fetches the pack named by rig.pack', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/generated/myra_head.e64.aosrig');
  });

  it('resolves a relative rig.pack against the entry directory', async () => {
    const harness = makeEngine([
      { ...GNM_ENTRY, rig: { backend: 'gnm', pack: 'myra_head.e64.aosrig' } },
    ]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/characters/guide/myra_head.e64.aosrig');
  });

  it('turns set-character-state into animator locomotion', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);

    const velocity: Vec3 = { x: 3, y: 0, z: 4 };
    bridge.setState(1, 'run', velocity, true);

    const entry = bridge.entryOf(1);
    expect(entry?.state).toBe('run');
    // The animator owns the state object the bridge mutates; the velocity it
    // blends from is the one the guest sent, not the name.
    expect(entry?.animator).not.toBeNull();
    bridge.update(1 / 60);
    expect(renders).toBe(1);
  });

  it('maps an ARKit-52 expression into the pack control vector', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);

    const neutral = new Float32Array(52);
    bridge.setExpression(1, 'arkit52', neutral);
    bridge.update(1 / 60);
    // The FIRST push lands even though every control is zero: "never pushed" and
    // "pushed an all-zero neutral" are different states, and a rig that has never been
    // told anything is still at its bind pose. The gate compares against what was
    // pushed, not against zero.
    const rest = controlLog[controlLog.length - 1];
    expect(rest).toBeDefined();
    expect(rest.length).toBe(LAYOUT.dim);
    expect(rest.every((v) => v === 0)).toBe(true);

    // ...and an identical repeat does not reach the rig at all. An idle face resends
    // one vector sixty times a second, and each push used to re-upload the whole
    // expression uniform.
    const pushes = controlLog.length;
    bridge.setExpression(1, 'arkit52', neutral);
    bridge.update(1 / 60);
    expect(controlLog.length).toBe(pushes);

    const open = new Float32Array(52);
    open[JAW_OPEN] = 1;
    bridge.setExpression(1, 'arkit52', open);
    bridge.update(1 / 60);
    const moved = controlLog[controlLog.length - 1];
    // The real `createArkitToGnmMap` put JawOpen somewhere in `lower_face`,
    // which starts after the two eye regions.
    const lowerFaceStart = LAYOUT.regions[0][1] + LAYOUT.regions[1][1];
    const touched = moved.slice(lowerFaceStart, lowerFaceStart + LAYOUT.regions[2][1]);
    expect(touched.some((v) => v !== 0)).toBe(true);
  });

  it('refuses an expression that is not in this character space', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);

    bridge.setExpression(1, 'gnm', new Float32Array(387));
    expect(harness.warnings.some((w) => w.includes('does not match'))).toBe(true);
  });

  it('turns look-at into eye gaze in the control vector tail', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);

    // Far off to one side, so the neck runs out of travel and the eyes take
    // the rest. The aim approaches its target over time, hence the frames.
    bridge.lookAt(1, { x: 20, y: 1.6, z: 0 }, 1);
    for (let i = 0; i < 60; i += 1) bridge.update(1 / 60);

    const controls = controlLog[controlLog.length - 1];
    const gaze = controls.subarray(LAYOUT.exprDim, LAYOUT.exprDim + 4);
    expect(gaze.some((v) => v !== 0)).toBe(true);
    // Both eyes agree, because a pair of eyes converging on one point is one
    // angle to this rig.
    expect(gaze[1]).toBeCloseTo(gaze[3], 6);

    // The neck turned too, and the rig was told about it in its own quaternion
    // order: `(w, x, y, z)`, not three's `(x, y, z, w)`.
    expect(jointLog.map((j) => j.joint)).toEqual(['neck_01', 'neck_02', 'head']);
    expect(jointLog.some((j) => Math.abs(j.rotation[0]) < 0.999)).toBe(true);

    // Clearing the target walks the gaze back to centre.
    bridge.lookAt(1, undefined, 0);
    for (let i = 0; i < 120; i += 1) bridge.update(1 / 60);
    const centred = controlLog[controlLog.length - 1];
    expect(Math.abs(centred[LAYOUT.exprDim + 1])).toBeLessThan(1e-3);
  });

  it('pushes joint overrides only while the aim is still moving', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);

    // The first frame always pushes: the rig has never been handed a rotation.
    bridge.update(1 / 60);
    expect(jointPushes).toBe(1);

    // Nothing is aiming, so the animator keeps writing the same identity rotations —
    // and each push used to rebuild a name->index map, allocate two `J*16` matrices
    // and re-run the whole skin pass in the backend.
    for (let i = 0; i < 30; i += 1) bridge.update(1 / 60);
    expect(jointPushes).toBe(1);

    // A target the neck has to turn toward moves them again, every frame, until the
    // aim converges.
    bridge.lookAt(1, { x: 20, y: 1.6, z: 0 }, 1);
    bridge.update(1 / 60);
    expect(jointPushes).toBe(2);
    for (let i = 0; i < 10; i += 1) bridge.update(1 / 60);
    expect(jointPushes).toBeGreaterThan(2);

    // And once it has settled on the target they stop again.
    for (let i = 0; i < 600; i += 1) bridge.update(1 / 60);
    const settled = jointPushes;
    for (let i = 0; i < 30; i += 1) bridge.update(1 / 60);
    expect(jointPushes).toBe(settled);
  });

  it('attaches a face to the animated head bone and restores the static head on removal', async () => {
    const harness = makeEngine([SKINNED_ENTRY, GNM_ENTRY]);
    const gltf = makeSkinnedGltf();
    const staticHead = new Mesh(undefined, new MeshStandardNodeMaterial());
    staticHead.material.name = 'static-head';
    staticHead.name = 'static-head';
    gltf.scene.add(staticHead);
    const bridge = await makeBridge(harness, { loadGltf: () => Promise.resolve(gltf) });
    await spawnSkinned(bridge, harness.scene);
    bridge.spawn({
      entity: 2,
      bundle: 2,
      parent: harness.scene,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    await settle();
    expect(bridge.attachFace?.(1, 2, 'c_head', 'static-head', [0, 0.05, 0])).toBe(true);
    const face = harness.scene.getObjectByName('character:2')!;
    expect(face.parent?.name).toBe('c_head');
    expect(face.position.y).toBe(0.05);
    const hidden = harness.scene.getObjectByName('static-head')!;
    expect(hidden.visible).toBe(false);
    bridge.despawn(2);
    expect(hidden.visible).toBe(true);
    bridge.dispose();
  });

  it('forwards speech to an optional host player and stops it on despawn', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const speech = { say: vi.fn(), stop: vi.fn() };
    const bridge = await makeBridge(harness, { speech });
    await spawnAndSettle(bridge, harness.scene);
    bridge.say(1, 'A spoken line', 2, '[]');
    expect(speech.say).toHaveBeenCalledWith(1, 'A spoken line', 2, '[]');
    bridge.despawn(1);
    expect(speech.stop).toHaveBeenCalledWith(1);
    expect(harness.logs).toEqual([]);
  });

  it('logs a say() instead of pretending to speak', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);
    bridge.say(1, 'You are awake.');
    expect(harness.logs).toEqual(['[character 1] You are awake.']);
  });

  it('records clip weights even with no clip library to play them', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);
    expect(() => {
      bridge.setClipWeights(1, ['walk', 'run'], new Float32Array([0.3, 0.7]), 1);
      bridge.update(1 / 60);
    }).not.toThrow();
  });

  it('despawn releases the sink, the backend and the scene node', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);

    bridge.despawn(1);
    expect(bridge.entryOf(1)).toBeNull();
    expect(sinksDisposed).toBe(1);
    expect(backendDisposed).toBe(true);
    expect(harness.scene.getObjectByName('character:1')).toBeUndefined();
    // A stale command after despawn is a no-op, not a crash.
    expect(() => {
      bridge.setState(1, 'idle', { x: 0, y: 0, z: 0 }, true);
      bridge.update(1 / 60);
    }).not.toThrow();
  });

  it('keeps the placeholder and warns once for a rig it cannot draw', async () => {
    const harness = makeEngine([ORL_ENTRY]);
    const bridge = await makeBridge(harness);
    let attached = 0;
    bridge.spawn({
      entity: 1,
      bundle: 1,
      parent: harness.scene,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      onAttached: () => {
        attached += 1;
      },
    });
    await settle();

    expect(attached).toBe(0);
    expect(bridge.entryOf(1)?.kind).toBe('placeholder');
    expect(harness.warnings.filter((w) => w.includes('no GNM rig pack'))).toHaveLength(1);
  });

  it('degrades to placeholders on the WebGL fallback without throwing', async () => {
    const harness = makeEngine([GNM_ENTRY], false);
    const bridge = await makeBridge(harness);
    expect(bridge.available).toBe(false);
    await spawnAndSettle(bridge, harness.scene);

    expect(bridge.entryOf(1)?.kind).toBe('placeholder');
    expect(sinksMade).toBe(0);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(harness.warnings.some((w) => w.includes('WebGL fallback'))).toBe(true);
    expect(() => {
      bridge.setState(1, 'walk', { x: 1, y: 0, z: 0 }, true);
      bridge.setExpression(1, 'arkit52', new Float32Array(52));
      bridge.lookAt(1, { x: 0, y: 1, z: 0 }, 1);
      bridge.say(1, 'hello');
      bridge.update(1 / 60);
      bridge.dispose();
    }).not.toThrow();
  });

  it('warns for a bundle handle that is not in the manifest', async () => {
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    bridge.spawn({
      entity: 7,
      bundle: 99,
      parent: harness.scene,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    expect(harness.warnings.some((w) => w.includes('not in the manifest'))).toBe(true);
    expect(bridge.entryOf(7)?.kind).toBe('placeholder');
  });

  it('throws nothing when the pack is missing, and keeps the placeholder', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false, status: 404 })),
    );
    const harness = makeEngine([GNM_ENTRY]);
    const bridge = await makeBridge(harness);
    await spawnAndSettle(bridge, harness.scene);
    expect(bridge.entryOf(1)?.kind).toBe('placeholder');
    expect(harness.warnings.some((w) => w.includes('HTTP 404'))).toBe(true);
  });
});

describe('createCharacterBridge, the skinned path', () => {
  it('clones the body under the entity, registers its clips and drops the placeholder', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const loader = countingLoader();
    const bridge = await makeBridge(harness, { loadGltf: loader.load });
    let attached = 0;

    await spawnSkinned(bridge, harness.scene, {
      onAttached: () => {
        attached += 1;
      },
    });

    expect(attached, harness.warnings.join('\n')).toBe(1);
    expect(loader.urls).toEqual(['/assets/aosrig_v0.glb']);
    const entry = bridge.entryOf(1);
    expect(entry?.kind).toBe('skinned');
    expect(entry?.ready).toBe(true);
    expect(entry?.bundleId).toBe('char.hero');
    expect(entry?.clips).toEqual(['idle', 'walk', 'run', 'wave']);

    // The body hangs under the entity, and it is a CLONE: the source scene the
    // loader handed over is still unparented and reusable.
    const holder = harness.scene.getObjectByName('character:1');
    expect(holder?.getObjectByName('c_head')).toBeDefined();
    // Bind-pose bounds would pop the body out of view mid-wave.
    const mesh = holder?.getObjectByName('body');
    expect(mesh?.frustumCulled).toBe(false);
  });

  it('puts the feet on the floor with the ground offset instead of the head offset', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene, { groundOffset: -1.15 });

    const holder = harness.scene.getObjectByName('character:1');
    expect(holder?.position.y).toBeCloseTo(-1.15, 6);
  });

  it('builds the locomotion blend from extras.aos and blends it by velocity', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    const spine = liveBone(harness, 1, 'c_spine0');

    bridge.setState(1, 'idle', { x: 0, y: 0, z: 0 }, true);
    bridge.update(1 / 60);
    expect(boneYaw(spine)).toBeCloseTo(0, 4);

    bridge.setState(1, 'walk', { x: 1.4, y: 0, z: 0 }, true);
    bridge.update(1 / 60);
    expect(boneYaw(spine)).toBeCloseTo(0.5, 4);

    bridge.setState(1, 'run', { x: 3.6, y: 0, z: 0 }, true);
    bridge.update(1 / 60);
    expect(boneYaw(spine)).toBeCloseTo(1, 4);

    // Between walk and run is between their poses.
    bridge.setState(1, 'run', { x: 2.5, y: 0, z: 0 }, true);
    bridge.update(1 / 60);
    const half = boneYaw(spine);
    expect(half).toBeGreaterThan(0.5);
    expect(half).toBeLessThan(1);
  });

  it('never gives a non-locomotion clip weight from set-character-state', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);

    bridge.setState(1, 'run', { x: 3.6, y: 0, z: 0 }, true);
    for (let i = 0; i < 10; i += 1) bridge.update(1 / 60);
    expect(boneYaw(liveBone(harness, 1, FREE_BONE))).toBeCloseTo(0, 6);
  });

  it('plays a clip the guest asks for by name, with no timeScale warning at rate 1', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);

    bridge.setClipWeights(1, ['wave'], [1], 1);
    bridge.update(1 / 60);
    expect(boneYaw(liveBone(harness, 1, FREE_BONE))).toBeCloseTo(0.8, 4);
    expect(harness.warnings.filter((w) => w.includes('timeScale'))).toEqual([]);
  });

  it('answers a joint query by name, the head and the root by the rig’s own names', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    expect(bridge.jointOf(1, 'head')).toBeNull();
    await spawnSkinned(bridge, harness.scene, { position: { x: 2, y: 0, z: 0 } });
    bridge.update(1 / 60);
    harness.scene.updateMatrixWorld(true);

    const head = bridge.jointOf(1, 'head');
    expect(head?.name).toBe('c_head');
    // Four bones of 0.45 m up the chain, 2 m along x where the character stands.
    expect(head?.position.y).toBeCloseTo(1.8, 4);
    expect(head?.position.x).toBeCloseTo(2, 4);
    expect(bridge.jointOf(1, 'root')?.name).toBe('root');
    expect(bridge.jointOf(1, FREE_BONE)?.name).toBe(FREE_BONE);
    expect(bridge.jointOf(1, 'nothing-here')).toBeNull();
    // A sample handed in is filled, not replaced.
    const out = { position: new Vector3(), quaternion: new Quaternion(), name: '' };
    expect(bridge.jointOf(1, 'head', out)).toBe(out);
    expect(out.position.y).toBeCloseTo(1.8, 4);
    // The wave turns the arm: the sample follows the pose.
    bridge.setClipWeights(1, ['wave'], [1], 1);
    bridge.update(1 / 60);
    harness.scene.updateMatrixWorld(true);
    const arm = bridge.jointOf(1, FREE_BONE);
    expect(2 * Math.atan2(arm?.quaternion.y ?? 0, arm?.quaternion.w ?? 1)).toBeCloseTo(0.8, 3);
  });

  it('hangs an object on a joint at an offset, and takes it off again', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    const sword = new Object3D();
    sword.name = 'sword';
    expect(bridge.attach(1, 'nothing-here', sword)).toBeNull();
    const off = bridge.attach(1, FREE_BONE, sword, { position: [0, 0.1, 0], scale: 2 });
    expect(off).not.toBeNull();
    expect(sword.parent).toBe(liveBone(harness, 1, FREE_BONE));
    expect(sword.position.y).toBe(0.1);
    expect(sword.scale.x).toBe(2);
    harness.scene.updateMatrixWorld(true);
    const at = sword.getWorldPosition(new Vector3());
    // The arm hangs 0.2 m off the spine's second bone (0.9 m up), the sword 0.1 m up the arm.
    expect(at.x).toBeCloseTo(0.2, 4);
    expect(at.y).toBeCloseTo(1.0, 4);
    off?.();
    expect(sword.parent).toBeNull();
  });

  it('faces the character the way the spawn says, a world rotation like the position', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    // A host object with no turn of its own: the character takes the spawn's quarter turn.
    const yaw = Math.PI / 2;
    await spawnSkinned(bridge, harness.scene, {
      rotation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    });
    const holder = harness.scene.getObjectByName('character:1');
    expect(holder).toBeDefined();
    expect(2 * Math.atan2(holder?.quaternion.y ?? 0, holder?.quaternion.w ?? 1)).toBeCloseTo(
      yaw,
      6,
    );
  });

  it('faces nothing twice: an entity object already turned the same way adds no turn', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    const yaw = 0.7;
    const parent = new Object3D();
    parent.quaternion.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    harness.scene.add(parent);
    await spawnSkinned(bridge, parent, {
      rotation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    });
    const holder = parent.getObjectByName('character:1');
    expect(holder?.quaternion.w).toBeCloseTo(1, 6);
  });

  it('queues a clip’s end for the host loop, once, with its name and time', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    // The test rig's clips all loop: a second of the wave comes round once.
    bridge.setClipWeights(1, ['wave'], [1], 1);
    for (let i = 0; i < 70; i += 1) bridge.update(1 / 60);
    expect(bridge.clipEnds).toHaveLength(1);
    expect(bridge.clipEnds[0]).toMatchObject({ entity: 1, clip: 'wave', name: 'loop' });
    bridge.clipEnds.length = 0;
    for (let i = 0; i < 30; i += 1) bridge.update(1 / 60);
    expect(bridge.clipEnds).toHaveLength(0);
  });

  it('aims the head by the aosrig bone names, and moves the live bone', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);

    const overrides = [...(bridge.entryOf(1)?.animator?.jointOverrides.keys() ?? [])];
    expect(overrides).toEqual(['c_neck', 'c_head']);

    const head = liveBone(harness, 1, 'c_head');
    expect(boneYaw(head)).toBeCloseTo(0, 6);

    bridge.lookAt(1, { x: -100, y: 1.6, z: 0 }, 1);
    for (let i = 0; i < 400; i += 1) bridge.update(1 / 60);
    // The animator only folds its overrides into `bodyPose`; the bridge is what
    // puts them on three's bones, and a three skeleton IS the renderer.
    expect(boneYaw(head)).toBeLessThan(-0.1);
    const turned = boneYaw(head);

    // Another 400 frames at the same target must not keep turning: the aim is
    // an absolute pose, not an increment.
    for (let i = 0; i < 400; i += 1) bridge.update(1 / 60);
    expect(boneYaw(head)).toBeCloseTo(turned, 5);

    // Even with every action stopped, so the mixer writes nothing at all.
    bridge.setClipWeights(1, ['wave'], [0], 1);
    for (let i = 0; i < 400; i += 1) bridge.update(1 / 60);
    expect(boneYaw(head)).toBeCloseTo(turned, 5);

    bridge.lookAt(1, undefined, 0);
    for (let i = 0; i < 400; i += 1) bridge.update(1 / 60);
    expect(Math.abs(boneYaw(head))).toBeLessThan(1e-3);
  });

  it('clamps the aim against the entity facing, not the rig root', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    const entity = new Group();
    entity.name = 'entity:1';
    harness.scene.add(entity);
    await spawnSkinned(bridge, entity);

    const head = liveBone(harness, 1, 'c_head');
    bridge.lookAt(1, { x: -100, y: 1.6, z: 0 }, 1);
    for (let i = 0; i < 400; i += 1) bridge.update(1 / 60);
    expect(boneYaw(head)).toBeLessThan(-0.1);

    // Turn the body to face the target. Nothing is left for the neck, and the
    // rig itself is never rotated — it inherits the entity's yaw.
    entity.rotation.y = Math.atan2(-100, 0);
    entity.updateMatrixWorld(true);
    for (let i = 0; i < 400; i += 1) bridge.update(1 / 60);
    expect(Math.abs(boneYaw(head))).toBeLessThan(1e-3);
    const rig = harness.scene.getObjectByName('aosrig_v0');
    expect(rig?.rotation.y).toBe(0);
  });

  it('draws on the WebGL fallback, where a splat character cannot', async () => {
    const harness = makeEngine([SKINNED_ENTRY], false);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    expect(bridge.available).toBe(false);
    await spawnSkinned(bridge, harness.scene);

    expect(bridge.entryOf(1)?.kind).toBe('skinned');
    expect(bridge.entryOf(1)?.ready).toBe(true);
  });

  it('parses the file once for three spawns, and keeps the parse across a despawn', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const loader = countingLoader();
    const bridge = await makeBridge(harness, { loadGltf: loader.load });

    for (const entity of [1, 2, 3]) {
      bridge.spawn({
        entity,
        bundle: 1,
        parent: harness.scene,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      });
    }
    await settle();
    expect(loader.urls).toHaveLength(1);
    expect([1, 2, 3].map((e) => bridge.entryOf(e)?.kind)).toEqual([
      'skinned',
      'skinned',
      'skinned',
    ]);

    // Each clone has its own skeleton, so posing one does not pose the others.
    bridge.setState(1, 'run', { x: 3.6, y: 0, z: 0 }, true);
    bridge.update(1 / 60);
    expect(boneYaw(liveBone(harness, 1, 'c_spine0'))).toBeCloseTo(1, 4);
    expect(boneYaw(liveBone(harness, 2, 'c_spine0'))).toBeCloseTo(0, 4);

    // Despawning is not a reason to re-download three megabytes.
    bridge.despawn(1);
    expect(harness.scene.getObjectByName('character:1')).toBeUndefined();
    await spawnSkinned(bridge, harness.scene);
    expect(loader.urls).toHaveLength(1);
    expect(bridge.entryOf(1)?.kind).toBe('skinned');
  });

  it('keeps the placeholder and warns once for a glTF with no skinned mesh', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader(false).load });
    let attached = 0;
    await spawnSkinned(bridge, harness.scene, {
      onAttached: () => {
        attached += 1;
      },
    });

    expect(attached).toBe(0);
    expect(bridge.entryOf(1)?.kind).toBe('placeholder');
    expect(harness.warnings.filter((w) => w.includes('no skinned mesh'))).toHaveLength(1);
  });

  it('warns once when no clip claims to be locomotion, and still plays them', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, {
      loadGltf: () => {
        const gltf = makeSkinnedGltf();
        return Promise.resolve({
          scene: gltf.scene,
          animations: gltf.animations.filter((c) => c.name === 'wave'),
        });
      },
    });
    await spawnSkinned(bridge, harness.scene);

    expect(bridge.entryOf(1)?.kind).toBe('skinned');
    expect(harness.warnings.filter((w) => w.includes('extras.aos.locomotion'))).toHaveLength(1);

    bridge.setClipWeights(1, ['wave'], [1], 1);
    bridge.update(1 / 60);
    expect(boneYaw(liveBone(harness, 1, FREE_BONE))).toBeCloseTo(0.8, 4);
  });

  it('tints one body without repainting the others cloned from the same file', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    for (const entity of [1, 2]) {
      bridge.spawn({
        entity,
        bundle: 1,
        parent: harness.scene,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      });
    }
    await settle();

    // Green, not red: the default material is white, so `r` going to 0 is a
    // change only a repaint can explain.
    expect(
      bridge.setMaterialParam?.(1, 'color', { tag: 'color', val: { r: 0, g: 1, b: 0, a: 1 } }),
    ).toBe(true);
    const tinted = liveBone(harness, 1, 'body') as unknown as {
      material: { color: { r: number; g: number } };
    };
    const plain = liveBone(harness, 2, 'body') as unknown as {
      material: { color: { r: number; g: number } };
    };
    expect(tinted.material.color.r).toBeCloseTo(0, 6);
    expect(tinted.material.color.g).toBeCloseTo(1, 6);
    // The other body was cloned from the same file and still shares nothing.
    expect(plain.material.color.r).toBeCloseTo(1, 6);
    expect(tinted.material).not.toBe(plain.material);

    // A parameter this path does not understand says so and changes nothing.
    expect(bridge.setMaterialParam?.(1, 'roughness', { tag: 'scalar', val: 0.2 })).toBe(false);
    expect(harness.warnings.some((w) => w.includes('set-material-param'))).toBe(true);
  });

  it('sits a character on a seat that moves, and stands it up again', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, {
      loadGltf: () => Promise.resolve(makeBodyGltf()),
    });
    const entity = new Object3D();
    entity.position.set(4, 0, 4);
    harness.scene.add(entity);
    await spawnSkinned(bridge, entity, { position: { x: 4, y: 0, z: 4 } });
    bridge.update(1 / 60);
    const holder = harness.scene.getObjectByName('character:1') as Object3D;
    const stood = holder.getWorldPosition(new Vector3());
    const armBefore = liveBone(harness, 1, 'l_uparm').quaternion.clone();

    // A thing with a seat, two grips and two rests on it, somewhere else and turned.
    const thing = new Group();
    thing.position.set(-3, 0.2, 7);
    thing.rotation.y = 1.1;
    harness.scene.add(thing);
    const spot = (x: number, y: number, z: number): Object3D => {
      const object = new Object3D();
      object.position.set(x, y, z);
      thing.add(object);
      return object;
    };
    const refreshed: number[] = [];
    const seat = {
      seat: spot(0, 0.8, 0),
      hands: [spot(0.3, 0.82, 0.5), spot(-0.3, 0.82, 0.5)] as const,
      feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)] as const,
      floor: thing,
      refresh: (alpha: number) => refreshed.push(alpha),
    };
    expect(bridge.seat(1, seat)).toBe(true);
    expect(bridge.seat(9, seat)).toBe(false);
    bridge.update(1 / 60, 0.25);

    // The character left its entity: its own frame stands on the thing's base, the middle
    // of its hip joints sits over the seat, each hand and foot is on its spot.
    expect(refreshed).toEqual([0.25]);
    expect(holder.getWorldPosition(new Vector3()).distanceTo(thing.position)).toBeLessThan(1e-6);
    const hipMiddle = (): Vector3 =>
      liveBone(harness, 1, 'l_upleg')
        .getWorldPosition(new Vector3())
        .add(liveBone(harness, 1, 'r_upleg').getWorldPosition(new Vector3()))
        .multiplyScalar(0.5);
    const seatAt = seat.seat.getWorldPosition(new Vector3());
    expect(Math.hypot(hipMiddle().x - seatAt.x, hipMiddle().z - seatAt.z)).toBeLessThan(1e-4);
    expect(hipMiddle().y - seatAt.y).toBeGreaterThan(0.05);
    expect(hipMiddle().y - seatAt.y).toBeLessThan(0.12);
    const seated = bridge.entryOf(1)?.seated ?? null;
    expect(seated).not.toBeNull();
    for (const miss of seated?.miss ?? []) expect(miss).toBeLessThan(0.002);
    expect(liveBone(harness, 1, 'l_uparm').quaternion.angleTo(armBefore)).toBeGreaterThan(0.2);

    // The thing moves: the character goes with it.
    thing.position.x += 5;
    thing.rotation.z = 0.3;
    bridge.update(1 / 60, 0.5);
    const moved = seat.seat.getWorldPosition(new Vector3());
    expect(Math.hypot(hipMiddle().x - moved.x, hipMiddle().z - moved.z)).toBeLessThan(0.05);
    for (const miss of bridge.entryOf(1)?.seated?.miss ?? []) expect(miss).toBeLessThan(0.002);

    // Off: back on its entity, the bones as the animation has them.
    expect(bridge.seat(1, null)).toBe(true);
    bridge.update(1 / 60);
    expect(bridge.entryOf(1)?.seated).toBeNull();
    expect(holder.getWorldPosition(new Vector3()).distanceTo(stood)).toBeLessThan(1e-6);
    expect(liveBone(harness, 1, 'l_uparm').quaternion.angleTo(armBefore)).toBeLessThan(1e-6);
    expect(refreshed).toHaveLength(2);
  });

  it('tells a seat that settles the rider the seconds sat and the joints as the pose has them on the seat', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, {
      loadGltf: () => Promise.resolve(makeBodyGltf()),
    });
    const entity = new Object3D();
    entity.position.set(4, 0, 4);
    harness.scene.add(entity);
    await spawnSkinned(bridge, entity, { position: { x: 4, y: 0, z: 4 } });
    bridge.update(1 / 60);
    const thing = new Group();
    thing.position.set(-3, 0.2, 7);
    harness.scene.add(thing);
    const spot = (x: number, y: number, z: number): Object3D => {
      const object = new Object3D();
      object.position.set(x, y, z);
      thing.add(object);
      return object;
    };
    const seconds: number[] = [];
    const hips: Vector3[] = [];
    const seat = {
      seat: spot(0, 0.8, 0),
      hands: [spot(0.3, 0.82, 0.5), spot(-0.3, 0.82, 0.5)] as const,
      feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)] as const,
      floor: thing,
      settle: (seated: SeatSettle): void => {
        seconds.push(seated.seconds);
        const at = seated.jointAt('l_upleg', new Vector3());
        if (at !== null) hips.push(at);
        expect(seated.jointAt('no_such_joint', new Vector3())).toBeNull();
      },
    };
    expect(bridge.seat(1, seat)).toBe(true);
    for (let i = 0; i < 3; i += 1) bridge.update(1 / 60, 1);
    // Told every frame, the seconds adding up; the joint read is the seated one (over the seat,
    // not where the character stood).
    expect(seconds).toHaveLength(3);
    expect(seconds[2]).toBeCloseTo(3 / 60, 5);
    expect(hips).toHaveLength(3);
    const seatAt = seat.seat.getWorldPosition(new Vector3());
    const last = hips[2];
    expect(Math.hypot(last.x - seatAt.x, last.z - seatAt.z)).toBeLessThan(0.25);
    expect(Math.hypot(last.x - 4, last.z - 4)).toBeGreaterThan(5);
    // Off: no more words.
    expect(bridge.seat(1, null)).toBe(true);
    bridge.update(1 / 60);
    expect(seconds).toHaveLength(3);
  });

  it('makes a rider seat of a thing spots when the seat comes with options (the hips shifted), as the world bridge ride asks', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, {
      loadGltf: () => Promise.resolve(makeBodyGltf()),
    });
    const entity = new Object3D();
    harness.scene.add(entity);
    await spawnSkinned(bridge, entity, { position: { x: 0, y: 0, z: 0 } });
    bridge.update(1 / 60);
    const thing = new Group();
    thing.position.set(2, 0, 2);
    harness.scene.add(thing);
    const spot = (x: number, y: number, z: number): Object3D => {
      const object = new Object3D();
      object.position.set(x, y, z);
      thing.add(object);
      return object;
    };
    const seat = {
      seat: spot(0, 0.8, 0),
      hands: [spot(0.3, 0.82, 0.5), spot(-0.3, 0.82, 0.5)] as const,
      feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)] as const,
      floor: thing,
    };
    const hipMiddle = (): Vector3 =>
      liveBone(harness, 1, 'l_upleg')
        .getWorldPosition(new Vector3())
        .add(liveBone(harness, 1, 'r_upleg').getWorldPosition(new Vector3()))
        .multiplyScalar(0.5);
    expect(bridge.seat(1, seat)).toBe(true);
    bridge.update(1 / 60, 1);
    const plain = hipMiddle();
    // The same spots with the hips shifted 30 cm up: a rider seat is made of them, the hips go there.
    expect(bridge.seat(1, seat, { seatShift: [0, 0.3, 0] })).toBe(true);
    bridge.update(1 / 60, 1);
    bridge.update(1 / 60, 1);
    const shifted = hipMiddle();
    expect(shifted.y - plain.y).toBeGreaterThan(0.25);
    expect(shifted.y - plain.y).toBeLessThan(0.35);
    expect(Math.hypot(shifted.x - plain.x, shifted.z - plain.z)).toBeLessThan(0.02);
    expect(bridge.seat(1, null)).toBe(true);
  });

  it('says so when a character has no body to seat', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.seat(1, { seat: new Object3D() })).toBe(false);
    expect(() => {
      bridge.update(1 / 60);
    }).not.toThrow();
  });

  it('records an expression and warns that a skinned body has no face', async () => {
    const harness = makeEngine([SKINNED_ENTRY]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);

    expect(() => {
      bridge.setExpression(1, 'arkit52', new Float32Array(52));
      bridge.update(1 / 60);
    }).not.toThrow();
    expect(harness.warnings.filter((w) => w.includes('has none'))).toHaveLength(1);
  });
});

describe('exported Gaussian characters', () => {
  const exported: FakeEntry = {
    id: 'char.hero',
    type: 'character',
    src: '/hero/character.json',
    rig: { backend: 'aosrig-splat' },
  };

  it('drives body clips and facial controls together with independent instance lifetimes', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    await spawnSkinned(bridge, harness.scene, { entity: 2 });
    expect(bridge.entryOf(1)?.kind, harness.warnings.join('\n')).toBe('aosrig-splat');
    expect(exportedRuntimes).toHaveLength(2);
    const expression = new Float32Array(52);
    expression[JAW_OPEN] = 1;
    bridge.setExpression(1, 'arkit52', expression);
    bridge.setClipWeights(1, ['wave'], [1], 1);
    bridge.update(0.1);
    expect(exportedRuntimes[0].render).toHaveBeenCalledOnce();
    expect(exportedRuntimes[1].render).toHaveBeenCalledOnce();
    expect(exportedRuntimes[0].render.mock.calls[0][0]).not.toEqual(
      exportedRuntimes[1].render.mock.calls[0][0],
    );
    expect(harness.scene.getObjectByName('character:1')?.getObjectByName('body')?.visible).toBe(
      false,
    );
    bridge.despawn(1);
    expect(exportedRuntimes[0].dispose).toHaveBeenCalledOnce();
    expect(exportedRuntimes[1].dispose).not.toHaveBeenCalled();
    expect(bridge.entryOf(2)?.ready).toBe(true);
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
  });

  it('cleans up the sink and rig on a failed binding load', async () => {
    exportFailure = true;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready).toBe(false);
    expect(sinksMade).toBe(sinksDisposed);
    expect(harness.warnings.join(' ')).toContain('bad binding hash');
    expect(failures).toHaveLength(1);
    expect(failures[0]?.message).toContain('bad binding hash');
    bridge.dispose();
  });

  it('casts shadows by default: the rig, the holder and the captured light reach the shadows', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    expect(bridge.shadows?.info).toBeNull();
    await spawnSkinned(bridge, harness.scene);
    await spawnSkinned(bridge, harness.scene, { entity: 2 });
    // One system for the scene, both characters in it.
    expect(shadowSystems).toHaveLength(1);
    const system = shadowSystems[0];
    expect(system.options.quality).toBe('auto');
    expect(system.characters).toHaveLength(2);
    expect(system.characters[0].character.holder.name).toBe('character:1');
    expect(system.characters[0].character.rig.getObjectByName('body')).toBeDefined();
    expect(system.characters[0].character.captured).toEqual(FAKE_KEY);
    bridge.update(0.1);
    expect(system.updates).toBe(1);
    bridge.despawn(1);
    expect(system.removed).toEqual([system.characters[0].key]);
    bridge.dispose();
    expect(system.disposed).toBe(true);
  });

  it('lights every exported character from one call, and the shadows follow the first sun', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      extras: { lighting: true },
    });
    expect(bridge.lighting?.light).toBeNull();
    const sun = new DirectionalLight(0xffffff, 2);
    sun.position.set(0, 10, 0);
    sun.updateMatrixWorld(true);
    sun.target.updateMatrixWorld(true);
    // Set before any character: kept, and put on each as it becomes ready.
    bridge.lighting?.set({ suns: [sun], ambient: [0.5, 0.5, 0.5], stored: 0.25 });
    await spawnSkinned(bridge, harness.scene);
    const splat = fakeSplats.find((s) => 'setEnvironmentLighting' in s) as unknown as {
      setEnvironmentLighting: ReturnType<typeof vi.fn>;
    };
    expect(splat.setEnvironmentLighting).toHaveBeenCalledTimes(1);
    const options = splat.setEnvironmentLighting.mock.calls[0][0] as {
      radianceSH: number[][];
      emissionWeight: number;
      diffuseWeight: number;
      directionalLights: unknown[];
      pointLights: unknown[];
      wrap: number;
    };
    expect(options.radianceSH).toHaveLength(9);
    expect(options.radianceSH[0][0]).toBeCloseTo(0.5 * 3.5449077);
    expect(options.radianceSH[1]).toEqual([0, 0, 0]);
    expect(options.emissionWeight).toBe(0.25);
    expect(options.diffuseWeight).toBe(0.75);
    expect(options.directionalLights).toEqual([sun]);
    expect(options.pointLights).toEqual([]);
    expect(options.wrap).toBe(0.3);
    // The shadows take the sun as their key on the next update, once, until it turns.
    bridge.update(0.1);
    bridge.update(0.1);
    expect(keyLights).toHaveLength(1);
    expect((keyLights[0] as { direction: number[]; elevation: number }).direction).toEqual([
      0, 1, 0,
    ]);
    expect((keyLights[0] as { elevation: number }).elevation).toBeCloseTo(90);
    sun.position.set(10, 10, 0);
    sun.updateMatrixWorld(true);
    bridge.update(0.1);
    expect(keyLights).toHaveLength(2);
    expect((keyLights[1] as { azimuth: number }).azimuth).toBeCloseTo(90);
    // Off again: the character draws as stored and the shadows read the scene's light.
    bridge.lighting?.set(null);
    expect(splat.setEnvironmentLighting).toHaveBeenLastCalledWith(null);
    expect(keyLights[keyLights.length - 1]).toBeNull();
    expect(harness.warnings.filter((w) => w.includes('surface directions'))).toEqual([]);
    bridge.dispose();
  });

  it("takes a lit character's surrounding light from the probe grid it stands in, easing out of it", async () => {
    const harness = makeEngine([exported]);
    // A place whose grid lights everything west of x = 5 with a band-0 red of 2.
    const place = new Object3D();
    place.userData.probes = {
      at: (x: number, _y: number, _z: number, out: Float32Array) => {
        if (x >= 5) return false;
        out.fill(0);
        out[0] = 2;
        return true;
      },
    };
    harness.scene.add(place);
    (harness.engine as unknown as { get: (name: string) => unknown }).get = (name) => {
      if (name === 'splat') return { added: [place] };
      throw new Error(`no module ${name}`);
    };
    const bridge = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      extras: { lighting: true },
    });
    await spawnSkinned(bridge, harness.scene);
    const splat = fakeSplats.find((s) => 'setEnvironmentProbe' in s) as unknown as {
      setEnvironmentProbe: ReturnType<typeof vi.fn>;
    };
    // Not lit yet: the characters draw as stored, the probes leave them be.
    bridge.update(0.1);
    expect(splat.setEnvironmentProbe).not.toHaveBeenCalled();
    bridge.lighting?.set({ ambient: [0.5, 0.5, 0.5] });
    bridge.update(0.1);
    const red = (): number =>
      (splat.setEnvironmentProbe.mock.lastCall?.[0] as number[][] | undefined)?.[0][0] ?? NaN;
    // Inside the grid: its light at once.
    expect(red()).toBe(2);
    // Out of it: easing back to the light's own surrounding light, not snapping.
    const holder = harness.scene.getObjectByName('character:1');
    holder?.position.set(10, 0, 0);
    holder?.updateMatrixWorld(true);
    bridge.update(0.1);
    const ambient = 0.5 * 3.5449077;
    expect(red()).toBeLessThan(2);
    expect(red()).toBeGreaterThan(ambient);
    for (let i = 0; i < 40; i += 1) bridge.update(0.1);
    expect(red()).toBeCloseTo(ambient, 4);
    // Settled: nothing more is written.
    const calls = splat.setEnvironmentProbe.mock.calls.length;
    bridge.update(0.1);
    expect(splat.setEnvironmentProbe.mock.calls.length).toBe(calls);
    // A place taken out of the scene lights nobody standing where it was; put back, it does.
    holder?.position.set(0, 0, 0);
    holder?.updateMatrixWorld(true);
    harness.scene.remove(place);
    for (let i = 0; i < 40; i += 1) bridge.update(0.1);
    expect(red()).toBeCloseTo(ambient, 4);
    harness.scene.add(place);
    for (let i = 0; i < 40; i += 1) bridge.update(0.1);
    expect(red()).toBeCloseTo(2, 4);
    // Turned off: the probes are not read again.
    const before = splat.setEnvironmentProbe.mock.calls.length;
    bridge.lighting?.set({ ambient: [0.5, 0.5, 0.5], probes: false });
    holder?.position.set(10, 0, 0);
    holder?.updateMatrixWorld(true);
    bridge.update(0.1);
    expect(splat.setEnvironmentProbe.mock.calls.length).toBe(before);
    bridge.dispose();
  });

  it('says once when characters are lit without their surface directions', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    bridge.lighting?.set({ ambient: [1, 1, 1] });
    bridge.lighting?.set({ ambient: [0.5, 0.5, 0.5] });
    expect(harness.warnings.filter((w) => w.includes('surface directions'))).toHaveLength(1);
    bridge.dispose();
  });

  it('starts no shadows when the host says none', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load, shadows: false });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(shadowSystems).toHaveLength(0);
    expect(bridge.shadows?.quality).toBe('off');
    bridge.shadows?.setQuality('soft');
    expect(bridge.shadows?.quality).toBe('off');
    bridge.dispose();
  });

  it('keeps a level and a place given before the first character, and applies them', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      shadows: 'simple',
    });
    expect(bridge.shadows?.quality).toBe('simple');
    bridge.shadows?.setQuality('contact');
    const place = {} as never;
    bridge.shadows?.addPlace(place);
    // A caster given before the shadows start is kept and passed on; one taken back is not.
    const prop = new Object3D();
    const dropped = new Object3D();
    bridge.shadows?.addCaster(prop);
    bridge.shadows?.addCaster(dropped);
    bridge.shadows?.removeCaster(dropped);
    await spawnSkinned(bridge, harness.scene);
    expect(shadowSystems[0].options.quality).toBe('contact');
    expect(shadowSystems[0].places).toEqual([place]);
    expect(shadowSystems[0].casters).toEqual([prop]);
    expect(bridge.shadows?.quality).toBe('contact');
    bridge.shadows?.setQuality('off');
    expect(shadowSystems[0].quality).toBe('off');
    bridge.dispose();
  });

  it('does not call the failure channel for an optional part that is not there', async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(bridge.entryOf(1)?.mouth).toBeNull();
    expect(bridge.entryOf(1)?.corrective).toBeNull();
    expect(failures).toEqual([]);
    bridge.dispose();
  });

  it('draws the mouth interior when the package carries it', async () => {
    exportTeeth = true;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    await spawnSkinned(bridge, harness.scene, { entity: 2 });
    // The runtime, and the mouth for its own soft mask, draw on the engine's renderer; no
    // stencil buffer is asked of the frame and nothing is logged.
    expect(exportOptions[0].renderer).toBe(harness.engine.renderer);
    expect(exportOptions[0].mouth?.renderer).toBe(harness.engine.renderer);
    expect(exportOptions[1].mouth?.sink).toBeDefined();
    expect(bridge.entryOf(1)?.mouth).not.toBeNull();
    expect(bridge.entryOf(2)?.mouth).not.toBeNull();
    expect(harness.logs).toEqual([]);
    expect(harness.warnings).toEqual([]);
    // A character sink and a teeth sink each, all given back.
    expect(sinksMade).toBe(4);
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
  });

  it('asks the loader for the extras a host wants, both by default', async () => {
    const plain = makeEngine([exported]);
    const both = await makeBridge(plain, { loadGltf: countingLoader().load });
    await spawnSkinned(both, plain.scene);
    // The loading order's fetch and the pause always ride along; the extras are the host's.
    expect(loadCalls[0]?.[2]).toEqual({
      name: 'char.hero',
      pause: expect.any(Function) as unknown,
      mouth: true,
      corrective: true,
      mouthMesh: 'off',
      cloth: true,
      sharedClips: true,
      hair: true,
      fetch: both.loading?.fetch,
    });
    both.dispose();
    const harness = makeEngine([exported]);
    const noMouth = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      extras: { mouth: false },
    });
    await spawnSkinned(noMouth, harness.scene);
    expect(loadCalls[1]?.[2]).toEqual({
      name: 'char.hero',
      pause: expect.any(Function) as unknown,
      mouth: false,
      corrective: true,
      mouthMesh: 'off',
      cloth: true,
      sharedClips: true,
      hair: true,
      fetch: noMouth.loading?.fetch,
    });
    noMouth.dispose();
    const frozen = makeEngine([exported]);
    const textured = await makeBridge(frozen, {
      loadGltf: countingLoader().load,
      extras: { mouth: false, mouthMesh: 'textured' },
    });
    await spawnSkinned(textured, frozen.scene);
    expect(loadCalls[2]?.[2]).toEqual({
      name: 'char.hero',
      pause: expect.any(Function) as unknown,
      mouth: false,
      corrective: true,
      mouthMesh: 'textured',
      cloth: true,
      sharedClips: true,
      hair: true,
      fetch: textured.loading?.fetch,
    });
    textured.dispose();
    // a host that will swap in a fuller copy keeps the head and skeleton for it
    const lighter = makeEngine([exported]);
    const first = await makeBridge(lighter, {
      loadGltf: countingLoader().load,
      extras: { keepSharedFiles: true },
    });
    await spawnSkinned(first, lighter.scene);
    expect(loadCalls[3]?.[2]).toMatchObject({ keepShared: true });
    first.dispose();
  });

  it("hands the loader the host's fetch, so a private store's files carry its key", async () => {
    const harness = makeEngine([exported]);
    let keyedCalls = 0;
    const keyed = (): Promise<Response> => {
      keyedCalls += 1;
      return Promise.resolve(new Response(''));
    };
    // Under the loading order the host's fetch is what the order's fetch goes out through.
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load, fetch: keyed });
    await spawnSkinned(bridge, harness.scene);
    const through = (loadCalls[0]?.[2] as { fetch?: typeof fetch } | undefined)?.fetch;
    expect(through).toBe(bridge.loading?.fetch);
    await through?.('/elsewhere/file.bin');
    expect(keyedCalls).toBe(1);
    bridge.dispose();
    // With the order switched off it is handed over as it is, or not at all.
    const direct = makeEngine([exported]);
    const asIs = await makeBridge(direct, {
      loadGltf: countingLoader().load,
      fetch: keyed,
      loading: false,
    });
    await spawnSkinned(asIs, direct.scene);
    expect((loadCalls[1]?.[2] as { fetch?: unknown } | undefined)?.fetch).toBe(keyed);
    asIs.dispose();
    const plain = makeEngine([exported]);
    const none = await makeBridge(plain, { loadGltf: countingLoader().load, loading: false });
    await spawnSkinned(none, plain.scene);
    expect(loadCalls[2]?.[2]).not.toHaveProperty('fetch');
    none.dispose();
  });

  it("draws a character with the colours as stored on the engine's layer and the size-aware point when nothing asks for a look by name (the default, chosen by eye against the other looks)", async () => {
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(sinkOptions.map((o) => o.pointShape)).toEqual(['size-aware']);
    expect(fakeSinkObjects[0].userData[SPLAT_LAYER_FLAG]).toBe(true);
    bridge.dispose();
  });

  it("takes the look from the package, over it the manifest, over both the host's extras", async () => {
    // the package asks for the line's old point and blend
    exportLook = { pointShape: 'engine', blend: 'linear' };
    const packaged = makeEngine([exported]);
    const fromPackage = await makeBridge(packaged, { loadGltf: countingLoader().load });
    await spawnSkinned(fromPackage, packaged.scene);
    expect(sinkOptions.at(-1)?.pointShape).toBe('engine');
    expect(fakeSinkObjects.at(-1)?.userData[SPLAT_LAYER_FLAG]).toBe(false);
    fromPackage.dispose();
    // the manifest says the studio's point, and nothing about the blend: the package's linear blend stands
    const manifested = makeEngine([
      { ...exported, rig: { backend: 'aosrig-splat', look: { pointShape: 'studio' } } },
    ]);
    const fromManifest = await makeBridge(manifested, { loadGltf: countingLoader().load });
    await spawnSkinned(fromManifest, manifested.scene);
    expect(sinkOptions.at(-1)?.pointShape).toBe('studio');
    expect(fakeSinkObjects.at(-1)?.userData[SPLAT_LAYER_FLAG]).toBe(false);
    fromManifest.dispose();
    // the host's extras win over both
    const hosted = makeEngine([
      { ...exported, rig: { backend: 'aosrig-splat', look: { pointShape: 'studio' } } },
    ]);
    const fromHost = await makeBridge(hosted, {
      loadGltf: countingLoader().load,
      extras: { pointShape: 'full-opacity', blend: 'linear' },
    });
    await spawnSkinned(fromHost, hosted.scene);
    expect(sinkOptions.at(-1)?.pointShape).toBe('full-opacity');
    expect(fakeSinkObjects.at(-1)?.userData[SPLAT_LAYER_FLAG]).toBe(false);
    fromHost.dispose();
  });

  it("gives the sink room for a pose correction's new splats", async () => {
    const plain = makeEngine([exported]);
    const without = await makeBridge(plain, { loadGltf: countingLoader().load });
    await spawnSkinned(without, plain.scene);
    expect(sinkCapacities).toEqual([128]);
    without.dispose();
    exportCorrectivePoints = 3094;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(sinkCapacities).toEqual([128, 128 + 3094]);
    expect(bridge.entryOf(1)?.corrective).toBeNull();
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
  });

  it('gives the teeth sink back when the mouth could not be built', async () => {
    exportTeeth = true;
    mouthBuilt = false;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.kind).toBe('aosrig-splat');
    expect(bridge.entryOf(1)?.mouth).toBeNull();
    expect(sinksMade).toBe(2);
    expect(sinksDisposed).toBe(1);
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
  });

  it('swaps in a fuller copy with every extra the first was made with, and back again', async () => {
    // (the old points go on the next frame: here, at once)
    vi.stubGlobal('requestAnimationFrame', (next: (t: number) => void) => {
      next(0);
      return 0;
    });
    exportTeeth = true;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      extras: { pointShape: 'studio', pointHooks: true },
    });
    await spawnSkinned(bridge, harness.scene);
    // a line being spoken: the jaw open on the lighter copy
    const expression = new Float32Array(52);
    expression[JAW_OPEN] = 1;
    bridge.setExpression(1, 'arkit52', expression);
    bridge.update(0.1);
    const spoken = exportedRuntimes[0].render.mock.calls.at(-1)?.[0] as Float32Array;
    await bridge.upgrade?.(1, '/hero/full/character.json');
    // the loader, the mouth, the rest points and the point shape: as the first copy's
    const firstExtras = { ...(loadCalls[0]?.[2] as Record<string, unknown>) };
    delete firstExtras.sharedClips;
    delete firstExtras.pause;
    expect(loadCalls[1]?.[2]).toMatchObject({ ...firstExtras, sharedClips: false });
    expect(exportOptions[1].restPoints).toBe(exportOptions[0].restPoints);
    expect(exportOptions[1].restPoints).toBe(true);
    expect(exportOptions[1].mouth?.sink).toBeDefined();
    expect(exportOptions[1].mouth?.sink).not.toBe(exportOptions[0].mouth?.sink);
    // character, teeth; then the new character's, the new teeth's
    expect(sinkOptions.map((o) => o.pointShape)).toEqual(['studio', 'studio', 'studio', 'studio']);
    // what the game set on the old points is taken over by the new ones
    expect(fakeSplats[2].copyDrawingFrom).toHaveBeenCalledWith(fakeSplats[0]);
    expect(bridge.entryOf(1)?.mouth).not.toBeNull();
    // the old points and their teeth are given back; the spoken face goes on, on the new points
    expect(exportedRuntimes[0].dispose).toHaveBeenCalledOnce();
    expect(sinksDisposed).toBe(2);
    bridge.update(0.1);
    expect(exportedRuntimes[1].render).toHaveBeenCalled();
    expect(exportedRuntimes[1].render.mock.calls.at(-1)?.[0]).toEqual(spoken);
    // and back to the lighter copy (a game easing its load): the same extras again
    await bridge.upgrade?.(1, '/hero/character.json');
    expect(loadCalls[2]?.[2]).toMatchObject({ ...firstExtras, sharedClips: false });
    expect(exportOptions[2]).toMatchObject({ restPoints: true });
    expect(exportOptions[2].mouth?.sink).toBeDefined();
    expect(fakeSplats[4].copyDrawingFrom).toHaveBeenCalledWith(fakeSplats[2]);
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
    vi.unstubAllGlobals();
  });

  it("swaps in a fuller copy with the package's frozen mouth when the host draws it", async () => {
    vi.stubGlobal('requestAnimationFrame', (next: (t: number) => void) => {
      next(0);
      return 0;
    });
    exportMouthMesh = true;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      extras: { mouthMesh: 'textured', mouthTextureSize: 1024 },
    });
    await spawnSkinned(bridge, harness.scene);
    expect(exportOptions[0].mouth).toMatchObject({ mode: 'textured', textureSize: 1024 });
    await bridge.upgrade?.(1, '/hero/full/character.json');
    // the swapped-in copy draws its mouth as the first did: before, it was loaded with the mouth off
    expect(loadCalls[1]?.[2]).toMatchObject({ mouthMesh: 'textured' });
    expect(exportOptions[1].mouth).toMatchObject({ mode: 'textured', textureSize: 1024 });
    expect(bridge.entryOf(1)?.mouth).not.toBeNull();
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
    vi.unstubAllGlobals();
  });

  it('builds the drawing before the character is called ready, unless told not to', async () => {
    const harness = makeEngine([exported]);
    const readyWhenBuilt: boolean[] = [];
    let built: unknown = null;
    (harness.engine.renderer as { compileAsync?: unknown }).compileAsync = (object: unknown) => {
      built = object;
      readyWhenBuilt.push(bridge.entryOf(1)?.ready ?? false);
      return Promise.resolve();
    };
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready).toBe(true);
    // Built once, on the character's own points, while it was still not ready.
    expect(readyWhenBuilt).toEqual([false]);
    // The fake sink's object is the one `Scene` under the character's holder.
    const holder = harness.scene.getObjectByName('character:1');
    expect(built).toBe(holder?.children.find((child) => child.type === 'Scene'));
    bridge.dispose();

    const plain = makeEngine([exported]);
    let builds = 0;
    (plain.engine.renderer as { compileAsync?: unknown }).compileAsync = () => {
      builds += 1;
      return Promise.resolve();
    };
    const asBefore = await makeBridge(plain, {
      loadGltf: countingLoader().load,
      buildAhead: false,
    });
    await spawnSkinned(asBefore, plain.scene);
    expect(asBefore.entryOf(1)?.ready).toBe(true);
    expect(builds).toBe(0);
  });

  it("compiles the swapped-in copy's passes before the swap is marked compiled", async () => {
    // (the old points go on the next frame: here, at once)
    vi.stubGlobal('requestAnimationFrame', (next: (t: number) => void) => {
      next(0);
      return 0;
    });
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    swapTrace.length = 0;
    await bridge.upgrade?.(1, '/hero/full/character.json', {
      onStage: (stage: string) => {
        swapTrace.push(stage);
      },
    });
    // the new copy's compile, after its build and before the bridge calls it compiled
    const at = swapTrace.indexOf('runtime.compile');
    expect(at).toBeGreaterThan(swapTrace.indexOf('built'));
    expect(at).toBeLessThan(swapTrace.indexOf('compiled'));
    bridge.dispose();
    vi.unstubAllGlobals();
  });

  it.each([
    { webgpu: true, deform: 'tsl', cloth: true },
    { webgpu: false, deform: 'tsl', cloth: false },
    { webgpu: true, deform: 'webgl-skin', cloth: false },
  ] as const)(
    'fetches bridge cloth according to its drawing path (%j)',
    async (path) => {
      const harness = makeEngine([exported], path.webgpu);
      const bridge = await makeBridge(harness, {
        loadGltf: countingLoader().load,
        deform: path.deform,
      });
      try {
        await spawnSkinned(bridge, harness.scene);
        expect(loadCalls[0]?.[2]).toMatchObject({ cloth: path.cloth });
        vi.stubGlobal('requestAnimationFrame', (next: (t: number) => void) => {
          next(0);
          return 0;
        });
        const upgradeUrl = `/hero/${path.deform}-${String(path.webgpu)}/character.json`;
        await bridge.upgrade?.(1, upgradeUrl);
        expect(loadCalls.find(([url]) => url === upgradeUrl)?.[2]).toMatchObject({
          cloth: path.cloth,
        });
      } finally {
        bridge.dispose();
        vi.unstubAllGlobals();
      }
    },
    15_000,
  );

  it('draws on WebGL too, through the TSL passes', async () => {
    const harness = makeEngine([exported], false);
    const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
    await spawnSkinned(bridge, harness.scene);
    expect(exportedRuntimes).toHaveLength(1);
    expect(exportOptions[0].webgl).toBe(true);
    expect(exportOptions[0].deform).toBe('tsl');
    expect(webglRuntimes).toHaveLength(0);
    expect(bridge.entryOf(1)?.kind).toBe('aosrig-splat');
    expect(harness.warnings.join(' ')).toContain('draw through the TSL passes');
    bridge.dispose();
  });

  it('deforms through the WGSL compute pass on WebGPU when asked, and through the TSL passes by default', async () => {
    const asked = makeEngine([exported]);
    const wgsl = await makeBridge(asked, { loadGltf: countingLoader().load, deform: 'wgsl' });
    await spawnSkinned(wgsl, asked.scene);
    expect(exportOptions[0].deform).toBe('wgsl');
    expect(exportOptions[0].webgl).toBeUndefined();
    wgsl.dispose();
    const plain = makeEngine([exported]);
    const tsl = await makeBridge(plain, { loadGltf: countingLoader().load });
    await spawnSkinned(tsl, plain.scene);
    expect(exportOptions[1].deform).toBe('tsl');
    tsl.dispose();
    // on the WebGL fallback the compute pass cannot run: the TSL passes, with one warning
    const fallback = makeEngine([exported], false);
    const asTsl = await makeBridge(fallback, { loadGltf: countingLoader().load, deform: 'wgsl' });
    await spawnSkinned(asTsl, fallback.scene);
    expect(exportOptions[2].deform).toBe('tsl');
    expect(exportOptions[2].webgl).toBe(true);
    expect(warningsOf(fallback)).toContain('deform "wgsl" needs WebGPU');
    asTsl.dispose();
  });

  it('moves on the WebGL fallback through the fallback skin when asked, with the same look', async () => {
    const harness = makeEngine([exported], false);
    const bridge = await makeBridge(harness, {
      loadGltf: countingLoader().load,
      deform: 'webgl-skin',
    });
    await spawnSkinned(bridge, harness.scene);
    // no compute runtime, one fallback runtime on a fallback splat of the character's capacity and the default look
    expect(exportedRuntimes).toHaveLength(0);
    expect(webglRuntimes, harness.warnings.join(' ')).toHaveLength(1);
    expect(webglSinkOptions).toEqual([
      { capacity: 128, colorSpace: 'srgb', pointShape: 'size-aware' },
    ]);
    expect(bridge.entryOf(1)?.kind).toBe('aosrig-splat');
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(bridge.entryOf(1)?.runtime).toBe(webglRuntimes[0]);
    // the one warning says what still draws there
    expect(harness.warnings.join(' ')).toContain('draw through the fallback skin');
    expect(harness.warnings.join(' ')).not.toContain('require WebGPU');
    // the character's points are flagged for the layer (the colours as stored), as on WebGPU
    expect(fakeSinkObjects[0].userData[SPLAT_LAYER_FLAG]).toBe(true);
    bridge.update(0.1);
    expect(webglRuntimes[0].render).toHaveBeenCalledOnce();
    expect(harness.scene.getObjectByName('character:1')?.getObjectByName('body')?.visible).toBe(
      false,
    );
    bridge.despawn(1);
    expect(webglRuntimes[0].dispose).toHaveBeenCalledOnce();
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
  });

  it('keeps the placeholder on WebGL when the host says webglFallback: false, as before', async () => {
    const harness = makeEngine([exported], false);
    const bridge = await makeBridge(harness, { webglFallback: false });
    await spawnSkinned(bridge, harness.scene);
    expect(exportedRuntimes).toHaveLength(0);
    expect(webglRuntimes).toHaveLength(0);
    expect(harness.warnings.join(' ')).toContain('require WebGPU');
    bridge.dispose();
  });
});

describe('exported Gaussian characters, version 2 (the aosrig-v2 skeleton)', () => {
  const exported: FakeEntry = {
    id: 'char.hero',
    type: 'character',
    src: '/hero/character.json',
    rig: { backend: 'aosrig-splat', clips: ['../clips/shared.json'] },
  };

  /**
   * A small aosrig-v2 skeleton (Root, Hips, a spine, two neck joints, the head and an arm)
   * and one clip that turns the arm, parsed by the real readers.
   *
   * @returns What the loader would hand the bridge as `bundle.soma`.
   */
  async function fixtureSoma(): Promise<unknown> {
    const { parseSomaClips, parseSomaSkeleton } = await import('@gameable/character');
    const chain: [string, number, [number, number, number]][] = [
      ['Root', -1, [0, 0, 0]],
      ['Hips', 0, [0, 1, 0]],
      ['Chest', 1, [0, 0.3, 0]],
      ['Neck1', 2, [0, 0.2, 0]],
      ['Neck2', 3, [0, 0.05, 0]],
      ['Head', 4, [0, 0.05, 0]],
      ['LeftForeArm', 2, [0.3, 0.1, 0]],
    ];
    const identity = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    const skeleton = parseSomaSkeleton(
      {
        format: 'aosrig-v2',
        floor_y: 0,
        ground_offset: 0,
        joints: chain.map(([name, parent, at]) => ({
          name,
          parent,
          local_position: at,
          local_rotation_xyzw: [0, 0, 0, 1],
          inverse_bind_matrix_row_major: identity,
        })),
      },
      chain.map(([name]) => name),
    );
    const frames = 3;
    const turn = [0, 0, Math.sin(0.4), Math.cos(0.4)];
    const clips = parseSomaClips(
      {
        format: 'soma-clips',
        version: 1,
        clips: [
          {
            name: 'ual_celebration',
            loop: true,
            fps: 30,
            frames,
            bones: { LeftForeArm: [0, 0, 0, 1, ...turn, ...turn] },
            root: [0, 1, 0, 0, 1, 0, 0, 1, 0],
          },
        ],
      },
      skeleton,
    );
    return { skeleton, clips: clips.clips };
  }

  it('builds the body from the package, plays its clips by name and draws them', async () => {
    exportSoma = await fixtureSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const entry = bridge.entryOf(1);
    expect(entry?.kind, harness.warnings.join('\n')).toBe('aosrig-splat');
    expect(entry?.clips).toEqual(['ual_celebration']);
    // the shared clip files the manifest names reach the loader
    expect(loadCalls[0]?.[2]).toMatchObject({ clipFiles: ['../clips/shared.json'] });
    const rest = liveBone(harness, 1, 'LeftForeArm').quaternion.clone();
    bridge.setClipWeights(1, ['ual_celebration'], [1], 1);
    bridge.update(1 / 30);
    expect(exportedRuntimes[0].render).toHaveBeenCalledOnce();
    expect(liveBone(harness, 1, 'LeftForeArm').quaternion.angleTo(rest)).toBeGreaterThan(0.01);
    bridge.dispose();
    expect(sinksMade).toBe(sinksDisposed);
  });

  /**
   * A body.glb as GLTFLoader would hand it over: one skinned triangle on the named joints.
   *
   * @param joints The joint names its skin uses.
   * @returns A loader that answers every URL with it.
   */
  function bodyLoader(joints: string[]): CharacterBridgeOptions['loadGltf'] {
    return () => {
      const bones = joints.map((name) => Object.assign(new Bone(), { name }));
      const geometry = makeSkinnedGltf().scene.getObjectByProperty('isSkinnedMesh', true) as
        SkinnedMesh | undefined;
      const mesh = new SkinnedMesh(geometry?.geometry, new MeshStandardNodeMaterial());
      mesh.bind(new Skeleton(bones));
      const scene = new Group();
      scene.add(bones[0], mesh);
      return Promise.resolve({ scene, animations: [] });
    };
  }

  it('never walks in place: a walk blend with no standing clip is not used', async () => {
    const soma = (await fixtureSoma()) as { skeleton: unknown; clips: Record<string, unknown>[] };
    // the fixture's clip, tagged as a walk: the only locomotion clip, none at speed 0
    soma.clips = soma.clips.map((c) => ({ ...c, name: 'walk', locomotion: true, speed: 1.2 }));
    exportSoma = soma;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const rest = liveBone(harness, 1, 'LeftForeArm').quaternion.clone();
    for (let i = 0; i < 10; i += 1) bridge.update(1 / 30);
    expect(liveBone(harness, 1, 'LeftForeArm').quaternion.angleTo(rest)).toBeLessThan(1e-6);
    expect(harness.logs.join(' ')).toContain('no standing clip');
    expect(harness.warnings).toEqual([]);
    bridge.setClipWeights(1, ['walk'], [1], 1);
    bridge.update(1 / 30);
    expect(liveBone(harness, 1, 'LeftForeArm').quaternion.angleTo(rest)).toBeGreaterThan(0.01);
    bridge.dispose();
  });

  it('binds its body mesh to the live bones, hidden, for the shadows', async () => {
    exportSoma = await fixtureSoma();
    exportBody = true;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: bodyLoader(['Hips', 'Head']) });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
    const body = liveBone(harness, 1, 'body') as SkinnedMesh;
    expect(body.isSkinnedMesh).toBe(true);
    expect(body.visible).toBe(false);
    expect(body.skeleton.bones[1]).toBe(liveBone(harness, 1, 'Head'));
    bridge.dispose();
  });

  it('still loads, without shadows, when the body mesh skins a joint it does not have', async () => {
    exportSoma = await fixtureSoma();
    exportBody = true;
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { loadGltf: bodyLoader(['Hips', 'Tail']) });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(harness.warnings.join(' ')).toContain('casts no shadow');
    bridge.dispose();
  });

  it('makes a creature without a body mesh one of its own points, on the live bones, for the shadows', async () => {
    const soma = (await fixtureSoma()) as { skeleton: object };
    exportSoma = { ...soma, skeleton: { ...soma.skeleton, kind: 'creature' } };
    // a block of points 1 m tall, the half above 0.5 m on joint 5 (the head)
    const points: [number, number, number][] = [];
    for (let x = 0; x < 12; x += 1)
      for (let y = 0; y < 100; y += 1)
        for (let z = 0; z < 12; z += 1) points.push([x * 0.01, y * 0.01, z * 0.01]);
    const header = new TextEncoder().encode(
      `ply\nformat binary_little_endian 1.0\nelement vertex ${String(points.length)}\n` +
        'property float x\nproperty float y\nproperty float z\nend_header\n',
    );
    const ply = new Uint8Array(header.length + points.length * 12);
    ply.set(header);
    const bindings = new Uint8Array(32 + points.length * 112);
    const at = new DataView(ply.buffer, header.length);
    const bound = new DataView(bindings.buffer, 32);
    points.forEach((point, i) => {
      point.forEach((v, axis) => {
        at.setFloat32(i * 12 + axis * 4, v, true);
      });
      bound.setUint32(i * 112, point[1] < 0.5 ? 1 : 5, true);
      bound.setFloat32(i * 112 + 16, 1, true);
    });
    exportFiles = [
      ['character.ply', ply],
      ['bindings.bin', bindings],
    ];
    exportDescriptor = { plyToCharacter: [1, 0, 0, 0, 0, 1, 0, 0.25, 0, 0, 1, 0, 0, 0, 0, 1] };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
    const body = liveBone(harness, 1, 'body') as SkinnedMesh;
    expect(body.isSkinnedMesh).toBe(true);
    expect(body.visible).toBe(false);
    expect(body.skeleton.bones[5]).toBe(liveBone(harness, 1, 'Head'));
    body.geometry.computeBoundingBox();
    expect(body.geometry.boundingBox?.min.y).toBeCloseTo(0.25, 3);
    expect(body.geometry.boundingBox?.max.y).toBeCloseTo(1.25, 1);
    bridge.dispose();
  });

  it("aims the head over the new skeleton's two neck joints and its head", async () => {
    exportSoma = await fixtureSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const overrides = [...(bridge.entryOf(1)?.animator?.jointOverrides.keys() ?? [])];
    expect(overrides).toEqual(['Neck1', 'Neck2', 'Head']);
    const head = liveBone(harness, 1, 'Head');
    const before = head.getWorldDirection(new Vector3()).clone();
    bridge.lookAt(1, { x: -100, y: 1.5, z: 0 }, 1);
    for (let i = 0; i < 300; i += 1) bridge.update(1 / 60);
    head.updateWorldMatrix(true, false);
    expect(head.getWorldDirection(new Vector3()).angleTo(before)).toBeGreaterThan(0.1);
    bridge.dispose();
  });
});

describe('exported Gaussian characters, version 2: the idle, the life and the holds', () => {
  const exported: FakeEntry = {
    id: 'char.hero',
    type: 'character',
    src: '/hero/character.json',
    rig: { backend: 'aosrig-splat' },
  };

  /**
   * A small aosrig-v2 skeleton (Root, Hips a metre up, a spine, two neck joints, the head
   * with two eyes, a collar bone and an arm, two legs) and its `idle`: a standing clip made
   * on a neutral body whose hips stand at 0.9 m, tagged as the walk blend's standing clip,
   * turning the arm and the head a little.
   *
   * @returns What the loader would hand the bridge as `bundle.soma`.
   */
  async function standingSoma(): Promise<unknown> {
    const { parseSomaClips, parseSomaSkeleton } = await import('@gameable/character');
    const chain: [string, number, [number, number, number]][] = [
      ['Root', -1, [0, 0, 0]],
      ['Hips', 0, [0, 1, 0]],
      ['Spine1', 1, [0, 0.1, 0]],
      ['Spine2', 2, [0, 0.1, 0]],
      ['Chest', 3, [0, 0.2, 0]],
      ['Neck1', 4, [0, 0.1, 0]],
      ['Neck2', 5, [0, 0.05, 0]],
      ['Head', 6, [0, 0.05, 0]],
      ['HeadEnd', 7, [0, 0.17, 0]],
      ['LeftEye', 7, [0.03, 0.06, 0.1]],
      ['RightEye', 7, [-0.03, 0.06, 0.1]],
      ['LeftShoulder', 4, [0.05, -0.03, 0]],
      ['LeftArm', 11, [0.1, 0, 0]],
      ['LeftForeArm', 12, [0.25, 0, 0]],
      ['LeftLeg', 1, [0.1, -0.08, 0]],
      ['LeftShin', 14, [0, -0.4, 0]],
      ['LeftFoot', 15, [0, -0.42, 0]],
      ['RightLeg', 1, [-0.1, -0.08, 0]],
      ['RightShin', 17, [0, -0.4, 0]],
      ['RightFoot', 18, [0, -0.42, 0]],
    ];
    const identity = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    const skeleton = parseSomaSkeleton(
      {
        format: 'aosrig-v2',
        floor_y: 0,
        ground_offset: 0,
        joints: chain.map(([name, parent, at]) => ({
          name,
          parent,
          local_position: at,
          local_rotation_xyzw: [0, 0, 0, 1],
          inverse_bind_matrix_row_major: identity,
        })),
      },
      chain.map(([name]) => name),
    );
    const turn = [0, 0, Math.sin(0.4), Math.cos(0.4)];
    const nod = [Math.sin(0.1), 0, 0, Math.cos(0.1)];
    const clips = parseSomaClips(
      {
        format: 'soma-clips',
        version: 1,
        clips: [
          {
            name: 'idle',
            loop: true,
            fps: 30,
            frames: 3,
            speed: 0,
            locomotion: true,
            bones: { LeftForeArm: [...turn, ...turn, ...turn], Head: [...nod, ...nod, ...nod] },
            root: [0, 0.9, 0, 0, 0.9, 0, 0, 0.9, 0],
          },
        ],
      },
      skeleton,
    );
    return { skeleton, clips: clips.clips };
  }

  it("stands in its own stance by default: the hips at the rest's height, not the clip's", async () => {
    exportSoma = await standingSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.entryOf(1)?.kind, harness.warnings.join('\n')).toBe('aosrig-splat');
    for (let i = 0; i < 30; i += 1) bridge.update(1 / 60);
    // The rest's metre, within the life's few millimetres of weight shift.
    expect(liveBone(harness, 1, 'Hips').position.y).toBeGreaterThan(0.99);
    // The idle's own motion is laid over the upper body: the arm bowed by the clip's turn,
    // which is no change from its first frame, so it stays at rest.
    expect(liveBone(harness, 1, 'LeftForeArm').quaternion.z).toBeCloseTo(0, 6);
    bridge.dispose();
  });

  it('has no actions, upper-body layer or limb hold unless `motion.actions` is set: nothing changes when off', async () => {
    exportSoma = await standingSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const entry = bridge.entryOf(1);
    expect(entry?.kind).toBe('aosrig-splat');
    expect(entry?.actions).toBeNull();
    expect(entry?.upperBody).toBeNull();
    expect(entry?.limbHold).toBeNull();
    // the bridge has neither call: a game's request is answered by the host loop
    expect(bridge.doAction).toBeUndefined();
    expect(bridge.cancelAction).toBeUndefined();
    for (let i = 0; i < 10; i += 1) bridge.update(1 / 60);
    expect(bridge.clipEnds.filter((end) => end.motion !== undefined)).toEqual([]);
    bridge.dispose();
  });

  it("plays the package's idle as made with `ownIdle: false`: the hips at the neutral body's height", async () => {
    exportSoma = await standingSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { ownIdle: false, life: false });
    await spawnSkinned(bridge, harness.scene);
    bridge.update(1 / 60);
    expect(liveBone(harness, 1, 'Hips').position.y).toBeCloseTo(0.9, 6);
    expect(liveBone(harness, 1, 'LeftForeArm').quaternion.z).toBeCloseTo(Math.sin(0.4), 5);
    expect(bridge.entryOf(1)?.life).toBeNull();
    bridge.dispose();
  });

  it("reads the package's Life setting, holds and animation intent, and measures the character", async () => {
    exportSoma = await standingSoma();
    exportDescriptor = {
      clips: ['idle'],
      life: { on: true, level: 'lively', blink: false },
      holds: { arms: true, at: 'rest', joints: ['LeftShoulder', 'LeftArm', 'LeftForeArm'] },
      animation: { intent: 'style', style: 'broad and slow' },
    };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const entry = bridge.entryOf(1);
    expect(entry?.life?.setting.level).toBe('lively');
    expect(entry?.life?.on).toBe(true);
    expect(entry?.animation).toEqual({
      intent: 'style',
      clips: ['idle'],
      style: 'broad and slow',
      life: { idle: 'idle', glance: null, talk: null },
    });
    // The chain's own sums: the head at 1.6 m, the eyes 0.06 above it, HeadEnd 0.17 above it.
    expect(entry?.measures?.eyeY).toBeCloseTo(1.66, 6);
    expect(entry?.measures?.headTopY).toBeCloseTo(1.77, 6);
    expect(entry?.measures?.hipsY).toBeCloseTo(1, 6);
    // The held arm stays at rest under the clip; the life turns the neck toward the camera.
    for (let i = 0; i < 120; i += 1) bridge.update(1 / 60);
    expect(liveBone(harness, 1, 'LeftForeArm').quaternion.angleTo(new Quaternion())).toBeLessThan(
      1e-6,
    );
    expect(entry?.life?.measures.hipsY).toBeGreaterThan(0.99);
    bridge.dispose();
  });

  it("draws a character at its real height: the manifest's rig.height scales the holder, the joints, the measures and the body's plan together", async () => {
    exportSoma = await standingSoma();
    const tall: FakeEntry = { ...exported, rig: { backend: 'aosrig-splat', height: 2.124 } };
    const harness = makeEngine([tall]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const entry = bridge.entryOf(1);
    // The chain's own stature is HeadEnd at 1.77 m (no points in the fake): 2.124 m is 1.2 times it.
    expect(entry?.scale).toBeCloseTo(1.2, 6);
    expect(entry?.measures?.stature).toBeCloseTo(2.124, 6);
    expect(entry?.measures?.eyeY).toBeCloseTo(1.66 * 1.2, 6);
    expect(entry?.measures?.hipsY).toBeCloseTo(1.2, 6);
    const holder = harness.scene.getObjectByName('character:1');
    expect(holder?.scale.x).toBeCloseTo(1.2, 6);
    bridge.update(1 / 60);
    const top = bridge.jointOf(1, 'HeadEnd');
    expect(top?.position.y).toBeCloseTo(2.124, 3);
    // (the hips at rest are 1 m up the chain; the own idle keeps them there)
    const hips = bridge.jointOf(1, 'Hips');
    expect(hips?.position.y).toBeCloseTo(1.2, 3);
    bridge.dispose();
  });

  it("the spawn's own height wins over the manifest's, and a character with neither is drawn as exported", async () => {
    exportSoma = await standingSoma();
    const tall: FakeEntry = { ...exported, rig: { backend: 'aosrig-splat', height: 2.124 } };
    const harness = makeEngine([tall]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene, { height: 1.77 });
    expect(bridge.entryOf(1)?.scale).toBeCloseTo(1, 6);
    await spawnSkinned(bridge, harness.scene, { entity: 2, bundle: 1 });
    expect(bridge.entryOf(2)?.scale).toBeCloseTo(1.2, 6);
    bridge.dispose();
    const plain = makeEngine([exported]);
    const bridge2 = await makeBridge(plain);
    await spawnSkinned(bridge2, plain.scene);
    expect(bridge2.entryOf(1)?.scale).toBe(1);
    expect(plain.scene.getObjectByName('character:1')?.scale.x).toBe(1);
    bridge2.dispose();
  });

  it("takes a game's own body pose on the bones after the clips, and hands them back when let go", async () => {
    exportSoma = await standingSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    bridge.update(1 / 60);
    const hips = liveBone(harness, 1, 'Hips');
    const was = boneYaw(hips);
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
    const pose = { names: ['Hips', 'NoSuchBone'], rotations: [turned, turned] };
    expect(bridge.setBonePose?.(1, pose)).toBe(true);
    bridge.update(1 / 60);
    expect(boneYaw(hips)).toBeCloseTo(1, 3);
    expect(warningsOf(harness)).toMatch(/NoSuchBone/);
    bridge.setBonePose?.(1, null);
    bridge.update(1 / 60);
    expect(boneYaw(hips)).toBeCloseTo(was, 3);
    expect(bridge.setBonePose?.(99, pose)).toBe(false);
    bridge.dispose();
  });

  it("never blinks when the package says not to, and keeps the head aim's own turn with the life off", async () => {
    exportSoma = await standingSoma();
    exportDescriptor = { life: { on: true, blink: false } };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness);
    await spawnSkinned(bridge, harness.scene);
    const animator = bridge.entryOf(1)?.animator;
    animator?.blink?.setConfig({ minInterval: 0, maxInterval: 0 });
    let lids = 0;
    for (let i = 0; i < 300; i += 1) {
      bridge.update(1 / 60);
      lids = Math.max(lids, animator?.expression[0] ?? 0);
    }
    expect(animator?.life?.blinkGate()).toBe(0);
    bridge.entryOf(1)?.life?.setOn(false);
    bridge.lookAt(1, { x: -100, y: 1.5, z: 0 }, 1);
    for (let i = 0; i < 300; i += 1) bridge.update(1 / 60);
    const override = animator?.jointOverrides.get('Head') as Float32Array;
    expect(Math.abs(override[1])).toBeGreaterThan(0.05);
    bridge.dispose();
  });

  it('delivers repeated Life blinks to the face mapper and the rendered expression with visit options', async () => {
    exportSoma = await standingSoma();
    const harness = makeEngine([exported]);
    const left = new Float32Array(LAYOUT.exprDim);
    left[0] = -2;
    const bridge = await makeBridge(harness, {
      lifeSetting: {
        on: true,
        level: 'calm',
        blink: true,
        blinkRate: 3,
        eyes: false,
        lookUp: 'rarely',
        follow: { eyes: { on: false }, head: { on: false }, body: { on: false } },
      },
      blinkRows: { left, right: new Float32Array(LAYOUT.exprDim) },
    });
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      await spawnSkinned(bridge, harness.scene);
    } finally {
      random.mockRestore();
    }
    const life = bridge.entryOf(1)?.life;
    expect(life?.blinkGate()).toBe(1);
    const { blinkWeights, render } = exportedRuntimes[0];
    let peaks = 0;
    let closed = false;
    for (let frame = 0; frame < 300; frame++) {
      life?.setState('idle', 0);
      bridge.update(1 / 30);
      const weight = blinkWeights.at(-1) ?? 0;
      const expression = render.mock.lastCall?.[0] as Float32Array;
      expect(expression[0]).toBeCloseTo(-2 * weight);
      if (weight >= 0.95 && !closed) peaks++;
      closed = weight >= 0.95;
    }
    expect(peaks).toBeGreaterThanOrEqual(3);
    bridge.dispose();
  });
});

describe('locomotionIndexOf: the walk blend reads a locomotion group', () => {
  /** A clip with the exporter's `extras.aos` on it. */
  function tagged(
    name: string,
    aos: Record<string, unknown>,
    tracks: KeyframeTrack[] = [],
  ): AnimationClip {
    const clip = new AnimationClip(name, 1, tracks);
    clip.userData = { aos };
    return clip;
  }

  it("carries a clip's contacts into the index, and leaves out what is not two tracks", () => {
    const contacts = {
      left: new Uint8Array([1, 1, 0, 0]),
      right: [0, 0, 1, 1],
      fps: 30,
      authored: true,
    };
    const clips = [
      tagged('idle', { loop: true, speed: 0, locomotion: true }),
      tagged('walk', { loop: true, speed: 1.2, locomotion: true, gait: 'walk', contacts }),
      tagged('run', {
        loop: true,
        speed: 4,
        locomotion: true,
        gait: 'run',
        contacts: { left: [1, 0], right: [0, 1, 1], fps: 30 },
      }),
    ];
    const index = locomotionIndexOf(clips, 'x');
    expect(index?.clips.find((c) => c.name === 'walk')?.contacts).toEqual(contacts);
    expect(index?.clips.find((c) => c.name === 'run')?.contacts).toBeUndefined();
    expect(aosMetaOf(clips[0]).contacts).toBeNull();
  });

  it('takes the house names alone from a package with a shared pack of 46 locomotion-tagged clips', () => {
    // The pack as the studio tags it: every crouch, crawl, climb, swim, turn, side and back
    // jog, the sprint's enter and exit, all `locomotion: true` at their own speeds.
    const pack = [
      ['ual_crouch_bwd_r', 0.125],
      ['ual_crawl_right', 0.376],
      ['ual_crawl_fwd', 0.636],
      ['ual_climb_left', 1.053],
      ['ual_climb_right', 1.053],
      ['ual_swim_fwd', 2.307],
      ['ual_sprint_enter', 2.448],
      ['ual_jog_bwd', 3.409],
      ['ual_jog_right', 3.409],
      ['ual_jog_bwd_l', 4.821],
      ['ual_jog_fwd', 5.682],
      ['ual_sprint', 8.75],
      ['ual_turn90_l', 0],
      ['ual_climb_idle', 0],
      ['ual_idle', 0],
    ] as const;
    const clips = [
      tagged('idle', { loop: true, speed: 0, locomotion: true }),
      tagged('walk', { loop: true, speed: 1.034, locomotion: true, travel: 0.9 }),
      tagged('run', { loop: true, speed: 5.682, locomotion: true, travel: 5.4 }),
      tagged('wave', { loop: false, speed: 0, locomotion: false }),
      ...pack.map(([name, speed]) => tagged(name, { loop: true, speed, locomotion: true })),
    ];
    const index = locomotionIndexOf(clips, 'x');
    expect(index?.clips.map((c) => c.name)).toEqual(['idle', 'walk', 'run']);
    // The speeds are the clips' real travel on the skeleton, not the authored ones.
    expect(index?.clips.map((c) => c.speed)).toEqual([0, 0.9, 5.4]);
    // A straight run between the walk and the run never meets a crawl, a climb or a swim.
    const sorted = sortLocomotionClips(index as LocomotionIndex);
    for (const speed of [0.4, 2, 3, 4.5, 6, 9]) {
      const blend = blendLocomotion(sorted, speed, createLocomotionBlend());
      expect(['idle', 'walk', 'run']).toContain(blend.a);
      expect(['idle', 'walk', 'run']).toContain(blend.b);
    }
  });

  it('takes the forward gaits by speed when the clips name them, with the standing clip', () => {
    const clips = [
      tagged('idle', { loop: true, speed: 0, locomotion: true }),
      tagged('walk', { loop: true, speed: 1.0, locomotion: true, gait: 'walk', travel: 0.9 }),
      tagged('run', { loop: true, speed: 5.7, locomotion: true, gait: 'run', travel: 5.4 }),
      tagged('sprint', { loop: true, speed: 8.7, locomotion: true, gait: 'sprint', travel: 8.1 }),
      tagged('strafe_left', { loop: true, speed: 3.4, locomotion: false, travel: 1.9 }),
      tagged('turn_left', { loop: false, speed: 0, locomotion: false }),
      tagged('ual_swim_fwd', { loop: true, speed: 2.3, locomotion: true }),
    ];
    const index = locomotionIndexOf(clips, 'x');
    expect(index?.clips.map((c) => c.name)).toEqual(['idle', 'walk', 'run', 'sprint']);
    expect(index?.clips.map((c) => c.speed)).toEqual([0, 0.9, 5.4, 8.1]);
  });

  it('keeps every locomotion-tagged clip of a file without house names or gaits (the sample rig)', () => {
    const clips = [
      tagged('stand', { loop: true, speed: 0, locomotion: true }),
      tagged('stroll', { loop: true, speed: 1.4, locomotion: true }),
      tagged('dash', { loop: true, speed: 3.6, locomotion: true }),
    ];
    expect(locomotionIndexOf(clips, 'x')?.clips.map((c) => c.name)).toEqual([
      'stand',
      'stroll',
      'dash',
    ]);
    expect(locomotionIndexOf([tagged('wave', { locomotion: false })], 'x')).toBeNull();
  });

  it('refuses a gait it does not know', () => {
    const meta = aosMetaOf(tagged('x', { gait: 'crawl', travel: '2' }));
    expect(meta.gait).toBeNull();
    expect(meta.travel).toBe(0);
  });
});

describe('exported characters move by a motion set by default', () => {
  const exported: FakeEntry = {
    id: 'char.hero',
    type: 'character',
    src: '/hero/character.json',
    rig: { backend: 'aosrig-splat' },
  };
  const SHARED = 'https://sets.test/everyday.motion.bin';
  const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];

  /**
   * A small aosrig-v2 skeleton with legs (what a motion table reads), parsed by the real reader.
   *
   * @param arms With both arms as well (what a seated pose needs beside the legs and the head).
   * @returns What the loader would hand the bridge as `bundle.soma`.
   */
  async function leggedSoma(arms = false): Promise<unknown> {
    const { parseSomaSkeleton } = await import('@gameable/character');
    const chain: [string, number, [number, number, number]][] = [
      ['Root', -1, [0, 0, 0]],
      ['Hips', 0, [0, 0.9, 0]],
      ['Chest', 1, [0, 0.3, 0]],
      ['Neck1', 2, [0, 0.2, 0]],
      ['Neck2', 3, [0, 0.05, 0]],
      ['Head', 4, [0, 0.05, 0]],
      ['LeftLeg', 1, [0.1, 0, 0]],
      ['LeftShin', 6, [0, -0.42, 0]],
      ['LeftFoot', 7, [0, -0.42, 0]],
      ['LeftToeBase', 8, [0, -0.05, 0.12]],
      ['RightLeg', 1, [-0.1, 0, 0]],
      ['RightShin', 10, [0, -0.42, 0]],
      ['RightFoot', 11, [0, -0.42, 0]],
      ['RightToeBase', 12, [0, -0.05, 0.12]],
    ];
    if (arms)
      chain.push(
        ['LeftArm', 2, [0.18, 0.15, 0]],
        ['LeftForeArm', 14, [0.02, -0.28, 0]],
        ['LeftHand', 15, [0, -0.26, 0.02]],
        ['RightArm', 2, [-0.18, 0.15, 0]],
        ['RightForeArm', 17, [-0.02, -0.28, 0]],
        ['RightHand', 18, [0, -0.26, 0.02]],
      );
    const identity = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    const skeleton = parseSomaSkeleton(
      {
        format: 'aosrig-v2',
        floor_y: 0,
        ground_offset: 0,
        joints: chain.map(([name, parent, at]) => ({
          name,
          parent,
          local_position: at,
          local_rotation_xyzw: [0, 0, 0, 1],
          inverse_bind_matrix_row_major: identity,
        })),
      },
      chain.map(([name]) => name),
    );
    return { skeleton, clips: [] };
  }

  /**
   * Give a small skeleton the clips a character's package carries, read by the real reader:
   * its standing clip, its walk and its run (the three the walk blend mixes from the speed
   * asked), a wave that goes round and a bow played once (a game plays those two by name).
   * They only hold the chest still: what is heard of them is what these tests are about.
   *
   * @param soma What `leggedSoma` (or any skeleton with a `Chest`) made.
   * @returns The same, with the clips.
   */
  async function withOwnClips(soma: unknown): Promise<unknown> {
    const { parseSomaClips } = await import('@gameable/character');
    const body = soma as { skeleton: Parameters<typeof parseSomaClips>[1]; clips: unknown[] };
    const clip = (
      name: string,
      frames: number,
      more: Record<string, unknown>,
    ): Record<string, unknown> => ({
      name,
      loop: true,
      fps: 30,
      frames,
      bones: { Chest: Array.from({ length: frames }, () => [0, 0, 0, 1]).flat() },
      root: Array.from({ length: frames }, () => [0, 0.9, 0]).flat(),
      ...more,
    });
    const read = parseSomaClips(
      {
        format: 'soma-clips',
        version: 1,
        clips: [
          clip('idle', 24, { speed: 0, locomotion: true }),
          clip('walk', 30, { speed: 1.3, locomotion: true }),
          clip('run', 18, { speed: 3.5, locomotion: true }),
          clip('wave', 15, {}),
          clip('bow', 20, { loop: false }),
        ],
      },
      body.skeleton,
    );
    expect(read.refused).toEqual([]);
    body.clips = read.clips;
    return body;
  }

  /**
   * A take: stand a second, go ahead at `speed`, stand two seconds; the legs swing.
   *
   * @param name The take's name.
   * @param module The part of the set it belongs to.
   * @param speed Metres a second.
   * @returns The take, as a set's file states it.
   */
  function take(name: string, module: string, speed: number): Record<string, unknown> {
    const frames = 8 * 30;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    let z = 0;
    let phase = 0;
    for (let f = 0; f < frames; f++) {
      const t = f / 30;
      const v = speed * Math.min(1, Math.max(0, t - 1), Math.max(0, 6 - t));
      z += v / 30;
      phase += (v / 30) * 2 * Math.PI;
      root.push(0, 0.9, z);
      const swing = 0.5 * Math.sin(phase) * Math.min(1, v);
      for (const joint of JOINTS) {
        const a = joint === 'LeftLeg' ? swing : joint === 'RightLeg' ? -swing : 0;
        bones[joint].push(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
      }
    }
    return { name, module, fps: 30, frames, bones, root };
  }

  /**
   * A set's file in the compact form.
   *
   * @param takes Its takes.
   * @returns The bytes.
   */
  async function setBytes(takes: Record<string, unknown>[]): Promise<Uint8Array> {
    const { encodeMotionSet } = await import('@gameable/animation');
    return encodeMotionSet({ format: 'soma-motion', version: 1, name: 'fixture', takes } as never);
  }

  /**
   * A `fetch` that knows some files and says 404 for the rest, noting every address asked.
   *
   * @param files Address to bytes.
   * @param asked Filled with every address asked for.
   * @returns The fetch.
   */
  function fetchOf(
    files: Record<string, Uint8Array>,
    asked: string[],
  ): NonNullable<CharacterBridgeOptions['fetch']> {
    return (input) => {
      const url = input instanceof Request ? input.url : String(input);
      asked.push(url);
      const bytes = files[url] as Uint8Array | undefined;
      return Promise.resolve(
        bytes === undefined
          ? new Response(null, { status: 404 })
          : new Response(bytes.slice().buffer, { status: 200 }),
      );
    };
  }

  /**
   * Wait until a character's takes have its body (the set is read off the page's thread).
   *
   * @param bridge The bridge.
   * @param stages How many tables it must have had.
   */
  async function standsOnItsSet(bridge: CharacterBridge, stages = 1): Promise<void> {
    for (let i = 0; i < 200; i += 1) {
      if ((bridge.entryOf(1)?.motionLoad?.stages ?? 0) >= stages) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  it.each(['ren', 'imp'])(
    'keeps %s near its captured knees with the default motion, including while the set arrives',
    async (who) => {
      const { parseSomaSkeleton, parseSomaClips } = await import('@gameable/character');
      const { EVERYDAY_MOTION_URL } = await import('@gameable/animation');
      const fixture = JSON.parse(
        readFileSync(new URL(`../test/fixtures/standing-npc/${who}.json`, import.meta.url), 'utf8'),
      ) as { skeleton: { joints: { name: string }[] }; clips: unknown };
      const skeleton = parseSomaSkeleton(
        fixture.skeleton,
        fixture.skeleton.joints.map((joint) => joint.name),
      );
      const clips = parseSomaClips(fixture.clips, skeleton);
      expect(clips.refused).toEqual([]);
      // The actual shipped performance, not a made standing pose. Read through the bridge's
      // normal two-stage loader; only GPU drawing and the network transport are faked.
      const bytes = new Uint8Array(readFileSync(new URL(EVERYDAY_MOTION_URL)));
      const rows: { knees: number[]; hips: number }[] = [];
      for (const motion of [false, undefined] as const) {
        exportSoma = { skeleton, clips: clips.clips };
        const harness = makeEngine([exported]);
        const bridge = await makeBridge(harness, {
          fetch: fetchOf({ [EVERYDAY_MOTION_URL]: bytes }, []),
          ...(motion === false ? { motion } : {}),
        });
        try {
          await spawnSkinned(bridge, harness.scene);
          expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
          const measure = (): { knees: number[]; hips: number } => {
            harness.scene.updateMatrixWorld(true);
            const point = (name: string): Vector3 =>
              liveBone(harness, 1, name).getWorldPosition(new Vector3());
            return {
              knees: ['Left', 'Right'].map((side) => {
                const hip = point(`${side}Leg`);
                const knee = point(`${side}Shin`);
                const ankle = point(`${side}Foot`);
                return (hip.sub(knee).angleTo(ankle.sub(knee)) * 180) / Math.PI;
              }),
              hips: point('Hips').y,
            };
          };
          const rest = measure();
          let loadingFrames = 0;
          if (motion !== false) {
            // Let the already drawn NPC tick between asynchronous table stages as it does
            // on a page. It has received no setState call when the performance arrives.
            for (let i = 0; i < 400 && (bridge.entryOf(1)?.motionLoad?.stages ?? 0) < 2; i++) {
              bridge.update(1 / 60);
              loadingFrames++;
              await new Promise((resolve) => setTimeout(resolve, 1));
            }
            expect(bridge.entryOf(1)?.motionLoad?.stages).toBe(2);
            expect(bridge.entryOf(1)?.motion?.standing).toBe('own');
          }
          // First no script updates, then the per-frame idle calls used by Monsterbound.
          for (const idleCalls of [false, true]) {
            for (let frame = idleCalls ? 0 : loadingFrames; frame < 600; frame++) {
              if (idleCalls) bridge.setState(1, 'idle', { x: 0, y: 0, z: 0 }, true);
              bridge.update(1 / 60);
            }
            const posed = measure();
            for (let leg = 0; leg < 2; leg++)
              expect(Math.abs(posed.knees[leg] - rest.knees[leg])).toBeLessThan(10);
            expect(Math.abs(posed.hips - rest.hips)).toBeLessThan(0.02);
            rows.push(posed);
            if (motion !== false) expect(bridge.entryOf(1)?.motion?.engaged).toBe(false);
          }
          expect(harness.warnings).toEqual([]);
        } finally {
          bridge.dispose();
        }
      }
      // Compare at the same life clock, including the updates during asynchronous loading.
      for (let i = 0; i < 2; i++)
        for (let leg = 0; leg < 2; leg++)
          expect(rows[i].knees[leg]).toBeCloseTo(rows[i + 2].knees[leg], 6);
    },
    30000,
  );

  it.each(['ren', 'imp'])(
    'keeps %s feet on the floor when its own capsule and ragdoll share the ground layer',
    async (who) => {
      const { parseSomaSkeleton, parseSomaClips } = await import('@gameable/character');
      const { EVERYDAY_MOTION_URL } = await import('@gameable/animation');
      const fixture = JSON.parse(
        readFileSync(new URL(`../test/fixtures/standing-npc/${who}.json`, import.meta.url), 'utf8'),
      ) as { skeleton: { joints: { name: string }[] }; clips: unknown };
      const skeleton = parseSomaSkeleton(
        fixture.skeleton,
        fixture.skeleton.joints.map((joint) => joint.name),
      );
      exportSoma = { skeleton, clips: parseSomaClips(fixture.clips, skeleton).clips };
      const harness = makeEngine([exported]);
      let floorHits = 0;
      let filterSeen: unknown;
      // Both self bodies are on layer 0, before the floor in the ray's hit order.
      // Match PhysicsWorld's acceptBody policy: exclude before choosing the closest hit.
      const world = {
        createRagdoll: () => {
          throw new Error('ragdoll disabled in this harness');
        },
        ragdollPartOf: (body: number) => (body === 3 ? { ragdoll: { ownerEntity: 1 } } : null),
        raycast: (
          origin: readonly number[],
          _direction: readonly number[],
          _distance: number,
          mask: number,
          filter?: { acceptBody: (body: number) => boolean },
        ) => {
          expect(mask).toBe(3);
          if (filterSeen !== undefined) expect(filter).toBe(filterSeen);
          filterSeen = filter;
          if (!filter || filter.acceptBody(2)) return { body: 2, py: origin[1] };
          if (filter.acceptBody(3)) return { body: 3, py: 0.4 };
          expect(filter.acceptBody(4)).toBe(true); // Other characters remain valid ground.
          floorHits++;
          return { body: 4, py: 0 };
        },
      };
      (harness.engine as unknown as { get: (name: string) => unknown }).get = (name) => {
        if (name === 'physics') return world;
        throw new Error(`no module ${name}`);
      };
      const bridge = await makeBridge(harness, {
        ragdoll: false,
        fetch: fetchOf(
          {
            [EVERYDAY_MOTION_URL]: new Uint8Array(readFileSync(new URL(EVERYDAY_MOTION_URL))),
          },
          [],
        ),
      });
      try {
        await spawnSkinned(bridge, harness.scene, { ownsBody: (body) => body === 2 });
        const knees = (): number[] => {
          harness.scene.updateMatrixWorld(true);
          const point = (name: string): Vector3 =>
            liveBone(harness, 1, name).getWorldPosition(new Vector3());
          return ['Left', 'Right'].map((side) => {
            const knee = point(`${side}Shin`);
            return (
              (point(`${side}Leg`)
                .sub(knee)
                .angleTo(point(`${side}Foot`).sub(knee)) *
                180) /
              Math.PI
            );
          });
        };
        const rest = knees();
        for (let i = 0; i < 400 && (bridge.entryOf(1)?.motionLoad?.stages ?? 0) < 2; i++) {
          bridge.update(1 / 60);
          await new Promise((resolve) => setTimeout(resolve, 1));
        }
        expect(bridge.entryOf(1)?.motionLoad?.stages).toBe(2);
        for (let i = 0; i < 600; i++) bridge.update(1 / 60);
        expect(Array.from(bridge.entryOf(1)!.footPlant!.measures.lift)).toEqual([0, 0]);
        expect(floorHits).toBeGreaterThan(0);
        for (const [leg, angle] of knees().entries())
          expect(Math.abs(angle - rest[leg])).toBeLessThan(10);
        expect(harness.warnings).toEqual([]);
      } finally {
        bridge.dispose();
      }
    },
    30000,
  );

  it('reads a sprint part with the whole set, never with the walk, and names the sprint when a speed is beyond it', async () => {
    exportSoma = await leggedSoma();
    const files = {
      [SHARED]: await setBytes([
        take('walk_ahead', 'walk', 1.3),
        take('run_ahead', 'run', 3.5),
        take('dash', 'sprint', 6),
      ]),
    };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    // the first table is the standing and walking parts alone, whatever else the set has
    let first: readonly string[] | undefined;
    for (let i = 0; i < 400 && (bridge.entryOf(1)?.motionLoad?.stages ?? 0) < 2; i += 1) {
      const load = bridge.entryOf(1)?.motionLoad;
      if (load?.stages === 1) first = load.modules;
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    expect(first ?? ['walk']).toEqual(['walk']);
    const entry = bridge.entryOf(1);
    expect(entry?.motionLoad?.stages, harness.logs.join('\n')).toBe(2);
    // the whole set: the sprint part with it, a part like any other
    expect(entry?.motionLoad?.modules).toEqual(['walk', 'run', 'sprint']);
    const gaits = entry?.motion?.table.gaits;
    expect(gaits?.sprints).toBe(true);
    const sprint = gaits?.bands.find((band) => band.name === 'sprint');
    expect(sprint).toBeDefined();
    // a speed beyond the fastest sprint is said once, by the gait's name, with the speed given
    bridge.clipEnds.length = 0;
    bridge.setState(1, 'run', { x: 0, y: 0, z: 12 }, true);
    let limited: CharacterClipEnd['motion'];
    let times = 0;
    for (let i = 0; i < 120; i += 1) {
      bridge.update(1 / 60);
      for (const end of bridge.clipEnds)
        if (end.motion?.kind === 'limited') {
          limited = { ...end.motion };
          times += 1;
        }
      bridge.clipEnds.length = 0;
    }
    expect(times).toBe(1);
    expect(limited?.name).toBe('sprint');
    expect(limited?.amount).toBeCloseTo(sprint?.to ?? 0, 4);
    expect(harness.warnings).toEqual([]);
    bridge.dispose();
  });

  it('stands at once, then its takes take the body: the walk first, the rest after, the feet held', async () => {
    exportSoma = await leggedSoma();
    const asked: string[] = [];
    const files = {
      [SHARED]: await setBytes([take('walk_ahead', 'walk', 1.3), take('run_ahead', 'run', 3.5)]),
    };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, asked),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    // the character stands and draws before any take has it
    expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
    await standsOnItsSet(bridge, 2);
    const entry = bridge.entryOf(1);
    expect(entry?.motion, harness.logs.join('\n')).not.toBeNull();
    expect(entry?.motion?.on).toBe(true);
    expect(entry?.footPlant?.on).toBe(true);
    const load = entry?.motionLoad;
    expect(load?.set).toBe('shared');
    expect(load?.binary).toBe(true);
    expect(load?.stages).toBe(2);
    expect(load?.modules).toEqual(['walk', 'run']);
    expect(load?.takes).toBe(2);
    expect(load?.readyAt).toBeLessThanOrEqual(load?.changedAt ?? 0);
    // one file, fetched once, however many tables were built from it
    expect(asked.filter((url) => url === SHARED)).toHaveLength(1);
    // the game is told once, as the movement system's own event
    const said = bridge.clipEnds.filter((end) => end.motion !== undefined);
    expect(said).toHaveLength(1);
    expect(said[0].motion).toMatchObject({ kind: 'ready', name: 'shared' });
    expect(harness.warnings).toEqual([]);
    // asked to walk, the take moves the body and carries the walker
    const out: [number, number] = [0, 0];
    bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.3 }, true);
    for (let i = 0; i < 120; i += 1) bridge.update(1 / 60);
    expect(entry?.motion?.engaged).toBe(true);
    expect(bridge.carriedVelocity?.(1, out)).toBe(true);
    // (the walker is not moved here, so the body is drawn back to it: the take's own speed
    // is what says the take is walking)
    expect(entry?.motion?.speed).toBeGreaterThan(0.3);
    expect(out[1]).toBeGreaterThan(0);
    // What carries the walker is the take's own travel, without the pull that draws the
    // body back to the walker: a walker moved by that pull too would move away from the
    // body as fast as the body came, and a standing character would glide.
    const layer = entry?.motion;
    expect(out[0]).toBe(layer?.carried[0]);
    expect(out[1]).toBe(layer?.carried[1]);
    // (here the body IS being drawn back, so the two differ)
    expect(layer?.velocity[1]).toBeLessThan((layer?.carried[1] ?? 0) - 0.05);
    bridge.dispose();
  });

  describe("a clip that goes round under a take says nothing: the walk blend's own `loop`", () => {
    /** What one stretch of the script heard. */
    interface Stretch {
      /** Every clip event said, in order, as `clip:name` (the movement system's own left out). */
      said: string[];
      /** Of those, the ones said on a frame a take's pose was the one written on the body. */
      underTake: string[];
      /** Frames of the stretch on which a take had the body. */
      takeFrames: number;
    }

    /** The stretches of the script, in order, with their seconds. */
    const SCRIPT: readonly [string, number][] = [
      ['stand', 3],
      ['walk', 4],
      ['stop', 4],
      ['run', 3],
      ['wave', 3],
      ['bow', 2],
      ['half', 3],
      ['rest', 4],
    ];

    /**
     * A character with its own clips, taken through one script: it stands, walks, stops and
     * runs; then, still asked to run, the game names a wave, a bow played once and the walk
     * clip at half weight; then it names nothing and stops.
     *
     * @param path Who drives the bridge: a page that drives it itself (`update`, and the
     *   bridge's own list read), or a game on the SDK (the engine's adapter, and the
     *   `anim-event`s the host loop makes of that list).
     * @param motion The bridge's `motion`.
     * @param rigMotion `false`: this one character off the system, by its manifest entry.
     * @returns What each stretch heard, and the bridge's warnings.
     */
    async function heard(
      path: 'page' | 'adapter',
      motion: CharacterBridgeOptions['motion'],
      rigMotion?: false,
    ): Promise<{ stretches: Record<string, Stretch>; warnings: string[] }> {
      exportSoma = await withOwnClips(await leggedSoma());
      const files = {
        [SHARED]: await setBytes([take('walk_ahead', 'walk', 1.3), take('run_ahead', 'run', 3.5)]),
      };
      const harness = makeEngine([
        rigMotion === false
          ? ({ ...exported, rig: { backend: 'aosrig-splat', motion: false } } as FakeEntry)
          : exported,
      ]);
      const bridge = await makeBridge(harness, { fetch: fetchOf(files, []), motion });
      const dt = 1 / 60;
      let frame: () => void;
      let setState: (name: string, speed: number) => void;
      let setClips: (clips: string[], weights: number[]) => void;
      /** This frame's clip events, as `clip:name`. */
      let drain: () => string[];
      if (path === 'adapter') {
        // (the rest of what the adapter reads of an engine)
        Object.assign(harness.engine as object, {
          events: { on: () => () => undefined },
          modules: { tryGet: () => undefined, fixedUpdateHooks: [] },
          renderer: { domElement: { width: 800, height: 600 }, getPixelRatio: () => 1 },
          ctx: {
            ...harness.engine.ctx,
            time: { timeScale: 1 },
            config: { fixedHz: 60, fixedDt: 1 / 60 },
          },
        });
        const { createEngineAdapter } = await import('@gameable/wasm-host');
        const adapter = createEngineAdapter(harness.engine, {
          hud: false,
          characters: bridge,
          warn: (message) => harness.warnings.push(message),
        });
        const place = { x: 0, y: 0, z: 0 };
        const upright = { x: 0, y: 0, z: 0, w: 1 };
        adapter.spawn(1, undefined, place, upright, { x: 1, y: 1, z: 1 }, { visible: true });
        adapter.spawnCharacter(1, 1, place, upright);
        await settle();
        frame = () => {
          adapter.beginFixedStep();
          adapter.update(dt, 1);
        };
        setState = (name, speed) => {
          adapter.setCharacterState(1, name, { x: 0, y: 0, z: speed }, true);
        };
        setClips = (clips, weights) => {
          adapter.setClipWeights(1, clips, weights, 1);
        };
        // (what the host loop hands the game before each of its steps)
        const clipEvents = new ClipEvents();
        const events: Parameters<ClipEvents['drain']>[1] = [];
        drain = () => {
          events.length = 0;
          clipEvents.drain(adapter.clipEnds, events);
          const out: string[] = [];
          for (const event of events)
            if (event.tag === 'anim-event') {
              expect(event.val.entity).toBe(1);
              out.push(`${event.val.clip}:${event.val.name}`);
            }
          return out;
        };
      } else {
        await spawnSkinned(bridge, harness.scene);
        frame = () => {
          bridge.update(dt);
        };
        setState = (name, speed) => {
          bridge.setState(1, name, { x: 0, y: 0, z: speed }, true);
        };
        setClips = (clips, weights) => {
          bridge.setClipWeights(1, clips, weights, 1);
        };
        drain = () => {
          const out: string[] = [];
          for (const end of bridge.clipEnds)
            if (end.motion === undefined) out.push(`${end.clip}:${end.name}`);
          bridge.clipEnds.length = 0;
          return out;
        };
      }
      expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
      if (motion === false || rigMotion === false) {
        await settle();
        expect(bridge.entryOf(1)?.motion).toBeNull();
      } else {
        await standsOnItsSet(bridge, 2);
        expect(bridge.entryOf(1)?.motion, harness.logs.join('\n')).not.toBeNull();
      }
      expect(bridge.entryOf(1)?.clips).toEqual(['idle', 'walk', 'run', 'wave', 'bow']);
      drain();
      const stretches: Record<string, Stretch> = {};
      // What is drawn, every frame, as one fingerprint: every joint's turn and place, and
      // where the character's own frame is in the world. (For comparing two versions of the
      // engine to the last bit: see `VM_LOOP_OUT` below.)
      const joints = [
        ...['Root', 'Hips', 'Chest', 'Neck1', 'Neck2', 'Head'],
        ...['LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase'],
        ...['RightLeg', 'RightShin', 'RightFoot', 'RightToeBase'],
      ].map((joint) => liveBone(harness, 1, joint));
      const holder = harness.scene.getObjectByName('character:1') as Object3D;
      const drawn = createHash('sha256');
      const numbers = new Float64Array(joints.length * 7 + 16);
      for (const [name, seconds] of SCRIPT) {
        if (name === 'walk') setState('walk', 1.3);
        else if (name === 'stop' || name === 'rest') setState('idle', 0);
        else if (name === 'run') setState('run', 3.5);
        if (name === 'wave') setClips(['wave'], [1]);
        else if (name === 'bow') setClips(['bow'], [1]);
        else if (name === 'half') setClips(['walk'], [0.5]);
        else if (name === 'rest') setClips([], []);
        const stretch: Stretch = { said: [], underTake: [], takeFrames: 0 };
        for (let i = 0; i < seconds * 60; i += 1) {
          frame();
          const layer = bridge.entryOf(1)?.motion;
          const takeHasIt = layer != null && layer.engaged && layer.cursor >= 0;
          if (takeHasIt) stretch.takeFrames += 1;
          for (const each of drain()) {
            stretch.said.push(each);
            if (takeHasIt) stretch.underTake.push(each);
          }
          for (const [j, joint] of joints.entries())
            numbers.set([...joint.quaternion.toArray(), ...joint.position.toArray()], j * 7);
          holder.updateWorldMatrix(true, false);
          numbers.set(holder.matrixWorld.elements, joints.length * 7);
          drawn.update(new Uint8Array(numbers.buffer));
        }
        stretches[name] = stretch;
      }
      bridge.dispose();
      // (VM_LOOP_OUT=<file>: one line per run: the fingerprint of what was drawn, and what
      // was said per stretch; the same lines from two versions of the engine are compared)
      const dump = process.env.VM_LOOP_OUT;
      if (dump !== undefined && dump !== '')
        appendFileSync(
          dump,
          `${JSON.stringify({
            path,
            motion:
              motion === false ? 'off' : rigMotion === false ? 'off for this character' : 'on',
            drawn: drawn.digest('hex'),
            said: Object.fromEntries(SCRIPT.map(([name]) => [name, counted(stretches[name].said)])),
          })}\n`,
        );
      return { stretches, warnings: harness.warnings };
    }

    /**
     * How many times something was said.
     *
     * @param said What was said.
     * @param what The one counted, as `clip:name`.
     * @returns The count.
     */
    const count = (said: readonly string[], what: string): number =>
      said.filter((each) => each === what).length;
    /** The walk blend's own clips going round. */
    const BLEND_LOOPS = ['idle:loop', 'walk:loop', 'run:loop'];

    /** What a character says with the system off, per stretch: as before the system, to the count. */
    const AS_BEFORE: Record<string, Record<string, number>> = {
      stand: { 'idle:loop': 3 },
      walk: { 'walk:loop': 4 },
      stop: { 'idle:loop': 5 },
      run: { 'run:loop': 5 },
      wave: { 'wave:loop': 6 },
      bow: { 'wave:loop': 1, 'bow:ended': 1 },
      half: { 'run:loop': 5, 'walk:loop': 3 },
      rest: { 'idle:loop': 5 },
    };

    /**
     * What was said, counted.
     *
     * @param said What was said.
     * @returns Each thing said, with how many times.
     */
    function counted(said: readonly string[]): Record<string, number> {
      const out: Record<string, number> = {};
      for (const each of said) out[each] = (out[each] ?? 0) + 1;
      return out;
    }

    for (const path of ['page', 'adapter'] as const)
      it(
        path === 'page'
          ? 'a page that drives the bridge itself: while a take has the body its walk, run and standing clips say nothing; its own stance says `idle` again; a clip the game names is said as ever'
          : 'a game on the SDK (the adapter, and the events the host loop hands the game): the same',
        async () => {
          const on = await heard(path, { shared: SHARED, worker: false });
          const off = await heard(path, false);
          expect(on.warnings).toEqual([]);
          const s = on.stretches;
          // ---- standing in its own stance: its standing clip is what is drawn, and says so
          expect(s.stand.takeFrames).toBe(0);
          expect(counted(s.stand.said)).toEqual({ 'idle:loop': 3 });
          // ---- a take walks it: the walk clip goes round underneath unseen, and is not said;
          // the feet's own steps are (they are the take's)
          expect(s.walk.takeFrames).toBeGreaterThan(200);
          for (const loop of BLEND_LOOPS) expect(count(s.walk.said, loop), loop).toBe(0);
          expect(count(s.walk.said, 'left-foot:step')).toBeGreaterThan(0);
          expect(count(s.walk.said, 'right-foot:step')).toBeGreaterThan(0);
          // ---- its stop: nothing of the standing clip while the take still has the body
          // (it stands in the take's own stand), and `idle` again once its own stance is drawn
          expect(s.stop.takeFrames).toBeGreaterThan(0);
          expect(s.stop.takeFrames).toBeLessThan(4 * 60);
          expect(count(s.stop.said, 'idle:loop')).toBeGreaterThan(0);
          // ---- a take runs it: nothing of the run clip
          for (const loop of BLEND_LOOPS) expect(count(s.run.said, loop), loop).toBe(0);
          // ---- never, in any stretch, a blend's clip said on a frame a take had the body
          // (`half`: the walk clip is then one the game named itself)
          for (const [name] of SCRIPT)
            for (const loop of BLEND_LOOPS)
              if (!(name === 'half' && loop === 'walk:loop'))
                expect(count(s[name].underTake, loop), `${name} ${loop}`).toBe(0);
          // ---- a clip the game names keeps every event, over a take too: as with the system off
          expect(s.wave.takeFrames).toBe(3 * 60);
          expect(count(s.wave.said, 'wave:loop')).toBe(6);
          expect(count(s.wave.underTake, 'wave:loop')).toBe(6);
          expect(count(s.bow.said, 'bow:ended')).toBe(1);
          expect(count(s.bow.said, 'wave:loop')).toBe(count(off.stretches.bow.said, 'wave:loop'));
          // (the walk clip named at half weight is the game's: said; the run clip filling the
          // other half is the blend's: not said)
          expect(count(s.half.said, 'walk:loop')).toBe(3);
          expect(count(s.half.said, 'run:loop')).toBe(0);
          // ---- at rest again: its standing clip, drawn, says `idle`
          expect(count(s.rest.said, 'idle:loop')).toBeGreaterThan(0);
          // ---- the system off: every event as before, to the count
          for (const [name] of SCRIPT)
            expect(counted(off.stretches[name].said), name).toEqual(AS_BEFORE[name]);
        },
        60000,
      );

    it('one character off the system by its manifest entry says what it said before, in the same order as a game with the system off', async () => {
      const game = await heard('page', false);
      const one = await heard('page', { shared: SHARED, worker: false }, false);
      for (const [name] of SCRIPT) {
        expect(one.stretches[name].said, name).toEqual(game.stretches[name].said);
        expect(counted(one.stretches[name].said), name).toEqual(AS_BEFORE[name]);
        expect(one.stretches[name].takeFrames).toBe(0);
      }
    }, 60000);

    it('a character not on the shared skeleton (a glTF body, no takes) says its walk clip going round, as before', async () => {
      const harness = makeEngine([SKINNED_ENTRY]);
      const bridge = await makeBridge(harness, { loadGltf: countingLoader().load });
      await spawnSkinned(bridge, harness.scene);
      expect(bridge.entryOf(1)?.motion ?? null).toBeNull();
      bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.4 }, true);
      const said: string[] = [];
      for (let i = 0; i < 180; i += 1) {
        bridge.update(1 / 60);
        for (const end of bridge.clipEnds) said.push(`${end.clip}:${end.name}`);
        bridge.clipEnds.length = 0;
      }
      expect(said.length).toBeGreaterThan(0);
      expect(new Set(said)).toEqual(new Set(['walk:loop']));
      bridge.dispose();
    });
  });

  it("lays the package's own pose adjustment on the shared set's takes, and leaves its own stand alone; one it cannot read is said once", async () => {
    exportSoma = await leggedSoma();
    // a walk that also moves the chest (held straight: the turn seen is the record's alone)
    const walk = take('walk_ahead', 'walk', 1.3);
    (walk.bones as Record<string, number[]>).Chest = Array.from(
      { length: (walk.frames as number) * 4 },
      (_, i) => (i % 4 === 3 ? 1 : 0),
    );
    const files = { [SHARED]: await setBytes([walk]) };
    const turn = [Math.sin((5 * Math.PI) / 180), 0, 0, Math.cos((5 * Math.PI) / 180)]; // 10 degrees
    /**
     * Stand, then walk: the chest against the hips at each.
     *
     * @param descriptor More of the package's descriptor.
     * @returns The chest's turn against the hips standing and walking, and the console.
     */
    const run = async (
      descriptor: Record<string, unknown>,
    ): Promise<{ standing: number[]; walking: number[]; logs: string[] }> => {
      exportDescriptor = descriptor;
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf(files, []),
        motion: { shared: SHARED, worker: false },
      });
      await spawnSkinned(bridge, harness.scene);
      await standsOnItsSet(bridge, 1);
      const chestAgainstHips = (): number[] => {
        const hips = bridge.jointOf(1, 'Hips')?.quaternion.clone();
        const chest = bridge.jointOf(1, 'Chest')?.quaternion.clone();
        if (hips === undefined || chest === undefined) throw new Error('no joints');
        const local = hips.invert().multiply(chest);
        return [local.x, local.y, local.z, local.w];
      };
      for (let i = 0; i < 30; i += 1) bridge.update(1 / 60);
      const standing = chestAgainstHips();
      bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.3 }, true);
      for (let i = 0; i < 150; i += 1) bridge.update(1 / 60);
      expect(bridge.entryOf(1)?.motion?.engaged, harness.logs.join('\n')).toBe(true);
      const walking = chestAgainstHips();
      bridge.dispose();
      return { standing, walking, logs: harness.logs };
    };
    const plain = await run({});
    const adjusted = await run({
      poseAdjust: { version: 1, space: 'parent', adjust: { Chest: turn, Tail: turn } },
    });
    const degrees = (a: number[], b: number[]): number =>
      (2 *
        Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) *
        180) /
      Math.PI;
    // its own stand: untouched (a package's own skeleton and clips carry the adjustment)
    expect(degrees(adjusted.standing, plain.standing)).toBeLessThan(0.05);
    // a take has the body: the chest is the take's, turned by the record
    expect(degrees(adjusted.walking, plain.walking)).toBeGreaterThan(9.9);
    expect(degrees(adjusted.walking, plain.walking)).toBeLessThan(10.1);
    // the joint the body lacks is named once; nothing is said without a record
    expect(adjusted.logs.filter((line) => line.includes('pose adjustment'))).toHaveLength(1);
    expect(adjusted.logs.join('\n')).toContain('Tail');
    expect(plain.logs.filter((line) => line.includes('pose adjustment'))).toHaveLength(0);
    // a record it does not know: said once, and the character walks as without
    const unknown = await run({ poseAdjust: { version: 2, space: 'parent', adjust: {} } });
    expect(unknown.logs.filter((line) => line.includes('pose adjustment'))).toHaveLength(1);
    expect(degrees(unknown.walking, plain.walking)).toBeLessThan(0.05);
  });

  it('moves exactly as before when no set can be had: no warning, one line in the console', async () => {
    exportSoma = await leggedSoma();
    const asked: string[] = [];
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf({}, asked),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    await settle();
    await settle();
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(bridge.entryOf(1)?.motion).toBeNull();
    expect(bridge.entryOf(1)?.motionLoad).toBeNull();
    expect(bridge.entryOf(1)?.footPlant?.on ?? false).toBe(false);
    expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
    expect(harness.warnings).toEqual([]);
    expect(harness.logs.filter((line) => line.includes('motion set'))).toHaveLength(1);
    expect(bridge.clipEnds.filter((end) => end.motion !== undefined)).toHaveLength(0);
    bridge.dispose();
  });

  it('is turned off for a game by one switch, and for one character by its manifest entry', async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await setBytes([take('walk_ahead', 'walk', 1.3)]) };
    // the game's switch
    let asked: string[] = [];
    let harness = makeEngine([exported]);
    let bridge = await makeBridge(harness, { fetch: fetchOf(files, asked), motion: false });
    await spawnSkinned(bridge, harness.scene);
    await settle();
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(bridge.entryOf(1)?.motion).toBeNull();
    expect(bridge.entryOf(1)?.footPlant).toBeNull();
    expect(asked).toEqual([]);
    expect(harness.logs.filter((line) => line.includes('motion set'))).toEqual([]);
    bridge.dispose();
    // one character's manifest entry
    asked = [];
    harness = makeEngine([
      { ...exported, rig: { backend: 'aosrig-splat', motion: false } } as FakeEntry,
    ]);
    bridge = await makeBridge(harness, {
      fetch: fetchOf(files, asked),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    await settle();
    expect(bridge.entryOf(1)?.ready).toBe(true);
    expect(bridge.entryOf(1)?.motion).toBeNull();
    expect(asked).toEqual([]);
    bridge.dispose();
  });

  it('stands a walk on the floor as the game states (`motion.stand`), and as always when it states nothing', async () => {
    // A walk whose feet are stated down with the toes turned up: her lowest sole point is
    // the heel's tip, so a stand by the sole is not the stand by the middle of the joints.
    const walk = take('walk_ahead', 'walk', 1.3);
    const frames = walk.frames as number;
    const turned = walk.bones as Record<string, number[]>;
    for (const foot of ['LeftFoot', 'RightFoot'])
      for (let f = 0; f < frames; f++) {
        turned[foot][f * 4] = Math.sin(-1 / 12);
        turned[foot][f * 4 + 3] = Math.cos(-1 / 12);
      }
    const down = Array.from({ length: frames }, () => 1);
    walk.contacts = { left: down, right: [...down] };
    const files = { [SHARED]: await setBytes([walk]) };
    /** Whether the last table asked for carried the feet's own turns (`motion.feet`). */
    let laid = false;
    /** How straight the last character's foot hold may solve a leg (`motion.legs`). */
    let legs: string | undefined;
    /**
     * The hips a character is drawn by, frame by frame, on a page that states this.
     *
     * @param motion What the page says of the movement system.
     * @returns The table's drawn hips, copied.
     */
    const hipsWith = async (
      motion: Exclude<CharacterBridgeOptions['motion'], false | undefined>,
    ): Promise<Float32Array> => {
      exportSoma = await leggedSoma();
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, { fetch: fetchOf(files, []), motion });
      await spawnSkinned(bridge, harness.scene);
      await standsOnItsSet(bridge);
      const table = bridge.entryOf(1)?.motion?.table;
      expect(table, harness.logs.join('\n')).toBeDefined();
      const hips = Float32Array.from(table?.hipsPosition ?? []);
      laid = table?.feet !== undefined;
      legs = bridge.entryOf(1)?.footPlant?.legs;
      bridge.dispose();
      return hips;
    };
    const plain = await hipsWith({ shared: SHARED, worker: false });
    const middle = await hipsWith({ shared: SHARED, worker: false, stand: 'middle' });
    const sole = await hipsWith({ shared: SHARED, worker: false, stand: 'sole' });
    const bearing = await hipsWith({ shared: SHARED, worker: false, stand: 'bearing' });
    expect(plain.length).toBeGreaterThan(0);
    // the default, stated or not: the same numbers
    expect(middle).toEqual(plain);
    // a word stated reaches the table: the hips are drawn at another height somewhere
    const apart = (a: Float32Array, b: Float32Array): number => {
      let most = 0;
      for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
      return most;
    };
    expect(sole.length).toBe(plain.length);
    expect(bearing.length).toBe(plain.length);
    expect(apart(sole, plain)).toBeGreaterThan(0.002);
    expect(apart(bearing, plain)).toBeGreaterThan(0.002);
    // the feet's word reaches the table the same way (`motion.feet`): its turns are there
    // only when the game states it
    expect(laid).toBe(false);
    await hipsWith({ shared: SHARED, worker: false, feet: 'performed' });
    expect(laid).toBe(false);
    await hipsWith({ shared: SHARED, worker: false, feet: 'own' });
    expect(laid).toBe(true);
    // the foot hold's word reaches the character's foot hold (`motion.legs`), and only when
    // the game states it
    expect(legs).toBe('bent');
    await hipsWith({ shared: SHARED, worker: false, legs: 'bent' });
    expect(legs).toBe('bent');
    await hipsWith({ shared: SHARED, worker: false, legs: 'performed' });
    expect(legs).toBe('performed');
  });

  it("lays a character's own set over the shared one, part by part", async () => {
    exportSoma = await leggedSoma();
    exportDescriptor = { motion: { src: 'motion.bin', format: 'soma-motion' } };
    const asked: string[] = [];
    const files = {
      [SHARED]: await setBytes([take('walk_shared', 'walk', 1.3), take('run_shared', 'run', 3.5)]),
      '/hero/motion.bin': await setBytes([take('run_own', 'run', 4)]),
    };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, asked),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    await standsOnItsSet(bridge, 2);
    const entry = bridge.entryOf(1);
    expect(entry?.motionLoad?.set, harness.logs.join('\n')).toBe('own');
    expect(entry?.motionLoad?.over).toBe(SHARED);
    const takes = entry?.motion?.table.data.takes.map((each) => each.name);
    // its own running, the shared walking; the shared running gives way
    expect(takes).toEqual(['run_own', 'walk_shared']);
    bridge.dispose();
  });

  it("lets a character's own sprint part replace the shared one, like any other part", async () => {
    exportSoma = await leggedSoma();
    exportDescriptor = { motion: { src: 'motion.bin', format: 'soma-motion' } };
    const files = {
      [SHARED]: await setBytes([
        take('walk_shared', 'walk', 1.3),
        take('run_shared', 'run', 3.5),
        take('dash_shared', 'sprint', 6),
      ]),
      '/hero/motion.bin': await setBytes([take('dash_own', 'sprint', 7)]),
    };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    await standsOnItsSet(bridge, 2);
    const entry = bridge.entryOf(1);
    expect(entry?.motionLoad?.set, harness.logs.join('\n')).toBe('own');
    const takes = entry?.motion?.table.data.takes.map((each) => each.name);
    // its own sprinting, the shared walking and running; the shared sprinting gives way
    expect(takes).toEqual(['dash_own', 'walk_shared', 'run_shared']);
    expect(entry?.motion?.table.gaits.sprints).toBe(true);
    bridge.dispose();
  });

  it('keeps caller-driven bodies on their roots with motion on, including before loading', async () => {
    exportSoma = await leggedSoma();
    const files = {
      [SHARED]: await setBytes([walkingTake('walk_ahead', 1.3), take('run_ahead', 'run', 3.5)]),
    };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    const local = new Group();
    harness.scene.add(local);
    bridge.spawn({
      entity: 1,
      bundle: 1,
      parent: local,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      groundOffset: -1.15,
    });
    // This request must survive the async rig and motion-set loads.
    expect(bridge.setMotion?.(1, { on: true, carry: false })).toBe(true);
    await settle();
    await standsOnItsSet(bridge);
    const layer = bridge.entryOf(1)?.motion;
    const holder = local.getObjectByName('character:1')!;
    const base = holder.position.clone();
    expect(base.y).toBeCloseTo(-1.15, 6);
    try {
      for (let frame = 0; frame < 180; frame += 1) {
        const dt = frame % 3 === 0 ? 0 : 1 / 138;
        const vx = frame < 90 ? 5.2 : 0;
        const vz = frame < 90 ? 0 : -5.2;
        local.position.x += vx * dt;
        local.position.z += vz * dt;
        local.rotation.y = frame < 90 ? Math.PI / 2 : Math.PI;
        bridge.setState(1, 'run', { x: vx, y: 0, z: vz }, true);
        bridge.update(dt, 0.5);
        expect(layer?.on).toBe(true);
        expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
        expect(holder.position.toArray()).toEqual(base.toArray());
        expect(holder.rotation.y).toBe(0);
      }
      expect(layer?.debug.take).toBeTruthy();
      bridge.setMotion?.(1, { carry: true });
      bridge.update(1 / 138);
      expect(layer?.on).toBe(true);
      expect(Math.hypot(holder.position.x, holder.position.z)).toBeGreaterThan(0.01);
    } finally {
      bridge.dispose();
    }
  }, 60_000);

  it('takes one character off the system and puts it back, and sets its dials', async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await setBytes([take('walk_ahead', 'walk', 1.3)]) };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    await spawnSkinned(bridge, harness.scene);
    await standsOnItsSet(bridge);
    const layer = bridge.entryOf(1)?.motion;
    expect(layer?.on, harness.logs.join('\n')).toBe(true);
    expect(bridge.setMotion?.(1, { on: false })).toBe(true);
    expect(layer?.on).toBe(false);
    expect(bridge.entryOf(1)?.footPlant?.on).toBe(false);
    expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
    bridge.setMotion?.(1, { on: true, responsiveness: 0.9, naturalness: -1, carry: false });
    expect(layer?.on).toBe(true);
    expect(layer?.responsiveness).toBeCloseTo(0.9, 6);
    expect(layer?.naturalness).toBeCloseTo(0.6, 6);
    // (a game that never says which kind of stop: the layer's own, gradual, before and after)
    expect(layer?.stopStyle).toBe('gradual');
    // the take no longer carries this one's walker
    bridge.update(1 / 60);
    expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
    // something asked that cannot be done is said as the event
    bridge.clipEnds.length = 0;
    bridge.motionFailed?.(1, 'walk', 'not-available');
    expect(bridge.clipEnds[0].motion).toMatchObject({
      kind: 'failed',
      name: 'walk',
      reason: 'not-available',
    });
    bridge.dispose();
  });

  it('sets which kind of stop a character makes from a run, asked before it has loaded or after, and leaves it alone when a request says none', async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await setBytes([take('walk_ahead', 'walk', 1.3)]) };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    // asked before the character has loaded: it is how the character starts
    bridge.spawn({
      entity: 1,
      bundle: 1,
      parent: harness.scene,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    expect(bridge.entryOf(1)?.motion ?? null).toBeNull();
    expect(bridge.setMotion?.(1, { stop: 'hard' })).toBe(true);
    await settle();
    await standsOnItsSet(bridge);
    const layer = bridge.entryOf(1)?.motion;
    expect(layer, harness.logs.join('\n')).toBeTruthy();
    expect(layer?.stopStyle).toBe('hard');
    // asked after: the layer has it at once
    bridge.setMotion?.(1, { stop: 'gradual' });
    expect(layer?.stopStyle).toBe('gradual');
    bridge.setMotion?.(1, { stop: 'hard' });
    expect(layer?.stopStyle).toBe('hard');
    // a request that says none (the dials, off and on again, the command of a game that
    // never says it) leaves the layer exactly as it is: nothing is written to it
    bridge.setMotion?.(1, { on: true, carry: true, responsiveness: 0.9, naturalness: -1 });
    bridge.setMotion?.(1, { on: false });
    bridge.setMotion?.(1, { on: true, stop: undefined });
    expect(layer?.stopStyle).toBe('hard');
    if (layer) layer.stopStyle = 'plain';
    bridge.setMotion?.(1, { on: true, carry: true, responsiveness: -1, naturalness: -1 });
    expect(layer?.stopStyle).toBe('plain');
    // (only a game's two words are taken: anything else is as none)
    bridge.setMotion?.(1, { stop: 'soft' as unknown as 'hard' });
    expect(layer?.stopStyle).toBe('plain');
    bridge.dispose();
  });

  it("gives one walk to a spot its own kind of stop, the character's own when it says none, and a quick walk's as before", async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    const place = new Group();
    harness.scene.add(place);
    await spawnSkinned(bridge, place);
    await standsOnItsSet(bridge);
    const layer = bridge.entryOf(1)?.motion;
    expect(layer, harness.logs.join('\n')).toBeTruthy();
    // (no walk has the body: the layer's own kind of stop is read)
    expect(layer?.direction.stopStyle).toBeNull();
    const spot = { x: 0, y: 0, z: 3 };
    // this walk's own word reaches the walk, which states it for as long as it has the body
    expect(bridge.walkTo?.(1, spot, undefined, 0, false, 'hard')).toBe(true);
    expect(layer?.direction.stopStyle).toBe('hard');
    expect(bridge.walkTo?.(1, spot, undefined, 0, false, 'gradual')).toBe(true);
    expect(layer?.direction.stopStyle).toBe('gradual');
    // a walk that says none: the character's own (the walk states nothing)
    expect(bridge.walkTo?.(1, spot, undefined, 0, false)).toBe(true);
    expect(layer?.direction.stopStyle).toBeNull();
    expect(bridge.walkTo?.(1, spot, undefined, 0)).toBe(true);
    expect(layer?.direction.stopStyle).toBeNull();
    // a quick walk that says none stops as a quick walk always did; one that says a kind has it
    expect(bridge.walkTo?.(1, spot, undefined, 0, true)).toBe(true);
    expect(layer?.direction.stopStyle).toBe('plain');
    expect(bridge.walkTo?.(1, spot, undefined, 0, true, 'hard')).toBe(true);
    expect(layer?.direction.stopStyle).toBe('hard');
    // (only a game's two words are taken: anything else is as none)
    expect(bridge.walkTo?.(1, spot, undefined, 0, false, 'soft' as unknown as 'hard')).toBe(true);
    expect(layer?.direction.stopStyle).toBeNull();
    // the character's own kind of stop is not touched by any of it
    expect(layer?.stopStyle).toBe('gradual');
    bridge.dispose();
  });

  /** How {@link walkingTake} is made something else than the walk it makes by itself. */
  interface WalkingHow {
    /** The part of the set it belongs to. Default `walk`. */
    module?: string;
    /** The share of a stride a foot is planted for. Default 0.6. */
    duty?: number;
    /** A stride's length, metres. Default 1.2. */
    stride?: number;
    /** How far the hips sink over each planted foot, metres. Default 0: they stay level. */
    sink?: number;
  }

  /**
   * A take that really walks: stand a second, speed up, walk four seconds, slow, stand two;
   * each foot is planted and still on the ground for six tenths of its stride, so a walk's
   * speed can be read from it. Made to RUN by `how`: a foot planted for less than half of a
   * stride leaves both feet off the ground between two steps, and hips that sink over each
   * planted foot (and are highest in the flight between) are what a run is read by.
   *
   * @param name The take's name.
   * @param top Its steady speed, metres a second.
   * @param how What is made otherwise: see {@link WalkingHow}.
   * @returns The take, in the `walk` part of a set unless `how` names another.
   */
  function walkingTake(name: string, top: number, how: WalkingHow = {}): Record<string, unknown> {
    const THIGH = 0.42;
    const SHIN = 0.42;
    const ANKLE = 0.06;
    const HIPS_Y = 0.9;
    const duty = how.duty ?? 0.6;
    const stride = how.stride ?? 1.2;
    const sink = how.sink ?? 0;
    const frames = 9 * 30;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    let hipsY = HIPS_Y;
    const angles = (y: number, z: number): [number, number, number] => {
      const ty = y - hipsY;
      const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
      const line = Math.atan2(-z, -ty);
      const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
      const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
      const thigh = line - atHip;
      return [thigh, knee, -(thigh + knee)];
    };
    let z = 0;
    let phase = 0;
    for (let f = 0; f < frames; f++) {
      const t = f / 30;
      const speed = top * Math.min(1, Math.max(0, t - 1), Math.max(0, 7 - t));
      z += speed / 30;
      phase = (phase + speed / 30 / stride) % 1;
      const amount = Math.min(1, speed / top);
      // (lowest where a foot passes under the hips, half way through its time on the ground)
      hipsY = HIPS_Y - sink * amount * (0.5 + 0.5 * Math.cos(4 * Math.PI * (phase - duty / 2)));
      root.push(0, hipsY, z);
      bones.Hips.push(0, 0, 0, 1);
      for (const [k, side] of (['Left', 'Right'] as const).entries()) {
        const p = (phase + k * 0.5) % 1;
        const reach = ((duty * stride) / 2) * amount;
        const turns =
          p < duty
            ? angles(ANKLE, reach - (2 * reach * p) / duty)
            : angles(
                ANKLE + 0.12 * amount * Math.sin((Math.PI * (p - duty)) / (1 - duty)),
                -reach + (2 * reach * (p - duty)) / (1 - duty),
              );
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries())
          bones[joint].push(Math.sin(turns[i] / 2), 0, 0, Math.cos(turns[i] / 2));
      }
    }
    return { name, module: how.module ?? 'walk', fps: 30, frames, bones, root };
  }

  it('walks a character to a spot by its takes, moves its place, and says where it arrived', async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    const place = new Group();
    harness.scene.add(place);
    await spawnSkinned(bridge, place);
    await standsOnItsSet(bridge);
    expect(bridge.entryOf(1)?.motion, harness.logs.join('\n')).not.toBeNull();
    bridge.clipEnds.length = 0;
    expect(bridge.walkTo?.(1, { x: 0, y: 0, z: 3 }, undefined, 0)).toBe(true);
    let arrived: CharacterClipEnd['motion'];
    let furthest = 0;
    const stops: { amount: number; z: number; step: number }[] = [];
    const moments: string[] = [];
    let limitedOnTheWay = 0;
    for (let i = 0; i < 60 * 30 && arrived === undefined; i += 1) {
      // the host's part: the entity is put where the walk has the character
      bridge.stepWalks?.(1 / 60, (entity, x, z, yaw) => {
        expect(entity).toBe(1);
        place.position.set(x, 0, z);
        place.rotation.y = yaw;
        place.updateMatrixWorld(true);
        furthest = Math.max(furthest, z);
      });
      bridge.update(1 / 60);
      for (const end of bridge.clipEnds) {
        if (end.motion?.kind === 'arrived')
          arrived = { ...end.motion, point: [...end.motion.point] };
        if (end.motion?.kind === 'started' && end.motion.name === 'stop')
          stops.push({ amount: end.motion.amount, z: end.motion.point[2], step: i });
        if (end.motion !== undefined) moments.push(`${end.motion.kind} ${end.motion.name}`);
        if (end.motion?.kind === 'limited') limitedOnTheWay += 1;
      }
      bridge.clipEnds.length = 0;
    }
    expect(furthest).toBeGreaterThan(1.5);
    expect(arrived, 'the walk never said it arrived').toBeDefined();
    expect(arrived?.name).toBe('walk');
    // its stop is said once, as it begins: how far it still is from the spot, and where it is
    expect(stops).toHaveLength(1);
    expect(stops[0].amount).toBeGreaterThan(0.05);
    expect(stops[0].amount).toBeLessThan(2);
    expect(stops[0].z).toBeCloseTo(3 - stops[0].amount, 0);
    // (the set's own walk was asked: nothing is limited)
    expect(limitedOnTheWay).toBe(0);
    // the three moments of a walk, in order: its stop begins, it no longer travels, it has
    // settled and arrived
    expect(moments).toEqual(['started stop', 'done stop', 'arrived walk']);
    const off = Math.hypot((arrived?.point[0] ?? 9) - 0, (arrived?.point[2] ?? 9) - 3);
    expect(off).toBeLessThan(1);
    // the event itself says how far from the spot it stands
    expect(arrived?.amount).toBeCloseTo(off, 1);
    // a speed its set does not cover is said once, with the speed it is given instead
    bridge.setState(1, 'run', { x: 0, y: 0, z: 9 }, true);
    let limited: CharacterClipEnd['motion'];
    let times = 0;
    for (let i = 0; i < 120; i += 1) {
      bridge.update(1 / 60);
      for (const end of bridge.clipEnds)
        if (end.motion?.kind === 'limited') {
          limited = { ...end.motion };
          times += 1;
        }
      bridge.clipEnds.length = 0;
    }
    expect(times).toBe(1);
    expect(limited?.name).toBe('walk');
    expect(limited?.amount).toBeGreaterThan(0.5);
    expect(limited?.amount).toBeLessThan(3);
    bridge.setState(1, 'idle', { x: 0, y: 0, z: 0 }, true);
    // it stands: nothing more is asked of it, and no walk is under way to give up
    expect(bridge.stopWalk?.(1)).toBe(false);
    // a turn on the spot goes through the same walk
    expect(bridge.faceTo?.(1, 0.2)).toBe(true);
    bridge.dispose();
  });

  it('says once per walk that the pace asked is not one its set covers, with the speed given', async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: fetchOf(files, []),
      motion: { shared: SHARED, worker: false },
    });
    const place = new Group();
    harness.scene.add(place);
    await spawnSkinned(bridge, place);
    await standsOnItsSet(bridge);
    const top = bridge.entryOf(1)?.motion?.table.gaits.bands[0]?.to ?? 0;
    expect(top, harness.logs.join('\n')).toBeGreaterThan(1);
    /**
     * Walk it to a spot at a pace and count what is said on the way.
     *
     * @param z The spot.
     * @param pace Metres a second.
     * @returns How many times `limited` was said, and the last one.
     */
    const walk = (z: number, pace: number): { times: number; said: CharacterClipEnd['motion'] } => {
      bridge.clipEnds.length = 0;
      expect(bridge.walkTo?.(1, { x: 0, y: 0, z }, undefined, pace)).toBe(true);
      let times = 0;
      let said: CharacterClipEnd['motion'];
      let arrived = false;
      for (let i = 0; i < 60 * 40 && !arrived; i += 1) {
        bridge.stepWalks?.(1 / 60, (_entity, x, at, yaw) => {
          place.position.set(x, 0, at);
          place.rotation.y = yaw;
          place.updateMatrixWorld(true);
        });
        bridge.update(1 / 60);
        for (const end of bridge.clipEnds) {
          if (end.motion?.kind === 'arrived') arrived = true;
          if (end.motion?.kind === 'limited') {
            times += 1;
            said = { ...end.motion };
          }
        }
        bridge.clipEnds.length = 0;
      }
      expect(arrived, 'the walk never said it arrived').toBe(true);
      return { times, said };
    };
    // a run's pace on a set that only walks: once, the walk's own top
    const fast = walk(12, 3.5);
    expect(fast.times).toBe(1);
    expect(fast.said?.name).toBe('walk');
    expect(fast.said?.amount).toBeCloseTo(top, 4);
    // the walk's very top, asked as a game asks it (a 32-bit number): covered, nothing said
    const edge = walk(24, Math.fround(top));
    expect(edge.times).toBe(0);
    // a pace inside what the walk covers: nothing said
    const inside = walk(36, 1.2);
    expect(inside.times).toBe(0);
    bridge.dispose();
  });

  it('has no walk to a spot for a character no take has', async () => {
    exportSoma = await leggedSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { fetch: fetchOf({}, []), motion: false });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.walkTo?.(1, { x: 0, y: 0, z: 3 }, undefined, 0)).toBe(false);
    expect(bridge.faceTo?.(1, 1)).toBe(false);
    expect(bridge.stopWalk?.(1)).toBe(false);
    bridge.dispose();
  });

  /**
   * A jump on the spot, as a set's `actions` part has one: stand a second and a half, leave
   * the floor for half a second (the hips rise 0.3 m, the legs straight under them), land,
   * stand.
   *
   * @param name The take's name.
   * @returns The take, in the `actions` part of a set.
   */
  function jumpTake(name: string): Record<string, unknown> {
    const frames = 5 * 30;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    for (let f = 0; f < frames; f++) {
      const u = Math.min(1, Math.max(0, (f / 30 - 1.5) / 0.5));
      root.push(0, 0.9 + 0.3 * 4 * u * (1 - u), 0);
      for (const joint of JOINTS) bones[joint].push(0, 0, 0, 1);
    }
    return { name, module: 'actions', fps: 30, frames, bones, root };
  }

  /**
   * A set with a walk that really walks, a run and two actions stated beside its takes: a jump on the spot,
   * and a hurdle at a bar half a metre high.
   *
   * @returns The file's bytes, in the compact form.
   */
  async function actionSetBytes(): Promise<Uint8Array> {
    const { encodeMotionSet } = await import('@gameable/animation');
    return encodeMotionSet({
      format: 'soma-motion',
      version: 1,
      name: 'fixture',
      takes: [
        walkingTake('walk_ahead', 1.2),
        take('run_ahead', 'run', 3.5),
        jumpTake('jump_spot'),
        take('hurdle_run', 'actions', 3.5),
      ],
      actions: [
        {
          name: 'jump',
          kind: 'jump',
          take: 'jump_spot',
          entry: [0.5, 1.4],
          act: [1.5, 2],
          exit: [2.3, 3],
        },
        {
          name: 'hurdle',
          kind: 'hurdle',
          take: 'hurdle_run',
          entry: [2.5, 3.5],
          act: [4, 4.5],
          exit: [5, 5.5],
          object: { kind: 'bar', height: 0.5, ahead: 9 },
        },
      ],
    } as never);
  }

  it("with `motion.actions`: an action is asked and answered, a refusal says why, and its moments come as the movement system's own events", async () => {
    exportSoma = await leggedSoma();
    const asked: string[] = [];
    const harness = makeEngine([exported]);
    // (the set's file is held back until the test lets it through)
    const files = fetchOf({ [SHARED]: await actionSetBytes() }, asked);
    let letThrough = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      letThrough = resolve;
    });
    const bridge = await makeBridge(harness, {
      fetch: async (input, init) => {
        await held;
        return files(input, init);
      },
      motion: { shared: SHARED, worker: false, actions: true },
    });
    // (the character stands two metres up: what is said of a landing is said at its height)
    const place = new Group();
    place.position.y = 2;
    harness.scene.add(place);
    place.updateMatrixWorld(true);
    await spawnSkinned(bridge, place, { position: { x: 0, y: 2, z: 0 } });
    expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
    // Before its set has come there are no actions to ask for: no answer (the host loop
    // says `not-available`). The limb hold is made, at rest, and waits switched off.
    expect(bridge.entryOf(1)?.actions).toBeNull();
    expect(bridge.entryOf(1)?.limbHold?.on).toBe(false);
    expect(bridge.doAction?.(1, 'jump')).toBeNull();
    expect(bridge.cancelAction?.(1)).toBe(false);

    letThrough();
    await standsOnItsSet(bridge, 2);
    const entry = bridge.entryOf(1);
    const layer = entry?.motion;
    expect(layer, harness.logs.join('\n')).not.toBeNull();
    // the set was read with its `actions` part, and the layers came with the motion layer
    expect(entry?.motionLoad?.modules).toEqual(['walk', 'run', 'actions']);
    expect(entry?.actions?.on).toBe(true);
    expect(entry?.upperBody?.on).toBe(true);
    expect(entry?.limbHold?.on).toBe(true);
    expect(entry?.actions?.actions.clips.map((clip) => clip.name)).toEqual(['jump', 'hurdle']);
    expect(entry?.actions?.actions.refused).toEqual([]);
    expect(entry?.actions?.actions.table).toBe(layer?.table);
    // an action's take is entered only when asked for: none of its frames is searched
    const table = layer?.table;
    for (const each of table?.data.takes ?? []) {
      let searched = 0;
      for (let f = each.first; f <= each.last; f++) searched += table?.matchable[f] ?? 0;
      if (each.module === 'actions') expect(searched, each.name).toBe(0);
      else expect(searched, each.name).toBeGreaterThan(0);
    }
    expect(asked.filter((url) => url === SHARED)).toHaveLength(1);
    expect(harness.warnings).toEqual([]);

    // ---- refusals: a word a game can branch on, and a sentence with the numbers
    expect(bridge.doAction?.(1, 'somersault')).toMatchObject({
      ok: false,
      reason: 'unknown-action',
    });
    expect(bridge.doAction?.(1, 'hurdle')).toMatchObject({ ok: false, reason: 'needs-object' });
    const high = bridge.doAction?.(1, 'hurdle', {
      id: 7,
      x: 0,
      y: 2,
      z: 9,
      yaw: 0,
      height: 1.5,
      width: 1.2,
      depth: 0.05,
    });
    expect(high).toMatchObject({ ok: false, reason: 'too-high' });
    expect(high?.words).toContain('1.50 m');
    // nothing was said of a request refused at once (the host loop says it, as `failed`)
    bridge.update(1 / 60);
    bridge.clipEnds.length = 0;

    // ---- a jump, from standing
    expect(bridge.doAction?.(1, 'jump')).toMatchObject({ ok: true, reason: '' });
    // (while an action has the takes there is no walk to a spot)
    expect(bridge.walkTo?.(1, { x: 0, y: 2, z: 3 }, undefined, 0)).toBe(false);
    const said: NonNullable<CharacterClipEnd['motion']>[] = [];
    const events: unknown[] = [];
    const clipEvents = new ClipEvents();
    let highest = 0;
    for (let i = 0; i < 60 * 10 && said.at(-1)?.kind !== 'done'; i += 1) {
      bridge.update(1 / 60);
      highest = Math.max(highest, liveBone(harness, 1, 'Hips').position.y);
      for (const end of bridge.clipEnds) {
        // (a footstep is an `anim-event` on its foot; everything else here is the system's)
        if (end.name === 'step') continue;
        expect(end.clip).toBe('motion');
        expect(end.entity).toBe(1);
        if (end.motion)
          said.push({
            ...end.motion,
            point: [...end.motion.point],
            velocity: [...end.motion.velocity],
          });
      }
      // (what the host loop hands the game: one kind of event)
      const drained: Parameters<ClipEvents['drain']>[1] = [];
      clipEvents.drain(bridge.clipEnds, drained);
      for (const event of drained)
        if (event.tag === 'motion-event')
          events.push({ tag: event.tag, ...event.val, point: { ...event.val.point } });
    }
    expect(said.map((each) => each.kind)).toEqual(['started', 'landed', 'done']);
    for (const each of said) {
      expect(each.name).toBe('jump');
      expect(each.reason).toBe('');
      expect(each.object).toBe(-1);
      expect(each.limb).toBe(-1);
      // where the character is, at the height of its floor
      expect(each.point[0]).toBeCloseTo(0, 3);
      expect(each.point[1]).toBeCloseTo(2, 2);
      expect(each.point[2]).toBeCloseTo(0, 3);
    }
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({
      tag: 'motion-event',
      entity: 1,
      kind: 'started',
      name: 'jump',
    });
    expect(events[1]).toMatchObject({
      tag: 'motion-event',
      kind: 'landed',
      point: { y: said[1].point[1] },
    });
    expect(events[2]).toMatchObject({ tag: 'motion-event', kind: 'done', name: 'jump' });
    // the body left the floor: the hips rose over where they stand
    expect(highest).toBeGreaterThan(0.9 + 0.08);
    expect(entry?.actions?.state).toBe('idle');
    // handed back: it settles into its own stance, and then a walk to a spot may begin
    bridge.setState(1, 'idle', { x: 0, y: 0, z: 0 }, true);
    for (let i = 0; i < 120; i += 1) bridge.update(1 / 60);
    expect(layer?.direction.hold).toBe(false);
    expect(layer?.engaged).toBe(false);

    // ---- taken back before it has begun: said as `failed`, with why
    bridge.clipEnds.length = 0;
    expect(
      bridge.doAction?.(1, 'hurdle', {
        id: 7,
        x: 0,
        y: 2,
        z: 30,
        yaw: 0,
        height: 0.5,
        width: 1.2,
        depth: 0.05,
      }),
    ).toMatchObject({ ok: true });
    bridge.update(1 / 60);
    expect(entry?.actions?.state).toBe('armed');
    expect(bridge.cancelAction?.(1)).toBe(true);
    expect(bridge.clipEnds.map((end) => end.motion)).toMatchObject([
      { kind: 'failed', name: 'hurdle', reason: 'cancelled', object: 7 },
    ]);
    expect(bridge.cancelAction?.(1)).toBe(false);

    // ---- a walk to a spot has the takes: an action asked meanwhile is refused as busy
    expect(bridge.walkTo?.(1, { x: 0, y: 2, z: 3 }, undefined, 0)).toBe(true);
    expect(bridge.doAction?.(1, 'jump')).toMatchObject({ ok: false, reason: 'busy' });
    bridge.dispose();
  });

  it('without `motion.actions` (the default): no action calls, no layers, and the set is read without its actions', async () => {
    exportSoma = await leggedSoma();
    const files = { [SHARED]: await actionSetBytes() };

    /**
     * Walk a character for two seconds on a bridge made with these options.
     *
     * @param motion The bridge's `motion`.
     * @returns The bridge, and the left thigh's turn at every frame.
     */
    async function walked(
      motion: CharacterBridgeOptions['motion'],
    ): Promise<{ bridge: CharacterBridge; pose: number[] }> {
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, { fetch: fetchOf(files, []), motion });
      await spawnSkinned(bridge, harness.scene);
      await standsOnItsSet(bridge, 2);
      expect(harness.warnings).toEqual([]);
      const pose: number[] = [];
      bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.3 }, true);
      for (let i = 0; i < 120; i += 1) {
        bridge.update(1 / 60);
        const q = liveBone(harness, 1, 'LeftLeg').quaternion;
        pose.push(q.x, q.y, q.z, q.w);
      }
      return { bridge, pose };
    }

    const off = await walked({ shared: SHARED, worker: false });
    const entry = off.bridge.entryOf(1);
    expect(off.bridge.doAction).toBeUndefined();
    expect(off.bridge.cancelAction).toBeUndefined();
    expect(entry?.actions).toBeNull();
    expect(entry?.upperBody).toBeNull();
    expect(entry?.limbHold).toBeNull();
    // the set's `actions` part is not read: neither of its takes is in the table
    expect(entry?.motionLoad?.modules).toEqual(['walk', 'run']);
    expect(entry?.motion?.table.data.takes.map((each) => each.name)).toEqual([
      'walk_ahead',
      'run_ahead',
    ]);
    expect(entry?.motion?.engaged).toBe(true);
    expect(off.bridge.clipEnds.filter((end) => end.motion && end.motion.kind !== 'ready')).toEqual(
      [],
    );
    // said in so many words, it is the same bridge: the walk is the same to the last bit
    const stated = await walked({ shared: SHARED, worker: false, actions: false });
    expect(stated.bridge.doAction).toBeUndefined();
    expect(stated.pose).toEqual(off.pose);
    off.bridge.dispose();
    stated.bridge.dispose();
  });

  // ---- a page that drives the bridge itself: the helpers its tests share

  /** The up axis, for a group's turn about it. */
  const UP = new Vector3(0, 1, 0);
  /** Where the real characters and the packed shared set are, when this checkout has them (never committed). */
  const REAL_CHARACTERS = fileURLToPath(
    new URL('../../../examples/character-showcase/public/lessons/characters', import.meta.url),
  );
  const REAL_SET = fileURLToPath(
    new URL('../../animation/assets/everyday-v1.motion.bin', import.meta.url),
  );
  const haveReal = (name: string): boolean =>
    existsSync(REAL_SET) && existsSync(`${REAL_CHARACTERS}/${name}/skeleton.json`);

  /**
   * A real character's skeleton, as its package states it.
   *
   * @param name The character's folder.
   * @returns What the loader would hand the bridge as `bundle.soma`.
   */
  async function realSoma(name: string): Promise<unknown> {
    const { parseSomaSkeleton } = await import('@gameable/character');
    const json = JSON.parse(readFileSync(`${REAL_CHARACTERS}/${name}/skeleton.json`, 'utf8')) as {
      joints: { name: string }[];
    };
    const names = json.joints.map((joint) => joint.name);
    return { skeleton: parseSomaSkeleton(json, names), clips: [] };
  }

  /**
   * Turn a page's own group toward the way it goes, as a game does: at 9 radians a second.
   *
   * @param group The group.
   * @param yaw Its facing now, radians about +Y.
   * @param vx The velocity asked, world x.
   * @param vz The velocity asked, world z.
   * @param dt Seconds.
   * @returns Its facing after.
   */
  function turnGroup(group: Group, yaw: number, vx: number, vz: number, dt: number): number {
    if (vx === 0 && vz === 0) return yaw;
    const want = Math.atan2(vx, vz);
    const d = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
    const next = yaw + Math.sign(d) * Math.min(Math.abs(d), 9 * dt);
    group.quaternion.setFromAxisAngle(UP, next);
    return next;
  }

  describe('a page that drives the bridge itself: its own group moved and turned, a world velocity, `stepWalks` every frame', () => {
    const DT = 1 / 60;

    /** One row of the probe a game used: its group against the drawn hips. */
    interface ProbeRow {
      /** Seconds. */
      t: number;
      /** The group and the drawn hips, world x and z, metres. */
      group: [number, number];
      hips: [number, number];
      /** Metres between them over the ground, and degrees between the group's facing and the drawn body's. */
      apart: number;
      yawApart: number;
      /** The speed the take carries the walker at, metres a second (-1: the caller moves it). */
      carried: number;
      /** The speed asked and the speed the set gives for it, metres a second; the gait and the take playing. */
      asked: number;
      given: number;
      gait: string;
      take: string;
    }

    /** How one drive is made. */
    interface DriveOptions {
      /** The take carries the walker (the group goes by `carriedVelocity`), or the caller owns the place. */
      carry: boolean;
      /** The speed asked, metres a second. */
      speed: number;
      /** `naturalness`, when the caller sets it. */
      naturalness?: number;
      /** A real character's folder (with the packed shared set); absent: the small skeleton and two made takes. */
      real?: string;
      /** Where the spawn states the character, against its group's own place (0, 0: on it). */
      stated?: [number, number];
      /** The frames' lengths, gone round, seconds. Default: sixtieths. */
      dts?: number[];
      /** False: the caller leaves its group's facing as it is (it is turned toward the way asked otherwise). */
      turn?: boolean;
      /** The route: seconds, then the way to go (world x, z; 0, 0 stands). Default: +x, a quarter turn to +z, right round to -z, a stop. */
      legs?: [number, number, number][];
    }

    /** What a drive measured. */
    interface Drive {
      rows: ProbeRow[];
      /** The furthest the drawn hips moved over the ground in one frame, as a speed, metres a second. */
      fastest: number;
      /** The furthest the hips were from the group, metres, and the group's travel after the stop was asked. */
      furthest: number;
      afterStop: number;
      warnings: string[];
      /** What the movement system said: seconds, kind, name, amount. */
      said: string[];
      /** The speeds the set covers, in words. */
      bands: string;
    }

    /**
     * Drive one character as a page of its own does. The character hangs from a group the
     * caller moves and turns every step (toward the velocity asked, at 9 rad/s); the request
     * is a WORLD velocity; `stepWalks` is called every frame and its point taken.
     *
     * @param how See {@link DriveOptions}.
     * @returns The probe: a row every quarter second, and the worst of every frame.
     */
    async function drive(how: DriveOptions): Promise<Drive> {
      exportSoma = how.real !== undefined ? await realSoma(how.real) : await leggedSoma();
      const files = {
        [SHARED]:
          how.real !== undefined
            ? new Uint8Array(readFileSync(REAL_SET))
            : await setBytes([walkingTake('walk_ahead', 1.3), take('run_ahead', 'run', 3.5)]),
      };
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf(files, []),
        motion: { shared: SHARED, worker: false },
      });
      const group = new Group();
      group.position.set(-55, 0, 34);
      harness.scene.add(group);
      group.updateMatrixWorld(true);
      const stated = how.stated ?? [0, 0];
      await spawnSkinned(bridge, group, {
        position: { x: -55 + stated[0], y: 0, z: 34 + stated[1] },
      });
      if (!how.carry) bridge.setMotion?.(1, { carry: false, naturalness: how.naturalness ?? 0 });
      else if (how.naturalness !== undefined)
        bridge.setMotion?.(1, { naturalness: how.naturalness });
      for (let i = 0; i < 4000 && (bridge.entryOf(1)?.motionLoad?.stages ?? 0) < 2; i += 1)
        await new Promise((resolve) => setTimeout(resolve, 5));
      const layer = bridge.entryOf(1)?.motion;
      expect(layer, harness.logs.join('\n')).toBeTruthy();
      const bands = (layer?.table.gaits.bands ?? [])
        .map(
          (band) =>
            `${band.name}: takes ${band.slowest.toFixed(2)} to ${band.fastest.toFixed(2)} m/s, ` +
            `serves ${band.from.toFixed(2)} to ${band.to.toFixed(2)} m/s`,
        )
        .join('; ');
      const hips = liveBone(harness, 1, 'Hips');
      const at = new Vector3();
      const before = new Vector3();
      const out: [number, number] = [0, 0];
      const rows: ProbeRow[] = [];
      const said: string[] = [];
      const legs = how.legs ?? [
        [3.5, 1, 0],
        [3, 0, 1],
        [4, 0, -1],
        [2.5, 0, 0],
      ];
      const dts = how.dts ?? [DT];
      let yaw = 0;
      let fastest = 0;
      let furthest = 0;
      let afterStop = 0;
      let t = 0;
      let frame = 0;
      let nextRow = 0.25;
      hips.getWorldPosition(before);
      for (const [seconds, wx, wz] of legs) {
        const until = t + seconds;
        while (t < until - 1e-6) {
          const dt = dts[frame % dts.length];
          const vx = wx * how.speed;
          const vz = wz * how.speed;
          bridge.setState(1, vx !== 0 || vz !== 0 ? 'run' : 'idle', { x: vx, y: 0, z: vz }, true);
          const carried = bridge.carriedVelocity?.(1, out) === true;
          const mx = (carried ? out[0] : vx) * dt;
          const mz = (carried ? out[1] : vz) * dt;
          group.position.x += mx;
          group.position.z += mz;
          if (vx === 0 && vz === 0) afterStop += Math.hypot(mx, mz);
          if (how.turn !== false) yaw = turnGroup(group, yaw, vx, vz, dt);
          bridge.stepWalks?.(dt, (_entity, x, z, to) => {
            group.position.x = x;
            group.position.z = z;
            yaw = to;
            group.quaternion.setFromAxisAngle(UP, to);
          });
          bridge.update(dt);
          for (const end of bridge.clipEnds)
            if (end.motion)
              said.push(
                `${t.toFixed(2)} ${end.motion.kind} ${end.motion.name} ${end.motion.amount.toFixed(2)}`,
              );
          bridge.clipEnds.length = 0;
          t += dt;
          frame += 1;
          hips.getWorldPosition(at);
          if (dt > 0)
            fastest = Math.max(fastest, Math.hypot(at.x - before.x, at.z - before.z) / dt);
          before.copy(at);
          const apart = Math.hypot(at.x - group.position.x, at.z - group.position.z);
          furthest = Math.max(furthest, apart);
          if (t >= nextRow - 1e-6) {
            nextRow += 0.25;
            // (the way the drawn body faces: the layer's own root, in the world)
            const drawn = layer?.debug.root[2] ?? 0;
            rows.push({
              t: Math.round(t * 100) / 100,
              group: [group.position.x, group.position.z],
              hips: [at.x, at.z],
              apart,
              yawApart:
                (Math.abs(Math.atan2(Math.sin(drawn - yaw), Math.cos(drawn - yaw))) * 180) /
                Math.PI,
              carried: carried ? Math.hypot(out[0], out[1]) : -1,
              asked: Math.hypot(vx, vz),
              given: layer?.pace.given ?? 0,
              gait: layer?.debug.gait ?? '',
              take: layer?.debug.take ?? '',
            });
          }
        }
      }
      bridge.dispose();
      const result = {
        rows,
        fastest,
        furthest,
        afterStop,
        warnings: harness.warnings,
        said,
        bands,
      };
      // (the probe, kept for a report when asked for)
      const dump = process.env.VM_DIRECT_OUT;
      if (dump !== undefined && dump !== '')
        appendFileSync(dump, `${JSON.stringify({ how, ...result })}\n`);
      return result;
    }

    it("the take carries the walker (the default): the group moved by `carriedVelocity` has the body on it over a route that turns, at the take's own speed; a speed the set does not cover is said once", async () => {
      const { rows, furthest, fastest, said, warnings } = await drive({ carry: true, speed: 5.2 });
      // the drawn hips against the group: on it, the whole route (the game saw up to 6 m)
      expect(furthest).toBeLessThan(0.15);
      // never a jump: the body never moves faster than a run
      expect(fastest).toBeLessThan(6);
      // the take's real speed is what the group is carried at: the made run tops at 3.5 m/s,
      // played at most a seventh faster
      const running = rows.filter((row) => row.t > 2.5 && row.t <= 3.5).map((row) => row.carried);
      expect(Math.min(...running)).toBeGreaterThan(3.3);
      expect(Math.max(...running)).toBeLessThan(3.5 * 1.15 + 0.05);
      // and it faces the way it travels once it is under way
      expect(rows.find((row) => row.t === 3.5)?.yawApart).toBeLessThan(15);
      // 5.2 m/s is not a speed the set covers: said once, with the speed given instead
      const limited = said.filter((line) => line.includes(' limited '));
      expect(limited).toHaveLength(1);
      expect(limited[0]).toContain('limited run');
      expect(Number(limited[0].split(' ').pop())).toBeCloseTo(rows[12].given, 2);
      expect(rows[12].given).toBeLessThan(5.2);
      expect(warnings).toEqual([]);
    });

    it("under a velocity with the take carrying, the facing is the caller's to turn: left as it was, the body is kept to it and does not go the way asked", async () => {
      const legs: [number, number, number][] = [[4, 1, 0]];
      // turned toward the way asked (the guide's rule): it goes that way, facing it
      const turned = await drive({ carry: true, speed: 3.5, legs });
      const far = (run: Drive): number => (run.rows.at(-1)?.group[0] ?? -55) + 55;
      expect(far(turned)).toBeGreaterThan(6);
      expect(turned.rows.at(-1)?.yawApart).toBeLessThan(15);
      // left as it was (facing +z, asked +x): the drawn body stays near the caller's facing,
      // so the take carries it along that facing and it never gets going the way asked
      const left = await drive({ carry: true, speed: 3.5, legs, turn: false });
      expect(left.rows.at(-1)?.yawApart).toBeLessThan(45);
      expect(far(left)).toBeLessThan(far(turned) / 2);
    });

    it('the caller owns the place (`carry: false`, `naturalness: 0`): the body stays on the group it moves itself, at 5.2 m/s, through a quarter turn, a turn right round and a dead stop', async () => {
      const { rows, furthest, fastest, warnings } = await drive({ carry: false, speed: 5.2 });
      expect(rows.every((row) => row.carried === -1)).toBe(true);
      // the group goes exactly as the caller moves it: 5.2 m/s for 3.5 s along x
      expect(rows.find((row) => row.t === 3.5)?.group[0]).toBeCloseTo(-55 + 5.2 * 3.5, 3);
      // the drawn hips against it: under 0.4 m at the worst (a start from standing at full
      // speed, a reversal: the made takes take a second to get going), centimetres once it runs
      expect(furthest).toBeLessThan(0.4);
      expect(rows.find((row) => row.t === 3.5)?.apart).toBeLessThan(0.12);
      // it faces the way the caller goes, and never jumps
      expect(rows.find((row) => row.t === 3.5)?.yawApart).toBeLessThan(10);
      expect(fastest).toBeLessThan(8);
      expect(warnings).toEqual([]);
    });

    it('a place stated away from the object it hangs from is said: the character stands that far from the object, turned with it', async () => {
      // (what the game did: its group at one place, the spawn stating another 6.18 m off)
      const off = await drive({
        carry: false,
        speed: 5.2,
        stated: [-1.5, -6],
        legs: [
          [1, 0, 1],
          [1, 1, 0],
        ],
      });
      expect(off.warnings).toHaveLength(1);
      expect(off.warnings[0]).toContain("6.18 m from its parent's place");
      expect(off.warnings[0]).toContain('`position` is a place in the world');
      // and that is what it does: 6.18 m from its group, swung round it as the group turns
      const apart = off.rows.map((row) => row.apart);
      expect(Math.min(...apart)).toBeGreaterThan(5.8);
      expect(Math.max(...apart)).toBeLessThan(6.6);
      expect(off.fastest).toBeGreaterThan(20);
      // stated on its group, the same drive has the body on it and nothing to say
      const on = await drive({
        carry: false,
        speed: 5.2,
        legs: [
          [1, 0, 1],
          [1, 1, 0],
        ],
      });
      expect(on.warnings).toEqual([]);
      expect(on.furthest).toBeLessThan(0.4);
    });

    it('on long, uneven frames (a slow page) and frames of no length the carried group still has the body on it, and goes no faster than on even ones', async () => {
      const legs: [number, number, number][] = [
        [4, 0, 1],
        [3, 0, 0],
      ];
      const even = await drive({ carry: true, speed: 3.5, legs });
      const uneven = await drive({
        carry: true,
        speed: 3.5,
        legs,
        dts: [0.1, 0.25, 0, 0.5, DT, 0.1, 0, 0.25],
      });
      // (the group goes by the speed the take had the frame before, for the whole of a long
      // frame: that is the caller's own step, and the body is drawn back onto it)
      expect(even.furthest).toBeLessThan(0.15);
      expect(uneven.furthest).toBeLessThan(0.8);
      // the run's speed over the ground is the take's own whatever the frames' lengths
      const steady = (run: Drive): number => {
        const a = run.rows.find((row) => row.t >= 2.5);
        const b = run.rows.find((row) => row.t >= 3.75);
        if (a === undefined || b === undefined) throw new Error('no rows');
        return (b.group[1] - a.group[1]) / (b.t - a.t);
      };
      expect(steady(even)).toBeGreaterThan(3.3);
      // (the group is carried by the take's own travel, so a long frame's lag is not taken
      // off its speed: within a tenth of a metre a second, where it was 0.4 slower)
      expect(steady(uneven)).toBeGreaterThan(steady(even) - 0.1);
      expect(steady(uneven)).toBeLessThan(steady(even) + 0.2);
      // and its stop carries the group no further than a frame's worth more: the longest
      // frame here is half a second, at the run's speed
      expect(even.afterStop).toBeGreaterThan(0.5);
      expect(uneven.afterStop).toBeLessThan(even.afterStop + 0.5 * 3.5 + 0.1);
      expect(uneven.fastest).toBeLessThan(8);
    });

    it('a walk to a spot on long, uneven frames goes where the takes go: no further than on even ones, and never a jump', async () => {
      /**
       * Send the character 4 m ahead and step until it arrives.
       *
       * @param dts The frames' lengths, gone round.
       * @returns Where it arrived, how far its group ever was past the spot, and the fastest it moved.
       */
      const walkThere = async (
        dts: number[],
      ): Promise<{ z: number; past: number; fastest: number; arrived: boolean }> => {
        exportSoma = await leggedSoma();
        const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };
        const harness = makeEngine([exported]);
        const bridge = await makeBridge(harness, {
          fetch: fetchOf(files, []),
          motion: { shared: SHARED, worker: false },
        });
        const group = new Group();
        harness.scene.add(group);
        await spawnSkinned(bridge, group);
        await standsOnItsSet(bridge);
        expect(bridge.walkTo?.(1, { x: 0, y: 0, z: 4 }, undefined, 0)).toBe(true);
        let arrived = false;
        let past = 0;
        let fastest = 0;
        let t = 0;
        for (let i = 0; t < 40 && !arrived; i += 1) {
          const dt = dts[i % dts.length];
          const z0 = group.position.z;
          let told = 0;
          bridge.stepWalks?.(dt, (_entity, x, z, yaw) => {
            told += 1;
            group.position.set(x, 0, z);
            group.quaternion.setFromAxisAngle(UP, yaw);
          });
          expect(told).toBeLessThanOrEqual(1);
          bridge.update(dt);
          t += dt;
          if (dt > 0) fastest = Math.max(fastest, Math.abs(group.position.z - z0) / dt);
          past = Math.max(past, group.position.z - 4);
          arrived = bridge.clipEnds.some((end) => end.motion?.kind === 'arrived');
          bridge.clipEnds.length = 0;
        }
        const z = group.position.z;
        bridge.dispose();
        return { z, past, fastest, arrived };
      };
      const even = await walkThere([DT]);
      expect(even.arrived).toBe(true);
      expect(Math.abs(even.z - 4)).toBeLessThan(1);
      const uneven = await walkThere([0.1, 0.25, 0, 0.5, DT, 0.1, 2, 0.25]);
      expect(uneven.arrived).toBe(true);
      // never faster over the ground than the walk's own takes go (1.2 m/s, a seventh faster at most)
      expect(uneven.fastest).toBeLessThan(1.2 * 1.3 + 0.2);
      // and no further past the spot than a stride
      expect(uneven.past).toBeLessThan(Math.max(even.past, 0) + 1.2);
    });

    for (const name of ['Lars', 'Vesper'])
      it.skipIf(!haveReal(name))(
        `${name} on the shared set as packed (skipped without the files): both ways keep the body on the group over the turning route`,
        async () => {
          // (a run's pace every revision of the set covers: what the pack on disk holds above
          // its run, a sprint part or none, is not this test's to know)
          const carried = await drive({ carry: true, speed: 3.5, real: name });
          expect(carried.furthest).toBeLessThan(0.15);
          expect(carried.fastest).toBeLessThan(7.5);
          const owned = await drive({ carry: false, speed: 3.5, real: name });
          expect(owned.furthest).toBeLessThan(0.3);
          expect(owned.fastest).toBeLessThan(8);
          // a speed over the fastest any take of the set is played: said once, with that
          // speed, by whichever gait is its fastest (a run, or a sprint where the set has one)
          const over = await drive({ carry: true, speed: 9, real: name });
          expect(over.said.filter((line) => / limited (run|sprint)/.test(line))).toHaveLength(1);
          expect(carried.warnings).toEqual([]);
          expect(owned.warnings).toEqual([]);
        },
        120000,
      );
  });

  /**
   * Quick turns on the spot, as a set marks them (`kind: 'turn'`, each from its last
   * standing frame to its first standing frame after, at the pace `quick`): it stands a
   * second, then for each turn steps the body round (one foot off the floor at a time, the
   * hips travelling a little) and stands a second and a half.
   *
   * @param name The take's name.
   * @param turns Each turn: degrees (left positive) and the seconds it takes.
   * @returns The take, in the `idle` part of a set.
   */
  function turningTake(name: string, turns: readonly [number, number][]): Record<string, unknown> {
    const THIGH = 0.42;
    const SHIN = 0.42;
    const ANKLE = 0.06;
    const HIPS_Y = 0.9;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const marks: { from: number; to: number; turnDeg: number; pace: string }[] = [];
    const legTurns = (y: number): [number, number, number] => {
      const d = Math.min(HIPS_Y - y, (THIGH + SHIN) * 0.9999);
      const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
      const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
      return [-atHip, knee, atHip - knee];
    };
    let x = 0;
    let z = 0;
    let yaw = 0;
    let frame = 0;
    const push = (phase: number, lift: number): void => {
      root.push(x, HIPS_Y, z);
      bones.Hips.push(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
      for (const [k, side] of (['Left', 'Right'] as const).entries()) {
        const p = (phase + k * 0.5) % 1;
        const up = p < 0.5 ? lift * Math.sin(Math.PI * (p / 0.5)) : 0;
        const angles = legTurns(ANKLE + up);
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries())
          bones[joint].push(Math.sin(angles[i] / 2), 0, 0, Math.cos(angles[i] / 2));
      }
      frame += 1;
    };
    for (let f = 0; f < 30; f++) push(0, 0);
    for (const [degrees, seconds] of turns) {
      const n = Math.round(seconds * 30);
      const from = frame - 1;
      for (let f = 0; f < n; f++) {
        const u = (f + 1) / n;
        // (fastest half way through; two steps to a turn)
        yaw += (degrees * (Math.PI / 180) * (1 - Math.cos(2 * Math.PI * u))) / seconds / 30;
        const going = 0.3 * Math.sin(Math.PI * u);
        x += (Math.sin(yaw) * going) / 30;
        z += (Math.cos(yaw) * going) / 30;
        push(u, 0.1);
      }
      marks.push({ from, to: frame, turnDeg: degrees, pace: 'quick' });
      for (let f = 0; f < 45; f++) push(0, 0);
    }
    return {
      name,
      module: 'idle',
      fps: 30,
      frames: frame,
      bones,
      root,
      kind: 'turn',
      turns: marks,
    };
  }

  describe('a walk to a spot that begins with a turn on the spot: the drawn body never turns in one frame', () => {
    const DEG = Math.PI / 180;
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

    /** How one character is sent to a spot. */
    interface SendOptions {
      /**
       * Who steps the walk. `'steps-then-update'`: a page that drives the bridge itself, in
       * the order the guide gives (`stepWalks`, its group put where it says, then `update`).
       * `'update-then-steps'`: the same page with the two the wrong way round. `'adapter'`: a
       * game on the SDK (the engine's own adapter steps the walk, every rendered frame).
       */
      path: 'steps-then-update' | 'update-then-steps' | 'adapter';
      /** The spot, against where the character stands facing +z: metres to its left and ahead. */
      spot: [number, number];
      /** The pace asked, metres a second (0: the set's own walk). */
      pace: number;
      /** A real character's folder (with the packed shared set); absent: the small skeleton and made takes. */
      real?: string;
      /** Seconds a rendered frame lasts. Default a sixtieth (the adapter's fixed step is a sixtieth). */
      frame?: number;
      /**
       * Asked before the character's takes have made their first update (a character just
       * spawned, or one whose takes were shut and begin afresh): nothing is stepped before
       * the ask.
       */
      fresh?: boolean;
    }

    /** What the drawn body did, frame by frame. */
    interface Sent {
      arrived: boolean;
      /** Seconds from the ask to `arrived`. */
      seconds: number;
      /** The largest step of the game's own facing in one frame, degrees (the walk turns it at once). */
      facingStep: number;
      /**
       * The furthest the drawn hips' facing was, in one frame, from the middle of the frame
       * before and the frame after, degrees, and when (seconds): a body drawn turned for one
       * frame and back shows here as the whole of that turn.
       */
      flip: number;
      flipAt: number;
      /** The same for a foot's place, metres. */
      footFlip: number;
      /** The furthest the drawn body's facing was from where its take has it, degrees. */
      offTake: number;
      /** The most the takes of the set turn the body in one rendered frame, as made larger at the most, degrees. */
      takeMost: number;
      /** How many frames differed from both neighbours by more than the takes turn in one. */
      flips: number;
      warnings: string[];
    }

    /**
     * Send a standing character to a spot and watch the drawn body every rendered frame.
     *
     * @param how See {@link SendOptions}.
     * @returns What it did.
     */
    async function send(how: SendOptions): Promise<Sent> {
      exportSoma = how.real !== undefined ? await realSoma(how.real) : await leggedSoma();
      const files = {
        [SHARED]:
          how.real !== undefined
            ? new Uint8Array(readFileSync(REAL_SET))
            : await setBytes([
                walkingTake('walk_ahead', 1.3),
                take('run_ahead', 'run', 3.5),
                turningTake('turns', [
                  [170, 0.6],
                  [-170, 0.6],
                  [90, 0.5],
                  [-90, 0.5],
                ]),
              ]),
      };
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf(files, []),
        motion: { shared: SHARED, worker: false },
      });
      const AT: [number, number] = [-12, 7];
      let group: Object3D;
      let adapter: {
        beginFixedStep(): void;
        update(dt: number, alpha: number): void;
        walkCharacterTo(
          entity: number,
          target: Vec3,
          facing: number | undefined,
          pace: number,
          quick: boolean,
        ): void;
      } | null = null;
      if (how.path === 'adapter') {
        // (the rest of what the adapter reads of an engine)
        Object.assign(harness.engine as object, {
          events: { on: () => () => undefined },
          modules: { tryGet: () => undefined, fixedUpdateHooks: [] },
          renderer: { domElement: { width: 800, height: 600 }, getPixelRatio: () => 1 },
          ctx: {
            ...harness.engine.ctx,
            time: { timeScale: 1 },
            config: { fixedHz: 60, fixedDt: 1 / 60 },
          },
        });
        const { createEngineAdapter } = await import('@gameable/wasm-host');
        const made = createEngineAdapter(harness.engine, {
          hud: false,
          characters: bridge,
          warn: (message) => harness.warnings.push(message),
        });
        const place = { x: AT[0], y: 0, z: AT[1] };
        const upright = { x: 0, y: 0, z: 0, w: 1 };
        made.spawn(1, undefined, place, upright, { x: 1, y: 1, z: 1 }, { visible: true });
        made.spawnCharacter(1, 1, place, upright);
        adapter = made;
        const root = harness.engine.graph.get(1);
        if (root === undefined) throw new Error('the adapter made no object for the entity');
        group = root;
        await settle();
      } else {
        group = new Group();
        group.position.set(AT[0], 0, AT[1]);
        harness.scene.add(group);
        group.updateMatrixWorld(true);
        await spawnSkinned(bridge, group, { position: { x: AT[0], y: 0, z: AT[1] } });
      }
      for (let i = 0; i < 4000 && (bridge.entryOf(1)?.motionLoad?.stages ?? 0) < 2; i += 1)
        await new Promise((resolve) => setTimeout(resolve, 5));
      const layer = bridge.entryOf(1)?.motion;
      expect(layer, harness.logs.join('\n')).toBeTruthy();
      if (!layer) throw new Error('no takes');
      const dt = how.frame ?? 1 / 60;
      // The most a take of the set turns the body in a rendered frame (made larger at the
      // most a marked turn or a move-off is: 1.6 times).
      const table = layer.table;
      let most = 0;
      for (let f = 0; f < table.data.frames; f += 1)
        most = Math.max(most, Math.abs(table.rootStep[f * 3 + 2]));
      const takeMost = (most * table.data.fps * dt * 1.6) / DEG;
      const holder = harness.scene.getObjectByName('character:1');
      const hips = liveBone(harness, 1, 'Hips');
      const foot = liveBone(harness, 1, 'LeftFoot');
      const q = new Quaternion();
      const ahead = new Vector3();
      const at = new Vector3();
      /** Per frame: the drawn hips' facing, the foot's place, the group's facing. */
      const faced: number[] = [];
      const feet: number[] = [];
      const groupYaw: number[] = [];
      let offTake = 0;
      /** One rendered frame: the page's (or the adapter's) own calls, then what is drawn. */
      let acc = 0;
      let asked = false;
      const target = { x: AT[0] + how.spot[0], y: 0, z: AT[1] + how.spot[1] };
      const moved = (_entity: number, x: number, z: number, yaw: number): void => {
        group.position.x = x;
        group.position.z = z;
        group.quaternion.setFromAxisAngle(UP, yaw);
      };
      /** What is drawn now: the hips' facing, a foot's place, the group's facing. */
      const drawn = (): void => {
        harness.scene.updateMatrixWorld(true);
        hips.getWorldQuaternion(q);
        ahead.set(0, 0, 1).applyQuaternion(q);
        faced.push(Math.atan2(ahead.x, ahead.z));
        foot.getWorldPosition(at);
        feet.push(at.x, at.y, at.z);
        group.getWorldQuaternion(q);
        ahead.set(0, 0, 1).applyQuaternion(q);
        groupYaw.push(Math.atan2(ahead.x, ahead.z));
      };
      const frame = (ask: boolean): void => {
        if (adapter !== null) {
          acc += dt;
          while (acc >= 1 / 60 - 1e-9) {
            acc -= 1 / 60;
            adapter.beginFixedStep();
            // (the game's own step: its command goes out with the step's others)
            if (ask && !asked) {
              asked = true;
              adapter.walkCharacterTo(1, target, undefined, how.pace, false);
            }
          }
          adapter.update(dt, Math.min(1, Math.max(0, acc * 60)));
        } else {
          if (ask && !asked) {
            asked = true;
            expect(bridge.walkTo?.(1, target, undefined, how.pace)).toBe(true);
          }
          if (how.path === 'steps-then-update') {
            bridge.stepWalks?.(dt, moved);
            bridge.update(dt);
          } else {
            bridge.update(dt);
            bridge.stepWalks?.(dt, moved);
          }
        }
        // ---- what is drawn this frame
        drawn();
        if (holder !== undefined && layer.engaged) {
          holder.getWorldQuaternion(q);
          ahead.set(0, 0, 1).applyQuaternion(q);
          offTake = Math.max(
            offTake,
            Math.abs(wrap(Math.atan2(ahead.x, ahead.z) - layer.debug.root[2])) / DEG,
          );
        }
      };
      // (a layer that has made no update yet: the body as it was spawned is what was drawn)
      if (how.fresh === true) for (let i = 0; i < 3; i += 1) drawn();
      else for (let i = 0; i < 30; i += 1) frame(false);
      bridge.clipEnds.length = 0;
      let arrived = false;
      let seconds = 0;
      const from = faced.length;
      for (let i = 0; i < 40 / dt && !arrived; i += 1) {
        frame(true);
        seconds += dt;
        arrived = bridge.clipEnds.some(
          (end) => end.motion?.kind === 'arrived' && end.motion.name === 'walk',
        );
        bridge.clipEnds.length = 0;
      }
      for (let i = 0; i < 30; i += 1) frame(true);
      let flip = 0;
      let flipAt = 0;
      let footFlip = 0;
      let facingStep = 0;
      let flips = 0;
      for (let i = Math.max(1, from - 2); i < faced.length - 1; i += 1) {
        const off =
          Math.abs(wrap(faced[i] - faced[i - 1]) - wrap(faced[i + 1] - faced[i])) / 2 / DEG;
        if (off > flip) {
          flip = off;
          flipAt = (i - from) * dt;
        }
        if (
          Math.abs(wrap(faced[i] - faced[i - 1])) / DEG > takeMost + 2 &&
          Math.abs(wrap(faced[i + 1] - faced[i])) / DEG > takeMost + 2
        )
          flips += 1;
        footFlip = Math.max(
          footFlip,
          Math.hypot(
            feet[i * 3] - (feet[i * 3 - 3] + feet[i * 3 + 3]) / 2,
            feet[i * 3 + 1] - (feet[i * 3 - 2] + feet[i * 3 + 4]) / 2,
            feet[i * 3 + 2] - (feet[i * 3 - 1] + feet[i * 3 + 5]) / 2,
          ),
        );
        facingStep = Math.max(facingStep, Math.abs(wrap(groupYaw[i] - groupYaw[i - 1])) / DEG);
      }
      bridge.dispose();
      const result: Sent = {
        arrived,
        seconds,
        facingStep,
        flip,
        flipAt,
        footFlip,
        offTake,
        takeMost,
        flips,
        warnings: harness.warnings,
      };
      const dump = process.env.VM_GOTO_OUT;
      if (dump !== undefined && dump !== '')
        appendFileSync(dump, `${JSON.stringify({ how, ...result })}\n`);
      return result;
    }

    it("a page that drives the bridge itself, in the order the guide gives (`stepWalks`, its group, `update`): the game's facing steps the whole turn at once, the drawn body turns by its take", async () => {
      for (const [spot, pace] of [
        [[0, -6], 0],
        [[0, -8], 3.4],
        [[-5, 0.5], 0],
      ] as [[number, number], number][]) {
        const sent = await send({ path: 'steps-then-update', spot, pace });
        expect(sent.arrived, `to ${String(spot)} at ${String(pace)}`).toBe(true);
        // the walk sets the game's facing to the way at once: most of the turn in one frame
        expect(sent.facingStep).toBeGreaterThan(60);
        // the drawn body is where its take has it, every frame
        expect(sent.offTake).toBeLessThan(0.5);
        // and no frame is drawn turned against both its neighbours by more than a take turns
        expect(sent.flips).toBe(0);
        expect(sent.flip).toBeLessThan(sent.takeMost);
        // (a foot's own swing at a run is a few centimetres off the middle of its neighbours)
        expect(sent.footFlip).toBeLessThan(0.08);
        expect(sent.warnings).toEqual([]);
      }
    });

    it('a game on the SDK (the adapter steps the walk every rendered frame, between fixed steps too): the same', async () => {
      for (const frame of [1 / 60, 1 / 144, 1 / 30]) {
        const sent = await send({ path: 'adapter', spot: [0, -6], pace: 0, frame });
        expect(sent.arrived, `a frame of ${frame.toFixed(4)} s`).toBe(true);
        expect(sent.facingStep).toBeGreaterThan(60);
        expect(sent.offTake).toBeLessThan(0.5);
        expect(sent.flips).toBe(0);
        expect(sent.flip).toBeLessThan(sent.takeMost);
        expect(sent.footFlip).toBeLessThan(0.08);
      }
      const run = await send({ path: 'adapter', spot: [0, -8], pace: 3.4 });
      expect(run.arrived).toBe(true);
      expect(run.flips).toBe(0);
      expect(run.flip).toBeLessThan(run.takeMost);
    });

    it("asked before its takes have made their first update (a character just spawned, or begun afresh): the game's facing is not turned until the body has stood one update at its own, by both paths", async () => {
      for (const path of ['steps-then-update', 'adapter'] as const)
        for (const [spot, pace] of [
          [[0, -6], 0],
          [[-5, -1], 3.4],
        ] as [[number, number], number][]) {
          const sent = await send({ path, spot, pace, fresh: true });
          const what = `${path} to ${String(spot)} at ${String(pace)}`;
          expect(sent.arrived, what).toBe(true);
          // (the turn is still stepped at once, one update later)
          expect(sent.facingStep, what).toBeGreaterThan(60);
          expect(sent.offTake, what).toBeLessThan(0.5);
          expect(sent.flips, what).toBe(0);
          expect(sent.flip, what).toBeLessThan(sent.takeMost);
          expect(sent.footFlip, what).toBeLessThan(0.08);
        }
    });

    it('the order matters: a page that writes its group AFTER `update` draws the body turned by the whole turn for one frame', async () => {
      const sent = await send({ path: 'update-then-steps', spot: [0, -6], pace: 0 });
      expect(sent.arrived).toBe(true);
      // (the layer was told the old facing; the group then got the new one: for that frame
      // the body is drawn turned by the difference, and comes back the frame after)
      expect(sent.flip).toBeGreaterThan(60);
      expect(sent.footFlip).toBeGreaterThan(0.1);
    });

    for (const name of ['Lars', 'Vesper'])
      it.skipIf(!haveReal(name))(
        `${name} on the shared set as packed (skipped without the files): sent behind and to a side, by both paths, no frame is drawn turned`,
        async () => {
          for (const path of ['steps-then-update', 'adapter'] as const)
            for (const [spot, pace] of [
              [[0, -5], 3.4],
              [[0, -3], 0],
              [[4, 0.3], 0],
              [[-4, -2], 3.4],
            ] as [[number, number], number][]) {
              const sent = await send({ path, spot, pace, real: name });
              const what = `${path} to ${String(spot)} at ${String(pace)}`;
              expect(sent.arrived, what).toBe(true);
              expect(sent.offTake, what).toBeLessThan(0.5);
              expect(sent.flips, what).toBe(0);
              expect(sent.flip, what).toBeLessThan(sent.takeMost);
            }
        },
        240000,
      );
  });

  describe('a character that sits on something, or rides it, is left alone', () => {
    /** Every joint of the skeleton with arms. */
    const BONES = [
      'Hips',
      'Chest',
      'Neck1',
      'Neck2',
      'Head',
      'LeftLeg',
      'LeftShin',
      'LeftFoot',
      'LeftToeBase',
      'RightLeg',
      'RightShin',
      'RightFoot',
      'RightToeBase',
      'LeftArm',
      'LeftForeArm',
      'LeftHand',
      'RightArm',
      'RightForeArm',
      'RightHand',
    ];

    /**
     * A thing with a seat, two grips and two foot rests on it, somewhere else and turned.
     *
     * @param scene The scene it goes in.
     * @returns The thing, and where a rider meets it.
     */
    function thingWithSeat(scene: Object3D): { thing: Group; seat: CharacterSeat } {
      const thing = new Group();
      thing.position.set(-3, 0.2, 7);
      thing.rotation.y = 1.1;
      scene.add(thing);
      const spot = (x: number, y: number, z: number): Object3D => {
        const object = new Object3D();
        object.position.set(x, y, z);
        thing.add(object);
        return object;
      };
      return {
        thing,
        seat: {
          seat: spot(0, 0.8, 0),
          hands: [spot(0.3, 0.82, 0.5), spot(-0.3, 0.82, 0.5)],
          feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)],
          floor: thing,
        },
      };
    }

    /**
     * What is drawn of character 1: every joint's turn, the hips' place, and where its own
     * frame (its rig and its points hang from it) is in the world.
     *
     * @param harness The harness whose scene holds it.
     * @returns The numbers.
     */
    function drawn(harness: Harness): number[] {
      const out: number[] = [];
      for (const name of BONES) {
        const q = liveBone(harness, 1, name).quaternion;
        out.push(q.x, q.y, q.z, q.w);
      }
      const hips = liveBone(harness, 1, 'Hips').position;
      out.push(hips.x, hips.y, hips.z);
      const holder = harness.scene.getObjectByName('character:1') as Object3D;
      holder.updateWorldMatrix(true, false);
      out.push(...holder.matrixWorld.elements);
      return out;
    }

    /**
     * Where character 1's own frame is in the world.
     *
     * @param harness The harness whose scene holds it.
     * @returns The place.
     */
    function frameAt(harness: Harness): Vector3 {
      return (harness.scene.getObjectByName('character:1') as Object3D).getWorldPosition(
        new Vector3(),
      );
    }

    /** Where the character's entity stands in these tests. */
    const STANDS = new Vector3(4, 0, 4);

    /**
     * A character on its entity at {@link STANDS}, on a bridge made with these options.
     *
     * @param files The files the bridge can fetch.
     * @param motion The bridge's `motion`.
     * @returns The harness, the bridge and the entity's own object.
     */
    async function standing(
      files: Record<string, Uint8Array>,
      motion: CharacterBridgeOptions['motion'],
    ): Promise<{ harness: Harness; bridge: CharacterBridge; place: Group }> {
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, { fetch: fetchOf(files, []), motion });
      const place = new Group();
      place.position.copy(STANDS);
      harness.scene.add(place);
      place.updateMatrixWorld(true);
      await spawnSkinned(bridge, place, { position: { x: STANDS.x, y: STANDS.y, z: STANDS.z } });
      expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
      return { harness, bridge, place };
    }

    it('rides exactly as with the system off: its takes write nothing, its feet are not held, no take carries its walker', async () => {
      exportSoma = await leggedSoma(true);
      const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };

      /**
       * Sit a character on a thing the moment it is spawned, then ride for a second and a
       * half with a walk asked of it all the while (a stick still held), the thing moving.
       *
       * @param motion The bridge's `motion`.
       * @returns The harness, the bridge, the thing, its seat, and what was drawn every frame.
       */
      async function ridden(motion: CharacterBridgeOptions['motion']): Promise<{
        harness: Harness;
        bridge: CharacterBridge;
        thing: Group;
        seat: CharacterSeat;
        frames: number[][];
      }> {
        const { harness, bridge } = await standing(files, motion);
        const { thing, seat } = thingWithSeat(harness.scene);
        expect(bridge.seat(1, seat)).toBe(true);
        // (with the system on, its set arrives while it sits)
        if (motion === false) await settle();
        else await standsOnItsSet(bridge);
        bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.2 }, true);
        const frames: number[][] = [];
        for (let i = 0; i < 90; i += 1) {
          thing.position.x += 0.05;
          thing.rotation.y += 0.01;
          bridge.update(1 / 60, 1);
          frames.push(drawn(harness));
          if (motion === false) continue;
          // the takes are there, switched on, and have nothing of the body
          const entry = bridge.entryOf(1);
          expect(entry?.motion?.on).toBe(true);
          expect(entry?.motion?.gate).toBe(0);
          expect(entry?.motion?.engaged).toBe(false);
          expect(Array.from(entry?.motion?.offset ?? [9])).toEqual([0, 0, 0]);
          expect(entry?.footPlant?.gate).toBe(0);
          expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
        }
        return { harness, bridge, thing, seat, frames };
      }

      const off = await ridden(false);
      const on = await ridden({ shared: SHARED, worker: false });
      expect(on.bridge.entryOf(1)?.motion, on.harness.logs.join('\n')).not.toBeNull();
      expect(off.bridge.entryOf(1)?.motion).toBeNull();
      expect(on.harness.warnings).toEqual([]);
      // Riding is the seat's alone: every joint and the character's own frame, every frame,
      // the same to the last bit as on a bridge with no movement system at all.
      expect(on.frames).toEqual(off.frames);
      // (and it does ride: its frame stands on the thing's base, each hand and foot on its spot)
      expect(frameAt(on.harness).distanceTo(on.thing.position)).toBeLessThan(1e-6);
      const seated = on.bridge.entryOf(1)?.seated ?? null;
      expect(seated).not.toBeNull();
      for (const miss of seated?.miss ?? [9]) expect(miss).toBeLessThan(0.002);
      off.bridge.dispose();

      // ---- off its seat: back on its entity, and the takes take the body by their own blend
      /**
       * Three seconds of a character asked to walk: its left thigh's turn at every frame, the
       * most it turned in any one frame, and the most it was turned from its rest.
       *
       * @param harness The harness whose scene holds it.
       * @param bridge Its bridge.
       * @returns The numbers.
       */
      function walkedOff(
        harness: Harness,
        bridge: CharacterBridge,
      ): { pose: number[]; furthest: number; swung: number; first: number } {
        const thigh = liveBone(harness, 1, 'LeftLeg').quaternion;
        const rest = new Quaternion();
        const before = new Quaternion();
        const pose: number[] = [];
        let furthest = 0;
        let swung = 0;
        let first = 0;
        for (let i = 0; i < 180; i += 1) {
          before.copy(thigh);
          bridge.update(1 / 60, 1);
          pose.push(thigh.x, thigh.y, thigh.z, thigh.w);
          if (i === 0) first = thigh.angleTo(rest);
          else furthest = Math.max(furthest, before.angleTo(thigh));
          swung = Math.max(swung, thigh.angleTo(rest));
        }
        return { pose, furthest, swung, first };
      }
      // (what a walk from standing looks like on a character that never sat)
      const never = await standing(files, { shared: SHARED, worker: false });
      await standsOnItsSet(never.bridge);
      never.bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.2 }, true);
      const fresh = walkedOff(never.harness, never.bridge);
      expect(fresh.swung).toBeGreaterThan(0.2);
      never.bridge.dispose();

      const { harness, bridge, thing, seat } = on;
      expect(bridge.seat(1, null)).toBe(true);
      expect(frameAt(harness).distanceTo(STANDS)).toBeLessThan(1e-6);
      const after = walkedOff(harness, bridge);
      const entry = bridge.entryOf(1);
      expect(entry?.seated).toBeNull();
      expect(entry?.motion?.gate).toBe(1);
      expect(entry?.footPlant?.gate).toBe(1);
      expect(entry?.motion?.engaged).toBe(true);
      expect(entry?.motion?.speed).toBeGreaterThan(0.3);
      expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(true);
      // It moves off as a character that never sat does, frame for frame: carried from the
      // pose it stands in by the layer's own blend, no joint thrown to a take's pose.
      expect(after.first).toBeLessThan(0.05);
      expect(after.pose).toHaveLength(fresh.pose.length);
      for (let i = 0; i < after.pose.length; i += 1)
        expect(Math.abs(after.pose[i] - fresh.pose[i])).toBeLessThan(1e-6);

      // ---- sat down in the middle of a walk: the takes let go at once, and its own frame
      // goes to the thing from the entity's place, not from where a take had drawn it
      expect(bridge.seat(1, seat)).toBe(true);
      expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
      bridge.update(1 / 60, 1);
      expect(entry?.motion?.engaged).toBe(false);
      expect(frameAt(harness).distanceTo(thing.position)).toBeLessThan(1e-6);
      for (const miss of bridge.entryOf(1)?.seated?.miss ?? [9]) expect(miss).toBeLessThan(0.002);
      // (and off again: on its entity to the last bit, whatever the take had drawn before,
      // and into its walk with no bigger a turn in any one frame than a walk from standing has)
      expect(bridge.seat(1, null)).toBe(true);
      expect(frameAt(harness).distanceTo(STANDS)).toBeLessThan(1e-6);
      const again = walkedOff(harness, bridge);
      expect(again.first).toBeLessThan(0.05);
      expect(again.swung).toBeGreaterThan(0.2);
      expect(again.furthest).toBeLessThanOrEqual(fresh.furthest + 0.01);
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });

    it('says of its own clips while it rides what it says with the system off: the same events at the same times', async () => {
      const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };

      /**
       * Sit a character with its own clips on a thing, then ride for three seconds with a
       * walk asked of it all the while.
       *
       * @param motion The bridge's `motion`.
       * @returns Every clip event said, as `frame clip:name@time`.
       */
      async function riddenSaid(motion: CharacterBridgeOptions['motion']): Promise<string[]> {
        exportSoma = await withOwnClips(await leggedSoma(true));
        const { harness, bridge } = await standing(files, motion);
        const { thing, seat } = thingWithSeat(harness.scene);
        expect(bridge.seat(1, seat)).toBe(true);
        if (motion === false) await settle();
        else await standsOnItsSet(bridge);
        expect(bridge.entryOf(1)?.motion != null).toBe(motion !== false);
        bridge.clipEnds.length = 0;
        bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.2 }, true);
        const said: string[] = [];
        for (let i = 0; i < 180; i += 1) {
          thing.position.x += 0.05;
          bridge.update(1 / 60, 1);
          for (const end of bridge.clipEnds)
            if (end.motion === undefined)
              said.push(`${String(i)} ${end.clip}:${end.name}@${end.time.toFixed(4)}`);
          bridge.clipEnds.length = 0;
        }
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
        return said;
      }

      const off = await riddenSaid(false);
      const on = await riddenSaid({ shared: SHARED, worker: false });
      // (the walk blend's clip goes round under the seated pose, as it always has)
      expect(off.filter((each) => each.includes(' walk:loop@')).length).toBeGreaterThan(1);
      expect(on).toEqual(off);
    });

    it('answers a walk, a turn and an action asked while it sits with the word `seated`, and gives up a walk under way when it sits down', async () => {
      exportSoma = await leggedSoma(true);
      const { harness, bridge, place } = await standing(
        { [SHARED]: await actionSetBytes() },
        { shared: SHARED, worker: false, actions: true },
      );
      await standsOnItsSet(bridge, 2);
      expect(bridge.entryOf(1)?.actions?.on, harness.logs.join('\n')).toBe(true);
      const { seat } = thingWithSeat(harness.scene);
      /** The host's part of a walk: the entity is put where the walk has the character. */
      const moved = vi.fn((_entity: number, x: number, z: number, yaw: number): void => {
        place.position.set(x, 0, z);
        place.rotation.y = yaw;
        place.updateMatrixWorld(true);
      });

      // ---- a walk to a spot three metres on is under way
      expect(bridge.motionRefusal?.(1)).toBeNull();
      expect(bridge.walkTo?.(1, { x: STANDS.x, y: 0, z: STANDS.z + 3 }, undefined, 0)).toBe(true);
      for (let i = 0; i < 90; i += 1) {
        bridge.stepWalks?.(1 / 60, moved);
        bridge.update(1 / 60, 1);
      }
      expect(moved).toHaveBeenCalled();
      expect(place.position.z).toBeGreaterThan(STANDS.z + 0.3);
      expect(place.position.z).toBeLessThan(STANDS.z + 2.5);
      bridge.clipEnds.length = 0;

      // ---- it sits down: the walk is given up as `stopWalk` gives one up, and says where
      expect(bridge.seat(1, seat)).toBe(true);
      expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
      let arrived: CharacterClipEnd['motion'];
      for (let i = 0; i < 120 && arrived === undefined; i += 1) {
        bridge.stepWalks?.(1 / 60, moved);
        bridge.update(1 / 60, 1);
        for (const end of bridge.clipEnds)
          if (end.motion?.kind === 'arrived')
            arrived = { ...end.motion, point: [...end.motion.point] };
        bridge.clipEnds.length = 0;
      }
      expect(arrived, 'the walk given up never said where it ended').toBeDefined();
      expect(arrived?.name).toBe('walk');
      // (well short of the spot asked, and where the entity now is)
      expect(arrived?.amount).toBeGreaterThan(0.5);
      expect(arrived?.point[2]).toBeCloseTo(place.position.z, 3);
      moved.mockClear();
      bridge.stepWalks?.(1 / 60, moved);
      expect(moved).not.toHaveBeenCalled();
      expect(bridge.stopWalk?.(1)).toBe(false);
      expect(bridge.entryOf(1)?.motion?.engaged).toBe(false);

      // ---- asked to walk, to turn or to act while it sits: refused, with the word
      expect(bridge.motionRefusal?.(1)).toBe('seated');
      expect(bridge.walkTo?.(1, { x: 0, y: 0, z: 0 }, undefined, 0)).toBe(false);
      // (at a run's pace too: a seated character is its seat's, whatever the pace asked)
      expect(bridge.walkTo?.(1, { x: 0, y: 0, z: 30 }, undefined, 3.6)).toBe(false);
      expect(bridge.motionRefusal?.(1)).toBe('seated');
      expect(bridge.faceTo?.(1, 1)).toBe(false);
      const refused = bridge.doAction?.(1, 'jump');
      expect(refused).toMatchObject({ ok: false, reason: 'seated' });
      expect(refused?.words).toContain('sits');
      bridge.stepWalks?.(1 / 60, moved);
      bridge.update(1 / 60, 1);
      expect(moved).not.toHaveBeenCalled();
      expect(bridge.entryOf(1)?.actions?.state).toBe('idle');
      expect(bridge.clipEnds.filter((end) => end.motion !== undefined)).toEqual([]);
      // (a character that is not there has no word)
      expect(bridge.motionRefusal?.(9)).toBeNull();

      // ---- off its seat: all of it is asked and answered as before
      expect(bridge.seat(1, null)).toBe(true);
      expect(bridge.motionRefusal?.(1)).toBeNull();
      bridge.update(1 / 60, 1);
      expect(bridge.doAction?.(1, 'jump')).toMatchObject({ ok: true });
      expect(bridge.cancelAction?.(1)).toBe(true);
      expect(bridge.faceTo?.(1, 1)).toBe(true);
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });

    it('takes back an action asked when the character sits down', async () => {
      exportSoma = await leggedSoma(true);
      const { harness, bridge } = await standing(
        { [SHARED]: await actionSetBytes() },
        { shared: SHARED, worker: false, actions: true },
      );
      await standsOnItsSet(bridge, 2);
      const { seat } = thingWithSeat(harness.scene);
      bridge.update(1 / 60, 1);
      expect(bridge.doAction?.(1, 'jump'), harness.logs.join('\n')).toMatchObject({ ok: true });
      expect(bridge.entryOf(1)?.actions?.state).not.toBe('idle');
      bridge.clipEnds.length = 0;
      expect(bridge.seat(1, seat)).toBe(true);
      bridge.update(1 / 60, 1);
      expect(bridge.entryOf(1)?.actions?.state).toBe('idle');
      const said = bridge.clipEnds.filter((end) => end.motion?.kind === 'failed');
      expect(said).toHaveLength(1);
      expect(said[0].motion).toMatchObject({ name: 'jump', reason: 'cancelled' });
      expect(bridge.entryOf(1)?.limbHold?.gate).toBe(0);
      expect(bridge.entryOf(1)?.upperBody?.gate).toBe(0);
      bridge.dispose();
    });

    it('passes what a seat may also say on to the seated pose, every frame: knee spots, a reference pose, several poses, the feel', async () => {
      exportSoma = await leggedSoma(true);
      const files = { [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]) };
      const { harness, bridge } = await standing(files, false);
      await settle();
      const { thing, seat } = thingWithSeat(harness.scene);
      /** What the seated pose was last given, and the pose itself. */
      interface Given {
        knees?: readonly [unknown, unknown] | null;
        pose?: unknown;
        poses?: unknown;
        feel?: unknown;
        keepOut?: Record<string, unknown> | null;
      }
      /**
       * Sit character 1 on a seat for a few frames and keep what its seated pose is given.
       *
       * @param on The seat.
       * @returns What the pose was given on the last frame, and where the hip joints' middle is.
       */
      const sat = (on: CharacterSeat): { given: Given; hips: Vector3 } => {
        expect(bridge.seat(1, on)).toBe(true);
        const pose = bridge.entryOf(1)?.seated as unknown as {
          apply: (spots: Given, dt: number, over?: unknown) => void;
        };
        const apply = pose.apply.bind(pose);
        const seen: Given[] = [];
        pose.apply = (spots, dt, over) => {
          seen.push({
            knees: spots.knees,
            pose: spots.pose,
            poses: spots.poses,
            feel: spots.feel,
            keepOut: spots.keepOut ? { ...spots.keepOut } : null,
          });
          apply(spots, dt, over);
        };
        for (let frame = 0; frame < 20; frame += 1) bridge.update(1 / 60, 1);
        pose.apply = apply;
        expect(seen.length).toBe(20);
        const left = bridge.jointOf(1, 'LeftLeg')?.position;
        const right = bridge.jointOf(1, 'RightLeg')?.position;
        expect(left && right).toBeTruthy();
        return {
          given: seen[seen.length - 1],
          hips: new Vector3().addVectors(left as Vector3, right as Vector3).multiplyScalar(0.5),
        };
      };
      // nothing more said: nothing more given
      const plain = sat(seat);
      expect(plain.given.knees ?? null).toBeNull();
      expect(plain.given.pose ?? null).toBeNull();
      expect(plain.given.poses ?? null).toBeNull();
      expect(plain.given.feel ?? null).toBeNull();
      expect(plain.given.keepOut ?? null).toBeNull();
      expect(Number.isNaN(bridge.entryOf(1)?.seated?.kneeMiss[0])).toBe(true);

      // everything said: the same records reach the pose, and the knee spots as places in the world
      const knee = (x: number): Object3D => {
        const object = new Object3D();
        object.position.set(x, 0.7, 0.3);
        thing.add(object);
        return object;
      };
      const pose = { hipsBack: 5, headTurn: 6 };
      const poses = { straight: { hipsBack: 5 }, left: { hipsSide: 4 } };
      const feel = { mass: 82 };
      const kneeLeft = knee(0.2);
      const all = sat({ ...seat, knees: [kneeLeft, knee(-0.2)], pose, poses, feel });
      expect(all.given.pose).toBe(pose);
      expect(all.given.poses).toBe(poses);
      expect(all.given.feel).toBe(feel);
      const kneesGiven = all.given.knees as readonly [{ position: Vector3 }, { position: Vector3 }];
      expect(
        kneesGiven[0].position.distanceTo(kneeLeft.getWorldPosition(new Vector3())),
      ).toBeLessThan(1e-6);
      expect(Number.isFinite(bridge.entryOf(1)?.seated?.kneeMiss[0])).toBe(true);
      // and they do what they say: the hips sit further back on the thing, the hands and feet still on their spots
      const back = new Vector3(0, 0, -1).applyQuaternion(thing.quaternion);
      expect(all.hips.clone().sub(plain.hips).dot(back)).toBeGreaterThan(0.03);
      for (const miss of bridge.entryOf(1)?.seated?.miss ?? [9]) expect(miss).toBeLessThan(0.002);

      // a keep-out shape: its two maps, its distances and the gap reach the pose as they were given
      const map = { x0: -1, z0: -1, step: 1, columns: 3, rows: 3, heights: new Float32Array(9) };
      const sides = {
        y0: 0,
        z0: -1,
        step: 1,
        columns: 3,
        rows: 2,
        left: new Float32Array(6).fill(1),
        right: new Float32Array(6).fill(-1),
      };
      const field = {
        x0: -1,
        y0: -1,
        z0: -1,
        step: 2,
        columns: 2,
        rows: 2,
        layers: 2,
        distances: new Float32Array(8).fill(1),
      };
      const shaped = sat({
        ...seat,
        keepOut: { frame: thing, map, sides, field, clearance: 0.02 },
      });
      expect(shaped.given.keepOut?.map).toBe(map);
      expect(shaped.given.keepOut?.sides).toBe(sides);
      expect(shaped.given.keepOut?.field).toBe(field);
      expect(shaped.given.keepOut?.clearance).toBe(0.02);
      expect(Number.isFinite(bridge.entryOf(1)?.seated?.keepGap)).toBe(true);
      // (and none said again: none given)
      expect(sat(seat).given.keepOut ?? null).toBeNull();

      // one knee left to the pose: no spot for it
      const one = sat({ ...seat, knees: [kneeLeft, null] });
      expect((one.given.knees as readonly unknown[])[1]).toBeNull();
      expect(one.given.pose ?? null).toBeNull();
      // and said no longer: as at first, the hips where they were
      const again = sat(seat);
      expect(again.given.knees ?? null).toBeNull();
      expect(again.given.poses ?? null).toBeNull();
      expect(again.hips.distanceTo(plain.hips)).toBeLessThan(0.002);
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });
    describe('moves from the seat (`motion.riding`)', () => {
      const RIDING = 'https://sets.test/riding.motion.bin';
      const DT = 1 / 60;
      const DEG = Math.PI / 180;
      const AXIS_X = new Vector3(1, 0, 0);
      const AXIS_Y = new Vector3(0, 1, 0);
      /** The joints the riding fixture's takes move. */
      const RIDING_JOINTS = [
        'Hips',
        'Chest',
        'Neck1',
        'Neck2',
        'Head',
        'LeftArm',
        'LeftForeArm',
        'LeftHand',
        'RightArm',
        'RightForeArm',
        'RightHand',
        'LeftLeg',
        'LeftShin',
        'LeftFoot',
        'RightLeg',
        'RightShin',
        'RightFoot',
      ];
      const turned = (axis: Vector3, degrees: number): Quaternion =>
        new Quaternion().setFromAxisAngle(axis, degrees * DEG);

      /**
       * A seated take: a body sat on a stool (the thighs forward, the shins down, the arms
       * forward and down), with what the take poses over it.
       *
       * @param name The take's name.
       * @param seconds How long.
       * @param seated Its own block.
       * @param pose What it poses, by how far through its swing it is (0 at both ends, 1 in the middle).
       * @returns The take, as a set's file states it.
       */
      function seatedTake(
        name: string,
        seconds: number,
        seated: Record<string, unknown>,
        pose: (b: number) => Record<string, Quaternion>,
      ): Record<string, unknown> {
        const frames = Math.round(seconds * 30) + 1;
        const bones: Record<string, number[]> = Object.fromEntries(
          RIDING_JOINTS.map((j) => [j, []]),
        );
        const root: number[] = [];
        for (let f = 0; f < frames; f++) {
          const b = Math.sin((Math.PI * f) / (frames - 1)) ** 2;
          const at: Record<string, Quaternion> = {
            LeftLeg: turned(AXIS_X, -80),
            RightLeg: turned(AXIS_X, -80),
            LeftShin: turned(AXIS_X, 80),
            RightShin: turned(AXIS_X, 80),
            LeftArm: turned(AXIS_X, -55),
            RightArm: turned(AXIS_X, -55),
            ...pose(b),
          };
          root.push(0, 0.5, 0);
          for (const joint of RIDING_JOINTS) {
            const q = joint in at ? at[joint] : new Quaternion();
            bones[joint].push(q.x, q.y, q.z, q.w);
          }
        }
        return { name, module: 'riding', fps: 30, frames, bones, root, seated };
      }

      /**
       * A kick out to one side, 1.2 s, its strike on frame 18.
       *
       * @param side The leg.
       * @returns The take, as a set's file states it.
       */
      const kick = (side: 'Left' | 'Right'): Record<string, unknown> =>
        seatedTake(
          `kick_${side.toLowerCase()}`,
          1.2,
          { move: 'kick', limb: `${side.toLowerCase()}-leg`, strikeFrame: 18, reachM: 0.4 },
          (b) => ({
            [`${side}Leg`]: turned(AXIS_Y, (side === 'Right' ? -50 : 50) * b).multiply(
              turned(AXIS_X, -80),
            ),
            [`${side}Shin`]: turned(AXIS_X, 80 * (1 - b)),
            Chest: turned(AXIS_Y, (side === 'Right' ? 20 : -20) * b),
          }),
        );

      /**
       * The files a bridge can fetch: the shared set and the riding set.
       *
       * @returns Address to bytes.
       */
      async function files(): Promise<Record<string, Uint8Array>> {
        return {
          [SHARED]: await setBytes([walkingTake('walk_ahead', 1.2)]),
          [RIDING]: await setBytes([
            kick('Right'),
            kick('Left'),
            // a throw with the right arm: it lets go on frame 20 of 31
            seatedTake(
              'throw_right',
              1,
              { move: 'throw', limb: 'right-arm', releaseFrame: 20 },
              (b) => ({
                RightArm: turned(AXIS_X, -55 - 90 * b),
                RightForeArm: turned(AXIS_X, -40 * b),
              }),
            ),
          ]),
        };
      }

      /**
       * Wait until a character's seated takes have been read (off the page's thread).
       *
       * @param bridge The bridge.
       */
      async function movesReady(bridge: CharacterBridge): Promise<void> {
        for (let i = 0; i < 200; i += 1) {
          if (bridge.entryOf(1)?.seatedMoves) return;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      }

      /**
       * A rider on a thing, on a bridge made with these options, its sets read.
       *
       * @param motion The bridge's `motion`.
       * @param asked Filled with every address fetched.
       * @returns The harness, the bridge, the thing and its seat.
       */
      async function rider(
        motion: CharacterBridgeOptions['motion'],
        asked: string[] = [],
      ): Promise<{ harness: Harness; bridge: CharacterBridge; thing: Group; seat: CharacterSeat }> {
        exportSoma = await leggedSoma(true);
        const harness = makeEngine([exported]);
        const bridge = await makeBridge(harness, { fetch: fetchOf(await files(), asked), motion });
        const place = new Group();
        place.position.copy(STANDS);
        harness.scene.add(place);
        place.updateMatrixWorld(true);
        await spawnSkinned(bridge, place, { position: { x: STANDS.x, y: STANDS.y, z: STANDS.z } });
        expect(bridge.entryOf(1)?.ready, harness.warnings.join('\n')).toBe(true);
        const { thing, seat } = thingWithSeat(harness.scene);
        expect(bridge.seat(1, seat)).toBe(true);
        await standsOnItsSet(bridge);
        if (motion !== false && motion?.riding !== undefined) await movesReady(bridge);
        return { harness, bridge, thing, seat };
      }

      /**
       * What the movement system said since it was last asked, copied.
       *
       * @param bridge The bridge.
       * @returns The records, oldest first; the list is emptied.
       */
      function said(bridge: CharacterBridge): NonNullable<CharacterClipEnd['motion']>[] {
        const out: NonNullable<CharacterClipEnd['motion']>[] = [];
        for (const end of bridge.clipEnds)
          if (end.motion !== undefined && end.motion.kind !== 'ready')
            out.push({
              ...end.motion,
              point: [...end.motion.point],
              velocity: [...end.motion.velocity],
            });
        bridge.clipEnds.length = 0;
        return out;
      }

      it('with no riding set named nothing is read and the bridge has no such call', async () => {
        const asked: string[] = [];
        const { harness, bridge } = await rider({ shared: SHARED, worker: false }, asked);
        for (let i = 0; i < 5; i += 1) bridge.update(DT, 1);
        expect(asked).toContain(SHARED);
        expect(asked).not.toContain(RIDING);
        expect(bridge.seatedMove).toBeUndefined();
        expect(bridge.stopSeatedMove).toBeUndefined();
        expect(bridge.entryOf(1)?.seatedMoves).toBeNull();
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
      });

      it('with the riding set named and no move asked, a rider is drawn the same to the last bit on every frame, the bars turning', async () => {
        /**
         * Ride for five seconds, the thing travelling and turning, its bars steered from
         * side to side.
         *
         * @param motion The bridge's `motion`.
         * @returns What was drawn on every frame, and the bridge.
         */
        async function ridden(
          motion: CharacterBridgeOptions['motion'],
        ): Promise<{ frames: number[][]; bridge: CharacterBridge; harness: Harness }> {
          const { harness, bridge, thing, seat } = await rider(motion);
          const grips = seat.hands ?? [null, null];
          const frames: number[][] = [];
          for (let i = 0; i < 300; i += 1) {
            thing.position.x += 0.05;
            thing.rotation.y += 0.01;
            thing.rotation.z = 0.2 * Math.sin(i / 40);
            // the bars: both grips about a steering axis ahead of them
            const steer = 0.45 * Math.sin(i / 25);
            for (const [k, grip] of grips.entries()) {
              const x = k === 0 ? 0.3 : -0.3;
              grip?.position.set(
                x * Math.cos(steer) - 0.2 * Math.sin(steer),
                0.82,
                0.7 - x * Math.sin(steer) - 0.2 * Math.cos(steer),
              );
              if (grip) grip.rotation.y = steer;
            }
            bridge.update(DT, 1);
            frames.push(drawn(harness));
          }
          return { frames, bridge, harness };
        }
        const without = await ridden({ shared: SHARED, worker: false });
        const withIt = await ridden({ shared: SHARED, worker: false, riding: RIDING });
        // (its seated takes were read, and its own set is the same set as without them)
        const entry = withIt.bridge.entryOf(1);
        expect(entry?.seatedMoves?.moves.map((m) => m.take)).toEqual([
          'kick_right',
          'kick_left',
          'throw_right',
        ]);
        expect(entry?.motionLoad?.takes).toBe(without.bridge.entryOf(1)?.motionLoad?.takes);
        expect(entry?.motionLoad?.frames).toBe(without.bridge.entryOf(1)?.motionLoad?.frames);
        expect(withIt.frames).toEqual(without.frames);
        expect(said(withIt.bridge)).toEqual([]);
        expect(withIt.harness.warnings).toEqual([]);
        without.bridge.dispose();
        withIt.bridge.dispose();
      });

      it('plays a move on a seated character and not on a standing one: the other limbs stay on their spots, its moments are said, the foot finds its rest again', async () => {
        const { harness, bridge, thing, seat } = await rider({
          shared: SHARED,
          worker: false,
          riding: RIDING,
        });
        const seated = bridge.entryOf(1)?.seated ?? null;
        const moves = bridge.entryOf(1)?.seatedMoves ?? null;
        expect(seated).not.toBeNull();
        expect(moves, harness.logs.join('\n')).not.toBeNull();
        for (let i = 0; i < 10; i += 1) bridge.update(DT, 1);
        said(bridge);
        /** The right ankle against its rest, as the seat alone holds it (the thing does not turn). */
        const overRest = liveBone(harness, 1, 'RightFoot')
          .getWorldPosition(new Vector3())
          .sub((seat.feet?.[1] as Object3D).getWorldPosition(new Vector3()));

        // ---- what the set does not hold is refused in words, and nothing is said of it
        const unknown = bridge.seatedMove?.(1, 'somersault');
        expect(unknown).toMatchObject({ ok: false, reason: 'unknown-move' });
        expect(unknown?.words).toContain('kick (right-leg)');
        expect(bridge.seatedMove?.(1, 'throw', { side: 'left' })).toMatchObject({
          ok: false,
          reason: 'unknown-move',
        });
        expect(bridge.seatedMove?.(9, 'kick')).toMatchObject({
          ok: false,
          reason: 'not-available',
        });
        expect(said(bridge)).toEqual([]);

        // ---- the kick, on the right, the thing travelling at 3 m/s all the while
        expect(bridge.seatedMove?.(1, 'kick', { side: 'right' })).toMatchObject({ ok: true });
        const heard: NonNullable<CharacterClipEnd['motion']>[] = said(bridge);
        expect(heard.map((each) => each.kind)).toEqual(['started']);
        let furthest = 0;
        let contactFrame = -1;
        let contactAt = new Vector3();
        const along = new Vector3(0, 0, 1).applyQuaternion(thing.quaternion);
        for (let i = 1; i <= 72; i += 1) {
          thing.position.addScaledVector(along, 3 * DT);
          bridge.update(DT, 1);
          // the left hand, the right hand and the left foot stay on their spots
          for (const limb of [0, 1, 2]) expect(seated?.miss[limb]).toBeLessThan(0.001);
          const foot = liveBone(harness, 1, 'RightFoot').getWorldPosition(new Vector3());
          const rest = (seat.feet?.[1] as Object3D).getWorldPosition(new Vector3());
          furthest = Math.max(furthest, foot.distanceTo(rest));
          const now = said(bridge);
          if (now.some((each) => each.kind === 'contact')) {
            contactFrame = i;
            contactAt = foot;
          }
          heard.push(...now);
        }
        expect(heard.map((each) => each.kind)).toEqual(['started', 'contact', 'done']);
        for (const each of heard) expect(each).toMatchObject({ name: 'kick', limb: 3, object: -1 });
        // frame 18 of a take at 30 frames a second: the 36th frame at 60
        expect(contactFrame).toBe(36);
        const contact = heard[1];
        expect(new Vector3(...contact.point).distanceTo(contactAt)).toBeLessThan(1e-5);
        // (the foot's speed in the world is the thing's 3 m/s, near enough: it is at the top of its swing)
        expect(new Vector3(...contact.velocity).dot(along)).toBeGreaterThan(2.5);
        expect(furthest).toBeGreaterThan(0.3);
        expect(moves?.playing).toBe(false);
        // ---- and back on its rest: the ankle is where it was over the rest before the kick
        for (let i = 0; i < 150; i += 1) bridge.update(DT, 1);
        for (const miss of seated?.miss ?? [9]) expect(miss).toBeLessThan(0.002);
        const footAfter = liveBone(harness, 1, 'RightFoot').getWorldPosition(new Vector3());
        const restAfter = (seat.feet?.[1] as Object3D).getWorldPosition(new Vector3());
        expect(footAfter.sub(restAfter).distanceTo(overRest)).toBeLessThan(0.001);

        // ---- a throw: the hand's place and speed on the let-go frame
        expect(bridge.seatedMove?.(1, 'throw')).toMatchObject({ ok: true });
        const thrown: NonNullable<CharacterClipEnd['motion']>[] = said(bridge);
        for (let i = 1; i <= 60; i += 1) {
          bridge.update(DT, 1);
          thrown.push(...said(bridge));
        }
        expect(thrown.map((each) => each.kind)).toEqual(['started', 'release', 'done']);
        expect(thrown[1]).toMatchObject({ name: 'throw', limb: 1, reason: '' });
        expect(Math.hypot(...thrown[1].velocity)).toBeGreaterThan(0.3);

        // ---- off its seat while a move plays: said, and nothing of the move stays
        expect(bridge.seatedMove?.(1, 'kick', { side: 'left' })).toMatchObject({ ok: true });
        for (let i = 0; i < 20; i += 1) bridge.update(DT, 1);
        said(bridge);
        expect(bridge.seat(1, null)).toBe(true);
        const off = said(bridge);
        expect(off).toHaveLength(1);
        expect(off[0]).toMatchObject({ kind: 'failed', name: 'kick', reason: 'unseated', limb: 2 });
        expect(moves?.playing).toBe(false);
        expect(bridge.seatedMove?.(1, 'kick')).toMatchObject({ ok: false, reason: 'not-seated' });
        for (let i = 0; i < 5; i += 1) bridge.update(DT, 1);
        expect(said(bridge)).toEqual([]);
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
      });

      it('bends the foot to a target inside the reach its take states, and plays as performed outside it, saying so', async () => {
        /**
         * Play the right kick on a rider and say what its contact said.
         *
         * @param offset The target, from where the take itself puts the ankle on its strike; none for no target.
         * @param update The target update to send before contact.
         * @returns The contact's record, and where the right hip joint was on that frame.
         */
        async function kicked(
          offset?: readonly [number, number, number],
          update?: readonly [number, number, number] | null,
        ): Promise<{ contact: NonNullable<CharacterClipEnd['motion']>; hip: Vector3 }> {
          const { harness, bridge } = await rider({
            shared: SHARED,
            worker: false,
            riding: RIDING,
          });
          for (let i = 0; i < 10; i += 1) bridge.update(DT, 1);
          said(bridge);
          const target =
            offset === undefined
              ? null
              : {
                  x: performed[0] + offset[0],
                  y: performed[1] + offset[1],
                  z: performed[2] + offset[2],
                };
          if (update === undefined) {
            expect(bridge.seatedMove?.(1, 'kick', { side: 'right', target })).toMatchObject({
              ok: true,
            });
          } else {
            Object.assign(harness.engine, {
              events: { on: () => () => undefined },
              modules: { tryGet: () => undefined, fixedUpdateHooks: [] },
              renderer: { domElement: { width: 800, height: 600 }, getPixelRatio: () => 1 },
              ctx: {
                ...harness.engine.ctx,
                time: { timeScale: 1 },
                config: { fixedHz: 60, fixedDt: 1 / 60 },
              },
            });
            const { createEngineAdapter } = await import('@gameable/wasm-host');
            const adapter = createEngineAdapter(harness.engine, { hud: false, characters: bridge });
            adapter.seatedMove({
              entity: 1,
              move: 'kick',
              side: 'right',
              rate: 1,
              hands: 'performed',
              hold: true,
              target: target ?? undefined,
            });
            for (let i = 0; i < 30; i += 1) bridge.update(DT, 1);
            adapter.seatedTarget({ entity: 1, target: undefined });
            if (update !== null) {
              adapter.seatedTarget({
                entity: 1,
                target: {
                  x: performed[0] + update[0],
                  y: performed[1] + update[1],
                  z: performed[2] + update[2],
                },
              });
            }
          }
          let contact: NonNullable<CharacterClipEnd['motion']> | undefined;
          const hip = new Vector3();
          for (let i = 0; i < 72; i += 1) {
            bridge.update(DT, 1);
            const now = said(bridge).find((each) => each.kind === 'contact');
            if (now === undefined) continue;
            contact = now;
            liveBone(harness, 1, 'RightLeg').getWorldPosition(hip);
          }
          bridge.dispose();
          if (contact === undefined) throw new Error('no contact was said');
          return { contact, hip };
        }
        let performed: [number, number, number] = [0, 0, 0];
        const plain = await kicked();
        expect(plain.contact).toMatchObject({ reason: '', amount: 0 });
        performed = plain.contact.point;
        // ---- 22 cm off (20 cm back toward the hip, the take's leg being out straight on its
        // strike, and 10 cm up): the ankle is put on it
        const back = plain.hip
          .clone()
          .sub(new Vector3(...performed))
          .normalize()
          .multiplyScalar(0.2);
        const near = await kicked([back.x, back.y + 0.1, back.z]);
        expect(near.contact.reason).toBe('');
        expect(near.contact.amount).toBeLessThan(0.002);
        expect(
          new Vector3(...near.contact.point).distanceTo(new Vector3(...performed)),
        ).toBeGreaterThan(0.15);
        // ---- 90 cm off: as performed, and the contact says the target was out of range
        const far = await kicked([0, 0.9, 0]);
        expect(far.contact.reason).toBe('out-of-range');
        expect(far.contact.amount).toBeCloseTo(0.9, 3);
        expect(far.contact.point).toEqual(performed);

        const cleared = await kicked([0, 0.9, 0], null);
        expect(cleared.contact).toMatchObject({ reason: '', amount: 0, point: performed });
        const retargeted = await kicked([0, 0.9, 0], [back.x, back.y + 0.1, back.z]);
        expect(retargeted.contact.reason).toBe('');
        expect(retargeted.contact.amount).toBeLessThan(0.002);
        expect(
          new Vector3(...retargeted.contact.point).distanceTo(new Vector3(...near.contact.point)),
        ).toBeLessThan(0.002);
      }, 30000);

      it('a take that ends in a held pose is held, the take that starts from it goes on from it and is refused in any other pose; `hold` and `skipLead` reach the layer', async () => {
        const HOLDS = 'https://sets.test/riding-holds.motion.bin';
        /**
         * A take in which the right arm goes up and stays there, or comes back down from there.
         *
         * @param name The take's name.
         * @param seated Its own block.
         * @param back Whether it comes back down (after four still frames).
         * @returns The take, 0.6 s, as a set's file states it.
         */
        const raise = (
          name: string,
          seated: Record<string, unknown>,
          back: boolean,
        ): Record<string, unknown> => {
          const frames = 19;
          const bones: Record<string, number[]> = Object.fromEntries(
            RIDING_JOINTS.map((j) => [j, []]),
          );
          const root: number[] = [];
          for (let f = 0; f < frames; f++) {
            const t = back ? Math.max(0, f - 4) / (frames - 5) : f / (frames - 1);
            const eased = t * t * (3 - 2 * t);
            const u = back ? 1 - eased : eased;
            const at: Record<string, Quaternion> = {
              LeftLeg: turned(AXIS_X, -80),
              RightLeg: turned(AXIS_X, -80),
              LeftShin: turned(AXIS_X, 80),
              RightShin: turned(AXIS_X, 80),
              LeftArm: turned(AXIS_X, -55),
              RightArm: turned(AXIS_X, -55 - 80 * u),
              Chest: turned(AXIS_Y, -10 * u),
            };
            root.push(0, 0.5, 0);
            for (const joint of RIDING_JOINTS) {
              const q = joint in at ? at[joint] : new Quaternion();
              bones[joint].push(q.x, q.y, q.z, q.w);
            }
          }
          return { name, module: 'riding', fps: 30, frames, bones, root, seated };
        };
        exportSoma = await leggedSoma(true);
        const harness = makeEngine([exported]);
        const bridge = await makeBridge(harness, {
          fetch: fetchOf(
            {
              ...(await files()),
              [HOLDS]: await setBytes([
                raise(
                  'raise_right',
                  { limb: 'right-arm', trunk: 1, startsIn: 'riding', endsIn: 'up' },
                  false,
                ),
                raise(
                  'lower_right',
                  {
                    limb: 'right-arm',
                    trunk: 1,
                    startsIn: 'up',
                    endsIn: 'riding',
                    startsFrom: { take: 'raise_right' },
                    firstMovesFrame: 4,
                  },
                  true,
                ),
                // a hit taken that ends slumped: no limb acts, the chest stays turned
                raise('slump', { kind: 'react', trunk: 1, endsIn: 'slumped' }, false),
              ]),
            },
            [],
          ),
          motion: { shared: SHARED, worker: false, riding: HOLDS },
        });
        const place = new Group();
        place.position.copy(STANDS);
        harness.scene.add(place);
        place.updateMatrixWorld(true);
        await spawnSkinned(bridge, place, { position: { x: STANDS.x, y: STANDS.y, z: STANDS.z } });
        const { seat } = thingWithSeat(harness.scene);
        expect(bridge.seat(1, seat)).toBe(true);
        await standsOnItsSet(bridge);
        await movesReady(bridge);
        const moves = bridge.entryOf(1)?.seatedMoves ?? null;
        expect(moves, harness.logs.join('\n')).not.toBeNull();
        expect(
          moves?.moves.map(
            (m) => `${m.take}:${String(m.startsIn)}:${String(m.endsIn)}:${String(m.lead)}`,
          ),
        ).toEqual([
          'raise_right:riding:up:0',
          `lower_right:up:riding:${String(4 / 30)}`,
          'slump:null:slumped:0',
        ]);
        for (let i = 0; i < 10; i += 1) bridge.update(DT, 1);
        said(bridge);
        const hand = (): Vector3 =>
          liveBone(harness, 1, 'RightHand').getWorldPosition(new Vector3());
        /**
         * Play on until a `done` is said.
         *
         * @returns The frames drawn, and what was said meanwhile.
         */
        const toDone = (): { frames: number; kinds: string[] } => {
          const kinds = said(bridge).map((each) => each.kind);
          let frames = 0;
          while (!kinds.includes('done') && frames < 400) {
            bridge.update(DT, 1);
            frames += 1;
            kinds.push(...said(bridge).map((each) => each.kind));
          }
          return { frames, kinds };
        };
        const grip = hand();

        // ---- the way back asked from riding: refused in words, nothing said, nothing moves
        const refused = bridge.seatedMove?.(1, 'lower_right');
        expect(refused).toMatchObject({ ok: false, reason: 'not-in-pose' });
        expect(refused?.words).toContain('no pose is held');
        for (let i = 0; i < 5; i += 1) bridge.update(DT, 1);
        expect(said(bridge)).toEqual([]);
        expect(hand().distanceTo(grip)).toBeLessThan(1e-6);

        // ---- the way up: 0.6 s, done on its 36th frame, and then HELD
        expect(bridge.seatedMove?.(1, 'raise_right')).toMatchObject({ ok: true, reason: '' });
        expect(toDone()).toEqual({ frames: 36, kinds: ['started', 'done'] });
        expect(moves?.held).toBe('up');
        expect(moves?.playing).toBe(false);
        const up = hand();
        expect(up.distanceTo(grip)).toBeGreaterThan(0.2);
        for (let i = 0; i < 120; i += 1) {
          bridge.update(DT, 1);
          expect(hand().distanceTo(up)).toBeLessThan(0.001);
        }
        expect(said(bridge)).toEqual([]);

        // ---- the way back, its four still frames skipped: it goes on from the pose (the
        // hand does not jump) and is done 8 drawn frames sooner than its 36
        expect(bridge.seatedMove?.(1, 'lower_right', { skipLead: true })).toMatchObject({
          ok: true,
        });
        expect(moves?.held).toBe('');
        const before = hand();
        bridge.update(DT, 1);
        expect(hand().distanceTo(before)).toBeLessThan(0.005);
        expect(1 + toDone().frames).toBe(28);
        for (let i = 0; i < 150; i += 1) bridge.update(DT, 1);
        expect(hand().distanceTo(grip)).toBeLessThan(0.001);
        said(bridge);

        // ---- `hold: false`: let go of on its last frame, as before
        expect(bridge.seatedMove?.(1, 'raise_right', { hold: false })).toMatchObject({ ok: true });
        expect(toDone().frames).toBe(36);
        expect(moves?.held).toBe('');
        for (let i = 0; i < 150; i += 1) bridge.update(DT, 1);
        expect(hand().distanceTo(grip)).toBeLessThan(0.001);

        // ---- held, then let go by a stop: nothing is said of it
        expect(bridge.seatedMove?.(1, 'raise_right')).toMatchObject({ ok: true });
        toDone();
        expect(moves?.held).toBe('up');
        expect(bridge.stopSeatedMove?.(1)).toBe(true);
        expect(moves?.held).toBe('');
        expect(bridge.stopSeatedMove?.(1)).toBe(false);
        for (let i = 0; i < 150; i += 1) bridge.update(DT, 1);
        expect(said(bridge)).toEqual([]);
        expect(hand().distanceTo(grip)).toBeLessThan(0.001);

        // ---- held, then off its seat: nothing of the pose stays, and nothing is said
        expect(bridge.seatedMove?.(1, 'raise_right')).toMatchObject({ ok: true });
        toDone();
        expect(bridge.seat(1, null)).toBe(true);
        expect(moves?.held).toBe('');
        for (let i = 0; i < 5; i += 1) bridge.update(DT, 1);
        expect(said(bridge)).toEqual([]);

        // ---- a pose held with no limb (a hit taken that ends slumped), then THROWN off its
        // seat: the pose is forgotten at the next frame, and nothing is said
        expect(bridge.seat(1, seat)).toBe(true);
        for (let i = 0; i < 10; i += 1) bridge.update(DT, 1);
        said(bridge);
        expect(bridge.seatedMove?.(1, 'slump')).toMatchObject({ ok: true });
        expect(toDone().kinds).toEqual(['started', 'done']);
        expect(moves?.held).toBe('slumped');
        expect(moves?.acting).toBe(-1);
        bridge.eject(1, { linear: [0, 0, 0], angular: [0, 0, 0] });
        expect(bridge.entryOf(1)?.seated).toBeNull();
        bridge.update(DT, 1);
        expect(moves?.held).toBe('');
        expect(said(bridge)).toEqual([]);
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
      }, 60000);

      it('`riding: true` reads the riding set the engine ships (RIDING_MOTION_URL)', async () => {
        exportSoma = await leggedSoma(true);
        const harness = makeEngine([exported]);
        const walk = await setBytes([walkingTake('walk_ahead', 1.2)]);
        const asked: string[] = [];
        const bridge = await makeBridge(harness, {
          fetch: fetchOf({ [SHARED]: walk, [RIDING_MOTION_URL]: walk }, asked),
          motion: { shared: SHARED, worker: false, riding: true },
        });
        const place = new Group();
        place.position.copy(STANDS);
        harness.scene.add(place);
        place.updateMatrixWorld(true);
        await spawnSkinned(bridge, place, { position: { x: STANDS.x, y: STANDS.y, z: STANDS.z } });
        const { seat } = thingWithSeat(harness.scene);
        expect(bridge.seat(1, seat)).toBe(true);
        await standsOnItsSet(bridge);
        await settle();
        for (let i = 0; i < 5; i += 1) bridge.update(DT, 1);
        // The engine's own file was asked for (the walk set stands in for it here: no seated take, said once).
        expect(asked).toContain(RIDING_MOTION_URL);
        expect(RIDING_MOTION_URL.endsWith('/assets/riding-v1.motion.bin')).toBe(true);
        expect(harness.logs.filter((line) => line.includes('no moves from the seat'))).toHaveLength(
          1,
        );
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
      }, 60000);

      it('a set that holds no seated take leaves a rider as before, said once, and a move asked is answered `not-available`', async () => {
        exportSoma = await leggedSoma(true);
        const harness = makeEngine([exported]);
        const walk = await setBytes([walkingTake('walk_ahead', 1.2)]);
        const bridge = await makeBridge(harness, {
          fetch: fetchOf({ [SHARED]: walk, [RIDING]: walk }, []),
          motion: { shared: SHARED, worker: false, riding: RIDING },
        });
        const place = new Group();
        place.position.copy(STANDS);
        harness.scene.add(place);
        place.updateMatrixWorld(true);
        await spawnSkinned(bridge, place, { position: { x: STANDS.x, y: STANDS.y, z: STANDS.z } });
        const { seat } = thingWithSeat(harness.scene);
        expect(bridge.seat(1, seat)).toBe(true);
        await standsOnItsSet(bridge);
        await settle();
        for (let i = 0; i < 5; i += 1) bridge.update(DT, 1);
        expect(bridge.entryOf(1)?.seatedMoves).toBeNull();
        expect(harness.logs.filter((line) => line.includes('no moves from the seat'))).toHaveLength(
          1,
        );
        expect(bridge.seatedMove?.(1, 'kick')).toMatchObject({
          ok: false,
          reason: 'not-available',
        });
        for (const miss of bridge.entryOf(1)?.seated?.miss ?? [9]) expect(miss).toBeLessThan(0.002);
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
      });
    });
  });

  describe('getting up (`motion.getUps`)', () => {
    const GETUPS = 'https://sets.test/getups.motion.bin';
    const DT = 1 / 60;

    /**
     * A small aosrig-v2 skeleton with a whole body: the joints a physics body and a get-up
     * are read by.
     *
     * @returns What the loader would hand the bridge as `bundle.soma`.
     */
    async function bodySoma(): Promise<unknown> {
      const { parseSomaSkeleton } = await import('@gameable/character');
      const chain: [string, number, [number, number, number]][] = [
        ['Root', -1, [0, 0, 0]],
        ['Hips', 0, [0, 0.9, 0]],
        ['Spine1', 1, [0, 0.1, 0]],
        ['Spine2', 2, [0, 0.1, 0]],
        ['Chest', 3, [0, 0.1, 0]],
        ['Neck1', 4, [0, 0.25, 0]],
        ['Neck2', 5, [0, 0.05, 0]],
        ['Head', 6, [0, 0.05, 0]],
        ['HeadEnd', 7, [0, 0.15, 0]],
        ['LeftArm', 4, [0.18, 0.2, 0]],
        ['LeftForeArm', 9, [0, -0.28, 0]],
        ['LeftHand', 10, [0, -0.26, 0]],
        ['LeftHandMiddle1', 11, [0, -0.08, 0]],
        ['RightArm', 4, [-0.18, 0.2, 0]],
        ['RightForeArm', 13, [0, -0.28, 0]],
        ['RightHand', 14, [0, -0.26, 0]],
        ['RightHandMiddle1', 15, [0, -0.08, 0]],
        ['LeftLeg', 1, [0.1, 0, 0]],
        ['LeftShin', 17, [0, -0.42, 0]],
        ['LeftFoot', 18, [0, -0.42, 0]],
        ['LeftToeBase', 19, [0, -0.05, 0.12]],
        ['RightLeg', 1, [-0.1, 0, 0]],
        ['RightShin', 21, [0, -0.42, 0]],
        ['RightFoot', 22, [0, -0.42, 0]],
        ['RightToeBase', 23, [0, -0.05, 0.12]],
      ];
      const identity = [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ];
      const skeleton = parseSomaSkeleton(
        {
          format: 'aosrig-v2',
          floor_y: 0,
          ground_offset: 0,
          joints: chain.map(([name, parent, at]) => ({
            name,
            parent,
            local_position: at,
            local_rotation_xyzw: [0, 0, 0, 1],
            inverse_bind_matrix_row_major: identity,
          })),
        },
        chain.map(([name]) => name),
      );
      return { skeleton, clips: [] };
    }

    /**
     * A get-up take: it lies on its back (the head toward -Z) for 0.3 s, turns upright and
     * rises over a second, and stands 0.3 s.
     *
     * @returns The take, as a set's file states it.
     */
    function getUpTake(): Record<string, unknown> {
      const frames = Math.round(1.6 * 30);
      const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
      const root: number[] = [];
      for (let f = 0; f < frames; f++) {
        const x = Math.min(1, Math.max(0, f / 30 - 0.3));
        const u = x * x * (3 - 2 * x);
        const a = (-Math.PI / 2) * (1 - u);
        root.push(0, 0.1 + 0.8 * u, 0);
        for (const joint of JOINTS) {
          if (joint === 'Hips') bones[joint].push(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
          else bones[joint].push(0, 0, 0, 1);
        }
      }
      return {
        name: 'up_from_back',
        module: 'getups',
        fps: 30,
        frames,
        bones,
        root,
        getup: { lying: 0.1, standing: 1.5 },
      };
    }

    /** The take that ends in a run: when its hips are up and when its running steps fall, seconds; how fast it ends, metres a second. */
    const RUN_UP_S = 0.8;
    const RUN_FALLS = [1.1, 1.4, 1.7];
    const RUN_END_MPS = 3.5;

    /**
     * A get-up take that ends in a run: it lies on its back as {@link getUpTake} does (the
     * head toward -Z) for 0.3 s, turns upright over 0.6 s and never stands: from 0.3 s it
     * travels the way its feet pointed (+Z), at 3.5 m/s from its first running step at 1.1 s,
     * with a flight between its steps, and its last frame (1.7 s) is a touch-down. Its file
     * says so: `style: 'run'`, and the `run` block beside the mark.
     *
     * @returns The take, as a set's file states it.
     */
    function getUpRunTake(): Record<string, unknown> {
      const frames = Math.round(RUN_FALLS[2] * 30) + 1;
      const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
      const root: number[] = [];
      let z = 0;
      for (let f = 0; f < frames; f++) {
        const t = f / 30;
        const x = Math.min(1, Math.max(0, (t - 0.3) / 0.6));
        const u = x * x * (3 - 2 * x);
        const a = (-Math.PI / 2) * (1 - u);
        z += (RUN_END_MPS * Math.min(1, Math.max(0, (t - 0.3) / (RUN_FALLS[0] - 0.3)))) / 30;
        let lift = 0;
        for (let k = 0; k + 1 < RUN_FALLS.length; k++)
          if (t > RUN_FALLS[k] && t < RUN_FALLS[k + 1])
            lift =
              0.15 *
              Math.sin((Math.PI * (t - RUN_FALLS[k])) / (RUN_FALLS[k + 1] - RUN_FALLS[k])) ** 2;
        root.push(0, 0.1 + 0.8 * u + lift, z);
        for (const joint of JOINTS) {
          if (joint === 'Hips') bones[joint].push(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
          else bones[joint].push(0, 0, 0, 1);
        }
      }
      return {
        name: 'up_running',
        module: 'getups',
        fps: 30,
        frames,
        bones,
        root,
        getup: { lying: 0.1, standing: RUN_FALLS[2], style: 'run' },
        run: {
          hipsUp85: RUN_UP_S,
          footfalls: RUN_FALLS.map((t, k) => ({ t, foot: k % 2 === 0 ? 'left' : 'right' })),
          endSpeed: RUN_END_MPS,
        },
      };
    }

    /**
     * A quick stand-up: it lies on its back as {@link getUpTake} does (the head toward -Z)
     * for `still` seconds, turns upright over `seconds` and stands 0.3 s, facing `face`. Its
     * file says so: `style: 'quick'`.
     *
     * @param name The take's name.
     * @param still Seconds it lies before it rises.
     * @param seconds Seconds its rise lasts.
     * @param face The way it faces when it stands, radians about +Y against the way its feet pointed.
     * @returns The take, as a set's file states it.
     */
    function getUpQuickTake(
      name: string,
      still: number,
      seconds: number,
      face = 0,
    ): Record<string, unknown> {
      const frames = Math.round((still + seconds + 0.3) * 30);
      const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
      const root: number[] = [];
      const lying = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
      const upright = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), face);
      const q = new Quaternion();
      for (let f = 0; f < frames; f++) {
        const x = Math.min(1, Math.max(0, (f / 30 - still) / seconds));
        const u = x * x * (3 - 2 * x);
        q.copy(lying).slerp(upright, u);
        root.push(0, 0.1 + 0.8 * u, 0);
        for (const joint of JOINTS) {
          if (joint === 'Hips') bones[joint].push(q.x, q.y, q.z, q.w);
          else bones[joint].push(0, 0, 0, 1);
        }
      }
      return {
        name,
        module: 'getups',
        fps: 30,
        frames,
        bones,
        root,
        getup: { lying: 0.1, standing: still + seconds + 0.2, style: 'quick' },
      };
    }

    /** A stand-in for a physics body's parts: they are where they were last put. */
    interface FakeParts {
      poses: Float32Array;
      led: boolean[];
    }

    /**
     * Give a harness' engine a physics module whose bodies are stand-ins (no floor, no
     * forces: a part is where it was last put).
     *
     * @param harness The harness.
     * @returns The parts of every body made, in the order made.
     */
    function withPhysics(harness: Harness): FakeParts[] {
      const made: FakeParts[] = [];
      const world = {
        createRagdoll: (spec: { parts: unknown[] }) => {
          const n = spec.parts.length;
          const parts: FakeParts = {
            poses: new Float32Array(n * 7),
            led: new Array<boolean>(n).fill(true),
          };
          made.push(parts);
          return {
            count: n,
            awake: false,
            overshoot: 0,
            partIds: [],
            place: (poses: Float32Array) => {
              parts.poses.set(poses);
            },
            kinematic: (k: number, on: boolean) => {
              parts.led[k] = on;
            },
            isKinematic: (k: number) => parts.led[k],
            moveKinematic: (k: number, pose: Float32Array, offset: number) => {
              parts.poses.set(pose.subarray(offset, offset + 7), k * 7);
            },
            drive: () => undefined,
            gravity: () => undefined,
            damping: () => undefined,
            tone: () => undefined,
            impulse: () => undefined,
            readPose: (k: number, out: Float32Array, offset: number) => {
              out.set(parts.poses.subarray(k * 7, k * 7 + 7), offset);
            },
            readVelocity: (_k: number, out: Float32Array, offset: number) => {
              out.fill(0, offset, offset + 6);
            },
            dispose: () => undefined,
          };
        },
        raycast: () => null,
      };
      (harness.engine as unknown as { get: (name: string) => unknown }).get = (name) => {
        if (name === 'physics') return world;
        throw new Error(`no module ${name}`);
      };
      return made;
    }

    /**
     * Tip a stand-in body over onto its back where it stands: every part turned a quarter
     * about the hips (the head toward -Z), the hips 10 cm over the floor and `aside` metres
     * along x.
     *
     * @param parts The body.
     * @param aside Metres the hips are moved along x.
     */
    function layOnItsBack(parts: FakeParts, aside: number): void {
      const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
      const hips = new Vector3(parts.poses[0], parts.poses[1], parts.poses[2]);
      const p = new Vector3();
      const q = new Quaternion();
      for (let o = 0; o < parts.poses.length; o += 7) {
        p.set(parts.poses[o], parts.poses[o + 1], parts.poses[o + 2])
          .sub(hips)
          .applyQuaternion(turn);
        q.set(
          parts.poses[o + 3],
          parts.poses[o + 4],
          parts.poses[o + 5],
          parts.poses[o + 6],
        ).premultiply(turn);
        parts.poses.set([p.x + hips.x + aside, p.y + 0.1, p.z + hips.z, q.x, q.y, q.z, q.w], o);
      }
    }

    /**
     * Wait until a character's get-ups have been read (or the wait runs out).
     *
     * @param bridge The bridge.
     */
    async function hasItsGetUps(bridge: CharacterBridge): Promise<void> {
      for (let i = 0; i < 200; i += 1) {
        if (bridge.entryOf(1)?.getUp) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }

    it('off by default: no layer, the file never asked for, and a fallen character rises by the blend as before', async () => {
      exportSoma = await bodySoma();
      const asked: string[] = [];
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, asked),
        motion: { shared: SHARED, worker: false },
      });
      await spawnSkinned(bridge, harness.scene);
      for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      const entry = bridge.entryOf(1);
      expect(entry?.ragdoll, harness.warnings.join('\n')).not.toBeNull();
      expect(entry?.getUp).toBeNull();
      expect(asked).not.toContain(GETUPS);
      bridge.update(DT);
      bridge.fall(1);
      bridge.update(DT);
      layOnItsBack(bodies[0], 0.6);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      bridge.recover(1);
      expect(entry?.ragdoll?.phase).toBe('rise');
      for (let i = 0; i < 60; i += 1) bridge.update(DT);
      expect(entry?.ragdoll?.phase).toBe('stand');
      expect(
        bridge.clipEnds.filter((end) => end.clip === 'ragdoll').map((end) => end.name),
      ).toEqual(['hit', 'fell', 'recovered']);
      expect(bridge.clipEnds.some((end) => end.motion?.name === 'get-up')).toBe(false);
      bridge.dispose();
    });

    it('with a get-up set: a character on its back gets up where it lies, and is handed back standing there', async () => {
      exportSoma = await bodySoma();
      const asked: string[] = [];
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, asked),
        motion: { shared: SHARED, worker: false, getUps: GETUPS },
      });
      await spawnSkinned(bridge, harness.scene);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      const getUp = entry?.getUp;
      expect(getUp, harness.logs.join('\n')).toBeTruthy();
      if (!getUp || !entry.ragdoll) return;
      expect(getUp.set.clips.map((clip) => `${clip.name}:${clip.lie}`)).toEqual([
        'up_from_back:back',
      ]);
      expect(asked.filter((url) => url === GETUPS)).toHaveLength(1);
      // knocked down: the body lies on its back, 0.6 m to the side of where it stood
      bridge.update(DT);
      bridge.fall(1);
      bridge.update(DT);
      layOnItsBack(bodies[0], 0.6);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      expect(entry.ragdoll.phase).toBe('down');
      expect(getUp.readLie().lie).toBe('back');
      const hips = liveBone(harness, 1, 'Hips');
      const lying = hips.getWorldPosition(new Vector3());
      expect(lying.x).toBeCloseTo(0.6, 2);
      expect(lying.y).toBeCloseTo(0.1, 2);

      // asked up: the take has the body, the physics body's parts are led by it
      bridge.clipEnds.length = 0;
      bridge.recover(1);
      expect(getUp.state).toBe('entering');
      expect(getUp.measures.take).toBe('up_from_back');
      // (the body lies as the take's lying frame does: nearly nothing to carry)
      expect(getUp.measures.distance).toBeLessThan(0.03);
      expect(getUp.measures.blendSeconds).toBe(0.3);
      expect(entry.ragdoll.phase).toBe('stand');
      expect(bodies[0].led.every((led) => led)).toBe(true);
      expect(bridge.clipEnds.filter((end) => end.motion).map((end) => end.motion?.kind)).toEqual([
        'started',
      ]);
      // where it will stand: where it lies
      expect(getUp.place[0]).toBeCloseTo(0.6, 2);
      expect(getUp.place[1]).toBeCloseTo(0, 1);

      // the first frame drawn is the body as it lay, and it rises from there
      const moved: [number, number, number][] = [];
      const step = (): void => {
        bridge.stepWalks?.(DT, (_entity, x, z, yaw) => {
          moved.push([x, z, yaw]);
        });
        bridge.update(DT);
      };
      step();
      expect(hips.getWorldPosition(new Vector3()).distanceTo(lying)).toBeLessThan(0.01);
      let highest = 0;
      let frames = 1;
      let last = lying.clone();
      let furthestStep = 0;
      while ((getUp.state as string) !== 'handing' && frames < 600) {
        step();
        frames += 1;
        const now = hips.getWorldPosition(new Vector3());
        furthestStep = Math.max(furthestStep, now.distanceTo(last));
        last = now;
        highest = Math.max(highest, now.y);
      }
      expect(getUp.state).toBe('handing');
      // the take is 1.4 s from its lying moment to its standing one, and its clock starts slowly
      expect(frames * DT).toBeGreaterThan(1.4);
      expect(frames * DT).toBeLessThan(1.9);
      expect(furthestStep).toBeLessThan(0.04);
      // it stands where it lay, the hips at their standing height
      expect(last.x).toBeCloseTo(0.6, 2);
      expect(last.y).toBeCloseTo(0.9, 2);
      // said: the physics body's own `recovered`, and where the character stands now
      expect(
        bridge.clipEnds.filter((end) => end.clip === 'ragdoll').map((end) => end.name),
      ).toEqual(['recovered']);
      const arrived = bridge.clipEnds.find((end) => end.motion?.kind === 'arrived');
      expect(arrived?.motion).toMatchObject({ name: 'get-up', reason: '' });
      expect(arrived?.motion?.point[0]).toBeCloseTo(getUp.place[0], 6);
      expect(arrived?.motion?.point[2]).toBeCloseTo(getUp.place[1], 6);
      expect(arrived?.motion?.facing).toBeCloseTo(getUp.place[2], 6);
      // the entity was brought there while the body rose, and is there when it stands
      step();
      const there = moved[moved.length - 1];
      expect(there[0]).toBeCloseTo(getUp.place[0], 6);
      expect(there[1]).toBeCloseTo(getUp.place[1], 6);
      expect(moved[0][0]).toBeLessThan(0.05);
      const count = moved.length;
      // handed back: the take's last pose dies away, then nothing of the get-up is on the bones
      for (let i = 0; i < 120 && (getUp.state as string) !== 'idle'; i += 1) step();
      expect(getUp.state).toBe('idle');
      expect(moved.length).toBe(count);
      step();
      expect(hips.position.y).toBe(0.9);
      expect(hips.quaternion.w).toBe(1);
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });

    it('while a performed get-up has the body its standing clip still says `loop`, as under a fall or a seat with the system off', async () => {
      exportSoma = await withOwnClips(await bodySoma());
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, []),
        motion: { shared: SHARED, worker: false, getUps: GETUPS },
      });
      await spawnSkinned(bridge, harness.scene);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      const getUp = entry?.getUp;
      expect(getUp, harness.logs.join('\n')).toBeTruthy();
      if (!getUp || !entry.ragdoll) return;
      bridge.update(DT);
      bridge.fall(1);
      bridge.update(DT);
      layOnItsBack(bodies[0], 0.6);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      expect(entry.ragdoll.phase).toBe('down');
      bridge.clipEnds.length = 0;
      bridge.recover(1);
      expect(getUp.state).toBe('entering');
      let rising = 0;
      let said = 0;
      for (let i = 0; i < 600 && getUp.active; i += 1) {
        bridge.stepWalks?.(DT, () => undefined);
        bridge.update(DT);
        rising += 1;
        // (the get-up shuts the takes: none has the body while it rises)
        expect(entry.motion?.engaged ?? false).toBe(false);
        for (const end of bridge.clipEnds)
          if (end.clip === 'idle' && end.name === 'loop') said += 1;
        bridge.clipEnds.length = 0;
      }
      expect(rising * DT).toBeGreaterThan(1.4);
      // the standing clip is 23 thirtieths of a second: it comes round at least once meanwhile
      expect(said).toBeGreaterThan(0);
      bridge.dispose();
    });

    it('keeps the blend for a body no take fits, and says so once in the console', async () => {
      exportSoma = await bodySoma();
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, []),
        motion: { shared: SHARED, worker: false, getUps: { set: GETUPS, style: 'quick' } },
      });
      await spawnSkinned(bridge, harness.scene);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      expect(entry?.getUp).toBeTruthy();
      bridge.update(DT);
      bridge.fall(1);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      // (the stand-in body never fell over: it "lies" upright, which no take does)
      bridge.recover(1);
      expect(entry?.getUp?.state).toBe('idle');
      expect(entry?.ragdoll?.phase).toBe('rise');
      for (let i = 0; i < 60; i += 1) bridge.update(DT);
      bridge.fall(1);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      bridge.recover(1);
      expect(harness.logs.filter((line) => line.includes('gets up by the blend'))).toHaveLength(1);
      expect(bodies).toHaveLength(1);
      bridge.dispose();
    });

    it('says once in the console when the style asked falls back to the ordinary get-up', async () => {
      exportSoma = await bodySoma();
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      // a set with an ordinary get-up from the back and no quick one, asked for quick
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, []),
        motion: { shared: SHARED, worker: false, getUps: { set: GETUPS, style: 'quick' } },
      });
      await spawnSkinned(bridge, harness.scene);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      for (let fall = 0; fall < 2; fall += 1) {
        bridge.update(DT);
        bridge.fall(1);
        bridge.update(DT);
        layOnItsBack(bodies[0], 0);
        for (let i = 0; i < 40; i += 1) bridge.update(DT);
        bridge.recover(1);
        // the ordinary one has the body
        expect(entry?.getUp?.active, harness.logs.join('\n')).toBe(true);
        expect(entry?.getUp?.measures.style).toBe('ordinary');
        for (let i = 0; i < 400 && entry?.getUp?.state !== 'idle'; i += 1) bridge.update(DT);
      }
      const said = harness.logs.filter((line) => line.includes('asked for a quick get-up'));
      expect(said).toHaveLength(1);
      expect(said[0]).toContain('lying on its back');
      bridge.dispose();
    });

    it('lets go at once when the body is floored again while it rises', async () => {
      exportSoma = await bodySoma();
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, []),
        motion: { shared: SHARED, worker: false, getUps: GETUPS },
      });
      await spawnSkinned(bridge, harness.scene);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      bridge.update(DT);
      bridge.fall(1);
      bridge.update(DT);
      layOnItsBack(bodies[0], 0);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      bridge.recover(1);
      for (let i = 0; i < 30; i += 1) bridge.update(DT);
      expect(entry?.getUp?.active).toBe(true);
      bridge.fall(1);
      bridge.update(DT);
      expect(entry?.getUp?.state).toBe('idle');
      expect(entry?.ragdoll?.phase).toBe('down');
      bridge.dispose();
    });

    it('lets go at once when the character is sat on something while it rises, and its entity is brought nowhere', async () => {
      exportSoma = await bodySoma();
      const harness = makeEngine([exported]);
      const bodies = withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [GETUPS]: await setBytes([getUpTake()]) }, []),
        motion: { shared: SHARED, worker: false, getUps: GETUPS },
      });
      await spawnSkinned(bridge, harness.scene);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      bridge.update(DT);
      bridge.fall(1);
      bridge.update(DT);
      layOnItsBack(bodies[0], 0.6);
      for (let i = 0; i < 40; i += 1) bridge.update(DT);
      bridge.recover(1);
      const moved = vi.fn();
      for (let i = 0; i < 30; i += 1) {
        bridge.stepWalks?.(DT, moved);
        bridge.update(DT);
      }
      expect(entry?.getUp?.active).toBe(true);
      expect(moved).toHaveBeenCalled();
      // a seat, somewhere else: the seat has the body from here
      const thing = new Group();
      thing.position.set(-3, 0.2, 7);
      harness.scene.add(thing);
      const seat = new Object3D();
      seat.position.set(0, 0.8, 0);
      thing.add(seat);
      expect(bridge.seat(1, { seat, floor: thing })).toBe(true);
      expect(entry?.getUp?.state).toBe('idle');
      moved.mockClear();
      for (let i = 0; i < 10; i += 1) {
        bridge.stepWalks?.(DT, moved);
        bridge.update(DT, 1);
      }
      expect(moved).not.toHaveBeenCalled();
      expect(bridge.entryOf(1)?.seated).not.toBeNull();
      expect(bridge.entryOf(1)?.ragdoll).toBeNull();
      const holder = harness.scene.getObjectByName('character:1') as Object3D;
      expect(holder.getWorldPosition(new Vector3()).distanceTo(thing.position)).toBeLessThan(1e-6);
      // asked to recover while it sits: nothing to get up from, nothing begins
      bridge.recover(1);
      expect(entry?.getUp?.state).toBe('idle');
      // off again: its physics body is made anew, standing
      expect(bridge.seat(1, null)).toBe(true);
      bridge.update(DT, 1);
      expect(bodies).toHaveLength(2);
      expect(bridge.entryOf(1)?.ragdoll?.phase).toBe('stand');
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });

    it('reads the get-ups from the shared set when it carries them, and keeps them out of the takes it moves by', async () => {
      exportSoma = await bodySoma();
      const asked: string[] = [];
      const files = {
        [SHARED]: await setBytes([
          take('walk_ahead', 'walk', 1.3),
          take('run_ahead', 'run', 3.5),
          getUpTake(),
        ]),
      };
      // without get-ups: the set's `getups` part is no part of what the character moves by
      const plain = makeEngine([exported]);
      const before = await makeBridge(plain, {
        fetch: fetchOf(files, []),
        motion: { shared: SHARED, worker: false },
      });
      await spawnSkinned(before, plain.scene);
      await standsOnItsSet(before, 2);
      expect(before.entryOf(1)?.motionLoad?.modules).toEqual(['walk', 'run']);
      expect(before.entryOf(1)?.motion?.table.data.takes.map((each) => each.name)).toEqual([
        'walk_ahead',
        'run_ahead',
      ]);
      expect(before.entryOf(1)?.getUp).toBeNull();
      before.dispose();
      // with `getUps: true`: read from the shared set, the one file fetched once
      const harness = makeEngine([exported]);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf(files, asked),
        motion: { shared: SHARED, worker: false, getUps: true },
      });
      await spawnSkinned(bridge, harness.scene);
      await standsOnItsSet(bridge, 2);
      await hasItsGetUps(bridge);
      const entry = bridge.entryOf(1);
      expect(entry?.getUp?.set.clips.map((clip) => clip.name)).toEqual(['up_from_back']);
      expect(entry?.motionLoad?.modules).toEqual(['walk', 'run']);
      expect(entry?.motion?.table.data.takes.map((each) => each.name)).toEqual([
        'walk_ahead',
        'run_ahead',
      ]);
      expect(asked.filter((url) => url === SHARED)).toHaveLength(1);
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });

    it('a set with no get-ups changes nothing: one line in the console, never a warning', async () => {
      exportSoma = await bodySoma();
      const harness = makeEngine([exported]);
      withPhysics(harness);
      const bridge = await makeBridge(harness, {
        fetch: fetchOf({ [SHARED]: await setBytes([take('walk_ahead', 'walk', 1.3)]) }, []),
        motion: { shared: SHARED, worker: false, getUps: true },
      });
      await spawnSkinned(bridge, harness.scene);
      await standsOnItsSet(bridge, 1);
      for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      expect(bridge.entryOf(1)?.getUp).toBeNull();
      expect(harness.logs.filter((line) => line.includes('get up by the blend'))).toHaveLength(1);
      expect(harness.warnings).toEqual([]);
      bridge.dispose();
    });

    describe('on a page that drives the bridge itself: its own groups, away from the origin, moved and turned', () => {
      /** Where a rider's hips are read into. */
      const hipsSample = { position: new Vector3(), quaternion: new Quaternion(), name: '' };
      /** Where each rider's group stands at first: none at the origin. */
      const STARTS: [number, number][] = [
        [-1.5, -6],
        [1.5, -6],
        [-1.5, -10],
        [1.5, -10],
      ];

      /** One rider of the page: its group, its facing, and what was measured of it. */
      interface Rider {
        entity: number;
        group: Group;
        yaw: number;
        /** Where its body lay when it was asked up (the hips, over the ground). */
        lay: Vector3;
        /** How many points `stepWalks` gave it this frame, and the most in any frame. */
        told: number;
        toldMost: number;
        /** The furthest a point given was from where the body lay, metres. */
        givenFar: number;
        /** The furthest the drawn hips were from where the body lay while it rose, and from its group after, metres. */
        hipsFar: number;
        apartFar: number;
        /** The offset it keeps inside its group (0, 0 for one spawned at its group's place). */
        kept: [number, number];
        /** Asked up, and standing again (the physics body's own `recovered`). */
        asked: boolean;
        stood: boolean;
        /**
         * What was said of it, in order: each moment of the movement system as its kind and
         * its name (`arrived get-up`, `started stop`, `failed walk`), and the physics body's
         * own `recovered`.
         */
        said: string[];
      }

      /** A page with riders, each under its own group. */
      interface Page {
        harness: Harness;
        bridge: CharacterBridge;
        bodies: FakeParts[];
        riders: Rider[];
        /** One frame: the page takes `stepWalks`' points for its groups, then the bridge updates. */
        step(dt: number): void;
      }

      /**
       * How a page spawns its riders. `'on'`: each group at its rider's place, and that place
       * stated. The other two are what a game did: `'group at the origin'` (the place stated,
       * the group left at the world's middle) and `'origin stated'` (the group at the place,
       * and the world's middle stated, meant as "the middle of the group"). Both keep the
       * rider 6.18 m from its group.
       */
      type Spawned = 'on' | 'group at the origin' | 'origin stated';

      /**
       * Make the page: a set that walks and runs, get-ups, and `count` riders standing on
       * their takes.
       *
       * @param count How many riders.
       * @param carry Whether the take carries their walkers; else the page owns their places.
       * @param spawned How each is spawned: see {@link Spawned}.
       * @param upAndRunning Whether the bridge's up and running is left on (its default).
       * @param endsInRun Whether the get-ups hold the take that ends in a run as well
       *   ({@link getUpRunTake}); the set's run is then one with a flight between its steps,
       *   which the set reads as a run (the plain one's swinging legs it reads as a walk), and
       *   the set marks turns on the spot (a quarter turn and a sixth, each way), so a walk
       *   sent well off the way the body faces has a turn to begin with.
       * @param quicks More get-ups for the set, after the others (the quick stand-ups of
       *   {@link getUpQuickTake}).
       * @returns The page, its riders standing on their takes with their get-ups read.
       */
      async function page(
        count: number,
        carry: boolean,
        spawned: Spawned = 'on',
        upAndRunning = true,
        endsInRun = false,
        quicks: Record<string, unknown>[] = [],
      ): Promise<Page> {
        exportSoma = await bodySoma();
        const harness = makeEngine([exported]);
        const bodies = withPhysics(harness);
        const bridge = await makeBridge(harness, {
          fetch: fetchOf(
            {
              [SHARED]: await setBytes(
                endsInRun
                  ? [
                      walkingTake('walk_ahead', 1.2),
                      walkingTake('run_ahead', RUN_END_MPS, {
                        module: 'run',
                        duty: 0.35,
                        stride: 2.4,
                        sink: 0.06,
                      }),
                      turningTake('turns', [
                        [90, 0.5],
                        [-90, 0.5],
                        [60, 0.4],
                        [-60, 0.4],
                      ]),
                    ]
                  : [walkingTake('walk_ahead', 1.2), take('run_ahead', 'run', 3.5)],
              ),
              [GETUPS]: await setBytes([
                getUpTake(),
                ...(endsInRun ? [getUpRunTake()] : []),
                ...quicks,
              ]),
            },
            [],
          ),
          motion: {
            shared: SHARED,
            worker: false,
            getUps: upAndRunning ? GETUPS : { set: GETUPS, upAndRunning: false },
          },
        });
        const riders: Rider[] = [];
        for (let i = 0; i < count; i += 1) {
          const group = new Group();
          const [x, z] = STARTS[i];
          if (spawned !== 'group at the origin') group.position.set(x, 0, z);
          harness.scene.add(group);
          group.updateMatrixWorld(true);
          const stated = spawned === 'origin stated' ? [0, 0] : [x, z];
          bridge.spawn({
            entity: i + 1,
            bundle: 1,
            parent: group,
            position: { x: stated[0], y: 0, z: stated[1] },
            rotation: { x: 0, y: 0, z: 0, w: 1 },
          });
          await settle();
          if (!carry) bridge.setMotion?.(i + 1, { carry: false, naturalness: 0 });
          riders.push({
            entity: i + 1,
            group,
            yaw: 0,
            lay: new Vector3(),
            told: 0,
            toldMost: 0,
            givenFar: 0,
            hipsFar: 0,
            apartFar: 0,
            kept: [stated[0] - group.position.x, stated[1] - group.position.z],
            asked: false,
            stood: false,
            said: [],
          });
        }
        for (let i = 0; i < 400; i += 1) {
          if (
            riders.every(
              (rider) =>
                (bridge.entryOf(rider.entity)?.motionLoad?.stages ?? 0) >= 2 &&
                bridge.entryOf(rider.entity)?.getUp,
            )
          )
            break;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        // (a rider kept away from its group is said at its spawn, once)
        expect(harness.warnings).toHaveLength(spawned === 'on' ? 0 : count);
        expect(bodies).toHaveLength(count);
        const at = new Vector3();
        const step = (dt: number): void => {
          for (const rider of riders) rider.told = 0;
          bridge.stepWalks?.(dt, (entity, x, z, yaw) => {
            const rider = riders[entity - 1];
            rider.told += 1;
            rider.givenFar = Math.max(rider.givenFar, Math.hypot(x - rider.lay.x, z - rider.lay.z));
            rider.group.position.x = x;
            rider.group.position.z = z;
            rider.yaw = yaw;
            rider.group.quaternion.setFromAxisAngle(UP, yaw);
          });
          bridge.update(dt);
          for (const end of bridge.clipEnds) {
            if (end.clip === 'ragdoll' && end.name === 'recovered') {
              riders[end.entity - 1].stood = true;
              riders[end.entity - 1].said.push('recovered');
            }
            if (end.motion)
              riders[end.entity - 1].said.push(`${end.motion.kind} ${end.motion.name}`);
          }
          bridge.clipEnds.length = 0;
          for (const rider of riders) {
            rider.toldMost = Math.max(rider.toldMost, rider.told);
            bridge.jointOf(rider.entity, 'Hips', hipsSample);
            at.copy(hipsSample.position);
            // (where the rider belongs: its group's place, and the offset it keeps inside
            // the group, turned with the group)
            const cos = Math.cos(rider.yaw);
            const sin = Math.sin(rider.yaw);
            const [lx, lz] = rider.kept;
            if (rider.stood)
              rider.apartFar = Math.max(
                rider.apartFar,
                Math.hypot(
                  at.x - (rider.group.position.x + lx * cos + lz * sin),
                  at.z - (rider.group.position.z - lx * sin + lz * cos),
                ),
              );
            else if (rider.asked)
              rider.hipsFar = Math.max(
                rider.hipsFar,
                Math.hypot(at.x - rider.lay.x, at.z - rider.lay.z),
              );
          }
        };
        return { harness, bridge, bodies, riders, step };
      }

      /**
       * Throw every rider `aside` metres from its group and leave it lying on its back;
       * then, as a game's own step does, put each group under its body, turned toward
       * `face`, and ask it up AT ONCE: the bridge is not updated in between (a page that
       * steps its game several times a frame does exactly this).
       *
       * @param made The page.
       * @param aside Metres each body lies from where its group stood.
       * @param face The way each group is turned, radians about +Y.
       * @param thrown A page that does NOT put its group under the body before it asks it up
       *   (it asks from where its object stands): each group is put `back` metres from where
       *   its body lies, against `way` (radians about +Y), as if the body had been thrown
       *   that far that way from where it stood (a negative `back`: thrown the other way).
       * @param thrown.way The way the body was thrown, radians about +Y.
       * @param thrown.back Metres the group stands behind the body, against that way.
       */
      function floorAndAskUp(
        made: Page,
        aside: number,
        face: number,
        thrown?: { way: number; back: number },
      ): void {
        const { bridge, bodies, riders, step } = made;
        step(DT);
        for (const rider of riders) bridge.fall(rider.entity);
        step(DT);
        for (const [i, rider] of riders.entries()) {
          layOnItsBack(bodies[i], aside);
          rider.lay.set(bodies[i].poses[0], 0, bodies[i].poses[2]);
        }
        // (while a body is down nothing is measured against where it will get up)
        for (let i = 0; i < 40; i += 1) {
          bridge.update(DT);
          bridge.clipEnds.length = 0;
        }
        for (const rider of riders) {
          expect(bridge.entryOf(rider.entity)?.ragdoll?.phase).toBe('down');
          // the page's own step: the group goes under the body, turned, and the rise is asked
          rider.group.position.set(rider.lay.x, 0, rider.lay.z);
          // (or left where the body was thrown from)
          if (thrown !== undefined) {
            rider.group.position.x -= thrown.back * Math.sin(thrown.way);
            rider.group.position.z -= thrown.back * Math.cos(thrown.way);
          }
          rider.yaw = face;
          rider.group.quaternion.setFromAxisAngle(UP, face);
          bridge.recover(rider.entity);
          rider.asked = true;
          expect(bridge.entryOf(rider.entity)?.getUp?.state).toBe('entering');
        }
      }

      it('a seated rider thrown off its seat (`eject`) is a fallen body to the movement system: its takes leave it alone while it flies and lies, a get-up asked plays where it lies, and it is handed back as after any fall', async () => {
        const made = await page(1, true);
        const { harness, bridge, bodies, riders, step } = made;
        const rider = riders[0];
        step(DT);
        // (the body as it stands, to lay it down from later: the stand-in physics has no floor)
        const stood = bodies[0].poses.slice();
        // a thing with a seat on it, somewhere else and turned; the rider sits on it and rides,
        // a walk asked of it all the while
        const thing = new Group();
        thing.position.set(-3, 0.2, 7);
        thing.rotation.y = 1.1;
        harness.scene.add(thing);
        const spot = (x: number, y: number, z: number): Object3D => {
          const object = new Object3D();
          object.position.set(x, y, z);
          thing.add(object);
          return object;
        };
        const seat: CharacterSeat = {
          seat: spot(0, 0.8, 0),
          hands: [spot(0.3, 0.82, 0.5), spot(-0.3, 0.82, 0.5)],
          feet: [spot(0.25, 0.35, -0.05), spot(-0.25, 0.35, -0.05)],
          floor: thing,
        };
        expect(bridge.seat(1, seat)).toBe(true);
        bridge.setState(1, 'walk', { x: 0, y: 0, z: 1.2 }, true);
        for (let i = 0; i < 30; i += 1) {
          thing.position.x += 0.05;
          step(DT);
        }
        expect(bridge.entryOf(1)?.seated).not.toBeNull();
        expect(bridge.entryOf(1)?.motion?.gate).toBe(0);
        expect(bridge.motionRefusal?.(1)).toBe('seated');

        // thrown off: the seat lets go, a physics body is built at once and is down
        expect(bridge.eject(1, { linear: [3, 0.5, 0], angular: [0, 0.4, 0] })).toBe(true);
        expect(bodies).toHaveLength(2);
        expect(bridge.entryOf(1)?.seated).toBeNull();
        expect(bridge.entryOf(1)?.ragdoll?.phase).toBe('down');
        // (no longer its seat's; and no performed get-up has it yet)
        expect(bridge.motionRefusal?.(1)).toBeNull();
        // while it flies and lies, the walk still asked: the takes write nothing, its feet are
        // not held, no take carries its walker, and the engine moves its entity nowhere
        const names: string[] = [];
        for (let i = 0; i < 40; i += 1) {
          for (const walked of riders) walked.told = 0;
          bridge.stepWalks?.(DT, () => {
            rider.told += 1;
          });
          bridge.update(DT);
          for (const end of bridge.clipEnds) if (end.clip === 'ragdoll') names.push(end.name);
          bridge.clipEnds.length = 0;
          const entry = bridge.entryOf(1);
          expect(entry?.ragdoll?.phase).toBe('down');
          expect(entry?.motion?.on).toBe(true);
          expect(entry?.motion?.gate).toBe(0);
          expect(entry?.motion?.engaged).toBe(false);
          expect(entry?.footPlant?.gate).toBe(0);
          expect(bridge.carriedVelocity?.(1, [0, 0])).toBe(false);
          expect(rider.told).toBe(0);
        }
        // (it says it lies still, as any fallen body does)
        expect(names).toContain('fell');
        expect(names).not.toContain('recovered');

        // it comes to rest on its back; the page puts its group under it and asks it up, as
        // after any fall: the performed get-up plays where it lies
        bodies[1].poses.set(stood);
        layOnItsBack(bodies[1], 0.6);
        rider.lay.set(bodies[1].poses[0], 0, bodies[1].poses[2]);
        for (let i = 0; i < 10; i += 1) {
          bridge.update(DT);
          bridge.clipEnds.length = 0;
        }
        rider.group.position.set(rider.lay.x, 0, rider.lay.z);
        bridge.recover(1);
        rider.asked = true;
        expect(bridge.entryOf(1)?.getUp?.state).toBe('entering');
        expect(bridge.motionRefusal?.(1)).toBe('busy');
        for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
        expect(rider.stood).toBe(true);
        expect(rider.givenFar).toBeLessThan(0.8);

        // handed back: the takes have the body again and the walk asked is walked, no frame
        // moving the entity further than a walk does
        expect(bridge.motionRefusal?.(1)).toBeNull();
        let hop = 0;
        const last = rider.group.position.clone();
        const from = rider.group.position.clone();
        const walker = new Vector3();
        const carried: [number, number] = [0, 0];
        for (let i = 0; i < 240; i += 1) {
          // (the page's own walker, carried by the take as the guide says)
          if (bridge.carriedVelocity?.(1, carried) === true) {
            walker.set(carried[0], 0, carried[1]).multiplyScalar(DT);
            rider.group.position.add(walker);
          }
          step(DT);
          hop = Math.max(hop, rider.group.position.distanceTo(last));
          last.copy(rider.group.position);
        }
        const entry = bridge.entryOf(1);
        expect(entry?.motion?.gate).toBe(1);
        expect(entry?.footPlant?.gate).toBe(1);
        expect(entry?.motion?.engaged).toBe(true);
        expect(entry?.motion?.speed).toBeGreaterThan(0.3);
        expect(hop).toBeLessThan(0.06);
        expect(rider.group.position.distanceTo(from)).toBeGreaterThan(0.5);
        expect(harness.warnings).toEqual([]);
        bridge.dispose();
      });

      for (const spawned of ['group at the origin', 'origin stated'] as const)
        for (const carry of [false, true])
          it(`a rider kept 6.18 m from its group (${spawned}), ${carry ? 'carried by its takes' : 'the page owning its place'}: it gets up where it lies, its group is brought to where the group must stand for that, and through the hand-back and a run it stays where its kept place in the group says`, async () => {
            // (up and running off: `recovered` when the take has played to its last frame)
            const made = await page(1, carry, spawned, false);
            const { bridge, riders, step, harness } = made;
            const rider = riders[0];
            expect(harness.warnings[0]).toContain("6.18 m from its parent's place");
            expect(harness.warnings[0]).toContain('`position` is a place in the world');
            floorAndAskUp(made, 30, 2.2);
            for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
            expect(rider.stood).toBe(true);
            expect(rider.toldMost).toBe(1);
            // the body rose where it lay
            expect(rider.hipsFar).toBeLessThan(0.3);
            // and the group was brought 6.18 m from there: where IT must stand for the rider,
            // kept that far inside it, to stand where the body stands
            step(DT);
            const group = rider.group.position;
            expect(Math.hypot(group.x - rider.lay.x, group.z - rider.lay.z)).toBeGreaterThan(5.5);
            const out: [number, number] = [0, 0];
            for (const [seconds, wx, wz] of [
              [2, 1, 0],
              [2, 0, -1],
              [1, 0, 0],
            ]) {
              for (let i = 0; i < Math.round(seconds / DT); i += 1) {
                const vx = wx * 3.5;
                const vz = wz * 3.5;
                bridge.setState(
                  1,
                  vx !== 0 || vz !== 0 ? 'run' : 'idle',
                  { x: vx, y: 0, z: vz },
                  true,
                );
                const carried = bridge.carriedVelocity?.(1, out) === true;
                group.x += (carried ? out[0] : vx) * DT;
                group.z += (carried ? out[1] : vz) * DT;
                rider.yaw = turnGroup(rider.group, rider.yaw, vx, vz, DT);
                step(DT);
              }
            }
            // (the hand-back slid it 6.18 m to the group; now nothing slides)
            expect(rider.apartFar).toBeLessThan(carry ? 0.2 : 0.45);
            expect(rider.toldMost).toBe(1);
            bridge.dispose();
          });

      for (const carry of [false, true])
        it(`${carry ? 'carried by its takes' : 'the page owning its place'}: thrown 30 m from its group, the group put under the body and asked up before the next frame, it gets up where it lies; then it runs with the body on its group`, async () => {
          // (up and running off: `recovered` when the take has played to its last frame)
          const made = await page(1, carry, 'on', false);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          floorAndAskUp(made, 30, 2.2);
          const getUp = bridge.entryOf(1)?.getUp;
          if (!getUp) throw new Error('no get-up');
          // where it will stand: where it lies (it was read 30 m away, off bones written for
          // where the group had been)
          expect(
            Math.hypot(getUp.place[0] - rider.lay.x, getUp.place[1] - rider.lay.z),
          ).toBeLessThan(0.5);
          for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
          expect(rider.stood).toBe(true);
          // one point a frame, never far from where the body lay; the body rose there
          expect(rider.toldMost).toBe(1);
          expect(rider.givenFar).toBeLessThan(0.5);
          expect(rider.hipsFar).toBeLessThan(0.3);
          // ---- the walk back, asked the frame it stands: a world velocity, the group moved
          // by the page and turned toward the way it goes
          const out: [number, number] = [0, 0];
          let frames = 0;
          for (const [seconds, wx, wz] of [
            [2.5, 1, 0],
            [2.5, 0, -1],
            [1.5, 0, 0],
          ]) {
            for (let i = 0; i < Math.round(seconds / DT); i += 1) {
              const vx = wx * 3.5;
              const vz = wz * 3.5;
              bridge.setState(
                1,
                vx !== 0 || vz !== 0 ? 'run' : 'idle',
                { x: vx, y: 0, z: vz },
                true,
              );
              const carried = bridge.carriedVelocity?.(1, out) === true;
              // (the takes have the body back from the frame after it stands)
              if (frames > 0) expect(carried).toBe(carry);
              frames += 1;
              rider.group.position.x += (carried ? out[0] : vx) * DT;
              rider.group.position.z += (carried ? out[1] : vz) * DT;
              rider.yaw = turnGroup(rider.group, rider.yaw, vx, vz, DT);
              step(DT);
            }
          }
          // through the hand-back and the run: the drawn hips on the group
          expect(rider.apartFar).toBeLessThan(carry ? 0.2 : 0.45);
          expect(rider.toldMost).toBe(1);
          expect(made.harness.warnings).toEqual([]);
          bridge.dispose();
        });

      for (const count of [1, 4])
        it(`${count === 1 ? 'one rider' : 'four riders at once'} on long, uneven frames (0.1, 0.25, 0.5 s, a frame of no length, a two-second hitch): every point given stays by where its body lay`, async () => {
          const made = await page(count, false);
          const { bridge, riders, step } = made;
          floorAndAskUp(made, 30, -1.1);
          const dts = [0.1, 0.25, 0, 0.5, 0.1, 2, DT, 0.25];
          for (let i = 0; i < 80 && !riders.every((rider) => rider.stood); i += 1)
            step(dts[i % dts.length]);
          for (const rider of riders) {
            expect(rider.stood).toBe(true);
            expect(rider.toldMost).toBe(1);
            expect(rider.givenFar).toBeLessThan(0.5);
            expect(rider.hipsFar).toBeLessThan(0.3);
            // (and the group is where the get-up said it stands)
            const getUp = bridge.entryOf(rider.entity)?.getUp;
            if (!getUp) throw new Error('no get-up');
            step(DT);
            expect(rider.group.position.x).toBeCloseTo(getUp.place[0], 4);
            expect(rider.group.position.z).toBeCloseTo(getUp.place[1], 4);
          }
          expect(made.harness.warnings).toEqual([]);
          bridge.dispose();
        });

      it('with up and running switched off, one entity, one point a frame: a walk to a spot asked while it rises is refused (`busy`), and one asked the moment it stands goes on from where the get-up left the entity', async () => {
        const made = await page(1, true, 'on', false);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        floorAndAskUp(made, 30, 0.7);
        for (let i = 0; i < 20; i += 1) step(DT);
        expect(bridge.entryOf(1)?.getUp?.active).toBe(true);
        // asked while it rises: not begun, and the word a game can branch on
        expect(
          bridge.walkTo?.(1, { x: rider.lay.x + 6, y: 0, z: rider.lay.z }, undefined, 3.5),
        ).toBe(false);
        expect(bridge.faceTo?.(1, 1)).toBe(false);
        expect(bridge.motionRefusal?.(1)).toBe('busy');
        for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
        expect(rider.stood).toBe(true);
        expect(bridge.motionRefusal?.(1)).toBeNull();
        // asked the frame it stands (as the guide says: after `recovered`), on a long frame
        const before = rider.group.position.clone();
        expect(bridge.walkTo?.(1, { x: rider.lay.x + 6, y: 0, z: rider.lay.z }, undefined, 0)).toBe(
          true,
        );
        step(0.5);
        expect(rider.told).toBe(1);
        // (the entity is where the get-up stands it: not thrown back to where the walk began)
        const getUp = bridge.entryOf(1)?.getUp;
        if (!getUp) throw new Error('no get-up');
        expect(
          Math.hypot(
            rider.group.position.x - getUp.place[0],
            rider.group.position.z - getUp.place[1],
          ),
        ).toBeLessThan(0.05);
        let hop = 0;
        const last = rider.group.position.clone();
        for (let i = 0; i < 240; i += 1) {
          step(DT);
          hop = Math.max(hop, rider.group.position.distanceTo(last));
          last.copy(rider.group.position);
        }
        expect(rider.toldMost).toBe(1);
        // it walks from there: no frame moves the entity further than a walk does
        expect(hop).toBeLessThan(0.06);
        expect(rider.group.position.x).toBeGreaterThan(before.x + 0.5);
        bridge.dispose();
      });

      it('up and running (the default): `recovered` comes when the body is up, before the take has played out; a run asked then takes the body out of the rise at once and it stays by its group', async () => {
        const made = await page(1, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        floorAndAskUp(made, 30, 2.2);
        const getUp = bridge.entryOf(1)?.getUp;
        if (!getUp) throw new Error('no get-up');
        let frames = 0;
        for (; frames < 600 && !rider.stood; frames += 1) step(DT);
        expect(rider.stood).toBe(true);
        // said while the take still has the body: up enough to be moved, not yet standing
        expect(getUp.state).toBe('rising');
        expect(getUp.movable).toBe(true);
        expect(getUp.progress).toBeLessThan(0.95);
        expect(bridge.motionRefusal?.(1)).toBeNull();
        expect(rider.hipsFar).toBeLessThan(0.3);
        // the stick: the body is the run's from this call on
        const out: [number, number] = [0, 0];
        bridge.setState(1, 'run', { x: 3.5, y: 0, z: 0 }, true);
        expect(getUp.state).toBe('handing');
        expect(getUp.active).toBe(false);
        for (let i = 0; i < Math.round(2.5 / DT); i += 1) {
          bridge.setState(1, 'run', { x: 3.5, y: 0, z: 0 }, true);
          const carried = bridge.carriedVelocity?.(1, out) === true;
          rider.group.position.x += (carried ? out[0] : 3.5) * DT;
          rider.group.position.z += (carried ? out[1] : 0) * DT;
          rider.yaw = turnGroup(rider.group, rider.yaw, 3.5, 0, DT);
          step(DT);
        }
        expect(getUp.state).toBe('idle');
        expect(rider.toldMost).toBe(1);
        // through the hand-over and the run the drawn hips stay by the group (the stick
        // figure's feet stand a quarter of a metre from under its hips while it is still bent)
        expect(rider.apartFar).toBeLessThan(0.45);
        expect(rider.group.position.x).toBeGreaterThan(rider.lay.x + 4);
        expect(made.harness.warnings).toEqual([]);
        bridge.dispose();
      });

      it('up and running: a walk to a spot asked while the body still rises is taken and kept, begins the moment it is up, and can be given up before', async () => {
        const made = await page(1, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        floorAndAskUp(made, 30, 0.7);
        const getUp = bridge.entryOf(1)?.getUp;
        if (!getUp) throw new Error('no get-up');
        for (let i = 0; i < 20; i += 1) step(DT);
        expect(getUp.active).toBe(true);
        expect(getUp.movable).toBe(false);
        // kept: taken, nothing begun, the get-up told that a move waits
        expect(
          bridge.walkTo?.(1, { x: rider.lay.x + 6, y: 0, z: rider.lay.z }, undefined, 3.5),
        ).toBe(true);
        expect(getUp.measures.hurried).toBe(true);
        // (a turn on the spot still waits for the body to be up)
        expect(bridge.faceTo?.(1, 1)).toBe(false);
        expect(bridge.motionRefusal?.(1)).toBe('busy');
        // given up, and asked again
        expect(bridge.stopWalk?.(1)).toBe(true);
        expect(bridge.stopWalk?.(1)).toBe(false);
        expect(
          bridge.walkTo?.(1, { x: rider.lay.x + 6, y: 0, z: rider.lay.z }, undefined, 3.5),
        ).toBe(true);
        for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
        expect(rider.stood).toBe(true);
        // the frame it is up the walk has the body: the get-up has handed it over
        expect(getUp.state).toBe('handing');
        expect(getUp.measures.releasedSeconds).toBeGreaterThan(0);
        const before = rider.group.position.clone();
        // the next frame its entity is where it stands now, once
        step(DT);
        expect(rider.told).toBe(1);
        expect(
          Math.hypot(
            rider.group.position.x - getUp.place[0],
            rider.group.position.z - getUp.place[1],
          ),
        ).toBeLessThan(0.06);
        let hop = 0;
        const last = rider.group.position.clone();
        for (let i = 0; i < 300; i += 1) {
          step(DT);
          hop = Math.max(hop, rider.group.position.distanceTo(last));
          last.copy(rider.group.position);
        }
        expect(rider.toldMost).toBe(1);
        // it walks from there: no frame moves the entity further than a run does
        expect(hop).toBeLessThan(0.08);
        expect(rider.group.position.x).toBeGreaterThan(before.x + 2);
        bridge.dispose();
      });

      it('up and running: a walk to a spot kept while the body rises keeps its kind of stop and begins with it the frame the body is up; one that stated none begins as it always did', async () => {
        for (const stop of ['hard', undefined] as const) {
          const made = await page(1, true);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          floorAndAskUp(made, 30, 0.7);
          const getUp = bridge.entryOf(1)?.getUp;
          const layer = bridge.entryOf(1)?.motion;
          if (!getUp || !layer) throw new Error('no get-up');
          for (let i = 0; i < 20; i += 1) step(DT);
          expect(getUp.active).toBe(true);
          expect(getUp.movable).toBe(false);
          // kept: taken, nothing begun, so no walk states a kind of stop yet
          expect(
            bridge.walkTo?.(
              1,
              { x: rider.lay.x + 6, y: 0, z: rider.lay.z },
              undefined,
              3.5,
              false,
              stop,
            ),
          ).toBe(true);
          expect(layer.direction.stopStyle).toBeNull();
          for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
          expect(rider.stood).toBe(true);
          // the frame it is up the walk has the body, and states the kind of stop it was
          // asked with (none: it states nothing, and the character's own is read, as for a
          // walk begun at once)
          expect(getUp.state).toBe('handing');
          expect(layer.direction.stopStyle).toBe(stop ?? null);
          // (the character's own kind of stop is not touched by it)
          expect(layer.stopStyle).toBe('gradual');
          bridge.dispose();
        }
      });

      it('up and running: a get-up nothing is asked of plays to its last frame, and its entity is brought as with it switched off', async () => {
        const places: number[][] = [];
        for (const early of [true, false]) {
          const made = await page(1, true, 'on', early);
          const { bridge, riders, step } = made;
          floorAndAskUp(made, 30, 0.7);
          const getUp = bridge.entryOf(1)?.getUp;
          if (!getUp) throw new Error('no get-up');
          const row: number[] = [];
          let recoveredAt = -1;
          let handedAt = -1;
          for (let i = 0; i < 400; i += 1) {
            step(DT);
            if (recoveredAt < 0 && riders[0].stood) recoveredAt = i;
            if (handedAt < 0 && getUp.state === 'handing') handedAt = i;
            row.push(riders[0].group.position.x, riders[0].group.position.z, riders[0].yaw);
            bridge.jointOf(1, 'Hips', hipsSample);
            row.push(hipsSample.position.x, hipsSample.position.y, hipsSample.position.z);
          }
          expect(getUp.state).toBe('idle');
          // `recovered`: before the take's last frame with it on, at it with it off
          if (early) expect(recoveredAt).toBeLessThan(handedAt);
          else expect(recoveredAt).toBe(handedAt);
          places.push(row);
          bridge.dispose();
        }
        expect(places[0]).toEqual(places[1]);
      });

      it('a walk to a spot under way when it fell is given up as it is asked up: the entity is brought by the get-up alone', async () => {
        const made = await page(1, true);
        const { bridge, bodies, riders, step } = made;
        const rider = riders[0];
        expect(
          bridge.walkTo?.(1, { x: STARTS[0][0], y: 0, z: STARTS[0][1] + 8 }, undefined, 0),
        ).toBe(true);
        for (let i = 0; i < 120; i += 1) step(DT);
        expect(rider.group.position.z).toBeGreaterThan(STARTS[0][1] + 0.5);
        // floored on the way, thrown 10 m aside
        bridge.fall(1);
        step(DT);
        layOnItsBack(bodies[0], 10);
        rider.lay.set(bodies[0].poses[0], 0, bodies[0].poses[2]);
        for (let i = 0; i < 40; i += 1) {
          bridge.update(DT);
          bridge.clipEnds.length = 0;
        }
        rider.group.position.set(rider.lay.x, 0, rider.lay.z);
        bridge.recover(1);
        rider.asked = true;
        rider.givenFar = 0;
        rider.toldMost = 0;
        for (let i = 0; i < 600 && !rider.stood; i += 1) step(DT);
        expect(rider.stood).toBe(true);
        expect(rider.toldMost).toBe(1);
        // (never back to where the walk last had it, 10 m away)
        expect(rider.givenFar).toBeLessThan(0.5);
        for (let i = 0; i < 120; i += 1) step(DT);
        expect(rider.toldMost).toBe(1);
        expect(
          Math.hypot(rider.group.position.x - rider.lay.x, rider.group.position.z - rider.lay.z),
        ).toBeLessThan(1.5);
        bridge.dispose();
      });

      /** What a test reads of a rider asked up on a page whose get-ups hold the take that ends in a run. */
      interface AskedUp {
        getUp: NonNullable<NonNullable<ReturnType<CharacterBridge['entryOf']>>['getUp']>;
        layer: NonNullable<NonNullable<ReturnType<CharacterBridge['entryOf']>>['motion']>;
        /** The way the take that ends in a run runs off for the body as it lies, radians about +Y. */
        way: number;
        /** How far that take travels, metres. */
        travel: number;
      }

      /**
       * Floor the rider of a page made with `endsInRun` and ask it up: the ordinary take has
       * the body (nobody has asked a run), the set holds the take that ends in a run for a
       * body lying so, and the set it moves by covers that take's end speed with a run.
       *
       * @param made The page.
       * @param thrown As for {@link floorAndAskUp}: the group is not put under the body.
       * @param thrown.way The way the body was thrown, radians about +Y.
       * @param thrown.back Metres the group stands behind the body, against that way.
       * @returns The rider's get-up and takes, and the run take's way and travel.
       */
      function askedUpWithARun(made: Page, thrown?: { way: number; back: number }): AskedUp {
        floorAndAskUp(made, 30, 0.7, thrown);
        const getUp = made.bridge.entryOf(1)?.getUp;
        const layer = made.bridge.entryOf(1)?.motion;
        if (!getUp || !layer) throw new Error('no get-up');
        expect(getUp.set.clips.map((clip) => `${clip.name}:${clip.lie}:${clip.style}`)).toEqual([
          'up_from_back:back:ordinary',
          'up_running:back:run',
        ]);
        expect(layer.table.gaits.bands.map((band) => band.name)).toEqual(['walk', 'run']);
        expect(getUp.measures.take).toBe('up_from_back');
        expect(getUp.measures.switched).toBe(false);
        expect(getUp.runs).toBe(false);
        const way = getUp.runWay();
        expect(Number.isFinite(way)).toBe(true);
        const travel = getUp.set.clips[1].run?.travel ?? 0;
        expect(travel).toBeGreaterThan(3);
        return { getUp, layer, way, travel };
      }

      /**
       * A spot seen from where a rider lies.
       *
       * @param rider The rider.
       * @param way A way, radians about +Y.
       * @param degrees Degrees the spot is off that way (to the left positive).
       * @param far Metres to it.
       * @returns The spot.
       */
      function spotFrom(rider: Rider, way: number, degrees: number, far: number): Vec3 {
        const a = way + (degrees * Math.PI) / 180;
        return { x: rider.lay.x + far * Math.sin(a), y: 0, z: rider.lay.z + far * Math.cos(a) };
      }

      /**
       * What was said of a rider's get-up, in order: its own moments and the physics body's
       * `recovered` (what a move it then makes says is left out).
       *
       * @param rider The rider.
       * @returns The moments.
       */
      function ofTheGetUp(rider: Rider): string[] {
        return rider.said.filter((said) => said === 'recovered' || said.endsWith('get-up'));
      }

      /** Where {@link stepCarried} reads what a take carries its rider by. */
      const carriedBy: [number, number] = [0, 0];

      /**
       * One frame of a page whose takes carry its riders, as the guide says: the stick held
       * (when a velocity is given), each group moved by what its take carries and turned
       * toward the way asked, then the page's own step (a get-up or a walk to a spot gives
       * the group its point there).
       *
       * @param made The page.
       * @param vx The velocity held, world x, metres a second (0, 0: nothing is asked).
       * @param vz The same along z.
       */
      function stepCarried(made: Page, vx = 0, vz = 0): void {
        for (const rider of made.riders) {
          if (vx !== 0 || vz !== 0)
            made.bridge.setState(rider.entity, 'run', { x: vx, y: 0, z: vz }, true);
          if (made.bridge.carriedVelocity?.(rider.entity, carriedBy) !== true) continue;
          rider.group.position.x += carriedBy[0] * DT;
          rider.group.position.z += carriedBy[1] * DT;
          rider.yaw = turnGroup(rider.group, rider.yaw, vx, vz, DT);
        }
        made.step(DT);
      }

      it('up and running: a stick held at a run pace from the frame the get-up is asked changes it for the take that ends in a run: `recovered` is said once, when its hips are up, and the take is not left; the entity travels with the body; and the body is handed over on the steady run of its set at speed, never by a move-off from a stand', async () => {
        const made = await page(1, true, 'on', true, true);
        const { bridge, riders } = made;
        const rider = riders[0];
        const { getUp, layer, way } = askedUpWithARun(made);
        const level = layer.table.gaits.level;
        const vx = RUN_END_MPS * Math.sin(way);
        const vz = RUN_END_MPS * Math.cos(way);
        const drawn = new Vector3();
        let recoveredAt = -1;
        let frames = 0;
        /** From the frame after its hips are up: the point given against the hips drawn the frame before, and against the hips drawn in the same frame, metres. */
        let behind = 0;
        let apart = 0;
        for (; frames < 600 && getUp.state !== 'handing'; frames += 1) {
          stepCarried(made, vx, vz);
          // the first call of the stick changed the take: the one that ends in a run has the body
          expect(getUp.measures.take).toBe('up_running');
          expect(getUp.measures.style).toBe('run');
          expect(getUp.measures.switched).toBe(true);
          expect(getUp.runs).toBe(true);
          // the take is never left on the way, and no take of the set has the body meanwhile
          expect(getUp.movable).toBe(false);
          expect(layer.engaged).toBe(false);
          expect(rider.told).toBe(1);
          bridge.jointOf(1, 'Hips', hipsSample);
          if (recoveredAt >= 0) {
            behind = Math.max(
              behind,
              Math.hypot(rider.group.position.x - drawn.x, rider.group.position.z - drawn.z),
            );
            apart = Math.max(
              apart,
              Math.hypot(
                rider.group.position.x - hipsSample.position.x,
                rider.group.position.z - hipsSample.position.z,
              ),
            );
          }
          if (recoveredAt < 0 && rider.stood) {
            // `recovered`: its hips are up, the take still has the body and is not at its hand-over
            recoveredAt = frames;
            expect(getUp.state).toBe('rising');
            expect(getUp.active).toBe(true);
            expect(getUp.settle).toBe(1);
          }
          drawn.copy(hipsSample.position);
        }
        const handedAt = frames - 1;
        expect(getUp.state).toBe('handing');
        expect(recoveredAt).toBeGreaterThan(0);
        // `recovered` once, well before the hand-over (the take runs 0.7 s between the two),
        // and `arrived` `get-up` at the hand-over
        expect((handedAt - recoveredAt) * DT).toBeGreaterThan(0.5);
        expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
        expect(getUp.measures.ranSeconds).toBeGreaterThan(1);
        // the entity travelled WITH the body: the point given each frame is where the hips
        // were drawn the frame before (the body is one frame of its own travel ahead of it,
        // 5.8 cm at 3.5 m/s), over metres, not eased to one end point
        expect(behind).toBeLessThan(0.01);
        expect(apart).toBeLessThan(RUN_END_MPS * DT + 0.01);
        expect(
          Math.hypot(rider.group.position.x - rider.lay.x, rider.group.position.z - rider.lay.z),
        ).toBeGreaterThan(2.5);
        // ---- the hand-over: from the next frame the set's steady run has the body, at speed
        let early = 0;
        for (let i = 0; i < 90; i += 1) {
          stepCarried(made, vx, vz);
          expect(layer.engaged).toBe(true);
          expect(layer.debug.take).toBe('run_ahead');
          expect(layer.debug.gait).toBe('run');
          // (a steady stride's frame: never one of the move-off from its stand)
          expect(level[layer.debug.at]).toBe(1);
          if (i === 5) early = Math.hypot(layer.velocity[0], layer.velocity[1]);
        }
        expect(Math.abs(early / RUN_END_MPS - 1)).toBeLessThan(0.08);
        expect(Math.abs(layer.speed / RUN_END_MPS - 1)).toBeLessThan(0.08);
        expect(getUp.state).toBe('idle');
        expect(rider.said.filter((said) => said === 'recovered')).toHaveLength(1);
        expect(rider.toldMost).toBe(1);
        // (from `recovered` through the hand-over and the run the drawn hips stay by the group)
        expect(rider.apartFar).toBeLessThan(0.12);
        expect(made.harness.warnings).toEqual([]);
        bridge.dispose();

        // ---- against it: the same character asked to run from its own stand moves off first
        const control = await page(1, true, 'on', true, true);
        const stand = control.bridge.entryOf(1)?.motion;
        if (!stand) throw new Error('no takes');
        for (let i = 0; i < 30; i += 1) stepCarried(control);
        let first = -1;
        let steadyAfter = -1;
        let slow = 0;
        for (let i = 0; i < 120; i += 1) {
          stepCarried(control, 0, RUN_END_MPS);
          const at = stand.debug.at;
          if (i === 0) first = at >= 0 ? stand.table.gaits.level[at] : -1;
          if (i === 5) slow = Math.hypot(stand.velocity[0], stand.velocity[1]);
          if (steadyAfter < 0 && at >= 0 && stand.table.gaits.level[at] === 1) steadyAfter = i;
        }
        expect(first).toBe(0);
        // (a tenth of a second on it has not got going; its steady run comes much later)
        expect(slow).toBeLessThan(1);
        expect(steadyAfter).toBeGreaterThan(20);
        control.bridge.dispose();
      });

      it('up and running: a walk to a spot at a run pace asked in the frame of the asking, the spot ahead of the run-off and far enough, changes the get-up for the take that ends in a run; the walk is kept until the hand-over and begins there with its kind of stop, as one of a body under way: never a turn on the spot first', async () => {
        const made = await page(1, true, 'on', true, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        const { getUp, layer, way } = askedUpWithARun(made);
        const DEG = Math.PI / 180;
        // 38 degrees off the way the take runs off, 16 m away (room enough for its run to bend
        // the 8 left after its turn), at the run's pace, a hard stop
        const spot = spotFrom(rider, way, 38, 16);
        expect(bridge.walkTo?.(1, spot, undefined, RUN_END_MPS, false, 'hard')).toBe(true);
        expect(getUp.measures.take).toBe('up_running');
        expect(getUp.measures.switched).toBe(true);
        expect(getUp.runs).toBe(true);
        // (the take is turned toward the spot while the body rises, by 30 degrees at most)
        expect(getUp.measures.turned / DEG).toBeCloseTo(30, 3);
        // kept: nothing begun, so no walk states a kind of stop yet
        expect(layer.direction.stopStyle).toBeNull();
        let recoveredAt = -1;
        let frames = 0;
        for (; frames < 600 && getUp.state !== 'handing'; frames += 1) {
          // (still kept while the take has the body: through `recovered` too)
          expect(layer.direction.stopStyle).toBeNull();
          step(DT);
          expect(getUp.movable).toBe(false);
          if (recoveredAt < 0 && rider.stood) {
            recoveredAt = frames;
            // `recovered`: the walk does NOT begin here; the take has the body to its hand-over
            expect(getUp.state).toBe('rising');
            expect(layer.direction.stopStyle).toBeNull();
            expect(layer.engaged).toBe(false);
          }
        }
        expect(getUp.state).toBe('handing');
        expect(recoveredAt).toBeGreaterThan(0);
        expect((frames - 1 - recoveredAt) * DT).toBeGreaterThan(0.5);
        // the hand-over: the walk begins HERE, with the kind of stop it was asked with
        expect(layer.direction.stopStyle).toBe('hard');
        expect(layer.stopStyle).toBe('gradual');
        expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
        expect(rider.said.filter((said) => said.endsWith('walk'))).toEqual([]);
        // (the take was turned toward the spot on its way up: what is left to the spot from
        // where it leaves the body is the little its run may bend to a spot)
        const yawAtHand = getUp.place[2];
        const left = Math.hypot(spot.x - getUp.place[0], spot.z - getUp.place[1]);
        const bearing = Math.atan2(spot.x - getUp.place[0], spot.z - getUp.place[1]);
        const off = Math.atan2(Math.sin(bearing - yawAtHand), Math.cos(bearing - yawAtHand));
        // (38 off the run-off, less the 30 the take was turned, seen from where the take
        // left the body)
        expect(Math.abs(off) / DEG).toBeLessThan(14);
        expect(Math.abs(off) / DEG).toBeGreaterThan(4);
        // from the next frame the walk has the entity: it travels at once, and its facing is
        // steered toward the spot a little a frame, never stepped round in one
        const last = rider.group.position.clone();
        let yawWas = rider.yaw;
        let facingStep = 0;
        let slowest = Infinity;
        let travelled = 0;
        for (let i = 0; i < 30; i += 1) {
          step(DT);
          expect(rider.told).toBe(1);
          if (i > 0) {
            // (the first point is the hand-over's own: where the take left the body)
            const hop = rider.group.position.distanceTo(last);
            slowest = Math.min(slowest, hop);
            travelled += hop;
            facingStep = Math.max(
              facingStep,
              Math.abs(Math.atan2(Math.sin(rider.yaw - yawWas), Math.cos(rider.yaw - yawWas))),
            );
            // on its set's steady run, as the stick's hand-over is
            expect(layer.debug.take).toBe('run_ahead');
            expect(layer.table.gaits.level[layer.debug.at]).toBe(1);
          }
          last.copy(rider.group.position);
          yawWas = rider.yaw;
        }
        // (3 degrees a frame at the most here; the turn on the spot below steps the whole way at once)
        expect(facingStep / DEG).toBeLessThan(5);
        expect(slowest).toBeGreaterThan(0.04);
        expect(travelled).toBeGreaterThan(1.4);
        // and it is walked to its end: it arrives, nothing failed
        for (let i = 0; i < 900 && !rider.said.includes('arrived walk'); i += 1) step(DT);
        expect(rider.said).toContain('arrived walk');
        expect(rider.said.filter((said) => said.startsWith('failed'))).toEqual([]);
        expect(rider.said.filter((said) => said === 'recovered')).toHaveLength(1);
        expect(rider.toldMost).toBe(1);
        expect(made.harness.warnings).toEqual([]);
        bridge.dispose();

        // ---- against it: a walk asked of the same character at a stand, the spot as far and
        // 45 degrees off its facing (where the spot lay before the take was turned and had
        // travelled): its facing is stepped round at once and it turns on the spot before it
        // travels
        const control = await page(1, true, 'on', true, true);
        const walker = control.riders[0];
        walker.yaw = yawAtHand;
        walker.group.quaternion.setFromAxisAngle(UP, yawAtHand);
        for (let i = 0; i < 30; i += 1) control.step(DT);
        const from = walker.group.position.clone();
        expect(
          control.bridge.walkTo?.(
            1,
            {
              x: from.x + left * Math.sin(yawAtHand + 45 * DEG),
              y: 0,
              z: from.z + left * Math.cos(yawAtHand + 45 * DEG),
            },
            undefined,
            RUN_END_MPS,
            false,
            'hard',
          ),
        ).toBe(true);
        control.step(DT);
        expect(
          Math.abs(Math.atan2(Math.sin(walker.yaw - yawAtHand), Math.cos(walker.yaw - yawAtHand))) /
            DEG,
        ).toBeGreaterThan(40);
        for (let i = 0; i < 11; i += 1) control.step(DT);
        expect(walker.group.position.distanceTo(from)).toBeLessThan(0.1);
        control.bridge.dispose();
      });

      it('a walk to a spot a game states as of a body under way (`start` "moving") is planned so: its facing is not stepped round at once, it turns as it goes; stated nothing, it turns on the spot first, as before', async () => {
        const DEG = Math.PI / 180;
        const stepped: number[] = [];
        const travelled: number[] = [];
        for (const start of [undefined, 'moving'] as const) {
          const made = await page(1, true, 'on', true, true);
          const walker = made.riders[0];
          for (let i = 0; i < 30; i += 1) made.step(DT);
          const from = walker.group.position.clone();
          const yaw = walker.yaw;
          // a spot 6 m off, 45 degrees off its facing, at the run's pace
          expect(
            made.bridge.walkTo?.(
              1,
              {
                x: from.x + 6 * Math.sin(yaw + 45 * DEG),
                y: 0,
                z: from.z + 6 * Math.cos(yaw + 45 * DEG),
              },
              undefined,
              RUN_END_MPS,
              false,
              undefined,
              start,
            ),
          ).toBe(true);
          made.step(DT);
          stepped.push(
            Math.abs(Math.atan2(Math.sin(walker.yaw - yaw), Math.cos(walker.yaw - yaw))) / DEG,
          );
          for (let i = 0; i < 11; i += 1) made.step(DT);
          travelled.push(walker.group.position.distanceTo(from));
          // and it is walked to its end either way: it arrives, nothing failed
          for (let i = 0; i < 900 && !walker.said.includes('arrived walk'); i += 1) made.step(DT);
          expect(walker.said).toContain('arrived walk');
          expect(walker.said.filter((said) => said.startsWith('failed'))).toEqual([]);
          made.bridge.dispose();
        }
        // stated nothing: as the walk asked at a stand above
        expect(stepped[0]).toBeGreaterThan(40);
        expect(travelled[0]).toBeLessThan(0.1);
        // stated "moving": no turn on the spot before it travels
        expect(stepped[1]).toBeLessThan(10);
      });

      for (const by of ['a walk to a spot', 'a stick'] as const)
        it(`up and running: ${by} at a WALK pace asked while the body rises does not change the get-up for the take that ends in a run: the take it has, hurried, left the frame the body is up`, async () => {
          const made = await page(1, true, 'on', true, true);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          const { getUp, way } = askedUpWithARun(made);
          const pace = 1.2;
          if (by === 'a stick')
            bridge.setState(
              1,
              'walk',
              { x: pace * Math.sin(way), y: 0, z: pace * Math.cos(way) },
              true,
            );
          else expect(bridge.walkTo?.(1, spotFrom(rider, way, 0, 12), undefined, pace)).toBe(true);
          expect(getUp.measures.take).toBe('up_from_back');
          expect(getUp.measures.switched).toBe(false);
          expect(getUp.measures.hurried).toBe(true);
          for (let i = 0; i < 600 && !rider.stood; i += 1) {
            if (by === 'a stick')
              bridge.setState(
                1,
                'walk',
                { x: pace * Math.sin(way), y: 0, z: pace * Math.cos(way) },
                true,
              );
            step(DT);
            expect(getUp.measures.take).toBe('up_from_back');
            expect(getUp.runs).toBe(false);
          }
          expect(rider.stood).toBe(true);
          // the frame it is up the move has the body: taken out of the rise, as before
          expect(getUp.state).toBe('handing');
          expect(getUp.measures.releasedSeconds).toBeGreaterThan(0);
          expect(getUp.measures.ranSeconds).toBe(-1);
          expect(getUp.measures.switched).toBe(false);
          bridge.dispose();
        });

      it('up and running: a walk at a run pace to a spot so near that even the first running step of the take that ends in a run would carry the body too far does not change the get-up: the take it has, hurried, left the frame the body is up', async () => {
        const made = await page(1, true, 'on', true, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        const { getUp, way } = askedUpWithARun(made);
        const first = getUp.set.clips[1].run?.footfalls[0];
        if (!first) throw new Error('no running step');
        // dead ahead of the run-off, a quarter of a metre beyond where the take's first
        // running step comes down (1.46 m): the room the take is given (the way to the spot
        // less what its run still travels in a stop) is under that step's travel + 0.3 m
        expect(first.travel).toBeGreaterThan(1);
        const spot = spotFrom(rider, way, 0, first.travel + 0.25);
        expect(bridge.walkTo?.(1, spot, undefined, RUN_END_MPS)).toBe(true);
        expect(getUp.measures.take).toBe('up_from_back');
        expect(getUp.measures.switched).toBe(false);
        expect(getUp.runs).toBe(false);
        expect(getUp.measures.hurried).toBe(true);
        for (let i = 0; i < 600 && !rider.stood; i += 1) {
          step(DT);
          expect(getUp.measures.take).toBe('up_from_back');
        }
        expect(rider.stood).toBe(true);
        expect(getUp.state).toBe('handing');
        expect(getUp.measures.releasedSeconds).toBeGreaterThan(0);
        expect(getUp.measures.ranSeconds).toBe(-1);
        bridge.dispose();
      });

      it('up and running: the room before a spot is counted from where the body LIES, not from where the page`s own object for it stands: a body thrown 3 m toward a spot that is too near it is never given the take that ends in a run, though the spot is far enough from the object; and one thrown 1.5 m away from a spot that is far enough from it is given that take, though the spot is too near the object', async () => {
        // (the way the take runs off for a body lying so, and its first running step: read
        // on a page that puts its object under the body)
        const probe = await page(1, true, 'on', true, true);
        const read = askedUpWithARun(probe);
        const way = read.way;
        const first = read.getUp.set.clips[1].run?.footfalls[0];
        if (!first) throw new Error('no running step');
        probe.bridge.dispose();
        // The spot dead ahead of the run-off, a quarter of a metre beyond where the take's
        // first running step comes down (1.71 m from the body: too near, as in the test
        // above). The page's object stands 3 m behind the body, where she stood before she
        // was thrown: 4.71 m from the spot, where there is room for the take's first step.
        {
          const made = await page(1, true, 'on', true, true);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          const { getUp } = askedUpWithARun(made, { way, back: 3 });
          expect(
            Math.hypot(rider.group.position.x - rider.lay.x, rider.group.position.z - rider.lay.z),
          ).toBeCloseTo(3, 6);
          const spot = spotFrom(rider, way, 0, first.travel + 0.25);
          expect(
            Math.hypot(spot.x - rider.group.position.x, spot.z - rider.group.position.z),
          ).toBeCloseTo(first.travel + 3.25, 6);
          expect(bridge.walkTo?.(1, spot, undefined, RUN_END_MPS)).toBe(true);
          expect(getUp.measures.take).toBe('up_from_back');
          expect(getUp.measures.switched).toBe(false);
          expect(getUp.runs).toBe(false);
          for (let i = 0; i < 600 && !rider.stood; i += 1) {
            step(DT);
            expect(getUp.measures.take).toBe('up_from_back');
          }
          expect(rider.stood).toBe(true);
          expect(getUp.measures.ranSeconds).toBe(-1);
          bridge.dispose();
        }
        // The other way round: the object 1.5 m AHEAD of the body (she was thrown back from
        // it), the spot 3.6 m from the body (room for the take's first running step, as in
        // the test below) and only 2.1 m from the object.
        {
          const made = await page(1, true, 'on', true, true);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          const { getUp } = askedUpWithARun(made, { way, back: -1.5 });
          const spot = spotFrom(rider, way, 0, 3.6);
          expect(
            Math.hypot(spot.x - rider.group.position.x, spot.z - rider.group.position.z),
          ).toBeCloseTo(2.1, 6);
          expect(bridge.walkTo?.(1, spot, undefined, RUN_END_MPS)).toBe(true);
          expect(getUp.measures.take).toBe('up_running');
          expect(getUp.measures.switched).toBe(true);
          expect(getUp.runs).toBe(true);
          for (let i = 0; i < 600 && getUp.state !== 'handing'; i += 1) step(DT);
          expect(getUp.state).toBe('handing');
          // (handed over at its first running step: the latest the room allows)
          expect(getUp.runOff[0]).toBe(first.foot);
          for (let i = 0; i < 900 && !rider.said.includes('arrived walk'); i += 1) step(DT);
          expect(rider.said).toContain('arrived walk');
          expect(
            Math.hypot(rider.group.position.x - spot.x, rider.group.position.z - spot.z),
          ).toBeLessThan(0.3);
          bridge.dispose();
        }
      });

      it('up and running: a walk at a run pace to a spot with room for the first running steps of the take that ends in a run but not for its last changes the get-up for it all the same, and the take is handed over EARLIER: at its latest running step there is room for, in step with that step`s foot, the entity having travelled less far', async () => {
        /** Per spot: seconds from the asking to the hand-over, and metres the entity had travelled then. */
        const ran: number[] = [];
        const gone: number[] = [];
        // dead ahead of the run-off: only the room differs. The take's running steps come
        // down 1.46, 2.51 and 3.56 m from where it lies (left, right, left), and its run's
        // quickest stop from 3.5 m/s travels about 1.3 m on this set: at 3.6 m there is room
        // for the first step alone, at 4.75 m for the second, at 12 m for all of it.
        for (const [far, at] of [
          [3.6, 0],
          [4.75, 1],
          [12, 2],
        ]) {
          const made = await page(1, true, 'on', true, true);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          const { getUp, way } = askedUpWithARun(made);
          const steps = getUp.set.clips[1].run?.footfalls ?? [];
          expect(steps.map((each) => each.foot)).toEqual([0, 1, 0]);
          const spot = spotFrom(rider, way, 0, far);
          expect(bridge.walkTo?.(1, spot, undefined, RUN_END_MPS)).toBe(true);
          expect(getUp.measures.take).toBe('up_running');
          expect(getUp.measures.switched).toBe(true);
          for (let i = 0; i < 600 && getUp.state !== 'handing'; i += 1) step(DT);
          expect(getUp.state).toBe('handing');
          expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
          // handed over a fifth of a second before THAT step: its foot, when, how fast
          expect(getUp.runOff[0]).toBe(steps[at].foot);
          expect(getUp.runOff[1]).toBeGreaterThan(0.15);
          expect(getUp.runOff[1]).toBeLessThanOrEqual(0.2 + 1e-6);
          expect(getUp.runOff[2]).toBe(steps[at].speed);
          ran.push(getUp.measures.ranSeconds);
          // (at `arrived` the entity has not come as far as that step: it is still to fall)
          const travelled = Math.hypot(
            rider.group.position.x - rider.lay.x,
            rider.group.position.z - rider.lay.z,
          );
          expect(travelled).toBeLessThan(steps[at].travel);
          if (at > 0) expect(travelled).toBeGreaterThan(steps[at - 1].travel - 0.75);
          gone.push(travelled);
          // and the walk kept, begun there, stops on the spot
          for (let i = 0; i < 900 && !rider.said.includes('arrived walk'); i += 1) step(DT);
          expect(rider.said).toContain('arrived walk');
          expect(
            Math.hypot(rider.group.position.x - spot.x, rider.group.position.z - spot.z),
          ).toBeLessThan(0.3);
          expect(made.harness.warnings).toEqual([]);
          bridge.dispose();
        }
        // one running step earlier is three tenths of a second sooner (the steps of the take
        // fall 0.3 s apart) and about a metre less far (0.80, 1.76 and 2.81 m here)
        expect(ran[1] - ran[0]).toBeCloseTo(0.3, 1);
        expect(ran[2] - ran[1]).toBeCloseTo(0.3, 1);
        expect(gone[1] - gone[0]).toBeGreaterThan(0.8);
        expect(gone[2] - gone[1]).toBeGreaterThan(0.8);
      });

      it('up and running: a stick at a run pace more than 75 degrees off the way the take that ends in a run runs off does not change the get-up; within 75 degrees it does (the take turned 30 degrees toward it, 45 left for its run to bend)', async () => {
        for (const degrees of [80, -80, 70, -70]) {
          const made = await page(1, true, 'on', true, true);
          const { bridge } = made;
          const { getUp, way } = askedUpWithARun(made);
          const toward = way + (degrees * Math.PI) / 180;
          const within = Math.abs(degrees) <= 75;
          // (the layer's own word for the body as it lies: no run can be made that way)
          expect(Number.isNaN(getUp.runWay({ toward }))).toBe(!within);
          bridge.setState(
            1,
            'run',
            { x: RUN_END_MPS * Math.sin(toward), y: 0, z: RUN_END_MPS * Math.cos(toward) },
            true,
          );
          expect(getUp.measures.take).toBe(within ? 'up_running' : 'up_from_back');
          expect(getUp.measures.switched).toBe(within);
          expect(getUp.runs).toBe(within);
          expect((getUp.measures.turned * 180) / Math.PI).toBeCloseTo(
            within ? Math.sign(degrees) * 30 : 0,
            3,
          );
          // (the old take, hurried, when the way is too far off)
          expect(getUp.measures.hurried).toBe(true);
          bridge.dispose();
        }
      });

      it('up and running: a walk at a run pace to a spot off the way the take that ends in a run runs off (38 degrees: 8 left after its turn) does not change the get-up when little room is left for its run to bend to the spot (3.9 m), and does when there is much (25 m); a spot more than 40 degrees off it never does', async () => {
        for (const [degrees, far, taken] of [
          [38, 3.9, false],
          [-38, 3.9, false],
          [38, 25, true],
          [-38, 25, true],
          [50, 25, false],
          [-50, 25, false],
          [150, 25, false],
          [-150, 25, false],
        ] as const) {
          const made = await page(1, true, 'on', true, true);
          const { bridge, riders } = made;
          const rider = riders[0];
          const { getUp, way } = askedUpWithARun(made);
          expect(
            bridge.walkTo?.(1, spotFrom(rider, way, degrees, far), undefined, RUN_END_MPS),
          ).toBe(true);
          expect(getUp.measures.take).toBe(taken ? 'up_running' : 'up_from_back');
          expect(getUp.measures.switched).toBe(taken);
          expect(getUp.runs).toBe(taken);
          // (taken: turned toward the spot on its way up by 30 degrees, the most it may be;
          // the 8 left are the run's to bend, which takes room; over 10 left: never)
          expect((getUp.measures.turned * 180) / Math.PI).toBeCloseTo(
            taken ? Math.sign(degrees) * 30 : 0,
            3,
          );
          // (the old take, hurried, when its run could not bend to the spot)
          expect(getUp.measures.hurried).toBe(true);
          bridge.dispose();
        }
      });

      it('with up and running switched off the take that ends in a run is never chosen: a walk at a run pace asked while the body rises is refused (`busy`) as before, a stick held changes nothing, and the old take plays to its last frame', async () => {
        const made = await page(1, true, 'on', false, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        const { getUp, way } = askedUpWithARun(made);
        const vx = RUN_END_MPS * Math.sin(way);
        const vz = RUN_END_MPS * Math.cos(way);
        expect(bridge.walkTo?.(1, spotFrom(rider, way, 0, 12), undefined, RUN_END_MPS)).toBe(false);
        expect(bridge.motionRefusal?.(1)).toBe('busy');
        let handedAt = -1;
        let recoveredAt = -1;
        for (let i = 0; i < 600 && getUp.state !== 'idle'; i += 1) {
          bridge.setState(1, 'run', { x: vx, y: 0, z: vz }, true);
          step(DT);
          expect(getUp.measures.take).toBe('up_from_back');
          expect(getUp.runs).toBe(false);
          expect(getUp.movable).toBe(false);
          if (recoveredAt < 0 && rider.stood) recoveredAt = i;
          if (handedAt < 0 && getUp.state === 'handing') handedAt = i;
        }
        expect(getUp.state).toBe('idle');
        expect(getUp.measures.switched).toBe(false);
        expect(getUp.measures.hurried).toBe(false);
        expect(getUp.measures.ranSeconds).toBe(-1);
        // `recovered` at the take's last frame, as with it off: 1.4 s of take, its clock starting slowly
        expect(recoveredAt).toBe(handedAt);
        expect(handedAt * DT).toBeGreaterThan(1.4);
        bridge.dispose();
      });

      it('up and running: a get-up nothing is asked of is never the take that ends in a run, though the set holds one for how the body lies', async () => {
        const made = await page(1, true, 'on', true, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        const { getUp, layer } = askedUpWithARun(made);
        let frames = 0;
        for (; frames < 600 && getUp.state !== 'idle'; frames += 1) {
          step(DT);
          expect(getUp.measures.take).toBe('up_from_back');
          expect(getUp.measures.style).toBe('ordinary');
          expect(getUp.runs).toBe(false);
          expect(getUp.settle).toBe(0);
        }
        expect(getUp.state).toBe('idle');
        expect(getUp.measures.switched).toBe(false);
        expect(getUp.measures.hurried).toBe(false);
        expect(getUp.measures.ranSeconds).toBe(-1);
        expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
        // it stands where it lay (the take that ends in a run would have carried it 3.4 m off)
        expect(rider.givenFar).toBeLessThan(0.5);
        expect(layer.speed).toBeLessThan(0.1);
        bridge.dispose();
      });

      it('up and running: `stopWalk` during a take that ends in a run gives the kept walk up; the take still hands the body over running, and its takes then stop it: it does not freeze, and no walk begins', async () => {
        const made = await page(1, true, 'on', true, true);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        const { getUp, layer, way } = askedUpWithARun(made);
        expect(
          bridge.walkTo?.(1, spotFrom(rider, way, 20, 12), undefined, RUN_END_MPS, false, 'hard'),
        ).toBe(true);
        expect(getUp.measures.take).toBe('up_running');
        for (let i = 0; i < 30; i += 1) step(DT);
        expect(getUp.active).toBe(true);
        // given up: there was one kept, and then there is none
        expect(bridge.stopWalk?.(1)).toBe(true);
        expect(bridge.stopWalk?.(1)).toBe(false);
        // the take is not changed back, and plays to its hand-over
        let frames = 30;
        for (; frames < 600 && getUp.state !== 'handing'; frames += 1) {
          stepCarried(made);
          expect(getUp.measures.take).toBe('up_running');
          expect(getUp.runs).toBe(true);
          expect(getUp.movable).toBe(false);
        }
        expect(getUp.state).toBe('handing');
        expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
        // (no walk begins at the hand-over: nothing states the kind of stop it was asked with)
        expect(layer.direction.stopStyle).toBeNull();
        bridge.jointOf(1, 'Hips', hipsSample);
        const handed = hipsSample.position.clone();
        const before = handed.clone();
        // ---- handed over RUNNING: the set's run has the body from the next frame and
        // plays on; nothing is asked of it, so its takes bring it to a stand
        let slowest = Infinity;
        let fastest = 0;
        for (let i = 0; i < 15; i += 1) {
          stepCarried(made);
          expect(layer.engaged).toBe(true);
          expect(layer.debug.take).toBe('run_ahead');
          bridge.jointOf(1, 'Hips', hipsSample);
          const hop = Math.hypot(
            hipsSample.position.x - before.x,
            hipsSample.position.z - before.z,
          );
          slowest = Math.min(slowest, hop);
          fastest = Math.max(fastest, hop);
          before.copy(hipsSample.position);
        }
        // a quarter of a second on it still travels every frame, and never faster than it ran
        expect(slowest).toBeGreaterThan(0.01);
        expect(fastest).toBeLessThan(RUN_END_MPS * DT * 1.5);
        expect(Math.hypot(before.x - handed.x, before.z - handed.z)).toBeGreaterThan(0.4);
        let standsAfter = -1;
        for (let i = 0; i < 300; i += 1) {
          stepCarried(made);
          if (standsAfter < 0 && layer.speed < 0.05) standsAfter = i;
        }
        // stopped by its takes: within a few seconds, a run's stop further on, the body on its group
        expect(standsAfter).toBeGreaterThan(0);
        bridge.jointOf(1, 'Hips', hipsSample);
        const ran = Math.hypot(hipsSample.position.x - handed.x, hipsSample.position.z - handed.z);
        expect(ran).toBeGreaterThan(0.8);
        expect(ran).toBeLessThan(5);
        expect(
          Math.hypot(
            hipsSample.position.x - rider.group.position.x,
            hipsSample.position.z - rider.group.position.z,
          ),
        ).toBeLessThan(0.1);
        expect(getUp.state).toBe('idle');
        expect(layer.direction.stopStyle).toBeNull();
        expect(rider.said.filter((said) => said.endsWith('walk'))).toEqual([]);
        expect(rider.said.filter((said) => said === 'recovered')).toHaveLength(1);
        expect(rider.toldMost).toBe(1);
        expect(made.harness.warnings).toEqual([]);
        bridge.dispose();
      });

      /**
       * The quick stand-up of these tests: it lies 0.15 s and rises over 0.4 s, up sooner
       * than {@link getUpTake} by half a second.
       *
       * @returns The take, as a set's file states it.
       */
      const quickSooner = (): Record<string, unknown> => getUpQuickTake('up_quick', 0.15, 0.4);
      /**
       * A quick take staged as the tracked set's spring is: it lies 0.9 s and rises over a
       * second, up LATER than the ordinary take.
       *
       * @returns The take, as a set's file states it.
       */
      const quickSlower = (): Record<string, unknown> => getUpQuickTake('up_spring', 0.9, 1);

      /**
       * A spot seen from where a rider lies, by a way in the world.
       *
       * @param rider The rider.
       * @param way The way to it, radians about +Y.
       * @param far Metres to it.
       * @returns The spot.
       */
      function spotBeside(rider: Rider, way: number, far: number): Vec3 {
        return {
          x: rider.lay.x + far * Math.sin(way),
          y: 0,
          z: rider.lay.z + far * Math.cos(way),
        };
      }

      it('up and running, the bike beside her: a walk to a spot 2 m away asked in the frame of the asking changes the get-up for the set`s quick stand-up when that is up sooner; `recovered` is said at ITS `up`, the kept walk begins that frame (never refused) and arrives; the body is up half a second sooner than on the same page without the quick take (0.40 s after the asking against 0.90 s)', async () => {
        /** Per page (with the quick take, without): seconds from the asking until the body is up. */
        const upAfter: number[] = [];
        let gain = 0;
        for (const withQuick of [true, false]) {
          const made = await page(1, true, 'on', true, false, withQuick ? [quickSooner()] : []);
          const { bridge, riders, step } = made;
          const rider = riders[0];
          floorAndAskUp(made, 30, 0.7);
          const getUp = bridge.entryOf(1)?.getUp;
          const layer = bridge.entryOf(1)?.motion;
          if (!getUp || !layer) throw new Error('no get-up');
          expect(getUp.measures.take).toBe('up_from_back');
          // 2 m to a side of where she lies, at the set's own walk, a hard stop
          const spot = spotBeside(rider, Math.PI / 2, 2);
          expect(bridge.walkTo?.(1, spot, undefined, 0, false, 'hard')).toBe(true);
          expect(getUp.measures.take).toBe(withQuick ? 'up_quick' : 'up_from_back');
          expect(getUp.measures.style).toBe(withQuick ? 'quick' : 'ordinary');
          expect(getUp.measures.switched).toBe(withQuick);
          expect(getUp.measures.hurried).toBe(true);
          expect(getUp.runs).toBe(false);
          if (withQuick) {
            gain = getUp.measures.quickGain;
            expect(gain).toBeGreaterThan(0.45);
          } else expect(getUp.measures.quickGain).toBe(0);
          let frames = 0;
          for (; frames < 600 && !rider.stood; frames += 1) {
            // kept: nothing begun, so no walk states a kind of stop yet
            expect(layer.direction.stopStyle).toBeNull();
            expect(bridge.motionRefusal?.(1)).toBe('busy');
            step(DT);
            expect(getUp.measures.take).toBe(withQuick ? 'up_quick' : 'up_from_back');
          }
          // `recovered`, at the take's own `up`, counted from the asking
          expect(rider.stood).toBe(true);
          expect(getUp.measures.upSeconds).toBeCloseTo(frames * DT, 6);
          // that frame the walk has the body, with the kind of stop it was asked with
          expect(getUp.state).toBe('handing');
          expect(getUp.measures.releasedSeconds).toBe(getUp.measures.upSeconds);
          expect(layer.direction.stopStyle).toBe('hard');
          expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
          upAfter.push(getUp.measures.upSeconds);
          // and it is walked to its end: it arrives by its spot, nothing failed, one point a frame
          for (let i = 0; i < 900 && !rider.said.includes('arrived walk'); i += 1) step(DT);
          expect(rider.said).toContain('arrived walk');
          expect(rider.said.filter((said) => said.startsWith('failed'))).toEqual([]);
          expect(rider.said.filter((said) => said === 'recovered')).toHaveLength(1);
          expect(
            Math.hypot(rider.group.position.x - spot.x, rider.group.position.z - spot.z),
          ).toBeLessThan(0.5);
          expect(rider.toldMost).toBe(1);
          expect(made.harness.warnings).toEqual([]);
          bridge.dispose();
        }
        // the seconds: up 0.40 s after the asking with the quick take, 0.90 s without
        expect(upAfter[0]).toBeCloseTo(0.4, 2);
        expect(upAfter[1]).toBeCloseTo(0.9, 2);
        expect(upAfter[1] - upAfter[0]).toBeGreaterThan(0.45);
        // (what the get-up reckoned at the change is what was then measured, within three frames)
        expect(Math.abs(gain - (upAfter[1] - upAfter[0]))).toBeLessThan(0.05);
      });

      for (const by of ['a walk to a spot', 'a stick'] as const)
        it(`up and running: ${by} at a run pace, far and straight ahead of the take that ends in a run: the run take wins, though the set holds a quick stand-up that is up sooner; the same asked 120 degrees off its run-off, where no run can be made: the quick stand-up`, async () => {
          for (const off of [0, 120]) {
            const made = await page(1, true, 'on', true, true, [quickSooner()]);
            const { bridge, riders, step } = made;
            const rider = riders[0];
            floorAndAskUp(made, 30, 0.7);
            const getUp = bridge.entryOf(1)?.getUp;
            if (!getUp) throw new Error('no get-up');
            expect(getUp.set.clips.map((clip) => `${clip.name}:${clip.style}`)).toEqual([
              'up_from_back:ordinary',
              'up_running:run',
              'up_quick:quick',
            ]);
            const way = getUp.runWay() + (off * Math.PI) / 180;
            const ask = (): void => {
              bridge.setState(
                1,
                'run',
                { x: RUN_END_MPS * Math.sin(way), y: 0, z: RUN_END_MPS * Math.cos(way) },
                true,
              );
            };
            if (by === 'a stick') ask();
            else
              expect(bridge.walkTo?.(1, spotBeside(rider, way, 16), undefined, RUN_END_MPS)).toBe(
                true,
              );
            const taken = off === 0 ? 'up_running' : 'up_quick';
            expect(getUp.measures.take).toBe(taken);
            expect(getUp.measures.switched).toBe(true);
            expect(getUp.runs).toBe(off === 0);
            if (off === 0) expect(getUp.measures.quickGain).toBe(0);
            else expect(getUp.measures.quickGain).toBeGreaterThan(0.45);
            // asked again every frame, it is never changed for the other on its way
            for (let i = 0; i < 600 && getUp.state !== 'handing'; i += 1) {
              if (by === 'a stick') ask();
              step(DT);
              expect(getUp.measures.take).toBe(taken);
            }
            expect(getUp.state).toBe('handing');
            if (off === 0) expect(getUp.measures.ranSeconds).toBeGreaterThan(0);
            else {
              // (left the frame the body is up, as any get-up a move waits for)
              expect(getUp.measures.ranSeconds).toBe(-1);
              expect(getUp.measures.releasedSeconds).toBe(getUp.measures.upSeconds);
            }
            bridge.dispose();
          }
        });

      it('up and running: a stick at a WALK pace asked while the body lies changes the get-up for the quick stand-up, not for the take that ends in a run; it is left the frame the body is up', async () => {
        const made = await page(1, true, 'on', true, true, [quickSooner()]);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        floorAndAskUp(made, 30, 0.7);
        const getUp = bridge.entryOf(1)?.getUp;
        if (!getUp) throw new Error('no get-up');
        const way = getUp.runWay();
        const pace = 1.2;
        const ask = (): void => {
          bridge.setState(
            1,
            'walk',
            { x: pace * Math.sin(way), y: 0, z: pace * Math.cos(way) },
            true,
          );
        };
        ask();
        expect(getUp.measures.take).toBe('up_quick');
        expect(getUp.measures.style).toBe('quick');
        expect(getUp.measures.switched).toBe(true);
        expect(getUp.measures.hurried).toBe(true);
        expect(getUp.runs).toBe(false);
        let frames = 0;
        for (; frames < 600 && !rider.stood; frames += 1) {
          ask();
          step(DT);
          expect(getUp.measures.take).toBe('up_quick');
          expect(getUp.runs).toBe(false);
        }
        expect(rider.stood).toBe(true);
        expect(getUp.state).toBe('handing');
        expect(getUp.measures.releasedSeconds).toBe(getUp.measures.upSeconds);
        expect(getUp.measures.upSeconds).toBeLessThan(0.6);
        expect(getUp.measures.ranSeconds).toBe(-1);
        expect(ofTheGetUp(rider)).toEqual(['started get-up', 'recovered', 'arrived get-up']);
        bridge.dispose();
      });

      it('up and running: a get-up nothing is asked of is the ordinary one, though the set holds a quick stand-up that is up sooner: every frame as on the same page without the quick take in its set', async () => {
        const rows: number[][] = [];
        for (const withQuick of [true, false]) {
          const made = await page(1, true, 'on', true, false, withQuick ? [quickSooner()] : []);
          const { bridge, riders, step } = made;
          floorAndAskUp(made, 30, 0.7);
          const getUp = bridge.entryOf(1)?.getUp;
          if (!getUp) throw new Error('no get-up');
          const row: number[] = [];
          for (let i = 0; i < 400; i += 1) {
            step(DT);
            if (getUp.state !== 'idle') {
              expect(getUp.measures.take).toBe('up_from_back');
              expect(getUp.measures.style).toBe('ordinary');
            }
            row.push(riders[0].group.position.x, riders[0].group.position.z, riders[0].yaw);
            for (const joint of ['Hips', 'Chest', 'Head', 'LeftHand', 'RightFoot']) {
              bridge.jointOf(1, joint, hipsSample);
              row.push(...hipsSample.position.toArray(), ...hipsSample.quaternion.toArray());
            }
          }
          expect(getUp.state).toBe('idle');
          expect(getUp.measures.switched).toBe(false);
          expect(getUp.measures.hurried).toBe(false);
          expect(getUp.measures.quickGain).toBe(0);
          rows.push(row);
          bridge.dispose();
        }
        expect(rows[0]).toEqual(rows[1]);
      });

      it('with up and running switched off the quick stand-up is never changed to: a walk asked while the body rises is refused (`busy`) as before, a stick held changes nothing, and the ordinary take plays to its last frame', async () => {
        const made = await page(1, true, 'on', false, false, [quickSooner()]);
        const { bridge, riders, step } = made;
        const rider = riders[0];
        floorAndAskUp(made, 30, 0.7);
        const getUp = bridge.entryOf(1)?.getUp;
        if (!getUp) throw new Error('no get-up');
        expect(bridge.walkTo?.(1, spotBeside(rider, Math.PI / 2, 2), undefined, 0)).toBe(false);
        expect(bridge.motionRefusal?.(1)).toBe('busy');
        let handedAt = -1;
        let recoveredAt = -1;
        for (let i = 0; i < 600 && getUp.state !== 'idle'; i += 1) {
          bridge.setState(1, 'walk', { x: 1.2, y: 0, z: 0 }, true);
          step(DT);
          expect(getUp.measures.take).toBe('up_from_back');
          expect(getUp.movable).toBe(false);
          if (recoveredAt < 0 && rider.stood) recoveredAt = i;
          if (handedAt < 0 && getUp.state === 'handing') handedAt = i;
        }
        expect(getUp.state).toBe('idle');
        expect(getUp.measures.switched).toBe(false);
        expect(getUp.measures.hurried).toBe(false);
        expect(getUp.measures.quickGain).toBe(0);
        // `recovered` at the take's last frame: 1.4 s of take, its clock starting slowly
        expect(recoveredAt).toBe(handedAt);
        expect(handedAt * DT).toBeGreaterThan(1.4);
        bridge.dispose();
      });

      for (const by of ['a walk to a spot 2 m away', 'a stick at a walk pace'] as const)
        it(`up and running, a set whose ONLY quick take is up later than the ordinary one (as the tracked set's spring is): with ${by} asked, the get-up is never changed and every frame is drawn exactly as when the get-up is never asked for a quick take at all (what the bridge did before)`, async () => {
          /** Per page: every frame's entity and joints. */
          const rows: number[][] = [];
          for (const asks of [true, false]) {
            const made = await page(1, true, 'on', true, false, [quickSlower()]);
            const { bridge, riders, step } = made;
            const rider = riders[0];
            floorAndAskUp(made, 30, 0.7);
            const getUp = bridge.entryOf(1)?.getUp;
            if (!getUp) throw new Error('no get-up');
            expect(getUp.set.clips.map((clip) => `${clip.name}:${clip.style}`)).toEqual([
              'up_from_back:ordinary',
              'up_spring:quick',
            ]);
            // (the spring is up later than the ordinary take, by its own frames)
            expect(getUp.set.clips[1].up).toBeGreaterThan(getUp.set.clips[0].up + 15);
            // What the get-up is asked: on the first page as the bridge asks it now, every
            // answer noted; on the second a quick take is never asked of it (the bridge before
            // this change asked for none: only for the take that ends in a run).
            const answers: boolean[] = [];
            const switchTo = getUp.switchTo.bind(getUp);
            getUp.switchTo = (style, way) => {
              if (style !== 'quick') return switchTo(style, way);
              if (!asks) return false;
              const answer = switchTo(style, way);
              answers.push(answer);
              return answer;
            };
            const stick = (): void => {
              bridge.setState(1, 'walk', { x: 1.2, y: 0, z: 0 }, true);
            };
            if (by === 'a stick at a walk pace') stick();
            else
              expect(
                bridge.walkTo?.(1, spotBeside(rider, Math.PI / 2, 2), undefined, 0, false, 'hard'),
              ).toBe(true);
            const row: number[] = [];
            for (let i = 0; i < 400; i += 1) {
              if (by === 'a stick at a walk pace') stick();
              step(DT);
              if (getUp.state !== 'idle') expect(getUp.measures.take).toBe('up_from_back');
              row.push(rider.group.position.x, rider.group.position.z, rider.yaw);
              for (const joint of [
                'Hips',
                'Chest',
                'Head',
                'LeftForeArm',
                'LeftHand',
                'RightHand',
                'LeftShin',
                'LeftFoot',
                'RightFoot',
                'RightToeBase',
              ]) {
                bridge.jointOf(1, joint, hipsSample);
                row.push(...hipsSample.position.toArray(), ...hipsSample.quaternion.toArray());
              }
            }
            expect(rider.stood).toBe(true);
            expect(getUp.state).toBe('idle');
            expect(getUp.measures.switched).toBe(false);
            expect(getUp.measures.hurried).toBe(true);
            expect(getUp.measures.quickGain).toBe(0);
            // (asked: at least once, and every answer was no)
            if (asks) {
              expect(answers.length).toBeGreaterThan(0);
              expect(answers).not.toContain(true);
            } else expect(answers).toEqual([]);
            rows.push(row);
            bridge.dispose();
          }
          expect(rows[0].length).toBe(400 * (3 + 10 * 7));
          expect(rows[0]).toEqual(rows[1]);
        });
    });
  });
});

describe("the fight layer (the fight kit's script door)", () => {
  const exported: FakeEntry = {
    id: 'char.fighter',
    type: 'character',
    src: '/fighter/character.json',
    rig: { backend: 'aosrig-splat', clips: ['../clips/shared.json'] },
  };
  const FIGHT = 'https://sets.test/fight-v1.motion.bin';
  // The pack is served by the engine's site and is not in the public repository.
  const packFile = fileURLToPath(new URL('../../../docs/public/sets/fight-v1.motion.bin', import.meta.url));
  const hasPack = existsSync(packFile);
  const packBytes = new Uint8Array(hasPack ? readFileSync(packFile) : []);
  const rex = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../animation/test/fixtures/fight-body-rex.json', import.meta.url)), 'utf8'),
  ) as { joints: { name: string; parent: number; pos: number[]; rot: number[] }[] };

  /** a seeded sequence, so the fight plays the same every run */
  function seeded(seed: number): () => number {
    let s = seed >>> 0 || 1;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /**
   * The studio skeleton fixture (every joint the pack moves) as a version 2 package would carry it, with one idle
   * clip, parsed by the real readers.
   *
   * @returns What the loader would hand the bridge as `bundle.soma`.
   */
  async function fightSoma(): Promise<unknown> {
    const { parseSomaClips, parseSomaSkeleton } = await import('@gameable/character');
    const identity = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    const world = rex.joints.map((j) => ({
      pos: new Vector3(j.pos[0], j.pos[1], j.pos[2]),
      rot: new Quaternion(j.rot[0], j.rot[1], j.rot[2], j.rot[3]),
    }));
    const joints = rex.joints.map((j, i) => {
      const w = world[i];
      if (j.parent < 0)
        return {
          name: j.name,
          parent: -1,
          local_position: [w.pos.x, w.pos.y, w.pos.z],
          local_rotation_xyzw: [w.rot.x, w.rot.y, w.rot.z, w.rot.w],
          inverse_bind_matrix_row_major: identity,
        };
      const p = world[j.parent];
      const inv = p.rot.clone().invert();
      const lp = w.pos.clone().sub(p.pos).applyQuaternion(inv);
      const lr = inv.clone().multiply(w.rot);
      return {
        name: j.name,
        parent: j.parent,
        local_position: [lp.x, lp.y, lp.z],
        local_rotation_xyzw: [lr.x, lr.y, lr.z, lr.w],
        inverse_bind_matrix_row_major: identity,
      };
    });
    const names = rex.joints.map((j) => j.name);
    const skeleton = parseSomaSkeleton({ format: 'aosrig-v2', floor_y: 0, ground_offset: 0, joints }, names);
    const still = [0, 0, 0, 1];
    const hipsY = world[names.indexOf('Hips')].pos.y;
    const clips = parseSomaClips(
      {
        format: 'soma-clips',
        version: 1,
        clips: [
          {
            name: 'idle',
            loop: true,
            fps: 30,
            frames: 3,
            speed: 0,
            locomotion: true,
            bones: { Head: [...still, ...still, ...still] },
            root: [0, hipsY, 0, 0, hipsY, 0, 0, hipsY, 0],
          },
        ],
      },
      skeleton,
    );
    return { skeleton, clips: clips.clips };
  }

  /**
   * A standing fighter request shared by the loading and pose checks.
   *
   * @returns The initial fight request.
   */
  function fightRequest() {
    return {
      x: 0,
      y: 0,
      z: 0,
      yaw: Math.PI / 2,
      base: { name: 'fight_idle_bounce', loop: true, fade: 10 },
      stance: 'stand' as const,
      guardUp: false,
      fists: '',
      mirrored: false,
      facing: 1,
      grounded: true,
      crouch: false,
      guard: 0,
      posture: true,
      look: null,
      lookWeight: 0,
      strike: null as null | { id: string; frame: number; speed: number; extra: number; aim: Vec3 | null; aimWeight: number },
      turning: 0,
      frozen: false,
      held: false,
      bounce: 0.5,
      target: 0,
      reach: 0,
      bulk: 1,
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
    };
  }

  it('fetches the shipped fight pack once on the first setFight, never before', async () => {
    const harness = makeEngine([exported]);
    const fetcher = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })));
    const bridge = await makeBridge(harness, { fetch: fetcher });
    await spawnSkinned(bridge, harness.scene);
    bridge.update(1 / 60);
    await settle();
    expect(bridge.fightSet?.()).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(bridge.setFight?.(1, null)).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(bridge.setFight?.(1, fightRequest())).toBe(false);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(FIGHT_MOTION_URL);
    await settle();
    bridge.setFight?.(1, fightRequest());
    expect(fetcher).toHaveBeenCalledTimes(1);
    bridge.dispose();
  });

  it('refuses setFight without fetching when fight is false', async () => {
    const harness = makeEngine([exported]);
    const fetcher = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })));
    const bridge = await makeBridge(harness, { fetch: fetcher, fight: false });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.setFight?.(1, fightRequest())).toBe(false);
    bridge.update(1 / 60);
    await settle();
    expect(bridge.fightOf?.(1)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    bridge.dispose();
  });

  it.skipIf(!hasPack)('drives a fighter from the pack: the base poses it, a strike reaches its aim, a fall puts it down and a get-up stands it, each said to the game', async () => {
    exportSoma = await fightSoma();
    const harness = makeEngine([exported]);
    const asked: string[] = [];
    const bridge = await makeBridge(harness, {
      fetch: (input) => {
        const url = input instanceof Request ? input.url : String(input);
        asked.push(url);
        return Promise.resolve(
          url === FIGHT
            ? new Response(packBytes.slice().buffer, { status: 200 })
            : new Response(null, { status: 404 }),
        );
      },
      fight: { set: FIGHT, random: seeded(7) },
    });
    // the entity turned to face +x, as the game turns a fighter facing +1 (yaw = facing * pi / 2)
    await spawnSkinned(bridge, harness.scene, {
      rotation: { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) },
    });
    const request = fightRequest();
    // the set is read on the first ask: refused until it is in
    let on = bridge.setFight?.(1, request) ?? false;
    for (let i = 0; i < 40 && !on; i += 1) {
      await settle();
      on = bridge.setFight?.(1, request) ?? false;
    }
    expect(on).toBe(true);
    expect(asked).toContain(FIGHT);
    /** one fixed step and one drawn frame */
    const tick = (): void => {
      bridge.setFight?.(1, request);
      bridge.update(1 / 60);
    };
    for (let i = 0; i < 30; i += 1) tick();
    const standing = bridge.fightOf?.(1);
    expect(standing).not.toBeNull();
    expect(standing?.ragdolled).toBe(false);
    expect(standing?.headY).toBeGreaterThan(1.3);
    const hips = liveBone(harness, 1, 'Hips');
    const hipsStanding = hips.position.y;
    expect(hipsStanding).toBeGreaterThan(0.7);
    // a jab: its hand reaches the aim on its hitting frames
    const hand = liveBone(harness, 1, 'LeftHand');
    const at = new Vector3();
    const aim = { x: 0.7, y: 1.45, z: 0 };
    let nearest = Infinity;
    for (let f = 0; f <= 20; f += 1) {
      request.strike = { id: 'jab', frame: f, speed: 1, extra: 0, aim, aimWeight: 1 };
      tick();
      hand.getWorldPosition(at);
      nearest = Math.min(nearest, Math.hypot(at.x - aim.x, at.y - aim.y, at.z - aim.z));
    }
    expect(nearest).toBeLessThan(0.25);
    request.strike = null;
    // a fall: the body goes down, the entity follows it, and the game is told
    bridge.clipEnds.length = 0;
    expect(bridge.fightFall?.(1, { x: 2.2, y: 2.6, z: 0 }, -3, 0, false)).toBe(true);
    let fell = false;
    for (let i = 0; i < 400 && !fell; i += 1) {
      tick();
      fell = bridge.clipEnds.some((e) => e.clip === 'motion' && e.motion?.name === 'down');
    }
    expect(fell).toBe(true);
    const downSaid = bridge.clipEnds.find((e) => e.motion?.name === 'down')?.motion;
    expect(downSaid?.kind).toBe('landed');
    expect(downSaid?.point[0]).toBeGreaterThan(0.3);
    expect(bridge.fightOf?.(1)?.down).toBe(true);
    expect(hips.position.y).toBeLessThan(hipsStanding * 0.6);
    const moved: number[][] = [];
    bridge.stepWalks?.(1 / 60, (entity, x, z, yaw) => moved.push([entity, x, z, yaw]));
    expect(moved).toHaveLength(1);
    expect(moved[0][1]).toBeGreaterThan(0.3);
    // the get-up: a take by how it lies, and the game is told when it is up
    bridge.clipEnds.length = 0;
    const rise = bridge.fightGetUp?.(1, false) ?? null;
    expect(rise).not.toBeNull();
    if (rise === null) return;
    expect(['springup', 'kipup', 'getup_back', 'getup_stomach']).toContain(rise.clip);
    request.facing = rise.facing;
    request.yaw = (rise.facing * Math.PI) / 2;
    request.grounded = false;
    let risen = '';
    for (let i = 0; i < rise.frames + 4 && risen === ''; i += 1) {
      tick();
      risen = bridge.clipEnds.find((e) => e.motion?.name === 'risen')?.motion?.name ?? '';
    }
    expect(risen).toBe('risen');
    const risenSaid = bridge.clipEnds.find((e) => e.motion?.name === 'risen')?.motion;
    expect(risenSaid?.kind).toBe('done');
    expect(Math.sign(Math.sin(risenSaid?.facing ?? 0))).toBe(rise.facing);
    request.grounded = true;
    for (let i = 0; i < 30; i += 1) tick();
    expect(bridge.fightOf?.(1)?.headY).toBeGreaterThan(1.3);
    // let go: the clips have the body again, and the next request starts afresh, standing
    expect(bridge.setFight?.(1, null)).toBe(true);
    bridge.update(1 / 60);
    expect(bridge.fightOf?.(1)).toBeNull();
    expect(bridge.setFight?.(1, request)).toBe(true);
    expect(bridge.fightOf?.(1)?.ragdolled).toBe(false);
    bridge.dispose();
  });

  it.skipIf(!hasPack)('two fighters: the set comes as its fight block, and a jab aimed at the other meets its head on a hitting frame', async () => {
    exportSoma = await fightSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, {
      fetch: (input) => {
        const url = input instanceof Request ? input.url : String(input);
        return Promise.resolve(
          url === FIGHT
            ? new Response(packBytes.slice().buffer, { status: 200 })
            : new Response(null, { status: 404 }),
        );
      },
      fight: { set: FIGHT, random: seeded(7) },
    });
    const turned = (facing: number) => ({ x: 0, y: Math.sin((facing * Math.PI) / 4), z: 0, w: Math.cos((facing * Math.PI) / 4) });
    await spawnSkinned(bridge, harness.scene, { entity: 1, position: { x: -0.45, y: 0, z: 0 }, rotation: turned(1) });
    await spawnSkinned(bridge, harness.scene, { entity: 2, position: { x: 0.45, y: 0, z: 0 }, rotation: turned(-1) });
    const requestFor = (x: number, facing: number, target: number) => ({
      x,
      y: 0,
      z: 0,
      yaw: (facing * Math.PI) / 2,
      base: { name: 'fight_idle_bounce', loop: true, fade: 10 },
      stance: 'stand' as const,
      guardUp: false,
      fists: '',
      mirrored: facing < 0,
      facing,
      grounded: true,
      crouch: false,
      guard: 0,
      posture: true,
      look: null,
      lookWeight: 0,
      strike: null as null | { id: string; frame: number; speed: number; extra: number; aim: Vec3 | null; aimWeight: number },
      turning: 0,
      frozen: false,
      held: false,
      bounce: 0.7,
      target,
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
    const ra = requestFor(-0.45, 1, 2);
    const rb = requestFor(0.45, -1, 1);
    let on = false;
    for (let i = 0; i < 40 && !on; i += 1) {
      await settle();
      on = (bridge.setFight?.(1, ra) ?? false) && (bridge.setFight?.(2, rb) ?? false);
    }
    expect(on).toBe(true);
    // the set, as the pack carries it: every strike's own numbers, for the game's rules
    const set = bridge.fightSet?.() ?? null;
    expect(set?.name).toBeTruthy();
    const block = JSON.parse(set?.json ?? '{}') as { strikes?: { id: string; push: number; hitstun: number }[] };
    expect(block.strikes?.length).toBeGreaterThan(40);
    expect(block.strikes?.find((s) => s.id === 'jab')?.push).toBeGreaterThan(0);
    const tick = (): void => {
      bridge.setFight?.(1, ra);
      bridge.setFight?.(2, rb);
      bridge.update(1 / 60);
    };
    for (let i = 0; i < 30; i += 1) tick();
    const out = { zone: -1, x: 0, y: 0, z: 0, leg: 0 };
    expect(bridge.fightContact?.(1, 2, out)).toBe(false);
    // a jab aimed at the other: no aim of its own, the host finds the head; the contact on a hitting frame
    let contactAt = -1;
    for (let f = 0; f <= 20; f += 1) {
      ra.strike = { id: 'jab', frame: f, speed: 1, extra: 0, aim: null, aimWeight: 1 };
      tick();
      if (contactAt < 0 && (bridge.fightContact?.(1, 2, out) ?? false)) contactAt = f;
    }
    expect(contactAt).toBeGreaterThanOrEqual(5);
    expect(contactAt).toBeLessThan(7);
    expect(out.zone).toBe(0);
    expect(out.y).toBeGreaterThan(1.3);
    expect([1, -1]).toContain(out.leg);
    expect(bridge.fightOf?.(1)?.pose.local.length).toBeGreaterThan(20);
    bridge.dispose();
  });

  it('keeps fight hit and state unavailable when fighting is disabled', async () => {
    exportSoma = await fightSoma();
    const harness = makeEngine([exported]);
    const bridge = await makeBridge(harness, { fight: false });
    await spawnSkinned(bridge, harness.scene);
    expect(bridge.setFight?.(1, null)).toBe(true);
    expect(bridge.fightOf?.(1)).toBeNull();
    expect(bridge.fightHit?.(1, { zone: 0, k: 1, side: 1, rising: false, leg: 1, dir: -1, turn: 0, reaction: null, stagger: null, blocked: false, throws: false })).toBe(false);
    bridge.dispose();
  });
});
