/**
 * Cloth simulated: the under-clothes body posed from the rig's skin matrices, the garments dressed and bound the
 * cloth runtime's way, the solver stepped in its order. Nothing of the page or the card here: the same code runs in
 * place (`clothRuntime.ts`) or on its own thread (`clothWorker.ts`), handed plain arrays.
 *
 * The cloth runtime's code is under `vendor/`, as is. The dressing and the binding after it are the garment tools'
 * sequence as Fight Lab's `src/cloth.ts` carries it: pin the waist band, dress, then the body reference and the
 * material (no leash, no map the cloth runtime does not have).
 */
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  MeshBasicMaterial,
  type Object3D,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three/webgpu';

import type { Body, MeasureSource } from './vendor/body/body';
import { SkinProxy } from './vendor/body/skinProxy';
import { Garment } from './vendor/garments/garment';
import { classify, MATERIALS, materialText, SHAPE_REACH } from './vendor/garments/material';
import { buildClothGeometry, triangulateQuads } from './vendor/garments/mesh';
import { querySkin, SkinGrid } from './vendor/sim/skinCollider';
import type { Capsule, ClothGeometry, SolverParams } from './vendor/sim/types';
import { DEFAULT_PARAMS } from './vendor/sim/types';

/** The garment tools' reach for the skin the particles collide with, m (Fight Lab cloth.ts SKIN_REACH). */
const SKIN_REACH = 0.06;
/** The garment tools' cell for the skin grid, m. */
const SKIN_CELL = 0.04;
/** The garment tools' waist band (Garment.pinTopBandSkinned). */
const WAIST_BAND_M = 0.06;
/** The garment tools' frame cap for the solver, s. */
export const MAX_STEP_S = 1 / 20;

/** The body mesh as plain arrays: what a thread is handed. */
export interface BodyMeshData {
  readonly positions: Float32Array;
  readonly skinIndex: Uint16Array;
  readonly skinWeight: Float32Array;
  readonly index: Uint32Array | null;
  /** The skeleton's bones in order, each with its inverse bind matrix (16, column-major). */
  readonly bones: readonly { name: string; inverse: Float32Array }[];
}

/** What the sim is made from. */
export interface ClothSimInit {
  readonly body: BodyMeshData;
  readonly jointNames: readonly string[];
  readonly pieces: readonly { name: string; doc: Record<string, unknown> }[];
  readonly params?: Partial<SolverParams>;
}

/** A piece of the sim. */
export interface ClothSimPiece {
  readonly name: string;
  readonly vertexCount: number;
  /** The garment's triangles, 3 vertex indices each. */
  readonly indices: Uint32Array;
  /** The particles' positions, 3 a vertex, the rig frame: the solver's own array. */
  readonly positions: Float32Array;
}

/** Where a step's milliseconds went: the body re-posed and its normals, the grid rebuilt, the solver. */
export interface ClothStepParts {
  body: number;
  grid: number;
  solver: number;
}

/** The sim. */
export interface ClothSim {
  readonly pieces: readonly ClothSimPiece[];
  /** What the making found (for the console). */
  readonly note: string;
  /** The last step's milliseconds by part. */
  readonly parts: ClothStepParts;
  /**
   * One frame in the solver's order: the particles pick their skin against last frame's, the body is re-posed from the
   * skin matrices, the pins written, the solver stepped (the frame capped at 1/20 s).
   *
   * @param dt Seconds since the last step.
   * @param matrices The rig's skin matrices (16 a joint, bind to posed, the rig frame).
   * @returns The milliseconds it took.
   */
  step(dt: number, matrices: Float32Array): number;
  /** The garments back at their dressed rest, the body at the bind pose. */
  reset(): void;
  /** The solver's settings. */
  setParams(patch: Partial<SolverParams>): void;
  dispose(): void;
}

/**
 * A loaded glb's skinned mesh as plain arrays (the main thread, from three's loader).
 *
 * @param mesh The skinned mesh.
 * @returns Its arrays.
 */
