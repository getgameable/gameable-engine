/**
 * Ground cover over a made world (the racing kit, from Roadkill): many small things laid on the ground
 * round the viewed point as instances of one shape, cell by cell. A {@link CellLayer} keeps a window of cells round a
 * point and lays the cells it does not have yet, nearest first, a few a frame, into slots of its instanced attributes;
 * a cell's things are always the same (a cell left and come back to grows the same blades), so nothing pops as the
 * view moves. What stands in a cell is the game's: it fills the attributes for each cell with its own rules.
 *
 * A {@link GroundMap} reads the ground once from the scene's meshes, metre by metre: what covers each cell (a kind the
 * game names from a mesh), the ground's height there, how far the cell is from the nearest route's edge, and two
 * noises for the game's kinds to vary by.
 *
 * {@link bladeShape} and {@link bladeMaterial} draw blades of grass (bent by their lean and the wind, coloured by
 * kind); {@link stoneShape} and {@link stoneMaterial} draw stones coloured from the ground's own painting under them.
 */
import {
  Fn,
  attribute,
  cameraPosition,
  cos,
  float,
  length,
  mix,
  normalGeometry,
  normalize,
  positionGeometry,
  select,
  sin,
  smoothstep,
  step,
  texture,
  time,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  BufferAttribute,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshStandardNodeMaterial,
  Sphere,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from 'three/webgpu';

import type { Vector3Like } from '@gameable/core';

// ---------------------------------------------------------------- the cells

/** One layer of instances: its cells, how many things a cell holds, how many cells are laid a frame. */
export interface CellLayerSpec {
  /** Cell side, metres. */
  cell: number;
  /** Cells across the window round the point (odd). */
  window: number;
  /** Things a cell holds. */
  perCell: number;
  /** Cells laid out in one frame at most. */
  perFrame: number;
}

/**
 * mulberry32: the same seed always gives the same numbers, so the same cell always grows the same things.
 *
 * @param seed The seed.
 * @returns Numbers in [0, 1).
 */
export const seeded = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A cell's key from its indices (the window is never wider than 65,536 cells). */
const keyOf = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/**
 * Fill one cell's things: the first instance's index and how many, the cell's indices, and a random that is the
 * cell's own. The game writes `count` instances into the layer's arrays from `base` on.
 */
export type LayCell = (
  base: number,
  count: number,
  cx: number,
  cz: number,
  rnd: () => number,
) => void;

/**
 * One layer of instances round a point: a window of cells, each cell's things in one slot of the layer's instanced
 * attributes, the cells laid nearest first as the point moves.
 */
export class CellLayer {
  readonly mesh: Mesh;
  readonly spec: CellLayerSpec;
  /** The instanced attributes' arrays by name, `perCell * window * window` instances each: the game writes them. */
  readonly arrays: Record<string, Float32Array>;
  readonly #attributes: { size: number; attribute: InstancedBufferAttribute }[];
  /** Which cell each slot holds (its key), or -1. */
  readonly #slotCell: Float64Array;
  readonly #resident = new Map<number, number>();
  #queue: { key: number; cx: number; cz: number; d: number }[] = [];
  #centre = { ix: NaN, iz: NaN };
  /** Milliseconds spent laying cells, over the last 60 frames. */
  readonly #ms = new Float32Array(60);
  #msAt = 0;
  /** Cells laid since the start. */
  laid = 0;

  /**
   * @param spec The cells.
   * @param geometry The thing's shape, an instanced geometry the layer's attributes join.
   * @param material How it is drawn (reading the attributes).
   * @param attributes The instanced attributes by name: how many numbers each instance has.
   * @param name The mesh's name.
   */
  constructor(
    spec: CellLayerSpec,
    geometry: InstancedBufferGeometry,
    material: Material,
    attributes: Record<string, number>,
    name: string,
  ) {
    this.spec = spec;
    const slots = spec.window * spec.window;
    const n = slots * spec.perCell;
    this.arrays = {};
    this.#attributes = [];
    for (const [attributeName, size] of Object.entries(attributes)) {
      const array = new Float32Array(n * size);
      const attribute = new InstancedBufferAttribute(array, size);
      geometry.setAttribute(attributeName, attribute);
      this.arrays[attributeName] = array;
      this.#attributes.push({ size, attribute });
    }
    geometry.instanceCount = n;
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.matrixAutoUpdate = false;
    this.#slotCell = new Float64Array(slots).fill(-1);
  }

  /** Every cell forgotten: all are laid again (the ground changed). */
  reset(): void {
    this.#slotCell.fill(-1);
    this.#resident.clear();
    this.#queue = [];
    this.#centre = { ix: NaN, iz: NaN };
  }

  /**
   * The point now: the window's cells not yet laid are laid, nearest first, `perFrame` a frame.
   *
   * @param at The viewed point.
   * @param lay Fills a cell's instances.
   */
  frame(at: Vector3Like, lay: LayCell): void {
    const spec = this.spec;
    const ix = Math.floor(at.x / spec.cell);
    const iz = Math.floor(at.z / spec.cell);
    const half = (spec.window - 1) / 2;
    const t0 = performance.now();
    if (ix !== this.#centre.ix || iz !== this.#centre.iz) {
      this.#centre = { ix, iz };
      // (slots whose cell left the window are free; the window's missing cells queue, nearest first)
      for (let s = 0; s < this.#slotCell.length; s += 1) {
        const key = this.#slotCell[s];
        if (key < 0) continue;
        const cx = Math.floor(key / 65536) - 32768;
        const cz = (key % 65536) - 32768;
        if (Math.abs(cx - ix) > half || Math.abs(cz - iz) > half) {
          this.#slotCell[s] = -1;
          this.#resident.delete(key);
        }
      }
      this.#queue = [];
      for (let cz = iz - half; cz <= iz + half; cz += 1) {
        for (let cx = ix - half; cx <= ix + half; cx += 1) {
          const key = keyOf(cx, cz);
          if (this.#resident.has(key)) continue;
          this.#queue.push({ key, cx, cz, d: (cx - ix) ** 2 + (cz - iz) ** 2 });
        }
      }
      this.#queue.sort((p, q) => p.d - q.d);
    }
    let laid = 0;
    while (laid < spec.perFrame && this.#queue.length > 0) {
      const next = this.#queue.shift() as { key: number; cx: number; cz: number };
      const slot = this.#slotCell.indexOf(-1);
      if (slot < 0) break;
      const base = slot * spec.perCell;
      lay(base, spec.perCell, next.cx, next.cz, seeded(next.key + spec.cell * 7919));
      for (const { size, attribute } of this.#attributes) {
        attribute.addUpdateRange(base * size, spec.perCell * size);
        attribute.needsUpdate = true;
      }
      this.#slotCell[slot] = next.key;
      this.#resident.set(next.key, slot);
      laid += 1;
      this.laid += 1;
    }
    this.#ms[this.#msAt] = performance.now() - t0;
    this.#msAt = (this.#msAt + 1) % this.#ms.length;
  }

  /**
   * What the layer is doing (a measurement).
   *
   * @returns The cells held, queued and laid, and the milliseconds a frame spent laying.
   */
  info(): { cells: number; queued: number; laid: number; msPerFrame: number } {
    let sum = 0;
    for (let i = 0; i < this.#ms.length; i += 1) sum += this.#ms[i];
    return {
      cells: this.#resident.size,
      queued: this.#queue.length,
      laid: this.laid,
      msPerFrame: Math.round((sum / this.#ms.length) * 100) / 100,
    };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as Material).dispose();
  }
}

// ---------------------------------------------------------------- the ground map

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hashOf = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/**
 * Value noise, 0 to 1, smooth over about a unit.
 *
 * @param x Along.
 * @param z Across.
 * @returns The noise there.
 */
export const vnoise = (x: number, z: number): number => {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  return (
    (hashOf(xi, zi) * (1 - u) + hashOf(xi + 1, zi) * u) * (1 - v) +
    (hashOf(xi, zi + 1) * (1 - u) + hashOf(xi + 1, zi + 1) * u) * v
  );
};
/**
 * Three octaves of value noise (18, 7 and 2.5 m), 0 to 1.
 *
 * @param x Along.
 * @param z Across.
 * @returns The noise there.
 */
export const fbm = (x: number, z: number): number =>
  0.55 * vnoise(x / 18, z / 18) + 0.3 * vnoise(x / 7, z / 7) + 0.15 * vnoise(x / 2.5, z / 2.5);
export { smooth as smoothShare };

/** A route the ground cover keeps off: samples along its middle with its width there. */
export interface RoutePath {
  readonly samples: readonly { x: number; z: number; width: number }[];
}

export interface GroundMapOptions {
  /** The map's corner and size, metres. */
  minX: number;
  minZ: number;
  width: number;
  depth: number;
  /** Cell side, metres (1). */
  cell?: number;
  /** What a mesh is to the cover: a kind (1 and up; a higher kind lays over a lower), or 0 for nothing. */
  kindOf: (mesh: Mesh) => number;
  /** Whether cover stands on a kind: its height is kept, and the noises drawn, for those cells. */
  standsOn: (kind: number) => boolean;
  /**
   * A road's shoulders told apart per triangle: a triangle of the `road` kind with a corner of this vertex colour
   * (within 0.02) is laid as the `shoulder` kind instead.
   */
  shoulder?: { colour: { r: number; g: number; b: number }; road: number; shoulder: number };
  /** Metres from the nearest route edge a cell still counts as near it (40; the map stores quarter metres). */
  edgeReach?: number;
}

/**
 * The ground, cell by cell: what covers each cell (a kind the game names from a mesh), the ground's height there for
 * the kinds cover stands on, how far the cell is from the nearest route's edge, and two noises the game's kinds vary by.
 */
export class GroundMap {
  readonly cell: number;
  readonly minX: number;
  readonly minZ: number;
  readonly w: number;
  readonly h: number;
  readonly kind: Uint8Array;
  readonly height: Float32Array;
  /** Quarter metres from the nearest route's edge, 255 beyond `edgeReach`. */
  readonly edge: Uint8Array;
  readonly noise: Uint8Array;
  readonly dry: Uint8Array;
  /** The last build's measures: the time, the meshes and triangles laid, and the cells of each kind. */
  built: { ms: number; meshes: number; triangles: number; kinds: Record<number, number> } = {
    ms: 0,
    meshes: 0,
    triangles: 0,
    kinds: {},
  };
  readonly #options: GroundMapOptions;
  readonly #edgeReach: number;

  constructor(options: GroundMapOptions) {
    this.#options = options;
    this.cell = options.cell ?? 1;
    this.minX = options.minX;
    this.minZ = options.minZ;
    this.w = Math.ceil(options.width / this.cell);
    this.h = Math.ceil(options.depth / this.cell);
    const n = this.w * this.h;
    this.kind = new Uint8Array(n);
    this.height = new Float32Array(n);
    this.edge = new Uint8Array(n);
    this.noise = new Uint8Array(n);
    this.dry = new Uint8Array(n);
    this.#edgeReach = options.edgeReach ?? 40;
  }

  /** The metres from a route's edge a cell counts as near it. */
  get edgeReach(): number {
    return this.#edgeReach;
  }

  /**
   * The cell under a point, or -1 off the map.
   *
   * @param x Along.
   * @param z Across.
   * @returns The cell's index.
   */
  index(x: number, z: number): number {
    const cx = Math.floor((x - this.minX) / this.cell);
    const cz = Math.floor((z - this.minZ) / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return -1;
    return cz * this.w + cx;
  }

  /**
   * Read the ground from the scene's meshes and the routes.
   *
   * @param scene The scene (the place and what is made in it).
   * @param paths The routes (a lap's loop, its shortcut, the connectors).
   */
  build(scene: Object3D, paths: readonly RoutePath[]): void {
    const t0 = performance.now();
    this.kind.fill(0);
    this.height.fill(0);
    this.edge.fill(255);
    let meshes = 0;
    let triangles = 0;
    scene.traverse((o) => {
      const m = o as Mesh;
      if (
        (m as { isMesh?: boolean }).isMesh !== true ||
        (m as { isSkinnedMesh?: boolean }).isSkinnedMesh === true ||
        (m as { isInstancedMesh?: boolean }).isInstancedMesh === true
      ) {
        return;
      }
      if (
        (m.geometry as { isInstancedBufferGeometry?: boolean }).isInstancedBufferGeometry === true
      )
        return;
      const kind = this.#options.kindOf(m);
      if (kind === 0) return;
      meshes += 1;
      triangles += this.#rasterize(m, kind);
    });
    for (const path of paths) this.#edges(path);
    const kinds: Record<number, number> = {};
    for (let i = 0; i < this.kind.length; i += 1) {
      const k = this.kind[i];
      kinds[k] = (kinds[k] ?? 0) + 1;
      if (!this.#options.standsOn(k)) continue;
      const x = this.minX + ((i % this.w) + 0.5) * this.cell;
      const z = this.minZ + (Math.floor(i / this.w) + 0.5) * this.cell;
      this.noise[i] = Math.round(255 * Math.min(1, fbm(x + 300, z - 200)));
      this.dry[i] = Math.round(255 * Math.min(1, fbm(x * 1.3 - 90, z * 1.3 + 40)));
    }
    this.built = { ms: Math.round(performance.now() - t0), meshes, triangles, kinds };
  }

  /**
   * Lay a mesh's triangles into the map: every cell whose middle a triangle covers from above takes the kind (a
   * higher kind over a lower) and, for a kind cover stands on, the triangle's height there. Walls (a triangle facing
   * sideways) are left out.
   *
   * @returns Triangles laid.
   */
  #rasterize(m: Mesh, kind: number): number {
    const g = m.geometry;
    const pos = g.getAttribute('position') as BufferAttribute | undefined;
    if (pos === undefined) return 0;
    const shoulder = this.#options.shoulder;
    const colour =
      shoulder !== undefined && kind === shoulder.road ? g.getAttribute('color') : null;
    const index = g.index;
    const n = index ? index.count : pos.count;
    m.updateWorldMatrix(true, false);
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    let laid = 0;
    for (let i = 0; i + 2 < n; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, ia).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, ib).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, ic).applyMatrix4(m.matrixWorld);
      let k = kind;
      if (colour && shoulder !== undefined) {
        // (a shoulder triangle has a corner of the shoulder's colour)
        for (const v of [ia, ib, ic]) {
          if (
            Math.abs(colour.getX(v) - shoulder.colour.r) < 0.02 &&
            Math.abs(colour.getY(v) - shoulder.colour.g) < 0.02 &&
            Math.abs(colour.getZ(v) - shoulder.colour.b) < 0.02
          ) {
            k = shoulder.shoulder;
            break;
          }
        }
      }
      if (this.#triangle(a, b, c, k)) laid += 1;
    }
    return laid;
  }

  #triangle(a: Vector3, b: Vector3, c: Vector3, kind: number): boolean {
    // the plane y = px * x + pz * z + p0 through the three corners; a sideways triangle is no ground
    const ux = b.x - a.x;
    const uz = b.z - a.z;
    const uy = b.y - a.y;
    const vx = c.x - a.x;
    const vz = c.z - a.z;
    const vy = c.y - a.y;
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-6) return false;
    const ny = det / Math.sqrt((uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + det * det);
    if (Math.abs(ny) < 0.25) return false;
    const px = (uy * vz - vy * uz) / det;
    const pz = (ux * vy - vx * uy) / det;
    const p0 = a.y - px * a.x - pz * a.z;
    // scan the rows of cells the triangle spans: on each row's middle line, the span the triangle covers
    const cell = this.cell;
    const xs = [(a.x - this.minX) / cell, (b.x - this.minX) / cell, (c.x - this.minX) / cell];
    const zs = [(a.z - this.minZ) / cell, (b.z - this.minZ) / cell, (c.z - this.minZ) / cell];
    const zMin = Math.min(zs[0], zs[1], zs[2]);
    const zMax = Math.max(zs[0], zs[1], zs[2]);
    const r0 = Math.max(0, Math.ceil(zMin - 0.5));
    const r1 = Math.min(this.h - 1, Math.floor(zMax - 0.5));
    const stands = this.#options.standsOn(kind);
    for (let r = r0; r <= r1; r += 1) {
      const zc = r + 0.5;
      let xa = Infinity;
      let xb = -Infinity;
      for (let e = 0; e < 3; e += 1) {
        const f = (e + 1) % 3;
        const z0 = zs[e];
        const z1 = zs[f];
        if ((zc < z0 && zc < z1) || (zc > z0 && zc > z1) || z0 === z1) continue;
        const x = xs[e] + ((zc - z0) / (z1 - z0)) * (xs[f] - xs[e]);
        if (x < xa) xa = x;
        if (x > xb) xb = x;
      }
      if (xa > xb) continue;
      const c0 = Math.max(0, Math.ceil(xa - 0.5));
      const c1 = Math.min(this.w - 1, Math.floor(xb - 0.5));
      for (let col = c0; col <= c1; col += 1) {
        const i = r * this.w + col;
        if (this.kind[i] > kind) continue;
        this.kind[i] = kind;
        if (stands)
          this.height[i] =
            px * (this.minX + (col + 0.5) * cell) + pz * (this.minZ + zc * cell) + p0;
      }
    }
    return true;
  }

  /** Each cell within reach of a route: quarter metres from the route's edge (its half width off its middle). */
  #edges(path: RoutePath): void {
    const reach = this.#edgeReach;
    const cell = this.cell;
    for (let s = 0; s < path.samples.length; s += 2) {
      const p = path.samples[s];
      const half = p.width / 2;
      const c0 = Math.max(0, Math.floor((p.x - reach - this.minX) / cell));
      const c1 = Math.min(this.w - 1, Math.floor((p.x + reach - this.minX) / cell));
      const r0 = Math.max(0, Math.floor((p.z - reach - this.minZ) / cell));
      const r1 = Math.min(this.h - 1, Math.floor((p.z + reach - this.minZ) / cell));
      for (let r = r0; r <= r1; r += 1) {
        const dz = this.minZ + (r + 0.5) * cell - p.z;
        for (let col = c0; col <= c1; col += 1) {
          const dx = this.minX + (col + 0.5) * cell - p.x;
          const d = Math.sqrt(dx * dx + dz * dz) - half;
          const q = Math.max(0, Math.min(254, Math.round(d * 4)));
          const i = r * this.w + col;
          if (q < this.edge[i]) this.edge[i] = q;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- the blades

/**
 * The blade shape: a strip of 4 quads, x across (-1 to 1, the material sets its width), y up from 0 to 1 (its
 * height). The layer's attributes: `aRoot` (x, y, z, the blade's turn about up), `aBlade` (height, lean, phase, a
 * random), `aKind` (the kind 0 to 3, how dry 0 to 1).
 *
 * @returns The geometry, for a {@link CellLayer}.
 */
export function bladeShape(): InstancedBufferGeometry {
  const rows = 5;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r < rows; r += 1) {
    const t = r / (rows - 1);
    pos.push(-1, t, 0, 1, t, 0);
    if (r > 0) {
      const a = (r - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new Sphere(new Vector3(), 1e6);
  return g;
}

/** The instanced attributes a blade layer has (for a {@link CellLayer}). */
export const BLADE_ATTRIBUTES = { aRoot: 4, aBlade: 4, aKind: 2 };

/** One kind of blade: its width (metres at the root, before the layer's own) and its colours at the middle and the tip. */
export interface BladeKind {
  width: number;
  mid: [number, number, number];
  tip: [number, number, number];
}

/** How a layer's blades are drawn. */
export interface BladeSpec {
  /** The blades' width and height, times the kind's own. */
  width: number;
  height: number;
  /** Metres from the eye the blades fade in (none before the first, all by the second). */
  fadeIn: [number, number];
  /** Metres from the eye the blades thin out, and the share gone by the second. */
  fadeOut: [number, number];
  drop: number;
  /** The four kinds (`aKind.x` 0 to 3). */
  kinds: [BladeKind, BladeKind, BladeKind, BladeKind];
  /** The colours a dry blade goes toward, at the middle and the tip. */
  dry: { mid: [number, number, number]; tip: [number, number, number] };
  /** The colour at the root. */
  base: [number, number, number];
}

/**
 * A blade's material: its shape bent by its lean and the wind in the vertex stage, its colour by kind and height
 * along it.
 *
 * @param spec The drawing.
 * @returns The material.
 */
export function bladeMaterial(spec: BladeSpec): MeshStandardNodeMaterial {
  const uWidth = uniform(spec.width);
  const uHeight = uniform(spec.height);
  const uIn0 = uniform(spec.fadeIn[0]);
  const uIn1 = uniform(spec.fadeIn[1]);
  const uOut0 = uniform(spec.fadeOut[0]);
  const uOut1 = uniform(spec.fadeOut[1]);
  const uDrop = uniform(spec.drop);
  const root = attribute('aRoot', 'vec4');
  const blade = attribute('aBlade', 'vec4');
  const kindA = attribute('aKind', 'vec2');
  const t = positionGeometry.y;
  const kind = kindA.x;
  const [k0, k1, k2, k3] = spec.kinds;
  const pick = (a: number, b: number, c: number, d: number) =>
    select(
      kind.lessThan(0.5),
      float(a),
      select(kind.lessThan(1.5), float(b), select(kind.lessThan(2.5), float(c), float(d))),
    );
  type Colour = [number, number, number];
  const paint = (a: Colour, b: Colour, c: Colour, d: Colour) =>
    select(
      kind.lessThan(0.5),
      vec3(...a),
      select(kind.lessThan(1.5), vec3(...b), select(kind.lessThan(2.5), vec3(...c), vec3(...d))),
    );
  const m = new MeshStandardNodeMaterial();
  m.positionNode = Fn(() => {
    const dist = length(cameraPosition.xz.sub(root.xz));
    const keep = smoothstep(uIn0, uIn1, dist).mul(
      float(1).sub(smoothstep(uOut0, uOut1, dist).mul(uDrop)),
    );
    const kept = step(blade.w, keep);
    const h = blade.x.mul(uHeight).mul(kept);
    const wk = pick(k0.width, k1.width, k2.width, k3.width);
    // (wider further off: a blade thinner than a pixel flickers)
    const w = wk
      .mul(uWidth)
      .mul(float(1).add(dist.mul(0.05)))
      .mul(float(1).sub(t.mul(t)));
    const gust = sin(root.x.mul(0.15).add(time.mul(1.3)))
      .mul(0.5)
      .add(sin(root.z.mul(0.23).add(time.mul(0.9)).add(root.x.mul(0.05))).mul(0.5));
    const sway = float(0.18)
      .add(gust.mul(0.22))
      .mul(t)
      .mul(t)
      .mul(float(0.6).add(h.mul(1.2)))
      .add(
        sin(time.mul(3.1).add(blade.z.mul(6.28)))
          .mul(0.03)
          .mul(t),
      );
    const lean = blade.y.add(t.mul(t).mul(0.35));
    const ly = t.mul(h).mul(cos(lean.mul(0.6)));
    const lz = t
      .mul(h)
      .mul(sin(lean.mul(0.6)))
      .add(sway.mul(h));
    const lx = positionGeometry.x.mul(w);
    const c = cos(root.w);
    const s = sin(root.w);
    return vec3(
      root.x.add(lx.mul(c)).add(lz.mul(s)),
      root.y.add(ly),
      root.z.add(lz.mul(c)).sub(lx.mul(s)),
    );
  })();
  // (the blade faces its lean's way, its normal tilted up so both sides take the sun)
  m.normalNode = transformNormalToView(
    vec3(sin(root.w).mul(0.876), float(0.482), cos(root.w).mul(0.876)),
  );
  m.colorNode = Fn(() => {
    const dry = kindA.y;
    const base = vec3(...spec.base);
    const mid = paint(k0.mid, k1.mid, k2.mid, k3.mid);
    const tip = paint(k0.tip, k1.tip, k2.tip, k3.tip);
    const dryness = smoothstep(0.55, 0.8, dry);
    const midD = mix(mid, vec3(...spec.dry.mid), dryness);
    const tipD = mix(tip, vec3(...spec.dry.tip), dryness);
    const col = mix(mix(base, midD, smoothstep(0, 0.45, t)), tipD, smoothstep(0.4, 1, t));
    return col.mul(float(0.75).add(blade.w.mul(0.5)));
  })();
  m.roughness = 1;
  m.metalness = 0;
  m.side = DoubleSide;
  return m;
}

// ---------------------------------------------------------------- the stones

/**
 * One stone: an uneven, rounded shape about 1 across, its normals the sphere's (smooth, not faceted). The layer's
 * attributes: `aRoot` (x, y, z, the turn about up), `aStone` (size across, height share, tilt, a random).
 *
 * @param detail The shape's detail (icosahedron): 1 = 80 faces, 0 = 20.
 * @returns The geometry, for a {@link CellLayer}.
 */
export function stoneShape(detail: number): InstancedBufferGeometry {
  const g0 = new IcosahedronGeometry(1, detail).toNonIndexed();
  const pa = g0.getAttribute('position');
  const nrm = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i += 1) {
    const x = pa.getX(i);
    const y = pa.getY(i);
    const z = pa.getZ(i);
    const l = Math.hypot(x, y, z);
    nrm[i * 3] = x / l;
    nrm[i * 3 + 1] = y / l;
    nrm[i * 3 + 2] = z / l;
    const w = 0.85 + 0.15 * Math.sin(x * 5.1 + z * 3.7) * Math.cos(y * 4.3);
    pa.setXYZ(i, x * w, y * w, z * w);
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', pa);
  g.setAttribute('normal', new BufferAttribute(nrm, 3));
  g.boundingSphere = new Sphere(new Vector3(), 1e6);
  return g;
}

/** The instanced attributes a stone layer has (for a {@link CellLayer}). */
export const STONE_ATTRIBUTES = { aRoot: 4, aStone: 4 };

/** A painting of the ground a stone lies on: its texture over a box on the ground (x0, z0, width, depth). */
export interface GroundPainting {
  map: Texture;
  box: [number, number, number, number];
}

/**
 * The stones' material: placed, turned and sized in the vertex stage; coloured from the ground's painting under
 * them, and none where the painting is green (moss, lawn, hedges).
 *
 * @param spec Metres from the eye: none nearer than `from`, all gone by `to`.
 * @param paintings The ground's paintings (a stone outside every box takes the last).
 * @returns The material.
 */
export function stoneMaterial(
  spec: { from: number; to: number },
  paintings: readonly GroundPainting[],
): MeshStandardNodeMaterial {
  if (paintings.length === 0) throw new Error('stoneMaterial: a painting of the ground is needed');
  const uFrom = uniform(spec.from);
  const uTo = uniform(spec.to);
  const root = attribute('aRoot', 'vec4');
  const stone = attribute('aStone', 'vec4');
  const boxes = paintings.map((p) => ({
    map: p.map,
    at: uniform(vec2(p.box[0], p.box[1])),
    size: uniform(vec2(p.box[2], p.box[3])),
  }));
  // the painting under the stone: its place in whichever area holds it (the ground's UVs are (x - x0) / width, (z - z0) / depth)
  const painted = () => {
    const last = boxes[boxes.length - 1];
    const uvOf = (b: typeof last) => vec2(root.x.sub(b.at.x), root.z.sub(b.at.y)).div(b.size);
    let colour = texture(last.map, uvOf(last)).level(float(0)).rgb;
    for (let i = boxes.length - 2; i >= 0; i -= 1) {
      const b = boxes[i];
      const uv = uvOf(b);
      const inside = uv.x
        .greaterThan(0)
        .and(uv.x.lessThan(1))
        .and(uv.y.greaterThan(0))
        .and(uv.y.lessThan(1));
      colour = select(inside, texture(b.map, uv).level(float(0)).rgb, colour);
    }
    return colour;
  };
  const m = new MeshStandardNodeMaterial();
  m.positionNode = Fn(() => {
    const dist = length(cameraPosition.xz.sub(root.xz));
    const pc = painted();
    const gshare = pc.g.div(pc.r.add(pc.g).add(pc.b).add(0.01));
    const keep = step(uFrom, dist)
      .mul(float(1).sub(smoothstep(uTo.mul(0.7), uTo, dist)))
      .mul(float(1).sub(smoothstep(0.352, 0.378, gshare)));
    const sz = stone.x.mul(keep);
    const p = positionGeometry.mul(
      vec3(
        sz.mul(float(1).add(stone.w.mul(0.5))),
        sz.mul(stone.y),
        sz.mul(float(1.2).sub(stone.w.mul(0.3))),
      ),
    );
    const ct = cos(stone.z);
    const st = sin(stone.z);
    const tilted = vec3(p.x, p.y.mul(ct).sub(p.z.mul(st)), p.y.mul(st).add(p.z.mul(ct)));
    const c = cos(root.w);
    const s = sin(root.w);
    return vec3(
      root.x.add(tilted.x.mul(c)).add(tilted.z.mul(s)),
      root.y.add(tilted.y).add(sz.mul(0.12)),
      root.z.add(tilted.z.mul(c)).sub(tilted.x.mul(s)),
    );
  })();
  m.normalNode = Fn(() => {
    const n = normalize(
      normalGeometry.div(
        vec3(float(1).add(stone.w.mul(0.5)), stone.y, float(1.2).sub(stone.w.mul(0.3))),
      ),
    );
    const ct = cos(stone.z);
    const st = sin(stone.z);
    const tt = vec3(n.x, n.y.mul(ct).sub(n.z.mul(st)), n.y.mul(st).add(n.z.mul(ct)));
    const c = cos(root.w);
    const s = sin(root.w);
    return transformNormalToView(
      normalize(vec3(tt.x.mul(c).add(tt.z.mul(s)), tt.y, tt.z.mul(c).sub(tt.x.mul(s)))),
    );
  })();
  m.colorNode = Fn(() => {
    const pc = painted();
    // some stones paler (a cream limestone), some darker; a stone's underside darker
    const tone = float(0.82)
      .add(stone.w.mul(0.38))
      .mul(select(stone.w.greaterThan(0.8), float(1.25), float(1)));
    const low = smoothstep(-0.9, 0.5, positionGeometry.y).mul(0.45).add(0.55);
    return pc.mul(tone).mul(low);
  })();
  m.roughness = 0.93;
  m.metalness = 0;
  return m;
}
