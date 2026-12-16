/**
 * A drop of painted models brought into a made world (the racing kit, from Roadkill): what an
 * environment session delivers as a folder of glb files and json (a painted house, a dressed ground with its
 * fade, placements of statues and trees, rocks), read and stood in the scene by these mechanisms. The game keeps
 * what is its own: which files, where they stand, what is cut, what it is called.
 *
 *  - {@link loadModel}: a glb (meshopt) with its textures drawn no larger than a cap a side.
 *  - {@link blendedByVertexAlpha}: a painted piece that carries its own fade in its vertex colours' alpha.
 *  - {@link turnPiece}: a piece of a drawn model turned about a vertical line (a gate's leaf set in).
 *  - {@link opaqueCells}: the half-metre cells under a painting where it is opaque.
 *  - {@link TiledCollision}: shape models cut into square tiles of one static mesh body each, built a few a
 *    frame, a ceiling above which nothing is solid, and cut-outs.
 *  - {@link placeCopies}: a model copied to each of its placements, with a round static body under each.
 *  - {@link placeInCells}: a model's placements drawn as one instanced mesh per cell (a wood's trees).
 *  - {@link rocksMesh}: thousands of rocks as a few instanced shapes, coloured from the ground's painting.
 */
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  attribute,
  cross,
  float,
  hash,
  normalGeometry,
  normalize,
  positionGeometry,
  select,
  texture,
  transformNormalToView,
  vec2,
} from 'three/tsl';
import {
  Color,
  Euler,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Quaternion,
  Sphere,
  Vector3,
  type MeshStandardMaterial,
  type Node,
  type Object3D,
  type Texture,
} from 'three/webgpu';

import type { PhysicsWorld } from '@gameable/physics-jolt';

import type { GroundPainting } from './groundCover.js';

const _v = new Vector3();

/**
 * Draw a model's textures no larger than `cap` a side (resized before they ever reach the card).
 *
 * @param root The model.
 * @param cap Texels a side.
 * @returns How many textures were shrunk.
 */
export async function capTextures(root: Object3D, cap: number): Promise<number> {
  const seen = new Set<Texture>();
  root.traverse((o) => {
    const m = o as Mesh;
    if ((m as { isMesh?: boolean }).isMesh !== true) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const key of [
        'map',
        'normalMap',
        'roughnessMap',
        'metalnessMap',
        'emissiveMap',
        'aoMap',
      ] as const) {
        const t = (mat as unknown as Record<string, Texture | null>)[key];
        if (t?.image) seen.add(t);
      }
    }
  });
  let shrunk = 0;
  await Promise.all(
    Array.from(seen).map(async (t) => {
      const image = t.image as { width: number; height: number } | null;
      if (!image || Math.max(image.width, image.height) <= cap) return;
      const k = cap / Math.max(image.width, image.height);
      try {
        const small = await createImageBitmap(t.image as ImageBitmap, {
          resizeWidth: Math.max(1, Math.round(image.width * k)),
          resizeHeight: Math.max(1, Math.round(image.height * k)),
          resizeQuality: 'medium',
        });
        (t.image as { close?: () => void }).close?.();
        t.image = small;
        t.needsUpdate = true;
        shrunk += 1;
      } catch {
        // (left as it is)
      }
    }),
  );
  return shrunk;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/**
 * A glb model (meshopt), its textures capped.
 *
 * @param url The file.
 * @param textureCap Texels a side.
 * @returns The model and how many textures were shrunk.
 */
export async function loadModel(
  url: string,
  textureCap: number,
): Promise<{ scene: Object3D; shrunk: number }> {
  const gltf = await loader.loadAsync(url);
  const shrunk = await capTextures(gltf.scene, textureCap);
  return { scene: gltf.scene, shrunk };
}

/**
 * A painted piece that carries its own fade: each vertex's colour alpha is 1 on the piece and 0 at its edge, so it
 * is drawn blended, with the picture, over whatever lies under it. The file marks the material opaque; the blend is
 * asked for here.
 *
 * @param root The piece.
 * @returns Meshes set.
 */