export function bodyMeshData(mesh: SkinnedMesh): BodyMeshData {
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  const jnt = g.getAttribute('skinIndex');
  const wgt = g.getAttribute('skinWeight');
  const n = pos.count;
  const positions = new Float32Array(n * 3);
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    positions[i * 3] = pos.getX(i);
    positions[i * 3 + 1] = pos.getY(i);
    positions[i * 3 + 2] = pos.getZ(i);
    skinIndex[i * 4] = jnt.getX(i);
    skinIndex[i * 4 + 1] = jnt.getY(i);
    skinIndex[i * 4 + 2] = jnt.getZ(i);
    skinIndex[i * 4 + 3] = jnt.getW(i);
    skinWeight[i * 4] = wgt.getX(i);
    skinWeight[i * 4 + 1] = wgt.getY(i);
    skinWeight[i * 4 + 2] = wgt.getZ(i);
    skinWeight[i * 4 + 3] = wgt.getW(i);
  }
  let index: Uint32Array | null = null;
  if (g.index) {
    index = new Uint32Array(g.index.count);
    for (let i = 0; i < g.index.count; i++) index[i] = g.index.getX(i);
  }
  const bones = mesh.skeleton.bones.map((bone, i) => ({
    name: bone.name,
    inverse: new Float32Array((mesh.skeleton.boneInverses[i] ?? new Matrix4()).elements),
  }));
  return { positions, skinIndex, skinWeight, index, bones };
}

/**
 * A skinned mesh from the arrays (either thread): the geometry, a skeleton of bones with the inverse bind matrices,
 * bound at the identity.
 *
 * @param data The arrays.
 * @returns The mesh.
 */
export function buildSkinnedMesh(data: BodyMeshData): SkinnedMesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(data.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(data.skinWeight, 4));
  if (data.index) geometry.setIndex(new BufferAttribute(data.index, 1));
  const bones = data.bones.map((b) => {
    const bone = new Bone();
    bone.name = b.name;
    return bone;
  });
  const inverses = data.bones.map((b) => new Matrix4().fromArray(b.inverse));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.bind(new Skeleton(bones, inverses), new Matrix4());
  return mesh;
}

// ---------------------------------------------------------------- the garment file (loader.ts, on a document)
/** What the vendored loader reads of a garment file, as the dressing needs it. */
export interface LoadedGarment {
  geometry: ClothGeometry;
  guessed: Uint32Array;
  loops: { name?: string; vertices: number[] }[];
  materialText: string;
  material?: string;
}

function flatten(src: unknown, stride: number): Float64Array | null {
  if (!Array.isArray(src) || src.length === 0) return null;
  if (typeof src[0] === 'number') {
    const a = src as number[];
    return a.length % stride === 0 ? Float64Array.from(a) : null;
  }
  if (Array.isArray(src[0])) {
    const rows = src as number[][];
    const out = new Float64Array(rows.length * stride);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] ?? [];
      if (row.length < stride) return null;
      for (let k = 0; k < stride; k++) out[i * stride + k] = row[k] ?? 0;
    }
    return out;
  }
  return null;
}

function splitTriples(src: unknown): { pairs: Uint32Array; rest: Float32Array } | null {
  const flat = flatten(src, 3);
  if (!flat) return null;
  const n = flat.length / 3;
  const pairs = new Uint32Array(n * 2);
  const rest = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pairs[i * 2] = flat[i * 3] ?? 0;
    pairs[i * 2 + 1] = flat[i * 3 + 1] ?? 0;
    rest[i] = flat[i * 3 + 2] ?? 0;
  }
  return { pairs, rest };
}

/**
 * The garment file read into the cloth's geometry (the body of `loadGarment`, on a parsed document instead of a URL:
 * the vertices, the triangles or quads, the per-vertex UVs, the rest edges and bend pairs as measured, the loops).
 *
 * @param j The garment document.
 * @returns The geometry and what the dressing reads.
 */
