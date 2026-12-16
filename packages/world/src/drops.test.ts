import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import type { PhysicsWorld } from '@gameable/physics-jolt';

import {
  blendedByVertexAlpha,
  countTriangles,
  halfMetreCell,
  opaqueCells,
  placeCopies,
  placeInCells,
  rockShapes,
  TiledCollision,
  turnPiece,
} from './drops.js';

/** A physics world that only records the bodies it is given. */
function fakePhysics(): PhysicsWorld & {
  added: { id: number; shape: string; position: readonly number[] }[];
} {
  const added: { id: number; shape: string; position: readonly number[] }[] = [];
  return {
    added,
    addBody(body: { id: number; shape: string; position: readonly number[] }) {
      added.push({ id: body.id, shape: body.shape, position: body.position });
    },
  } as unknown as PhysicsWorld & { added: typeof added };
}

/** A flat square at height y over x0..x1, z0..z1, two triangles, with a vertex colour whose alpha is `alpha`. */
function square(x0: number, z0: number, x1: number, z1: number, y: number, alpha = 1): Mesh {
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new Float32BufferAttribute(
      [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1],
      3,
    ),
  );
  const colours: number[] = [];
  for (let i = 0; i < 6; i += 1) colours.push(1, 1, 1, alpha);
  g.setAttribute('color', new Float32BufferAttribute(colours, 4));
  return new Mesh(g, new MeshStandardMaterial());
}

describe('a painted piece', () => {
  it('is drawn blended by its vertex alpha, counts its triangles, and tells where it is opaque', () => {
    const piece = new Group();
    piece.add(square(0, 0, 2, 2, 0, 1), square(10, 10, 12, 12, 0, 0.2));
    expect(blendedByVertexAlpha(piece)).toBe(2);
    expect((piece.children[0] as Mesh).material).toMatchObject({
      vertexColors: true,
      transparent: true,
    });
    expect(countTriangles(piece)).toBe(4);
    const cells = opaqueCells(piece);
    expect(cells.has(halfMetreCell(0, 0))).toBe(true);
    expect(cells.has(halfMetreCell(2, 2))).toBe(true);
    expect(cells.has(halfMetreCell(10, 10))).toBe(false);
  });

  it('turns a piece of a model about a vertical line', () => {
    const model = new Group();
    const leaf = new Mesh(new BoxGeometry(2, 1, 0.2), new MeshStandardMaterial());
    leaf.position.set(1, 0.5, 0);
    model.add(leaf);
    model.updateMatrixWorld(true);
    const turned = turnPiece(model, [0, 2.1, 0, 1, -0.2, 0.2], [0, 0], 90);
    expect(turned).toEqual({ meshes: 1, vertices: 24 });
    const pos = leaf.geometry.getAttribute('position');
    const v = new Vector3();
    let maxZ = -Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(leaf.matrixWorld);
      maxZ = Math.max(maxZ, v.z);
      maxX = Math.max(maxX, v.x);
    }
    // Hinged at the origin and turned a right angle: it now lies along z, within a hair of x 0.
    expect(maxZ).toBeCloseTo(2, 5);
    expect(maxX).toBeCloseTo(0.1, 5);
  });
});