export function blendedByVertexAlpha(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as Mesh;
    if ((m as { isMesh?: boolean }).isMesh !== true) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const std = mat as MeshStandardMaterial;
      std.vertexColors = true;
      std.transparent = true;
      std.depthWrite = true;
      std.needsUpdate = true;
    }
    n += 1;
  });
  return n;
}

/**
 * How many triangles a model draws.
 *
 * @param root The model.
 * @returns Triangles.
 */
export function countTriangles(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as Mesh;
    if ((m as { isMesh?: boolean }).isMesh !== true) return;
    const g = m.geometry;
    n += g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
  });
  return n;
}

/**
 * A piece of a drawn model turned about a vertical line: every vertex of the model's meshes whose world place lies
 * in `box` (x0, x1, y0, y1, z0, z1) is turned `degrees` about the line through `hinge` (x, z), its normal with it.
 *
 * @param root The model, standing where it will (its matrices current).
 * @param box The piece's world box.
 * @param hinge The line, x and z.
 * @param degrees The turn.
 * @returns Vertices turned, by mesh.
 */
export function turnPiece(
  root: Object3D,
  box: [number, number, number, number, number, number],
  hinge: [number, number],
  degrees: number,
): { meshes: number; vertices: number } {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const inv = new Matrix4();
  let meshes = 0;
  let vertices = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as Mesh;
    if ((m as { isMesh?: boolean }).isMesh !== true) return;
    const pos = m.geometry.getAttribute('position');
    const nrm = m.geometry.getAttribute('normal') as typeof pos | undefined;
    inv.copy(m.matrixWorld).invert();
    let n = 0;
    for (let i = 0; i < pos.count; i += 1) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (
        _v.x < box[0] ||
        _v.x > box[1] ||
        _v.y < box[2] ||
        _v.y > box[3] ||
        _v.z < box[4] ||
        _v.z > box[5]
      )
        continue;
      const dx = _v.x - hinge[0];
      const dz = _v.z - hinge[1];
      _v.x = hinge[0] + dx * c - dz * sn;
      _v.z = hinge[1] + dx * sn + dz * c;
      _v.applyMatrix4(inv);
      pos.setXYZ(i, _v.x, _v.y, _v.z);
      if (nrm !== undefined) {
        // (a model with no turn of its own: a normal turns in the world as in the model)
        const nx = nrm.getX(i);
        const nz = nrm.getZ(i);
        nrm.setXYZ(i, nx * c - nz * sn, nrm.getY(i), nx * sn + nz * c);
      }
      n += 1;
    }
    if (n === 0) return;
    pos.needsUpdate = true;
    if (nrm !== undefined) nrm.needsUpdate = true;
    m.geometry.computeBoundingBox();
    m.geometry.computeBoundingSphere();
    meshes += 1;
    vertices += n;
  });
  return { meshes, vertices };
}

/** A half-metre cell's key, for {@link opaqueCells}. */
export const CELL_HALF_METRE = 0.5;
/**
 * The key of the half-metre cell under a point.
 *
 * @param x Along.
 * @param z Across.
 * @returns The key.
 */
export const halfMetreCell = (x: number, z: number): number =>
  (Math.floor(x / CELL_HALF_METRE) + 8192) * 16384 + (Math.floor(z / CELL_HALF_METRE) + 8192);

/**
 * The half-metre cells where a painted ground is opaque: every cell holding a vertex whose colour's alpha is over a
 * half (the paintings fade by their vertex alpha).
 *
 * @param root The painting.
 * @returns The cells' keys.
 */
export function opaqueCells(root: Object3D): Set<number> {
  const cells = new Set<number>();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const m = o as Mesh;
    if ((m as { isMesh?: boolean }).isMesh !== true) return;
    const pos = m.geometry.getAttribute('position');
    const col = m.geometry.getAttribute('color') as typeof pos | undefined;
    if (col === undefined || col.itemSize < 4) return;
    for (let i = 0; i < pos.count; i += 1) {
      if (col.getW(i) < 0.5) continue;
      _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      cells.add(halfMetreCell(_v.x, _v.z));
    }
  });
  return cells;
}

