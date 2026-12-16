import {
  BODY_STRIDE,
  createPhysicsWorld,
  loadJolt,
  meshShapeFromGeometry,
  type PhysicsWorld,
  type CharacterStepMotion,
} from '@gameable/physics-jolt';
import { describe, expect, it, vi } from 'vitest';

import {
  addHeldCharacters,
  COLLISION_PIECES,
  createCollisionPieces,
  cutCollision,
  heldCharacterSpots,
  readCollisionFile,
  type CollisionPiecesLoader,
  type FetchedCollision,
} from './collision-pieces';
import { readWorld } from './format';

/**
 * Level ground as a grid of squares, every triangle with three points of its own (as the maker
 * writes a joined world's collision): `cell` metres a square.
 *
 * @param x0 Where it starts along x.
 * @param x1 Where it ends.
 * @param z0 Where it starts along z.
 * @param z1 Where it ends.
 * @param cell A square's side.
 * @param height Its height at a spot.
 * @returns Points and triangles.
 */
function ground(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  cell: number,
  height: (x: number, z: number) => number = () => 0,
): { positions: Float32Array; indices: Uint32Array } {
  const p: number[] = [];
  for (let x = x0; x < x1; x += cell) {
    for (let z = z0; z < z1; z += cell) {
      const a = [x, height(x, z), z];
      const b = [x + cell, height(x + cell, z), z];
      const c = [x + cell, height(x + cell, z + cell), z + cell];
      const d = [x, height(x, z + cell), z + cell];
      // (counter-clockwise seen from above: the faces look up)
      p.push(...a, ...d, ...c, ...a, ...c, ...b);
    }
  }
  const positions = Float32Array.from(p);
  return { positions, indices: Uint32Array.from(positions.subarray(0, p.length / 3).keys()) };
}

/**
 * A plain binary glTF of some meshes, as the maker writes a tile.
 *
 * @param meshes
 */
function glb(meshes: { positions: Float32Array; indices: Uint32Array }[]): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let at = 0;
  const put = (bytes: Uint8Array): number => {
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.byteLength });
    chunks.push(bytes);
    at += bytes.byteLength;
    return views.length - 1;
  };
  const doc = {
    asset: { version: '2.0' },
    nodes: meshes.map((_, k) => ({ name: k === 0 ? 'ground' : `place:p${String(k)}`, mesh: k })),
    meshes: meshes.map((mesh) => {
      const pos = put(new Uint8Array(mesh.positions.buffer.slice(0)));
      accessors.push({
        bufferView: pos,
        componentType: 5126,
        count: mesh.positions.length / 3,
        type: 'VEC3',
      });
      const idx = put(new Uint8Array(mesh.indices.buffer.slice(0)));
      accessors.push({
        bufferView: idx,
        componentType: 5125,
        count: mesh.indices.length,
        type: 'SCALAR',
      });
      return {
        primitives: [
          { attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1 },
        ],
      };
    }),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: at }],
  };
  let json = JSON.stringify(doc);
  while (json.length % 4 !== 0) json += ' ';
  const out = new ArrayBuffer(20 + json.length + 8 + at);
  const view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.byteLength, true);
  view.setUint32(12, json.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, json.length).set(new TextEncoder().encode(json));
  view.setUint32(20 + json.length, at, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  let o = 28 + json.length;
  for (const chunk of chunks) {
    new Uint8Array(out, o, chunk.byteLength).set(chunk);
    o += chunk.byteLength;
  }
  return out;
}

