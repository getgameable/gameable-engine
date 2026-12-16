/**
 * A glb's meshes read with no three.js, for the authority: each node's mesh in the file's own frame (the node's
 * transform and its parents' applied), positions as metres and triangles as indices. Takes the files the drops
 * are made of: quantized positions (`KHR_mesh_quantization`: integer positions scaled by the node) and meshopt
 * buffers (`EXT_meshopt_compression`, decoded by the standalone decoder the caller hands in; it carries no three).
 */

/** What decodes a meshopt buffer: the shape of `MeshoptDecoder` (three/examples/jsm/libs/meshopt_decoder.module.js). */
export interface MeshoptDecoderLike {
  readonly ready?: Promise<unknown>;
  decodeGltfBuffer(
    target: Uint8Array,
    count: number,
    stride: number,
    source: Uint8Array,
    mode: string,
    filter?: string,
  ): void;
}

/** One mesh of the file, in the file's frame. */
export interface GlbMesh {
  /** The node's name, else the mesh's, else ''. */
  readonly name: string;
  /** Metres, three a point, the node's transform applied. */
  readonly positions: Float32Array;
  /** Three a triangle. */
  readonly indices: Uint32Array;
}

interface GlbDoc {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: {
    name?: string;
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }[];
  meshes?: {
    name?: string;
    primitives: { attributes: { POSITION?: number }; indices?: number; mode?: number }[];
  }[];
  accessors?: {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: string;
  }[];
  bufferViews?: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
    extensions?: {
      EXT_meshopt_compression?: {
        buffer: number;
        byteOffset?: number;
        byteLength: number;
        byteStride: number;
        count: number;
        mode: string;
        filter?: string;
      };
    };
  }[];
  buffers?: { byteLength: number; uri?: string }[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const MAX: Record<number, number> = {
  5120: 127,
  5121: 255,
  5122: 32767,
  5123: 65535,
  5125: 4294967295,
};

/**
 * Read a glb's meshes.
 *
 * @param file The file's bytes.
 * @param decoder The meshopt decoder, when the file's buffers are compressed.
 * @returns The meshes, in the file's frame.
 * @throws {Error} When the file is not a glb, or needs a decoder it was not given.
 */
export async function readGlbMeshes(
  file: ArrayBuffer,
  decoder?: MeshoptDecoderLike,
): Promise<GlbMesh[]> {
  const view = new DataView(file);
  if (file.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error('readGlbMeshes: not a glb');
  }
  const jsonLength = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, jsonLength))) as GlbDoc;
  let bin: Uint8Array | null = null;
  const at = 20 + jsonLength;
  if (at + 8 <= file.byteLength && view.getUint32(at + 4, true) === 0x004e4942) {
    bin = new Uint8Array(file, at + 8, view.getUint32(at, true));
  }
  const buffers = (doc.buffers ?? []).map((b, i) => {
    if (b.uri !== undefined) throw new Error(`readGlbMeshes: buffer ${String(i)} is a file apart`);
    // (a meshopt file's fallback buffer has no bytes of its own: its views are decoded)
    return i === 0 && bin !== null ? bin : new Uint8Array(0);
  });
  if (decoder?.ready !== undefined) await decoder.ready;
  const views = new Map<number, Uint8Array>();
  const bufferViews = doc.bufferViews ?? [];
  const accessors = doc.accessors ?? [];
  const bufferView = (k: number): { bytes: Uint8Array; stride: number } => {
    if (k < 0 || k >= bufferViews.length) {
      throw new Error(`readGlbMeshes: no buffer view ${String(k)}`);
    }
    const bv = bufferViews[k];
    const packed = bv.extensions?.EXT_meshopt_compression;
    let bytes = views.get(k);
    if (bytes === undefined) {
      if (packed !== undefined) {
        if (decoder === undefined) {
          throw new Error('readGlbMeshes: the file is meshopt-compressed and no decoder was given');
        }
        if (packed.buffer < 0 || packed.buffer >= buffers.length) {
          throw new Error('readGlbMeshes: a packed view names no buffer');
        }
        const source = buffers[packed.buffer];
        const target = new Uint8Array(packed.count * packed.byteStride);
        decoder.decodeGltfBuffer(
          target,
          packed.count,
          packed.byteStride,
          source.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength),
          packed.mode,
          packed.filter,
        );
        bytes = target;
      } else {
        if (bv.buffer < 0 || bv.buffer >= buffers.length) {
          throw new Error('readGlbMeshes: a view names no buffer');
        }
        const source = buffers[bv.buffer];
        bytes = source.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
      }
      views.set(k, bytes);
    }
    return { bytes, stride: packed?.byteStride ?? bv.byteStride ?? 0 };
  };
  const accessor = (k: number): Float64Array => {
    if (k < 0 || k >= accessors.length) throw new Error(`readGlbMeshes: no accessor ${String(k)}`);
    const a = accessors[k];
    const n = COMPONENTS[a.type] ?? 1;
    const size = BYTES[a.componentType] ?? 4;
    const out = new Float64Array(a.count * n);
    if (a.bufferView === undefined) return out;
    const { bytes, stride } = bufferView(a.bufferView);
    const step = stride > 0 ? stride : n * size;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = a.byteOffset ?? 0;
    const max = MAX[a.componentType] ?? 1;
    for (let i = 0; i < a.count; i += 1) {
      for (let c = 0; c < n; c += 1) {
        const o = start + i * step + c * size;
        let value: number;
        switch (a.componentType) {
          case 5120:
            value = dv.getInt8(o);
            break;
          case 5121:
            value = dv.getUint8(o);
            break;
          case 5122:
            value = dv.getInt16(o, true);
            break;
          case 5123:
            value = dv.getUint16(o, true);
            break;
          case 5125:
            value = dv.getUint32(o, true);
            break;
          default:
            value = dv.getFloat32(o, true);
        }
        out[i * n + c] = a.normalized === true ? Math.max(-1, value / max) : value;
      }
    }
    return out;
  };
  const nodes = doc.nodes ?? [];
  const roots =
    doc.scenes?.[doc.scene ?? 0]?.nodes ??
    nodes.map((_, i) => i).filter((i) => !nodes.some((n) => n.children?.includes(i)));
  const meshes: GlbMesh[] = [];
  const walk = (k: number, parent: Float64Array): void => {
    if (k < 0 || k >= nodes.length) return;
    const node = nodes[k];
    const world = multiply(parent, localMatrix(node));
    if (node.mesh !== undefined) {
      const meshList = doc.meshes ?? [];
      if (node.mesh < 0 || node.mesh >= meshList.length) return;
      const mesh = meshList[node.mesh];
      for (const prim of mesh.primitives) {
        if (prim.mode !== undefined && prim.mode !== 4) continue;
        if (prim.attributes.POSITION === undefined) continue;
        const local = accessor(prim.attributes.POSITION);
        const positions = new Float32Array(local.length);
        for (let i = 0; i + 2 < local.length; i += 3) {
          const x = local[i];
          const y = local[i + 1];
          const z = local[i + 2];
          positions[i] = world[0] * x + world[4] * y + world[8] * z + world[12];
          positions[i + 1] = world[1] * x + world[5] * y + world[9] * z + world[13];
          positions[i + 2] = world[2] * x + world[6] * y + world[10] * z + world[14];
        }
        let indices: Uint32Array;
        if (prim.indices !== undefined) {
          const read = accessor(prim.indices);
          indices = new Uint32Array(read.length);
          for (let i = 0; i < read.length; i += 1) indices[i] = read[i];
        } else {
          indices = new Uint32Array(local.length / 3);
          for (let i = 0; i < indices.length; i += 1) indices[i] = i;
        }
        meshes.push({ name: node.name ?? mesh.name ?? '', positions, indices });
      }
    }
    for (const child of node.children ?? []) walk(child, world);
  };
  for (const root of roots) walk(root, IDENTITY);
  return meshes;
}

const IDENTITY = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * A node's own matrix (column-major, as glTF has it).
 *
 * @param node The node.
 * @returns Its matrix.
 */
function localMatrix(node: NonNullable<GlbDoc['nodes']>[number]): Float64Array {
  if (node.matrix !== undefined && node.matrix.length === 16) return Float64Array.from(node.matrix);
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;
  return new Float64Array([
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ]);
}

/**
 * The product of two column-major matrices.
 *
 * @param a The first (the parent).
 * @param b The second (the child).
 * @returns a × b.
 */
function multiply(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

/**
 * The box round some meshes.
 *
 * @param meshes The meshes.
 * @returns The lowest and highest corner, or null for no points.
 */
export function meshBounds(
  meshes: readonly GlbMesh[],
): { min: [number, number, number]; max: [number, number, number] } | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) {
    for (let i = 0; i + 2 < m.positions.length; i += 3) {
      for (let c = 0; c < 3; c += 1) {
        const v = m.positions[i + c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}