export function parseGarmentDoc(j: Record<string, unknown>): LoadedGarment {
  const verts = flatten(j.vertices ?? j.positions, 3);
  if (!verts) throw new Error("the garment has no usable 'vertices'");
  const positions = Float32Array.from(verts);
  const vertexCount = positions.length / 3;
  const tri = flatten(j.triangles ?? j.faces, 3);
  const quadSrc = flatten(j.quads, 4);
  let indices: Uint32Array;
  if (tri) indices = Uint32Array.from(tri);
  else if (quadSrc) indices = triangulateQuads(Uint32Array.from(quadSrc));
  else throw new Error("the garment has no 'triangles' or 'quads'");
  const uvs = new Float32Array(vertexCount * 2);
  const uvVertex = flatten(j.uvVertex, 2);
  const uvCorner = flatten(j.uv ?? j.uvs, 2);
  if (uvVertex && uvVertex.length >= vertexCount * 2) {
    for (let i = 0; i < vertexCount * 2; i++) uvs[i] = uvVertex[i] ?? 0;
  } else if (uvCorner && uvCorner.length >= indices.length * 2) {
    for (let c = 0; c < indices.length; c++) {
      const v = indices[c] ?? 0;
      uvs[v * 2] = uvCorner[c * 2] ?? 0;
      uvs[v * 2 + 1] = uvCorner[c * 2 + 1] ?? 0;
    }
  } else {
    for (let i = 0; i < vertexCount; i++) {
      uvs[i * 2] = (positions[i * 3] ?? 0) * 2 + 0.5;
      uvs[i * 2 + 1] = (positions[i * 3 + 1] ?? 0) * 2;
    }
  }
  const edges = splitTriples(j.restEdges);
  const bends = splitTriples(j.bendPairs);
  const geometry: ClothGeometry =
    edges && bends
      ? {
          positions,
          indices,
          uvs,
          edges: edges.pairs,
          edgeRest: edges.rest,
          bendPairs: bends.pairs,
          bendRest: bends.rest,
        }
      : buildClothGeometry(positions, indices, uvs);
  const guessed = Uint32Array.from(Array.isArray(j.guessed) ? (j.guessed as number[]) : []);
  const loops = Array.isArray(j.boundaryLoops) ? (j.boundaryLoops as LoadedGarment['loops']) : [];
  return {
    geometry,
    guessed,
    loops,
    materialText: materialText(j),
    ...(typeof j.material === 'string' ? { material: j.material } : {}),
  };
}

// ---------------------------------------------------------------- the body, from the rig's skin matrices
/**
 * The `Body` over the under-clothes mesh, posed from the engine's skin matrices (bind to posed, the rig frame) by
 * joint name instead of three's bone transforms: each bone's world matrix is its skin matrix times its bind world
 * matrix, which is what the skin proxy's skinning reads (`Skeleton.update`).
 */
class SkinBody implements Body {
  readonly root: Object3D;
  readonly bones = new Map<string, Object3D>();
  readonly skinnedMesh: SkinnedMesh;
  readonly isPlaceholder = false;
  readonly clipNames: string[] = [];
  scale = 1;
  private readonly bindWorld: Matrix4[] = [];
  /** Per bone of the mesh's skeleton, the package joint it is (by name), or -1. */
  private readonly joint: Int32Array;
  private readonly tmp = new Matrix4();

  constructor(mesh: SkinnedMesh, jointNames: readonly string[]) {
    this.root = mesh;
    this.skinnedMesh = mesh;
    const sk = mesh.skeleton;
    this.joint = new Int32Array(sk.bones.length).fill(-1);
    sk.bones.forEach((bone, i) => {
      this.bones.set(bone.name, bone);
      this.bindWorld.push(new Matrix4().copy(sk.boneInverses[i] ?? new Matrix4()).invert());
      this.joint[i] = jointNames.indexOf(bone.name);
    });
    mesh.matrixWorld.identity();
    mesh.bindMatrix.identity();
    mesh.bindMatrixInverse.identity();
    this.restPose();
  }

  /** The bind pose: every bone at its bind world matrix. */
  restPose(): void {
    const sk = this.skinnedMesh.skeleton;
    sk.bones.forEach((bone, i) => {
      bone.matrixWorld.copy(this.bindWorld[i] ?? this.tmp.identity());
    });
  }

  /**
   * The pose from the engine's skin matrices (16 floats a joint, column-major, bind to posed).
   *
   * @param matrices The skin matrices.
   */
  poseFrom(matrices: Float32Array): void {
    const sk = this.skinnedMesh.skeleton;
    sk.bones.forEach((bone, i) => {
      const j = this.joint[i] ?? -1;
      const bind = this.bindWorld[i];
      if (j < 0) return;
      this.tmp.fromArray(matrices, j * 16);
      bone.matrixWorld.multiplyMatrices(this.tmp, bind);
    });
  }