describe('TiledCollision', () => {
  it('cuts shapes into tiles, leaves out what is above the ceiling and in a cut, and builds a few a frame', () => {
    const physics = fakePhysics();
    let next = 100;
    const tiles = new TiledCollision(physics, {
      tile: 10,
      perFrame: 1,
      layer: 2,
      bodyFrom: () => next++,
      cuts: [{ x: [14, 16], y: [-1, 1], z: [14, 16] }],
    });
    const ground = new Group();
    ground.add(square(0, 0, 20, 20, 0));
    const roof = new Group();
    roof.add(square(0, 0, 5, 5, 20));
    const cut = new Group();
    cut.add(square(14.5, 14.5, 15.5, 15.5, 0));
    const made: number[] = [];
    tiles.read(
      [
        { root: ground, name: 'ground' },
        { root: roof, ceiling: 12, name: 'roof' },
        { root: cut, name: 'cut' },
      ],
      (positions, indices) => {
        made.push(indices.length / 3);
        return { positions, indices };
      },
    );
    // The ground's two big triangles land in the tiles of their middles: two tiles; the roof is above the ceiling; the cut is out.
    expect(tiles.info).toMatchObject({ tiles: 2, triangles: 2, aboveCeiling: 2, cut: 2 });
    expect(tiles.info.byShape).toEqual({ ground: 2, roof: 0, cut: 0 });
    expect(tiles.solid).toBe(false);
    // (one tile a frame, and more while the frame's 2 ms allow: two small tiles may go in at once)
    let frames = 0;
    while (!tiles.frame()) frames += 1;
    expect(frames).toBeLessThanOrEqual(1);
    expect(tiles.solid).toBe(true);
    expect(physics.added.map((b) => b.id)).toEqual([100, 101]);
    expect(physics.added[0]).toMatchObject({ shape: 'mesh' });
    expect(tiles.bodies).toEqual([100, 101]);
    expect(tiles.frame()).toBe(false);
    expect(made).toEqual([1, 1]);
  });
});

describe('the placements', () => {
  it('copies a model to each placement with a round body under it', () => {
    const model = new Group();
    model.add(new Mesh(new BoxGeometry(1, 4, 1), new MeshStandardMaterial()));
    (model.children[0] as Mesh).position.y = 2;
    const into = new Group();
    const physics = fakePhysics();
    let next = 500;
    const placed = placeCopies(
      model,
      [
        { file: 'urn.glb', at: [10, 0, 5], yaw: 90 },
        { file: 'urn.glb', at: [20, 0, 5], scale: 0.1 },
      ],
      into,
      {
        physics,
        layer: 1,
        bodyFrom: () => next++,
        name: 'v1:urn',
      },
    );
    expect(placed.copies).toBe(2);
    // The tiny copy gets no body (its round under 0.2 m).
    expect(placed.bodies).toEqual([500]);
    // (the round's half height is the geometry's own: 4 m tall, half 2, but measured from the geometry's middle: max y 2, half 1)
    expect(physics.added[0]).toMatchObject({ shape: 'cylinder', position: [10, 1, 5] });
    expect(into.children).toHaveLength(2);
    expect(into.children[0].name).toBe('v1:urn');
    expect(into.children[0].rotation.y).toBeCloseTo(Math.PI / 2, 5);
  });

  it('draws instanced placements by cell, where the ground allows, at its height', () => {
    const model = new Group();
    model.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
    const into = new Group();
    const placements = [
      { file: 'tree.glb', at: [1, 0, 1] as [number, number, number] },
      { file: 'tree.glb', at: [2, 0, 2] as [number, number, number] },
      { file: 'tree.glb', at: [45, 0, 1] as [number, number, number] },
      { file: 'tree.glb', at: [-5, 0, 1] as [number, number, number] },
    ];
    const result = placeInCells(model, placements, into, {
      cell: 40,
      standable: (x) => x >= 0,
      ground: () => 3,
      name: 'trees',
    });
    expect(result).toEqual({ placed: 3, dropped: 1, meshes: 2 });
    expect(into.children.map((c) => c.name).sort()).toEqual(['trees:0:0', 'trees:1:0']);
  });
});

describe('the rocks', () => {
  it('make six shapes with normals', () => {
    const shapes = rockShapes();
    expect(shapes).toHaveLength(6);
    expect(shapes[0].getAttribute('normal').count).toBe(shapes[0].getAttribute('position').count);
    expect(rockShapes(5)[1].getAttribute('position').getX(3)).toBe(
      shapes[1].getAttribute('position').getX(3),
    );
  });
});