// ---------------------------------------------------------------- the collision by tile

/** A box cut out of the collision (x0, x1; y0, y1; z0, z1): a window's glass, a rail. */
export interface CollisionCut {
  x: [number, number];
  y: [number, number];
  z: [number, number];
}

export interface TiledCollisionOptions {
  /** A tile's side, metres (one static mesh body each). */
  tile: number;
  /** Tiles built in one frame at most (and more while a frame's 2 ms allow). */
  perFrame: number;
  /** The bodies' collision layer. */
  layer: number;
  /** Mints each body's id. */
  bodyFrom: () => number;
  friction?: number;
  restitution?: number;
  /** Boxes cut out of the collision. */
  cuts?: readonly CollisionCut[];
}

/** A shape model to cut into tiles, and the height above which its triangles are left out (a house's roofs). */
export interface CollisionShape {
  root: Object3D;
  ceiling?: number;
  /** A name for the count of its triangles. */
  name?: string;
}

/** What `meshShapeFromGeometry` of the physics package takes and gives. */
type MeshShapeMaker = (positions: Float32Array, indices: Uint32Array) => unknown;

/**
 * Shape models as static mesh bodies, cut into square tiles (one body each, built a few a frame), the triangles
 * above a ceiling left out (nothing drives above a window's head). One body of the whole 1.27 million triangles ran
 * the physics out of memory.
 */
export class TiledCollision {
  readonly bodies: number[] = [];
  /** The read's and the build's measures. */
  readonly info: {
    tiles: number;
    triangles: number;
    aboveCeiling: number;
    cut: number;
    byShape: Record<string, number>;
    buildMs: number;
  } = {
    tiles: 0,
    triangles: 0,
    aboveCeiling: 0,
    cut: 0,
    byShape: {},
    buildMs: 0,
  };
  readonly #physics: PhysicsWorld;
  readonly #options: TiledCollisionOptions;
  #tiles: { key: string; positions: Float32Array; indices: Uint32Array }[] = [];
  #make: MeshShapeMaker | null = null;
  #solid = false;

  constructor(physics: PhysicsWorld, options: TiledCollisionOptions) {
    this.#physics = physics;
    this.#options = options;
  }

  /** Every tile built: the ground is solid. */
  get solid(): boolean {
    return this.#solid;
  }

  /** Tiles still to build. */
  get left(): number {
    return this.#tiles.length;
  }

