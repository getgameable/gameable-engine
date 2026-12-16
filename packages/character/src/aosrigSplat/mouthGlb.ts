/**
 * The mouth the studio froze for a package (`mouth.glb`, `mouth_texture.png`, `mouth.json`,
 * beside the five checked files): the head model's teeth, gums, tongue and
 * mouth bag at rest in the package's frame, one mesh each, every triangle corner its own
 * vertex with a texture coordinate into its part's quarter of the picture. No GPU here:
 * `mouthRuntime.ts` draws it (`AosrigMouth.mode`), and everything below runs in node.
 *
 * The meshes' triangles are the head pack's mouth triangles in the pack's order, part by
 * part, so each corner is one of the pack's mouth vertices: the runtime moves it with the
 * head's own expressed vertex, as it moves the pack's mouth, and keeps the package's rest
 * place (a millimetre or so from the pack's rest: the studio's registration of the head).
 */
import type { FaceSplats, MouthMesh } from './mouth.js';

/** `mouth.json`, as far as the engine reads it. */
export interface MouthMeshInfo {
  /** The meshes' file, `mouth.glb`. */
  glb: string;
  /** The picture, `mouth_texture.png`. */
  texture: string;
  /**
   * How far the studio sets the mouth back along the face's forward so it sits behind the
   * splat's lips (metres), when the package says; the engine measures it otherwise.
   */
  setBackM?: number;
}

/** The files the package's frozen mouth comes as. */
export interface AosrigMouthMeshFiles {
  info: MouthMeshInfo;
  glb: Uint8Array;
  /** The picture's bytes (PNG), when it was fetched (the textured mode only). */
  texture?: Uint8Array;
}

/** One part of `mouth.glb`, expanded to its triangles' corners. */
export interface MouthGlbPart {
  /** The node's name: `mouth_teeth`, `mouth_gums`, `mouth_tongue`, `mouth_bag`. */
  name: string;
  /** x y z per corner, three corners per triangle, the package's frame. */
  positions: Float32Array;
  /** u v per corner (glTF's: v runs down the picture). */
  uvs: Float32Array;
}

/**
 * Read `mouth.json`.
 *
 * @param value The parsed JSON.
 * @returns What the engine reads.
 * @throws {Error} When it does not name the two files.
 */
export function parseMouthMeshInfo(value: unknown): MouthMeshInfo {
  const v = (value ?? {}) as Record<string, unknown>;
  const name = (x: unknown): string => {
    if (typeof x !== 'string' || !/^[\w.-]+$/.test(x))
      throw new Error('aosrig-splat: mouth.json does not name its files');
    return x;
  };
  const info: MouthMeshInfo = { glb: name(v.glb), texture: name(v.texture) };
  if (typeof v.setBackM === 'number' && Number.isFinite(v.setBackM) && v.setBackM >= 0 && v.setBackM < 0.03)
    info.setBackM = v.setBackM;
  return info;
}

/**
 * The parts of `mouth.glb` (one triangle-list primitive per node, positions and texture
 * coordinates, indexed or not), each expanded to its corners in triangle order.
 *
 * @param bytes The GLB.
 * @returns The parts, in the file's node order.
 * @throws {Error} When it is not a GLB of that shape.
 */
