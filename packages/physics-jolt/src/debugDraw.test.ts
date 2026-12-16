import * as three from 'three/webgpu';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDebugDraw, type DebugDraw } from './debugDraw.js';
import { loadJolt, type JoltModule } from './jolt.js';
import { meshShapeFromGeometry } from './mesh.js';
import { createPhysicsWorld, type BodyArgs, type PhysicsWorld } from './world.js';

const body: Omit<BodyArgs, 'id' | 'shape'> = {
  kind: 'static',
  dims: [1, 1, 1],
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  mass: 0,
  layer: 1,
  mask: 0xffff,
  friction: 0.5,
  restitution: 0,
};

// Mesh importers bake their asset transforms into body-local vertices.
const points = new Float32Array([2, 3, 4, 4, 3, 4, 2, 5, 5]);
const indices = new Uint32Array([0, 1, 2, 0, 0, 1]);

let jolt: JoltModule;
let world: PhysicsWorld;
let debug: DebugDraw;
let scene: three.Scene;

beforeAll(async () => {
  jolt = await loadJolt();
}, 60_000);

beforeEach(() => {
  world = createPhysicsWorld(jolt);
  debug = createDebugDraw(world, three);
  scene = new three.Scene();
  debug.attach(scene);
});

afterEach(() => {
  debug.dispose();
  world.dispose();
});

function sceneLines(target: three.Scene): three.LineSegments[] {
  return target.children.filter(
    (child): child is three.LineSegments => child instanceof three.LineSegments,
  );
}

describe('collider debug draw', () => {
  it('draws cooked triangle edges in the Jolt body pose and keeps their buffer across pose updates', () => {
    world.addBody({
      ...body,
      id: 1,
      shape: 'mesh',
      points,
      indices,
      position: [10, 20, 30],
      rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
    });
    debug.update();

    const mesh = sceneLines(scene).find((lines) => lines.geometry.index !== null);
    if (mesh === undefined) throw new Error('mesh lines are missing');
    const geometry = mesh.geometry;
    const vertices = geometry.getAttribute('position');
    if (!(vertices instanceof three.BufferAttribute)) throw new Error('mesh positions are missing');
    // The degenerate input triangle was removed by Jolt. A bounds box has
    // twelve edges and cannot describe this tilted triangle.
    expect(vertices.count).toBe(3);
    expect(geometry.index?.count).toBe(6);
    expect(
      sceneLines(scene)
        .find((lines) => lines.geometry.index === null)
        ?.geometry.getAttribute('position').count,
    ).toBe(0);
    expect(mesh.material).toHaveProperty('depthTest', true);

    const expected = [
      [7, 22, 34],
      [7, 24, 34],
      [5, 22, 35],
    ];
    const ends = new three.Vector3();
    const edgeEndpoints = Array.from(geometry.index?.array ?? []).map((index) =>
      mesh
        .localToWorld(ends.fromBufferAttribute(vertices, index))
        .toArray()
        .map((n) => Math.round(n * 1000) / 1000),
    );
    expect(edgeEndpoints).toEqual(expect.arrayContaining(expected));
    expect(edgeEndpoints.filter((endpoint) => endpoint[0] === 5)).toHaveLength(2);
    const hit = world.raycast([6.5, 22.5, 40], [0, 0, -1], 10, body.mask);
    expect(hit?.body).toBe(1);
    expect(hit?.pz).toBeCloseTo(34.25);

    const version = vertices.version;
    const revision = world.revision;
    world.setTransform(1, [-4, 8, 1], body.rotation);
    debug.update();
    expect(world.revision).toBe(revision);
    expect(mesh.position.toArray()).toEqual([-4, 8, 1]);
    expect(mesh.quaternion.toArray()).toEqual(body.rotation);
    expect(mesh.geometry).toBe(geometry);
    expect(vertices.version).toBe(version);
  });

  it('shares a prebuilt mesh buffer, preserves companion fallback and frees resources on removal and toggle', () => {
    const shape = meshShapeFromGeometry(jolt, points, indices);
    try {
      world.addBody({ ...body, id: 1, shape: 'mesh', geometry: shape });
      world.addBody({ ...body, id: 2, shape: 'mesh', geometry: shape, position: [20, 0, 0] });
    } finally {
      shape.Release();
    }
    world.addBody({ ...body, id: 3, shape: 'box', overlapMask: 2 });
    debug.update();

    const meshes = sceneLines(scene).filter((lines) => lines.geometry.index !== null);
    expect(meshes).toHaveLength(2);
    const [first, second] = meshes;
    expect(first.geometry).toBe(second.geometry);
    const disposeMesh = vi.spyOn(first.geometry, 'dispose');
    const fallback = sceneLines(scene).find((lines) => lines.geometry.index === null);
    expect(fallback?.geometry.getAttribute('position').count).toBe(24);

    world.removeBody(1);
    debug.update();
    expect(first.parent).toBeNull();
    expect(second.parent).toBe(scene);
    expect(disposeMesh).not.toHaveBeenCalled();

    const nextScene = new three.Scene();
    debug.attach(nextScene);
    debug.update();
    expect(scene.children).toHaveLength(0);
    expect(second.parent).toBe(nextScene);

    world.removeBody(2);
    debug.update();
    expect(second.parent).toBeNull();
    expect(disposeMesh).toHaveBeenCalledTimes(1);

    world.addBody({ ...body, id: 2, shape: 'mesh', points, indices });
    debug.update();
    const toggledMesh = sceneLines(nextScene).find((lines) => lines.geometry.index !== null);
    if (toggledMesh === undefined) throw new Error('mesh lines are missing before toggle');
    const disposeToggledMesh = vi.spyOn(toggledMesh.geometry, 'dispose');
    const disposeFallback = vi.spyOn(sceneLines(nextScene)[0].geometry, 'dispose');
    debug.detach();
    debug.update();
    expect(nextScene.children).toHaveLength(0);
    expect(disposeToggledMesh).toHaveBeenCalledTimes(1);
    expect(disposeFallback).toHaveBeenCalledTimes(1);
    debug.attach(nextScene);
    debug.update();
    expect(sceneLines(nextScene)).toHaveLength(2);
    debug.dispose();
    expect(nextScene.children).toHaveLength(0);
  });
});