  /**
   * Read the shapes into tiles, in the world's frame (each shape standing where it will, its matrices current).
   *
   * @param shapes The shape models.
   * @param makeShape The physics package's `meshShapeFromGeometry`, bound to its loaded module.
   */
  read(shapes: readonly CollisionShape[], makeShape: MeshShapeMaker): void {
    const tile = this.#options.tile;
    const cuts = this.#options.cuts ?? [];
    const tiles = new Map<
      string,
      { positions: number[]; indices: number[]; remap: Map<number, number> }
    >();
    let read = 0;
    let left = 0;
    let cut = 0;
    for (const shape of shapes) {
      const ceiling = shape.ceiling ?? Infinity;
      shape.root.updateMatrixWorld(true);
      let own = 0;
      shape.root.traverse((o) => {
        const m = o as Mesh;
        if ((m as { isMesh?: boolean }).isMesh !== true) return;
        const g = m.geometry;
        const pos = g.getAttribute('position');
        const world = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i += 1) {
          _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          world[i * 3] = _v.x;
          world[i * 3 + 1] = _v.y;
          world[i * 3 + 2] = _v.z;
        }
        const index = g.index;
        const n = index ? index.count : pos.count;
        for (let i = 0; i + 2 < n; i += 3) {
          const a = index ? index.getX(i) : i;
          const b = index ? index.getX(i + 1) : i + 1;
          const c = index ? index.getX(i + 2) : i + 2;
          read += 1;
          if (Math.min(world[a * 3 + 1], world[b * 3 + 1], world[c * 3 + 1]) > ceiling) {
            left += 1;
            continue;
          }
          const cx = (world[a * 3] + world[b * 3] + world[c * 3]) / 3;
          const cy = (world[a * 3 + 1] + world[b * 3 + 1] + world[c * 3 + 1]) / 3;
          const cz = (world[a * 3 + 2] + world[b * 3 + 2] + world[c * 3 + 2]) / 3;
          if (
            cuts.some(
              (k) =>
                cx > k.x[0] &&
                cx < k.x[1] &&
                cy > k.y[0] &&
                cy < k.y[1] &&
                cz > k.z[0] &&
                cz < k.z[1],
            )
          ) {
            cut += 1;
            continue;
          }
          const key = `${String(Math.floor(cx / tile))}:${String(Math.floor(cz / tile))}`;
          let t = tiles.get(key);
          if (t === undefined) {
            t = { positions: [], indices: [], remap: new Map() };
            tiles.set(key, t);
          }
          for (const q of [a, b, c]) {
            // (a point is one point in its tile, whichever mesh it came from: by its place)
            const pk =
              (Math.round(world[q * 3] * 1000) * 73856093) ^
              (Math.round(world[q * 3 + 1] * 1000) * 19349663) ^
              (Math.round(world[q * 3 + 2] * 1000) * 83492791);
            let j = t.remap.get(pk);
            if (j === undefined) {
              j = t.positions.length / 3;
              t.positions.push(world[q * 3], world[q * 3 + 1], world[q * 3 + 2]);
              t.remap.set(pk, j);
            }
            t.indices.push(j);
          }
          own += 1;
        }
      });
      this.info.byShape[shape.name ?? shape.root.name] = own;
    }
    for (const [key, t] of tiles) {
      this.#tiles.push({
        key,
        positions: new Float32Array(t.positions),
        indices: new Uint32Array(t.indices),
      });
    }
    this.info.tiles = this.#tiles.length;
    this.info.triangles = read - left - cut;
    this.info.aboveCeiling = left;
    this.info.cut = cut;
    this.#make = makeShape;
    this.#solid = this.#tiles.length === 0;
  }

  /**
   * Once a frame: a few tiles into the physics.
   *
   * @returns True the frame the last tile went in (and never again).
   */
  frame(): boolean {
    if (this.#make === null || this.#solid) return false;
    const o = this.#options;
    const t0 = performance.now();
    let built = 0;
    while (this.#tiles.length > 0 && (built < o.perFrame || performance.now() - t0 < 2)) {
      const t = this.#tiles.shift() as {
        key: string;
        positions: Float32Array;
        indices: Uint32Array;
      };
      const id = this.#options.bodyFrom();
      const geometry = this.#make(t.positions, t.indices);
      this.#physics.addBody({
        id,
        shape: 'mesh',
        dims: [],
        geometry,
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        mass: 0,
        kind: 'static',
        layer: o.layer,
        mask: 0xffff,
        friction: o.friction ?? 0.85,
        restitution: o.restitution ?? 0.05,
      } as Parameters<PhysicsWorld['addBody']>[0]);
      this.bodies.push(id);
      built += 1;
    }
    this.info.buildMs += performance.now() - t0;
    if (this.#tiles.length === 0) {
      this.#solid = true;
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- the placements

/** One placement of a model, as a drop's json lists them. */
export interface Placement {
  file: string;
  at: [number, number, number];
  /** Degrees about up. */
  yaw?: number;
  /** Degrees about x and z. */
  tilt?: [number, number];
  scale?: number;
  /** Drawn as instances in cells (a wood's trees), not as copies. */
  instanced?: boolean;
}

/** A placement's rotation, as the drop writes it. */
const rotationOf = (pl: Placement, out: Euler): Euler =>
  out.set(
    ((pl.tilt?.[0] ?? 0) * Math.PI) / 180,
    ((pl.yaw ?? 0) * Math.PI) / 180,
    ((pl.tilt?.[1] ?? 0) * Math.PI) / 180,
    'YXZ',
  );

export interface PlaceCopiesOptions {
  /** The physics the round bodies go into; none for a model that stops nothing. */
  physics?: PhysicsWorld;
  layer?: number;
  /** Mints each body's id. */
  bodyFrom?: () => number;
  /** The copies' name. */
  name: string;
  /** Whether the copies cast shadows (and take them). */
  shadows?: boolean;
  /** The round body's share of the model's width (0.85), and the least round (0.2 m) and half height (0.3 m) that gets one. */
  round?: { share: number; least: number; leastHalf: number };
}

/**
 * A model copied to each of its placements, with a round static body under each (its own width at the ground).
 *
 * @param model The model (one copy per placement).
 * @param placements Where.
 * @param into The object the copies join.
 * @param options The physics, the name, the shadows.
 * @returns Copies made and the bodies' ids.
 */
export function placeCopies(
  model: Object3D,
  placements: readonly Placement[],
  into: Object3D,
  options: PlaceCopiesOptions,
): { copies: number; bodies: number[] } {
  model.updateMatrixWorld(true);
  const round = options.round ?? { share: 0.85, least: 0.2, leastHalf: 0.3 };
  // (its round: the model's own width at the ground, for the collision)
  let radius = 0;
  let height = 0;
  model.traverse((o) => {
    const mm = o as Mesh;
    if ((mm as { isMesh?: boolean }).isMesh !== true) return;
    mm.geometry.computeBoundingBox();
    const b = mm.geometry.boundingBox;
    if (b === null) return;
    radius = Math.max(
      radius,
      Math.abs(b.min.x),
      Math.abs(b.max.x),
      Math.abs(b.min.z),
      Math.abs(b.max.z),
    );
    height = Math.max(height, b.max.y);
  });
  const bodies: number[] = [];
  let copies = 0;
  for (const pl of placements) {
    const o = model.clone(true);
    o.position.fromArray(pl.at);
    rotationOf(pl, o.rotation);
    o.scale.setScalar(pl.scale ?? 1);
    o.name = options.name;
    const shadows = options.shadows ?? true;
    o.traverse((mm) => {
      const mesh = mm as Mesh;
      if ((mesh as { isMesh?: boolean }).isMesh === true) {
        mesh.castShadow = shadows;
        mesh.receiveShadow = true;
      }
    });
    into.add(o);
    copies += 1;
    const r = radius * (pl.scale ?? 1) * round.share;
    const half = (height * (pl.scale ?? 1)) / 2;
    if (
      options.physics !== undefined &&
      options.bodyFrom !== undefined &&
      r > round.least &&
      half > round.leastHalf
    ) {
      const id = options.bodyFrom();
      options.physics.addBody({
        id,
        shape: 'cylinder',
        dims: [r, half],
        position: [pl.at[0], pl.at[1] + half, pl.at[2]],
        rotation: [0, 0, 0, 1],
        mass: 0,
        kind: 'static',
        layer: options.layer ?? 1,
        mask: 0xffff,
        friction: 0.7,
        restitution: 0.1,
      });
      bodies.push(id);
    }
  }
  return { copies, bodies };
}

export interface PlaceInCellsOptions {
  /** A cell's side, metres: each cell is one instanced mesh per mesh of the model, culled as one. */
  cell: number;
  /** Whether a placement may stand at a point (the ground allows it); every one by default. */
  standable?: (x: number, z: number) => boolean;
  /** The ground's height at a point; the placement's own by default. */
  ground?: (x: number, z: number) => number;
  /** The meshes' name (the cell's key is added). */
  name: string;
  shadows?: boolean;
}

/**
 * A model's placements drawn as one instanced mesh per cell and mesh (a wood's trees), each where the ground allows,
 * at the ground's height there.
 *
 * @param model The model.
 * @param placements Where.
 * @param into The object the meshes join.
 * @param options The cells, the ground.
 * @returns Placed, dropped and meshes made.
 */
export function placeInCells(
  model: Object3D,
  placements: readonly Placement[],
  into: Object3D,
  options: PlaceInCellsOptions,
): { placed: number; dropped: number; meshes: number } {
  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const s = new Vector3();
  const p = new Vector3();
  let placed = 0;
  let dropped = 0;
  let meshes = 0;
  model.updateMatrixWorld(true);
  const cells = new Map<string, Placement[]>();
  for (const pl of placements) {
    if (options.standable !== undefined && !options.standable(pl.at[0], pl.at[2])) {
      dropped += 1;
      continue;
    }
    const key = `${String(Math.floor(pl.at[0] / options.cell))}:${String(Math.floor(pl.at[2] / options.cell))}`;
    const list = cells.get(key) ?? [];
    list.push(pl);
    cells.set(key, list);
    placed += 1;
  }
  model.traverse((o) => {
    const mesh = o as Mesh;
    if ((mesh as { isMesh?: boolean }).isMesh !== true) return;
    for (const [key, list] of cells) {
      const inst = new InstancedMesh(mesh.geometry, mesh.material, list.length);
      list.forEach((pl, i) => {
        q.setFromEuler(rotationOf(pl, e));
        s.setScalar(pl.scale ?? 1);
        p.set(
          pl.at[0],
          options.ground !== undefined ? options.ground(pl.at[0], pl.at[2]) : pl.at[1],
          pl.at[2],
        );
        inst.setMatrixAt(i, m.compose(p, q, s).multiply(mesh.matrixWorld));
      });
      inst.name = `${options.name}:${key}`;
      inst.castShadow = options.shadows ?? true;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      into.add(inst);
      meshes += 1;
    }
  });
  return { placed, dropped, meshes };
}

// ---------------------------------------------------------------- the rocks

/** One rock, as a drop's rocks.json lists them: where, its size, its colour, its turn (Euler, radians), its shape. */
export interface Rock {
  p: [number, number, number];
  r: number;
  c: [number, number, number];
  q: [number, number, number];
  shape: number;
}

/**
 * Six irregular rock shapes, about 1 across, from one seed.
 *
 * @param seed The seed.
 * @returns The shapes.
 */
export function rockShapes(seed = 5): IcosahedronGeometry[] {
  const shapes: IcosahedronGeometry[] = [];
  let rs = seed;
  const r2 = (): number => (rs = (rs * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 6; k += 1) {
    const g = new IcosahedronGeometry(1, 1);
    const pa = g.getAttribute('position');
    for (let i = 0; i < pa.count; i += 1) {
      const f = 0.72 + 0.5 * r2();
      pa.setXYZ(
        i,
        pa.getX(i) * f * (1 + (0.3 * k) / 5),
        pa.getY(i) * f * (0.55 + 0.1 * (k % 3)),
        pa.getZ(i) * f,
      );
    }
    g.computeVertexNormals();
    shapes.push(g);
  }
  return shapes;
}

/**
 * Thousands of rocks as one instanced geometry per shape, each rock placed, turned and sized in the material from
 * per-rock attributes, coloured from the ground's painting under it (a little lighter or darker by where it lies).
 *
 * @param rocks The rocks.
 * @param shapes The shapes they index ({@link rockShapes}).
 * @param paintings The ground's paintings (a rock outside every box takes the last).
 * @param into The object the meshes join.
 * @returns Rocks and meshes made.
 */
export function rocksMesh(
  rocks: readonly Rock[],
  shapes: readonly IcosahedronGeometry[],
  paintings: readonly GroundPainting[],
  into: Object3D,
): { count: number; meshes: number } {
  if (paintings.length === 0 || shapes.length === 0)
    throw new Error('rocksMesh: a shape and a painting are needed');
  const by = new Map<number, Rock[]>();
  for (const r of rocks) {
    const list = by.get(r.shape) ?? [];
    list.push(r);
    by.set(r.shape, list);
  }
  const q = new Quaternion();
  const e = new Euler();
  const c = new Color();
  let meshes = 0;
  for (const [shape, list] of by) {
    const source = shapes[shape] ?? shapes[0];
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', source.getAttribute('position'));
    g.setAttribute('normal', source.getAttribute('normal'));
    g.setIndex(source.getIndex());
    g.instanceCount = list.length;
    g.boundingSphere = new Sphere(new Vector3(), 1e6);
    const root = new Float32Array(list.length * 4); // x, y, z, size
    const turn = new Float32Array(list.length * 4); // the turn as a quaternion
    const colour = new Float32Array(list.length * 4); // r, g, b, 1 (kept for the day the card reads it)
    list.forEach((r, i) => {
      root[i * 4] = r.p[0];
      root[i * 4 + 1] = r.p[1];
      root[i * 4 + 2] = r.p[2];
      root[i * 4 + 3] = r.r;
      e.set(r.q[0], r.q[1], r.q[2]);
      q.setFromEuler(e);
      turn[i * 4] = q.x;
      turn[i * 4 + 1] = q.y;
      turn[i * 4 + 2] = q.z;
      turn[i * 4 + 3] = q.w;
      c.setRGB(r.c[0], r.c[1], r.c[2], 'srgb');
      colour[i * 4] = c.r;
      colour[i * 4 + 1] = c.g;
      colour[i * 4 + 2] = c.b;
      colour[i * 4 + 3] = 1;
    });
    g.setAttribute('aRockRoot', new InstancedBufferAttribute(root, 4));
    g.setAttribute('aRockTurn', new InstancedBufferAttribute(turn, 4));
    g.setAttribute('aRockColour', new InstancedBufferAttribute(colour, 4));
    const material = new MeshStandardNodeMaterial();
    material.roughness = 0.82;
    const aRoot = attribute('aRockRoot', 'vec4');
    const aTurn = attribute('aRockTurn', 'vec4');
    // (a point turned by a quaternion: p + 2 w (q x p) + 2 q x (q x p))
    const turned = (p: Node<'vec3'>): Node<'vec3'> => {
      const qv = aTurn.xyz;
      const t = cross(qv, p).mul(2);
      return p.add(t.mul(aTurn.w)).add(cross(qv, t));
    };
    material.positionNode = aRoot.xyz.add(turned(positionGeometry.mul(aRoot.w)));
    material.normalNode = transformNormalToView(normalize(turned(normalGeometry)));
    // (each rock's colour is the ground painting's under it, sampled on the card; a per-rock colour attribute came
    // through as another buffer's numbers however it was read)
    const painted = (): Node<'vec3'> => {
      const last = paintings[paintings.length - 1];
      const uvOf = (b: GroundPainting) =>
        vec2(aRoot.x.sub(b.box[0]), aRoot.z.sub(b.box[1])).div(vec2(b.box[2], b.box[3]));
      let col = texture(last.map, uvOf(last)).rgb;
      for (let i = paintings.length - 2; i >= 0; i -= 1) {
        const b = paintings[i];
        const uv = uvOf(b);
        const inside = uv.x
          .greaterThan(0)
          .and(uv.x.lessThan(1))
          .and(uv.y.greaterThan(0))
          .and(uv.y.lessThan(1));
        col = select(inside, texture(b.map, uv).rgb, col);
      }
      return col;
    };
    const tone = float(0.8).add(hash(aRoot.x.mul(12.9898).add(aRoot.z.mul(78.233))).mul(0.4));
    material.colorNode = painted().mul(tone);
    const mesh = new Mesh(g, material);
    mesh.name = `rocks-${String(shape)}`;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    into.add(mesh);
    meshes += 1;
  }
  return { count: rocks.length, meshes };
}