describe('cutting a collision into pieces', () => {
  it('keeps every triangle, by the square its middle lies in, in pieces under the cap, with equal points joined', () => {
    const { positions, indices } = ground(-40, 56, -8, 24, 0.5);
    const cut = cutCollision(positions, indices, 16, 600);
    let triangles = 0;
    let points = 0;
    const seen = new Set<string>();
    cut.pieces.forEach((list, k) => {
      const tx = cut.tiles[k * 2];
      const tz = cut.tiles[k * 2 + 1];
      expect(seen.has(`${String(tx)},${String(tz)}`)).toBe(false);
      seen.add(`${String(tx)},${String(tz)}`);
      for (const piece of list) {
        const n = piece.indices.length / 3;
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(600);
        triangles += n;
        points += piece.positions.length / 3;
        expect(piece.minY).toBe(0);
        expect(piece.maxY).toBe(0);
        for (let t = 0; t < n; t += 1) {
          let cx = 0;
          let cz = 0;
          for (let c = 0; c < 3; c += 1) {
            cx += piece.positions[piece.indices[t * 3 + c] * 3] / 3;
            cz += piece.positions[piece.indices[t * 3 + c] * 3 + 2] / 3;
          }
          expect(Math.floor(cx / 16)).toBe(tx);
          expect(Math.floor(cz / 16)).toBe(tz);
        }
      }
    });
    expect(triangles).toBe(indices.length / 3);
    // 7 squares along x (three of them below nought), 3 along z.
    expect(cut.pieces.length).toBe(21);
    // Three points a triangle as given; joined, a little over half a point a triangle.
    expect(points).toBeLessThan(triangles * 0.8);
  });

  it('reads a plain collision file, and says so when a file is not one', () => {
    const a = ground(0, 4, 0, 4, 1);
    const b = ground(4, 6, 0, 2, 1, () => 2);
    const meshes = readCollisionFile(glb([a, b]));
    expect(meshes?.length).toBe(2);
    expect(Array.from(meshes?.[0].positions ?? [])).toEqual(Array.from(a.positions));
    expect(Array.from(meshes?.[1].indices ?? [])).toEqual(Array.from(b.indices));
    expect(readCollisionFile(new ArrayBuffer(64))).toBeNull();
  });

  it('reads the tiles a package gives, and leaves them out of a package with none', () => {
    const world = (collision: object): unknown => ({
      version: 1,
      id: 'lap',
      name: 'Lap',
      kind: 'open',
      place: { use: 'splat', forms: { splat: { file: 'place/place.spz' } }, collision },
      things: [],
    });
    const none = readWorld(world({ shape: 'mesh', file: 'place/collision.glb' })).place.collision;
    expect(none).toEqual({ shape: 'mesh', file: 'place/collision.glb' });
    const some = readWorld(
      world({
        shape: 'mesh',
        file: 'place/collision.glb',
        tiles: {
          size: 16,
          cap: 1500,
          files: [
            {
              file: 'place/collision/3_5.glb',
              min: [48, -1, 80],
              max: [64, 7, 96],
              triangles: 5210,
            },
            { file: 'place/collision/no-corners.glb', triangles: 1 },
          ],
        },
      }),
    ).place.collision;
    expect(some).toEqual({
      shape: 'mesh',
      file: 'place/collision.glb',
      tiles: {
        size: 16,
        cap: 1500,
        files: [
          { file: 'place/collision/3_5.glb', min: [48, -1, 80], max: [64, 7, 96], triangles: 5210 },
        ],
      },
    });
  });
});

