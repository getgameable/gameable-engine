import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  bladeShape,
  CellLayer,
  GroundMap,
  seeded,
  stoneShape,
  type GroundMapOptions,
} from './groundCover.js';

/** A flat mesh over a box on the ground at height `y`, two triangles, named. */
function slab(name: string, x0: number, z0: number, x1: number, z1: number, y: number): Mesh {
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new Float32BufferAttribute(
      [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1],
      3,
    ),
  );
  const m = new Mesh(g, new MeshBasicMaterial());
  m.name = name;
  return m;
}

const KINDS = { lawn: 1, road: 2 };
const OPTIONS: GroundMapOptions = {
  minX: -10,
  minZ: -10,
  width: 20,
  depth: 20,
  kindOf: (mesh) => (mesh.name === 'lawn' ? KINDS.lawn : mesh.name === 'road' ? KINDS.road : 0),
  standsOn: (kind) => kind === KINDS.lawn,
  edgeReach: 4,
};

describe('CellLayer', () => {
  it('lays the window round a point nearest first, a few cells a frame, each cell always the same', () => {
    const laid: { cx: number; cz: number; base: number; first: number }[] = [];
    const layer = new CellLayer(
      { cell: 2, window: 3, perCell: 4, perFrame: 2 },
      bladeShape(),
      new MeshBasicMaterial(),
      { aRoot: 4 },
      'test',
    );
    const lay = (base: number, count: number, cx: number, cz: number, rnd: () => number): void => {
      expect(count).toBe(4);
      laid.push({ cx, cz, base, first: rnd() });
    };
    layer.frame({ x: 1, y: 0, z: 1 }, lay);
    expect(laid).toHaveLength(2);
    // The centre cell first (0, 0), then a neighbour.
    expect(laid[0]).toMatchObject({ cx: 0, cz: 0 });
    expect(Math.abs(laid[1].cx) + Math.abs(laid[1].cz)).toBe(1);
    for (let i = 0; i < 5; i += 1) layer.frame({ x: 1, y: 0, z: 1 }, lay);
    expect(laid).toHaveLength(9);
    expect(layer.info()).toMatchObject({ cells: 9, queued: 0, laid: 9 });
    // Moved two cells over: two columns leave, six new cells queue and are laid over three frames; the kept column is not laid again.
    const before = laid.length;
    for (let i = 0; i < 3; i += 1) layer.frame({ x: 5, y: 0, z: 1 }, lay);
    expect(laid.length - before).toBe(6);
    expect(layer.info().cells).toBe(9);
    // Back again: the cell (0, 0) is laid with the same random as the first time.
    for (let i = 0; i < 3; i += 1) layer.frame({ x: 1, y: 0, z: 1 }, lay);
    const again = laid.filter((l) => l.cx === 0 && l.cz === 0);
    expect(again).toHaveLength(2);
    expect(again[1].first).toBe(again[0].first);
    // The arrays are the layer's: 9 slots of 4 instances of 4 numbers.
    expect(layer.arrays.aRoot).toHaveLength(9 * 4 * 4);
  });

  it('gives the same numbers for the same seed', () => {
    const a = seeded(42);
    const b = seeded(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(seeded(43)()).not.toBe(seeded(42)());
  });
});

describe('GroundMap', () => {
  it('reads kinds and heights from the meshes, a higher kind over a lower, and the distance from a route', () => {
    const scene = new Group();
    scene.add(slab('lawn', -10, -10, 10, 10, 0.5));
    scene.add(slab('road', -1, -10, 1, 10, 0.6));
    scene.add(slab('wall', 3, 3, 4, 4, 2));
    scene.updateMatrixWorld(true);
    const map = new GroundMap(OPTIONS);
    map.build(scene, [
      {
        samples: [
          { x: 0, z: -10, width: 2 },
          { x: 0, z: 0, width: 2 },
          { x: 0, z: 10, width: 2 },
        ],
      },
    ]);
    expect(map.w).toBe(20);
    expect(map.kind[map.index(-5, -5)]).toBe(KINDS.lawn);
    expect(map.height[map.index(-5, -5)]).toBeCloseTo(0.5, 5);
    expect(map.kind[map.index(0.2, 0.2)]).toBe(KINDS.road);
    expect(map.kind[map.index(3.5, 3.5)]).toBe(KINDS.lawn);
    expect(map.index(50, 0)).toBe(-1);
    // Quarter metres from the road's edge (half width 1): a cell 2.5 m out is 1.5 m from the edge.
    expect(map.edge[map.index(2.5, -9.5)]).toBe(6);
    expect(map.edge[map.index(8.5, 0.5)]).toBe(255);
    expect(map.built.meshes).toBe(2);
    expect(map.built.kinds[KINDS.lawn]).toBeGreaterThan(300);
    // The noises are drawn where cover stands.
    expect(map.noise[map.index(-5, -5)]).toBeGreaterThan(0);
    expect(map.noise[map.index(0.2, 0.2)]).toBe(0);
  });
});

describe('the shapes', () => {
  it('make a blade strip and a stone with the sphere normals', () => {
    const blade = bladeShape();
    expect(blade.getAttribute('position').count).toBe(10);
    expect(blade.index?.count).toBe(24);
    const stone = stoneShape(0);
    expect(stone.getAttribute('position').count).toBe(60);
    expect(stone.getAttribute('normal').count).toBe(60);
  });
});