export function parseMouthGlb(bytes: Uint8Array): MouthGlbPart[] {
  const bad = (what: string): never => {
    throw new Error(`aosrig-splat: mouth.glb ${what}`);
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 28 || view.getUint32(0, true) !== 0x46546c67) bad('is not a GLB');
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLength + 8 > bytes.length)
    bad('has no JSON chunk');
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as {
    nodes?: { name?: string; mesh?: number }[];
    meshes?: { primitives: { attributes: Record<string, number>; indices?: number; mode?: number }[] }[];
    accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }[];
    bufferViews?: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  };
  const binAt = 20 + jsonLength;
  if (view.getUint32(binAt + 4, true) !== 0x004e4942) bad('has no binary chunk');
  const bin = bytes.subarray(binAt + 8, binAt + 8 + view.getUint32(binAt, true));
  const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 };
  const read = (index: number | undefined, type: string): Float32Array | Uint32Array => {
    const a = index === undefined ? undefined : json.accessors?.[index];
    const bv = a?.bufferView === undefined ? undefined : json.bufferViews?.[a.bufferView];
    if (!a || !bv || a.type !== type) return bad('has an accessor it cannot read');
    const width = WIDTH[type];
    const size = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 0;
    if (!size) bad('has a component type it cannot read');
    const stride = bv.byteStride ?? width * size;
    const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (start + stride * (a.count - 1) + width * size > bin.length) bad('is cut short');
    const d = new DataView(bin.buffer, bin.byteOffset + start);
    const out = a.componentType === 5126 ? new Float32Array(a.count * width) : new Uint32Array(a.count * width);
    for (let i = 0; i < a.count; i++)
      for (let c = 0; c < width; c++) {
        const o = i * stride + c * size;
        out[i * width + c] =
          a.componentType === 5126 ? d.getFloat32(o, true) : size === 4 ? d.getUint32(o, true) : d.getUint16(o, true);
      }
    return out;
  };
  const parts: MouthGlbPart[] = [];
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    const prim = json.meshes?.[node.mesh]?.primitives[0];
    if (!prim || (prim.mode ?? 4) !== 4) bad('has a mesh that is not triangles');
    const p = read(prim?.attributes.POSITION, 'VEC3');
    const t = read(prim?.attributes.TEXCOORD_0, 'VEC2');
    const n = p.length / 3;
    const idx = prim?.indices === undefined ? null : read(prim.indices, 'SCALAR');
    const corners = idx ? idx.length : n;
    if (corners % 3 !== 0 || t.length !== n * 2) bad('has a mesh of the wrong size');
    const positions = new Float32Array(corners * 3),
      uvs = new Float32Array(corners * 2);
    for (let j = 0; j < corners; j++) {
      const i = idx ? idx[j] : j;
      if (i >= n) bad('names a vertex it does not have');
      positions.set(p.subarray(i * 3, i * 3 + 3), j * 3);
      uvs.set(t.subarray(i * 2, i * 2 + 2), j * 2);
    }
    parts.push({ name: node.name ?? '', positions, uvs });
  }
  if (!parts.length) bad('has no meshes');
  return parts;
}

/** The package's meshes laid on the pack's mouth: what the runtime draws per corner. */
export interface MouthCorners {
  /** Per corner, its vertex in the mouth mesh (an index into `MouthMesh.ids`), part by part in `mesh.tris` order. */
  vertex: Uint32Array;
  /** Per corner, its texture coordinate. */
  uv: Float32Array;
  /** Per mouth-mesh vertex, the package's rest place less the pack's (x y z, metres). */
  offsets: Float32Array;
  /** The largest of those offsets, metres. */
  largest: number;
}

/** A package's mesh may stand this far from the pack's rest before it is refused (metres). */
const OFFSET_LIMIT_M = 0.006;

/**
 * Lay `mouth.glb`'s parts on the pack's mouth mesh, triangle for triangle: part k of the
 * mesh is the glb's node named `mouth_<name>` (the bag: `mouth_bag`), or its k-th node.
 *
 * @param parts `parseMouthGlb`'s parts.
 * @param mesh The pack's mouth (`buildMouthMesh`).
 * @param rest The pack's rest vertices in the character frame (`restVertices`).
 * @returns The corners and each vertex's offset.
 * @throws {Error} When a part's triangles are not the pack's, or stand too far from them.
 */