  /** How many of the mesh's bones the package's joints name. */
  get matched(): number {
    let n = 0;
    for (const j of this.joint) if (j >= 0) n++;
    return n;
  }

  /** The bones' bind positions against the package's joints' rest positions: the largest gap, mm. */
  bindGapMm(restJoints: readonly (readonly [number, number, number])[]): number {
    let worst = 0;
    const p = new Vector3();
    this.skinnedMesh.skeleton.bones.forEach((_bone, i) => {
      const j = this.joint[i] ?? -1;
      const bind = this.bindWorld[i];
      const rest = j >= 0 ? restJoints[j] : undefined;
      if (!rest) return;
      p.setFromMatrixPosition(bind);
      const d = Math.hypot(p.x - rest[0], p.y - rest[1], p.z - rest[2]);
      if (d > worst) worst = d;
    });
    return worst * 1000;
  }

  getBoneMatrixWorld(name: string): Matrix4 | null {
    return this.bones.get(name)?.matrixWorld ?? null;
  }
  getCapsules(): Capsule[] {
    return [];
  }
  measureSource(): MeasureSource | null {
    return null;
  }
  setScale(scale: number): void {
    this.scale = scale;
  }
  playClip(): void {
    /* posed by the rig */
  }
  setPaused(): void {
    /* posed by the rig */
  }
  setSpeed(): void {
    /* posed by the rig */
  }
  setSkinVisible(): void {
    /* never drawn */
  }
  setWireframe(): void {
    /* never drawn */
  }
  update(): void {
    /* posed by the rig */
  }
  dispose(): void {
    /* nothing of its own */
  }
}

// ---------------------------------------------------------------- the binding after dressing (Fight Lab cloth.ts)
/** Per skin vertex its limb, as the garment tools map it: 0 the trunk and the head, 1-2 the arms, 3-4 the legs. */
function limbOf(bone: string): number {
  const side = /^(Left|L_|l_)/.test(bone) ? 0 : /^(Right|R_|r_)/.test(bone) ? 1 : -1;
  if (side < 0) return 0;
  if (/Arm|Hand|Shoulder|Clavicle|Elbow|Wrist|Finger|Thumb|Index|Middle|Ring|Pinky/i.test(bone))
    return 1 + side;
  if (/Leg|Shin|Knee|Thigh|Calf|Foot|Toe|Ankle/i.test(bone)) return 3 + side;
  return 0;
}

function skinLimbs(sp: SkinProxy): Uint8Array {
  const L = new Uint8Array(sp.count);
  for (let v = 0; v < sp.count; v++) L[v] = limbOf(sp.dominantBone(v));
  return L;
}

/** A garment with a tube round a leg (hasLegTubes): one of its openings' centres lies inside a leg at rest. */
function hasLegTubes(
  loops: LoadedGarment['loops'],
  X: Float32Array,
  grid: SkinGrid,
  limb: Uint8Array,
): boolean {
  for (const l of loops) {
    if (!l.vertices.length) continue;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const v of l.vertices) {
      cx += X[v * 3] ?? 0;
      cy += X[v * 3 + 1] ?? 0;
      cz += X[v * 3 + 2] ?? 0;
    }
    cx /= l.vertices.length;
    cy /= l.vertices.length;
    cz /= l.vertices.length;
    const u = grid.nearest(cx, cy, cz, 0.3);
    if (u >= 0 && (limb[u] ?? 0) >= 3 && querySkin(cx, cy, cz, grid, u).dist < 0) return true;
  }
  return false;
}

/**
 * The body reference and the material on the dressed garment (the garment tools' dress(): `Garment.bindBodyRef`,
 * then the material's damping and stiffness relative to that reference, within SHAPE_REACH).
 *
 * @returns The material class and how many particles over the legs the trunk carries.
 */