describe('collision by piece, on the physics itself', () => {
  const dt = 1 / 60;
  /**
   * A physics world, a loader on it, and how a test steps both.
   *
   * @param fetchTile
   */
  const start = async (
    fetchTile?: (url: string) => FetchedCollision,
    transform?: (positions: Float32Array) => void,
  ): Promise<{
    world: PhysicsWorld;
    pieces: CollisionPiecesLoader;
    machines: Set<number>;
    /** Steps the physics and the loader; `share` -1 builds nothing. */
    run: (steps: number, each?: (i: number) => void, share?: number) => Promise<void>;
    box: (id: number, at: [number, number, number], asleep?: boolean) => void;
    at: (id: number) => number[];
    clock: { now: number };
  }> => {
    const jolt = await loadJolt();
    const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0] });
    const pieces = createCollisionPieces({
      physics: {
        addPiece(id, positions, indices) {
          const shape = meshShapeFromGeometry(jolt, positions, indices);
          world.addBody({
            id,
            shape: 'mesh',
            dims: [],
            position: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            mass: 0,
            kind: 'static',
            layer: 2,
            mask: 0xffff,
            friction: 0.8,
            restitution: 0,
            geometry: shape,
          });
          shape.Release();
        },
        removeBody: (id) => {
          world.removeBody(id);
        },
        isAwake: (id) => world.isAwake(id),
        sleep: (id) => {
          world.sleep(id);
        },
        setTransform: (id, p, q, teleport) => {
          world.setTransform(id, p, q, teleport);
        },
        setVelocity: (id, v, w) => {
          world.setVelocity(id, v, w);
        },
      },
      firstId: 900_000,
      ...(transform ? { transform } : {}),
      ...(fetchTile ? { fetch: (request) => Promise.resolve(fetchTile(request.url)) } : {}),
    });
    const machines = new Set<number>();
    const clock = { now: 0 };
    let rows = new Float32Array(32 * BODY_STRIDE);
    const pose = new Float32Array(7);
    return {
      world,
      pieces,
      machines,
      clock,
      async run(steps, each, share) {
        for (let i = 0; i < steps; i += 1) {
          // (what a fetched file's promise waits for: a frame gives it too)
          for (let k = 0; k < 4; k += 1) await Promise.resolve();
          each?.(i);
          world.step(dt);
          clock.now += dt;
          let n = world.readBodies(rows);
          if (n * BODY_STRIDE > rows.length) {
            rows = new Float32Array(n * 2 * BODY_STRIDE);
            n = world.readBodies(rows);
          }
          pieces.step(clock.now, rows, n, BODY_STRIDE, (id) => machines.has(id), null);
          if (share !== -1) pieces.build(share);
        }
      },
      box(id, position, asleep = false) {
        world.addBody({
          id,
          shape: 'box',
          dims: [0.5, 0.5, 0.5],
          position,
          rotation: [0, 0, 0, 1],
          mass: 100,
          kind: 'dynamic',
          layer: 1,
          mask: 0xffff,
          friction: 0.5,
          restitution: 0,
          flags: { asleep },
        });
      },
      at(id) {
        world.readBodyPose(id, pose, 0);
        return [pose[0], pose[1], pose[2]];
      },
    };
  };

  it('keeps the ground under a thing at 36 m/s, takes it out behind, and leaves a thing at rest where it was', async () => {
    const { world, pieces, machines, run, box, at } = await start();
    // 1,200 m of ground 48 m wide at half-metre squares: 460,800 triangles, never one mesh.
    for (let x = 0; x < 1200; x += 120) {
      const strip = ground(x, x + 120, -24, 24, 0.5);
      pieces.add(cutCollision(strip.positions, strip.indices, pieces.size, COLLISION_PIECES.cap));
    }
    // 2,048 triangles a whole square: two pieces; a part square, one.
    expect(pieces.state().pieces).toBe(460);
    await pieces.settle([8, 0], 24);
    expect(pieces.state().piecesIn).toBeGreaterThan(6);
    // A crate left at rest by the start, and a machine that rides off.
    box(1, [10, 0.5, 6], true);
    box(2, [8, 0.5, 0]);
    machines.add(2);
    await run(60);
    let lowest = Infinity;
    let most = 0;
    let mostTriangles = 0;
    await run(60 * 30, () => {
      const [, y] = at(2);
      // (driven as a game drives it: its speed written each step)
      world.setVelocity(2, [36, Math.min(0, 0), 0], [0, 0, 0]);
      lowest = Math.min(lowest, y);
      const s = pieces.state();
      most = Math.max(most, s.piecesIn);
      mostTriangles = Math.max(mostTriangles, s.trianglesIn);
    });
    const [x, y] = at(2);
    expect(x).toBeGreaterThan(1000);
    expect(y).toBeGreaterThan(0.4);
    expect(lowest).toBeGreaterThan(0.4);
    const s = pieces.state();
    // Never more than what one machine needs, however far it has ridden; nothing ever waited.
    expect(most).toBeLessThan(60);
    expect(mostTriangles).toBeLessThan(90_000);
    expect(s.holds).toBe(0);
    expect(s.removed).toBeGreaterThan(s.built * 0.6);
    // The crate: its ground went long ago; it is asleep where it was left.
    expect(world.isAwake(1)).toBe(false);
    expect(at(1)[1]).toBeCloseTo(0.5, 2);
    // Something reaches it again (it is knocked awake): its ground is asked for, it waits for it
    // if it must, and it rests on it.
    world.applyImpulse(1, [0, 150, 0]);
    await run(240);
    expect(at(1)[1]).toBeGreaterThan(0.45);
    expect(at(1)[1]).toBeLessThan(0.6);
    pieces.dispose();
    world.dispose();
  }, 240_000);

  it('holds a thing whose ground is not in yet where it is, and lets it go on as it was going', async () => {
    const { world, pieces, run, box, at } = await start();
    const strip = ground(0, 400, -16, 16, 0.5);
    pieces.add(cutCollision(strip.positions, strip.indices, pieces.size, COLLISION_PIECES.cap));
    // Thrown out over ground that is not in, moving at 36 m/s, and nothing is built (no share).
    box(1, [120, 14, 0]);
    world.setVelocity(1, [36, 0, 0], [0, 0, 0]);
    await run(90, undefined, -1);
    // It fell freely while high, then waits, in the air, over the tile it was about to meet.
    expect(pieces.isHeld(1)).toBe(true);
    expect(pieces.changes()).toEqual([1]);
    const waited = at(1);
    expect(waited[1]).toBeGreaterThan(1);
    expect(waited[1]).toBeLessThan(14);
    await run(
      30,
      () => {
        world.setVelocity(1, [36, 0, 0], [0, 0, 0]);
      },
      -1,
    );
    // (a game that goes on driving it does not move it)
    expect(at(1)[0]).toBeCloseTo(waited[0], 3);
    expect(at(1)[1]).toBeCloseTo(waited[1], 3);
    // The ground comes in: it is let go with the speed it had, and lands on it.
    await run(8);
    expect(pieces.isHeld(1)).toBe(false);
    expect(pieces.changes()).toEqual([-1]);
    await run(240);
    expect(at(1)[0]).toBeGreaterThan(waited[0] + 2);
    expect(at(1)[1]).toBeGreaterThan(0.45);
    expect(at(1)[1]).toBeLessThan(0.6);
    expect(pieces.state().holds).toBe(1);
    pieces.dispose();
    world.dispose();
  }, 120_000);

  it('lands a thing dropped 14 m at 36 m/s onto ground that was not in when it began to fall', async () => {
    const { world, pieces, machines, run, box, at } = await start();
    const strip = ground(0, 640, -24, 24, 0.5);
    pieces.add(cutCollision(strip.positions, strip.indices, pieces.size, COLLISION_PIECES.cap));
    await pieces.settle([8, 0], 20);
    box(1, [8, 0.5, 0]);
    machines.add(1);
    await run(30);
    // Thrown: 240 m on, 14 m up, at 36 m/s. Nothing is in there.
    world.setTransform(1, [240, 14.5, 0], [0, 0, 0, 1], true);
    world.setVelocity(1, [36, 0, 0], [0, 0, 0]);
    let lowest = Infinity;
    // (it tumbles on for some seconds: a box, landing at 36 m/s)
    await run(60 * 12, () => {
      lowest = Math.min(lowest, at(1)[1]);
    });
    // (it meets the ground at 16 m/s downward: a step's worth into it, never through)
    expect(lowest).toBeGreaterThan(0.2);
    expect(at(1)[1]).toBeLessThan(0.8);
    expect(at(1)[0]).toBeGreaterThan(290);
    expect(at(1)[0]).toBeLessThan(640);
    expect(pieces.state().holds).toBe(0);
    pieces.dispose();
    world.dispose();
  }, 120_000);

  it("fetches a package's own tile files as something comes near, lets go of their points once built, and fetches again", async () => {
    const asked: string[] = [];
    const { world, pieces, machines, run, box, at } = await start((url) => {
      asked.push(url);
      const k = Number(url.split('/').pop()?.replace('.glb', ''));
      const tile = ground(k * 16, k * 16 + 16, 0, 16, 0.5);
      const cut = cutCollision(tile.positions, tile.indices, 1e9, COLLISION_PIECES.cap);
      return { bytes: tile.positions.byteLength, tiles: Array.from(cut.tiles), pieces: cut.pieces };
    });
    pieces.addFiles(
      Array.from({ length: 40 }, (_, k) => ({
        url: `tiles/${String(k)}.glb`,
        min: [k * 16, 0, 0] as const,
        max: [k * 16 + 16, 0, 16] as const,
        triangles: 2048,
      })),
    );
    await pieces.settle([8, 8], 10);
    expect(asked.length).toBeGreaterThan(0);
    const first = asked.length;
    // Only the files near the start are on the page.
    expect(pieces.state().filesIn).toBe(first);
    expect(pieces.state().filesIn).toBeLessThan(4);
    box(1, [8, 0.5, 8]);
    machines.add(1);
    let lowest = Infinity;
    await run(60 * 12, () => {
      world.setVelocity(1, [36, 0, 0], [0, 0, 0]);
      lowest = Math.min(lowest, at(1)[1]);
    });
    expect(lowest).toBeGreaterThan(0.4);
    expect(asked.length).toBeGreaterThan(first + 15);
    expect(new Set(asked).size).toBe(asked.length);
    expect(pieces.state().trianglesIn).toBeLessThan(2048 * 12);
    // Back to the start: its file is fetched again.
    world.setTransform(1, [8, 0.6, 8], [0, 0, 0, 1], true);
    await run(120);
    expect(asked.filter((url) => url === 'tiles/0.glb').length).toBe(2);
    expect(at(1)[1]).toBeGreaterThan(0.45);
    pieces.dispose();
    world.dispose();
  }, 120_000);

  it('chooses files by what they reach over, not by their square, and keeps the far ground always in', async () => {
    const asked: string[] = [];
    // Two files that overlap (a triangle is in the file its middle lies in, so a file reaches
    // past its square), in their maker's own frame (twice as small), and level ground far out.
    const shapes: Record<string, { positions: Float32Array; indices: Uint32Array }> = {
      'a.glb': ground(0, 12, 0, 8, 0.5),
      'b.glb': ground(12, 20, 0, 8, 0.5),
      'far.glb': ground(-2000, 2000, -2000, 2000, 2000, () => -0.5),
    };
    const { world, pieces, run, box, at } = await start(
      (url) => {
        asked.push(url);
        const cut = cutCollision(
          shapes[url].positions,
          shapes[url].indices,
          1e9,
          COLLISION_PIECES.cap,
        );
        return { bytes: 1, tiles: Array.from(cut.tiles), pieces: cut.pieces };
      },
      (positions) => {
        for (let i = 0; i < positions.length; i += 1) positions[i] *= 2;
      },
    );
    pieces.addFiles([
      { url: 'a.glb', min: [0, 0, 0], max: [24, 0, 16], triangles: 768 },
      { url: 'b.glb', min: [24, 0, 0], max: [40, 0, 16], triangles: 512 },
      { url: 'far.glb', min: [-4000, -1, -4000], max: [4000, -1, 4000], triangles: 8, far: true },
    ]);
    await pieces.settle([200, 200], 5);
    // Far from both files: only the far ground is in.
    expect(asked).toEqual(['far.glb']);
    // A thing at x 20: inside file a's reach though in the second 16 m square; it rests on a.
    box(1, [20, 0.6, 8]);
    await run(120);
    expect(asked).toContain('a.glb');
    expect(at(1)[1]).toBeGreaterThan(0.45);
    expect(at(1)[1]).toBeLessThan(0.6);
    // One far out rests on the far ground (1 m under, in the world's frame).
    box(2, [300, 0, 300]);
    await run(120);
    expect(at(2)[1]).toBeGreaterThan(-0.55);
    expect(at(2)[1]).toBeLessThan(-0.4);
    // (the first thing woke over a file that was not in: it waited for it, once)
    expect(pieces.state().holds).toBe(1);
    pieces.dispose();
    world.dispose();
  }, 120_000);

  it('gives a machine far from every eye a narrow band, never drops one knocked out of it, and widens it as it comes near', async () => {
    const { world, pieces, machines, run, box, at } = await start();
    for (let x = 0; x < 720; x += 120) {
      const strip = ground(x, x + 120, -48, 48, 0.25);
      pieces.add(cutCollision(strip.positions, strip.indices, pieces.size, COLLISION_PIECES.cap));
    }
    await pieces.settle([60, 0], 14);
    box(1, [60, 0.5, 0]);
    machines.add(1);
    let lowest = Infinity;
    const ride =
      (vz = 0) =>
      (): void => {
        world.setVelocity(1, [20, 0, vz], [0, 0, 0]);
        lowest = Math.min(lowest, at(1)[1]);
      };
    // No eye named: it is near, as every machine was.
    await run(120, ride());
    expect(pieces.state().far).toBe(0);
    const wide = pieces.state().trianglesIn;
    // A player's eye 500 m behind it: it is far, and keeps a narrow band.
    pieces.eyes([-500, 0]);
    await run(180, ride());
    expect(pieces.state().far).toBe(1);
    const narrow = pieces.state().trianglesIn;
    expect(narrow).toBeLessThan(wide * 0.5);
    // Knocked sideways: 6 m in 0.3 s at 20 m/s, out of its band. It lands on ground.
    const z0 = at(1)[2];
    await run(18, ride(20));
    await run(240, ride());
    expect(at(1)[2] - z0).toBeGreaterThan(5.5);
    expect(lowest).toBeGreaterThan(0.4);
    // (a box shoved sideways rides on an edge: on the ground, a little up)
    expect(at(1)[1]).toBeLessThan(0.9);
    // The player comes within 60 m: the band is the wide one again.
    pieces.eyes([at(1)[0] - 40, at(1)[2]]);
    await run(60, ride());
    expect(pieces.state().far).toBe(0);
    expect(pieces.state().trianglesIn).toBeGreaterThan(narrow * 1.8);
    expect(lowest).toBeGreaterThan(0.4);
    pieces.dispose();
    world.dispose();
  }, 120_000);
});