export function mapMouthGlb(parts: MouthGlbPart[], mesh: MouthMesh, rest: ArrayLike<number>): MouthCorners {
  const total = mesh.tris.length;
  const vertex = new Uint32Array(total);
  const uv = new Float32Array(total * 2);
  const sum = new Float64Array(mesh.ids.length * 3);
  const seen = new Uint32Array(mesh.ids.length);
  for (let k = 0; k < mesh.groups.length; k++) {
    const want = k === mesh.bag ? 'mouth_bag' : `mouth_${mesh.groups[k].name}`;
    const part = parts.find((p) => p.name === want) ?? parts.at(k);
    const t0 = mesh.partStart[k],
      t1 = mesh.partStart[k + 1];
    if (!part || part.positions.length !== (t1 - t0) * 9)
      throw new Error(`aosrig-splat: mouth.glb's ${want} is not the head's (${String(t1 - t0)} triangles)`);
    for (let j = 0; j < (t1 - t0) * 3; j++) {
      const c = t0 * 3 + j;
      const i = mesh.tris[c];
      vertex[c] = i;
      uv[c * 2] = part.uvs[j * 2];
      uv[c * 2 + 1] = part.uvs[j * 2 + 1];
      const id = mesh.ids[i];
      for (let a = 0; a < 3; a++) sum[i * 3 + a] += part.positions[j * 3 + a] - rest[id * 3 + a];
      seen[i]++;
    }
  }
  const offsets = new Float32Array(mesh.ids.length * 3);
  let largest = 0;
  for (let i = 0; i < mesh.ids.length; i++) {
    if (!seen[i]) continue;
    for (let a = 0; a < 3; a++) offsets[i * 3 + a] = sum[i * 3 + a] / seen[i];
    largest = Math.max(largest, Math.hypot(offsets[i * 3], offsets[i * 3 + 1], offsets[i * 3 + 2]));
  }
  if (!(largest < OFFSET_LIMIT_M))
    throw new Error(
      `aosrig-splat: mouth.glb stands ${(largest * 1000).toFixed(1)} mm from the head's mouth`,
    );
  return { vertex, uv, offsets, largest };
}

/** The studio's set-back is clipped to this (metres). */
const RECESS_MAX_M = 0.012;

/**
 * How far the splat's lips stand behind the head model's (metres, 0 when they do not): for
 * each vertex of the lips' inner rim, the front-most opaque point within 3 mm of the line
 * through it along the face's forward (and 15 mm of it), less the vertex; the median, turned
 * round. The studio's rule (`face_gnm_api.mouth_recess`, measured there on the lips' outside:
 * Tala 5.9 mm), here on the rim, the lips the engine has; a package that states its
 * `setBackM` is taken at its word instead.
 *
 * @param face The face's splats.
 * @param rest The pack's rest vertices in the character frame.
 * @param rim The lips' inner rim, pack vertex ids.
 * @param forward The face's forward at the mouth (unit).
 * @returns Metres.
 */
export function mouthRecess(
  face: FaceSplats,
  rest: ArrayLike<number>,
  rim: ArrayLike<number>,
  forward: readonly [number, number, number],
): number {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < rim.length; k++)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], rest[rim[k] * 3 + a] - 0.015);
      hi[a] = Math.max(hi[a], rest[rim[k] * 3 + a] + 0.015);
    }
  const near: number[] = [];
  const p: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < face.count; i++) {
    face.position(i, p);
    if (p[0] < lo[0] || p[0] > hi[0] || p[1] < lo[1] || p[1] > hi[1] || p[2] < lo[2] || p[2] > hi[2]) continue;
    if (face.opacity(i) <= 0.5) continue;
    near.push(p[0], p[1], p[2]);
  }
  const ahead: number[] = [];
  const [fx, fy, fz] = forward;
  for (let k = 0; k < rim.length; k++) {
    const vx = rest[rim[k] * 3],
      vy = rest[rim[k] * 3 + 1],
      vz = rest[rim[k] * 3 + 2];
    let best = -Infinity;
    for (let j = 0; j < near.length; j += 3) {
      const dx = near[j] - vx,
        dy = near[j + 1] - vy,
        dz = near[j + 2] - vz;
      if (dx * dx + dy * dy + dz * dz > 0.015 * 0.015) continue;
      const along = dx * fx + dy * fy + dz * fz;
      const lat = Math.hypot(dx - along * fx, dy - along * fy, dz - along * fz);
      if (lat < 0.003 && along > best) best = along;
    }
    if (best > -Infinity) ahead.push(best);
  }
  if (!ahead.length) return 0;
  ahead.sort((a, b) => a - b);
  const mid = ahead.length >> 1;
  const median = ahead.length % 2 ? ahead[mid] : (ahead[mid - 1] + ahead[mid]) / 2;
  return Math.min(Math.max(-median, 0), RECESS_MAX_M);
}