function bindBodyAndMaterial(
  gm: Garment,
  ld: LoadedGarment,
  sp: SkinProxy,
  grid: SkinGrid,
): { material: string; offLegs: number; legs: boolean } {
  const limb = skinLimbs(sp);
  const legs = hasLegTubes(ld.loops, gm.geo.positions, grid, limb);
  const offLegs = gm.bindBodyRef(sp, grid, limb, legs);
  const cls = classify(ld.materialText, ld.material).cls;
  const m = MATERIALS[cls];
  gm.solver.damping = m.damping;
  gm.solver.stiffness = m.stiffness;
  gm.solver.stiffnessReach = SHAPE_REACH;
  gm.solver.slideTargets = true;
  return { material: cls, offLegs, legs };
}

// ---------------------------------------------------------------- the sim
/**
 * The sim from the arrays: the body, the skin proxy and grid, each garment dressed and bound.
 *
 * @param init What it is made from.
 * @returns The sim.
 */
export function createClothSim(init: ClothSimInit): ClothSim {
  const mesh = buildSkinnedMesh(init.body);
  const body = new SkinBody(mesh, init.jointNames);
  const notes: string[] = [];
  if (body.matched < mesh.skeleton.bones.length)
    notes.push(
      `${String(mesh.skeleton.bones.length - body.matched)} of her body's ${String(mesh.skeleton.bones.length)} bones are not the package's joints`,
    );
  const params: SolverParams = { ...DEFAULT_PARAMS, ...init.params };
  const proxy = new SkinProxy(mesh);
  const grid = new SkinGrid(SKIN_CELL);
  proxy.update();
  grid.build(proxy);
  const garments: { name: string; loaded: LoadedGarment; garment: Garment }[] = [];
  for (const p of init.pieces) {
    const loaded = parseGarmentDoc(p.doc);
    const garment = new Garment(
      { name: p.name, geometry: loaded.geometry, colour: 0x999999, massPerVertex: 0.01 },
      body,
    );
    garment.guessed = new Set(loaded.guessed);
    const pins = garment.pinTopBandSkinned(WAIST_BAND_M, grid);
    const dressed = garment.dress(body, [], params, 0, grid, true, true, 1.0, null);
    const bound = bindBodyAndMaterial(garment, loaded, proxy, grid);
    notes.push(
      `${p.name}: ${String(garment.vertexCount)} vertices, ${String(pins.pinned)} pinned at the waist, ${String(dressed.tethers)} tethers; material ${bound.material}, ` +
        (bound.legs
          ? 'its leg tubes carried by the legs'
          : `${String(bound.offLegs)} particles over the legs carried by the trunk`),
    );
    garments.push({ name: p.name, loaded, garment });
  }
  let simTime = 0;
  let disposed = false;
  const parts: ClothStepParts = { body: 0, grid: 0, solver: 0 };
  return {
    pieces: garments.map((g) => ({
      name: g.name,
      vertexCount: g.garment.vertexCount,
      indices: g.loaded.geometry.indices,
      positions: g.garment.solver.pos,
    })),
    note: notes.join('; '),
    parts,
    step(dt, matrices) {
      if (disposed) return 0;
      const t0 = performance.now();
      const step = Number.isFinite(dt) ? Math.min(Math.max(0, dt), MAX_STEP_S) : 0;
      simTime += step;
      // the solver's order: the particles pick their nearest skin against last frame's skin, then the skin is re-posed
      for (const g of garments)
        g.garment.solver.setSkin(grid, SKIN_REACH + params.thickness + params.skinOffset);
      body.poseFrom(matrices);
      proxy.update();
      const t1 = performance.now();
      grid.build(proxy);
      const t2 = performance.now();
      for (const g of garments) {
        g.garment.writePinTargets(body, proxy);
        g.garment.solver.step(step, params, simTime);
        g.garment.syncMesh();
      }
      const t3 = performance.now();
      parts.body = t1 - t0;
      parts.grid = t2 - t1;
      parts.solver = t3 - t2;
      return t3 - t0;
    },
    reset() {
      body.restPose();
      proxy.update();
      grid.build(proxy);
      for (const g of garments) g.garment.reset();
    },
    setParams(patch) {
      Object.assign(params, patch);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const g of garments) g.garment.dispose();
    },
  };
}