describe('guarded character collision', () => {
  const tile = (name: string, x: number) => ({
    url: name,
    min: [x, 0, -1] as const,
    max: [x + 2, 0, 1] as const,
    triangles: 4,
  });
  const step = (x: number, vx: number): CharacterStepMotion => ({
    id: 5,
    x,
    y: 1.15,
    z: 0,
    dx: vx / 60,
    dy: 0,
    dz: 0,
    vx,
    vz: 0,
    dt: 1 / 60,
    radius: 0.35,
    halfHeight: 0.8,
    extraDown: 0.42,
    extraUp: 0.42,
  });
  function fetched(x: number): FetchedCollision {
    const mesh = ground(x, x + 2, -1, 1, 1);
    const cut = cutCollision(mesh.positions, mesh.indices, 4, 1500);
    return { bytes: mesh.positions.byteLength, tiles: Array.from(cut.tiles), pieces: cut.pieces };
  }
  function loader(fetch: (url: string) => Promise<FetchedCollision | null>, clock = () => 0) {
    const addPiece = vi.fn();
    const pieces = createCollisionPieces({
      physics: {
        addPiece,
        removeBody: vi.fn(),
        isAwake: () => true,
        sleep: vi.fn(),
        setTransform: vi.fn(),
        setVelocity: vi.fn(),
      },
      firstId: 800_000,
      size: 4,
      guardCharacters: true,
      clock,
      fetch: ({ url }) => fetch(url),
    });
    const rows = new Float32Array(BODY_STRIDE);
    rows[0] = 5;
    rows[2] = 1.15;
    rows[8] = 8;
    rows[14] = 1;
    return {
      pieces,
      addPiece,
      update(now: number, x = 0, lookX = 0) {
        rows[1] = x;
        pieces.step(now, rows, 1, BODY_STRIDE, () => false, { x, z: 0, lookX });
      },
    };
  }
  const flushFetch = async (): Promise<void> => {
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
  };

  it('holds only steps that reach a delayed tile until its mesh is cooked', async () => {
    let resolve!: (value: FetchedCollision) => void;
    const response = new Promise<FetchedCollision>((done) => {
      resolve = done;
    });
    const fetch = vi.fn(() => response);
    const { pieces, addPiece, update } = loader(fetch);
    pieces.addFiles([tile('seam', 4)]);
    try {
      expect(pieces.characterStep(step(3.2, -6))).toBe(true);
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      update(1, 3.48);
      update(2, 3.48);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      resolve(fetched(4));
      await flushFetch();
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      update(3, 3.48);
      expect(pieces.build()).toBeGreaterThan(0);
      expect(addPiece).toHaveBeenCalled();
      expect(pieces.characterStep(step(3.48, 6))).toBe(true);
    } finally {
      pieces.dispose();
    }
  });

  it('gives a reverse command priority over measured velocity and the camera sector', () => {
    const fetch = vi.fn<(url: string) => Promise<FetchedCollision>>(() => new Promise(() => {}));
    const { pieces, update } = loader(fetch);
    pieces.addFiles([tile('safety', 4), tile('view', 10), tile('reverse', -10)]);
    try {
      expect(pieces.characterStep(step(0, -8))).toBe(true);
      update(1, 0, 1);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual(['reverse', 'safety', 'view']);
    } finally {
      pieces.dispose();
    }
  });

  it('retries a runtime tile with backoff and holds crossing after retries are exhausted', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    let time = 0;
    const fetch = vi.fn(() => Promise.resolve(null));
    const { pieces, update } = loader(fetch, () => time);
    pieces.addFiles([tile('unavailable', 4)]);
    try {
      for (let attempt = 1; attempt <= COLLISION_PIECES.attempts; attempt += 1) {
        expect(pieces.characterStep(step(3.48, 6))).toBe(false);
        update(attempt * 2, 3.48);
        await flushFetch();
        update(attempt * 2 + 1, 3.48);
        expect(fetch).toHaveBeenCalledTimes(attempt);
        time += COLLISION_PIECES.retryMs;
      }
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      expect(pieces.characterStep(step(3.2, -6))).toBe(true);
      update(10, 3.48);
      expect(fetch).toHaveBeenCalledTimes(COLLISION_PIECES.attempts);
      expect(pieces.state().failedFiles).toBe(1);
      expect(report).toHaveBeenCalledOnce();
    } finally {
      pieces.dispose();
      report.mockRestore();
    }
  });

  it('recovers a transient fetch failure and still waits for the retried mesh to cook', async () => {
    let time = 0;
    const fetch = vi
      .fn((): Promise<FetchedCollision | null> => Promise.resolve(fetched(4)))
      .mockResolvedValueOnce(null);
    const { pieces, update } = loader(fetch, () => time);
    pieces.addFiles([tile('retry', 4)]);
    try {
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      update(1, 3.48);
      await flushFetch();
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      update(2, 3.48);
      expect(fetch).toHaveBeenCalledOnce();
      time += COLLISION_PIECES.retryMs;
      update(3, 3.48);
      await flushFetch();
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(pieces.characterStep(step(3.48, 6))).toBe(false);
      update(4, 3.48);
      pieces.build();
      expect(pieces.characterStep(step(3.48, 6))).toBe(true);
      expect(pieces.state().failedFiles).toBe(0);
    } finally {
      pieces.dispose();
    }
  });

  it('rejects startup if required collision remains unavailable', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    let time = 0;
    const fetch = vi.fn(() => Promise.resolve(null));
    const { pieces } = loader(fetch, () => (time += COLLISION_PIECES.retryMs));
    pieces.addFiles([tile('missing-start', 0)]);
    try {
      await expect(pieces.settle([0, 0], 6)).rejects.toThrow(
        /starting collision tile "missing-start" is unavailable/,
      );
      expect(fetch).toHaveBeenCalledTimes(COLLISION_PIECES.attempts);
    } finally {
      pieces.dispose();
      report.mockRestore();
    }
  });
});

