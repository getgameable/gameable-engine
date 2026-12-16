import { pauseFor } from '@gameable/core';
import { vi } from 'vitest';
import { SceneGraph, TransformStore } from '@gameable/core';
import type { Engine } from '@gameable/core';
import { createGuest, defineGame, prefab } from '@gameable/sdk';
import { createGameConfig, createMockHost } from '@gameable/test-harness';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  type Object3D,
} from 'three/webgpu';

import type { EditorControls, EditorHost } from './editor';

const Box = prefab({ asset: 'box' });

/** A level with a door the page draws, a start it does not, and one actor from code. */
const game = defineGame({
  level: {
    format: 1,
    place: 'env.arena',
    actors: [
      { class: 'Door', name: 'exit', position: [0, 0, 0], yaw: 90 },
      { class: 'PlayerStart', position: [3, 0, 0] },
    ],
  },
  init(ctx) {
    ctx.spawn(Box, { x: 6, y: 0, z: 0 });
  },
});

/** Fake controls that remember what they were told. */
export function fakeControls(): EditorControls & {
  listeners: Map<string, (event: { value?: unknown }) => void>;
} {
  const listeners = new Map<string, (event: { value?: unknown }) => void>();
  const helper = new Group();
  let object: Object3D | undefined;
  return {
    listeners,
    gizmo: {
      attach: (o) => {
        object = o;
      },
      detach: () => {
        object = undefined;
      },
      setMode: vi.fn(),
      setTranslationSnap: vi.fn(),
      setRotationSnap: vi.fn(),
      setScaleSnap: vi.fn(),
      getHelper: () => helper,
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      dispose: vi.fn(),
      get object() {
        return object;
      },
      axis: null,
      dragging: false,
    },
    orbit: { enabled: true, target: new Vector3(), update: vi.fn(), dispose: vi.fn() },
  };
}

/**
 * A page around a running guest: a scene with a mesh per drawn entity, a camera over it, and a
 * fake adapter whose writes are spied.
 *
 * @param options Whether to draw one of the door's components too.
 * @param options.component A metre to the root's +X when true.
 * @param options.unplaced Leave the door with no object and no transform, as right after a load.
 * @returns The host, its spies and the controls it makes.
 */
export function page(options: { component?: boolean; unplaced?: boolean } = {}): {
  host: EditorHost;
  controls: ReturnType<typeof fakeControls>;
  writes: ReturnType<typeof vi.fn>;
  bodies: ReturnType<typeof vi.fn>;
  input: {
    suspend: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    suspended?: boolean;
  };
  time: { timeScale: number };
  meshes: Map<number, Mesh>;
  guest: ReturnType<typeof createGuest>;
  /** The door's drawn component entity, when `component` was asked for. */
  part: number;
  /** The door's root entity. */
  doorEntity: number;
  transforms: TransformStore;
} {
  const guest = createGuest(createMockHost({ assets: ['box'] }), game);
  guest.init(createGameConfig());
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.1, 1000);
  camera.position.set(0, 5, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const graph = new SceneGraph(scene);
  const transforms = new TransformStore(64);
  const meshes = new Map<number, Mesh>();
  // Draw the door's root (entity from the snapshot rows) and the code box.
  const rows = (
    JSON.parse(
      new TextDecoder().decode(
        guest
          .snapshot()
          .subarray(16, 16 + new DataView(guest.snapshot().buffer).getUint32(12, true)),
      ),
    ) as {
      user: {
        actors: { rows: { entity: number; name: string; components: Record<string, number> }[] };
      };
    }
  ).user.actors.rows;
  const door = rows.find((r) => r.name === 'exit');
  if (!door) throw new Error('no door');
  const part = Object.values(door.components).find((e) => e !== door.entity) ?? 0;
  const drawn: [number, number][] = [[rows[rows.length - 1].entity + 1, 6]];
  if (!options.unplaced) drawn.unshift([door.entity, 0]);
  if (options.component) drawn.push([part, 1]);
  for (const [entity, x] of drawn) {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    mesh.position.set(x, 0, 0);
    // The door faces +X (yaw 90), as the guest spawned it.
    if (entity === door.entity) {
      mesh.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2);
      transforms.setQuaternion(entity, 0, Math.SQRT1_2, 0, Math.SQRT1_2);
    }
    graph.spawn(entity, mesh);
    transforms.setPosition(entity, x, 0, 0);
    transforms.snap(entity);
    meshes.set(entity, mesh);
  }
  const time = { timeScale: 1 };
  const writes = vi.fn();
  const bodies = vi.fn();
  const input: {
    suspend: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    suspended?: boolean;
  } = {
    suspend: vi.fn(),
    resume: vi.fn(),
  };
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  const controls = fakeControls();
  const engine = {
    scene,
    camera,
    graph,
    renderer: { domElement: canvas },
    ctx: { time },
  } as unknown as Engine;
  const host: EditorHost = {
    engine,
    adapter: {
      transforms,
      setTransformFromHost: writes,
      bodyOfEntity: (entity) => (entity === door.entity ? 7 : undefined),
      entityOfBody: () => 0,
      setBodyTransform: bodies,
    },
    physics: null,
    input: input as unknown as EditorHost['input'],
    snapshot: () => guest.snapshot(),
    pause: pauseFor(time),
    controls: () => Promise.resolve(controls),
  };
  return {
    host,
    controls,
    writes,
    bodies,
    input,
    time,
    meshes,
    guest,
    part,
    doorEntity: door.entity,
    transforms,
  };
}