describe("the characters taken out of the simulation, among a frame's rows", () => {
  /**
   * A physics holding characters out, the k-th at x = 10k, z = -k.
   *
   * @param n How many.
   * @returns The physics.
   */
  const holding = (n: number) => ({
    readHeldCharacterRows(out: Float32Array, offset: number): number {
      let written = 0;
      for (let k = 0; k < n; k += 1) {
        const base = (offset + written) * BODY_STRIDE;
        if (base + BODY_STRIDE > out.length) break;
        out.fill(0, base, base + BODY_STRIDE);
        out[base] = 100 + k;
        out[base + 1] = 10 * k;
        out[base + 3] = -k;
        out[base + 14] = 1;
        written += 1;
      }
      return written;
    },
  });

  it('are added after the rows read, the rows grown until every one is in', () => {
    const into = { rows: new Float32Array(2 * BODY_STRIDE).fill(7), count: 2 };
    addHeldCharacters(holding(20), into, BODY_STRIDE);
    expect(into.count).toBe(22);
    expect(Array.from(into.rows.subarray(0, 2 * BODY_STRIDE))).toEqual(
      new Array(2 * BODY_STRIDE).fill(7),
    );
    expect(into.rows[21 * BODY_STRIDE]).toBe(119);
    expect(into.rows[21 * BODY_STRIDE + 1]).toBe(190);
    expect(into.rows[21 * BODY_STRIDE + 14]).toBe(1);
  });

  it('leave the rows alone when none is held, or the physics cannot say', () => {
    const rows = new Float32Array(2 * BODY_STRIDE);
    const into = { rows, count: 1 };
    addHeldCharacters(holding(0), into, BODY_STRIDE);
    addHeldCharacters({}, into, BODY_STRIDE);
    expect(into).toEqual({ rows, count: 1 });
    expect(heldCharacterSpots({}, BODY_STRIDE)).toEqual([]);
  });

  it('give where each stands, x and z', () => {
    expect(heldCharacterSpots(holding(3), BODY_STRIDE)).toEqual([0, -0, 10, -1, 20, -2]);
  });
});
