/**
 * Several layers of points drawn as ONE splat.
 *
 * Splats sort only against others in the same object (`docs/concepts/splats.md`, Draw order). A
 * world made of several places that overlap (and a backdrop behind them all) is therefore one
 * object: every layer's gaussians are brought to the object's own frame once, when the layer
 * arrives, and from then on they are sorted and drawn together, with the loose things that come
 * as points (`createSplatPartsIn`).
 *
 * On WebGPU the object is a dynamic splat with room for a number of gaussians: a layer is given
 * slots, its gaussians are copied into the object's buffers a piece a frame (mapped staging
 * buffers, never a long frame), and a layer let go has its slots made invisible and free again.
 * There is no second copy on the card and no pass that runs every frame: a layer is written once.
 *
 * On the WebGL fallback the object is a static splat rebuilt on the CPU whenever a layer comes
 * or goes: the simplest thing that is right from every view. It costs one long frame a change
 * (about a second for a million points), so it is meant for the lighter copies.
 *
 * A layer's file is fetched, unpacked and put in the object's frame in a worker
 * ({@link createSplatLayerLoader}), so a place arriving while the rider moves costs the page's
 * own thread only its uploads.
 */
import { gameUrl } from '@gameable/assets';
import { createGaussianSplatGeometry } from 'three/addons/utils/GaussianSplatUtils.js';
import { BufferAttribute, BufferGeometry as Geometry, Sphere, Vector3 } from 'three/webgpu';
import type { BufferGeometry, Camera, Object3D, WebGPURenderer } from 'three/webgpu';

import { AnimatedSplat, SPLAT_RENDER_ORDER } from './AnimatedSplat.js';
import { getGPUDevice, isWebGPUBackend, releaseStorageAttribute } from './backendBuffers.js';
import { createSplatPartsIn, type SplatPartsIn } from './parts.js';
import { StagingUploader } from './place/staging.js';
import { createSlotAllocator, type SlotRange } from './slots.js';
import { initCountingSortPatch } from './sortPatch.js';
import { createSplatObject, loadSplat, type SplatAsset } from './static.js';
import { padStorageCapacity } from './three-fork/AnimatedGaussianSplat.js';

/** A layer's gaussians in the joined object's own frame, in the layout of the object's buffers. */
export interface JoinedGaussians {
  /** How many. */
  readonly count: number;
  /** Four floats each: the centre, then 1. */
  readonly center: Float32Array;
  /** Four floats each: the covariance's `c00, c01, c02, c11`. */
  readonly covA: Float32Array;
  /** Four floats each: `c12, c22, 0, 0`. */
  readonly covB: Float32Array;
  /** One word each: red, green, blue, opacity, a byte apiece, red lowest. */
  readonly color: Uint32Array;
  /** The low corner of the centres. */
  readonly min: [number, number, number];
  /** The high corner of the centres. */
  readonly max: [number, number, number];
}

/**
 * Unpack an `.spz` file (already gunzipped; versions 2 and 3) straight into a joined object's
 * layout, each gaussian put through a matrix on the way: its centre as a point, its covariance
 * as `A S A^T` (`A` the matrix's turn and scale).
 *
 * The numbers are three's own `SPZLoader`'s (the same tables for size and colour, the same
 * turn), so a place drawn through here is the place the loader would have drawn. View-dependent
 * colour is not carried: a made place has none. The function stands by itself (no imports, no
 * outer names) because it also runs inside a worker, from its own source text.
 *
 * @param bytes The file after gunzip.
 * @param matrix Sixteen numbers, column by column, from the file's frame to the object's; null
 *   leaves the gaussians where the file has them.
 * @returns The gaussians.
 * @throws {Error} When the bytes are not an `.spz` of version 2 or 3.
 *
 * @example
 * ```ts
 * import { decodeSpzGaussians } from 'gameable/splat';
 *
 * const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
 * const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
 * const layer = decodeSpzGaussians(bytes, null);
 * console.log(layer.count, layer.min, layer.max);
 * ```
 */
export function decodeSpzGaussians(
  bytes: Uint8Array,
  matrix: ArrayLike<number> | null,
): JoinedGaussians {
  if (bytes.byteLength < 16) throw new Error('not an spz file: it is shorter than its header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x5053474e) throw new Error('not an spz file');
  const version = view.getUint32(4, true);
  const count = view.getUint32(8, true);
  const storedDegree = bytes[12];
  const fractionalBits = bytes[13];
  const flags = bytes[14];
  if (version !== 2 && version !== 3) {
    throw new Error(`spz version ${String(version)} is not read here`);
  }
  const vectors = [0, 3, 8, 15, 24][storedDegree] as number | undefined;
  if (vectors === undefined) throw new Error('spz: unknown spherical-harmonics degree');
  const positionsAt = 16;
  const alphasAt = positionsAt + count * 9;
  const coloursAt = alphasAt + count;
  const scalesAt = coloursAt + count * 3;
  const rotationsAt = scalesAt + count * 3;
  const rotationBytes = count * (version === 3 ? 4 : 3);
  const expected =
    rotationsAt + rotationBytes + count * vectors * 3 + ((flags & 0x80) !== 0 ? count * 6 : 0);
  if (bytes.byteLength !== expected) throw new Error('spz: the file is not as long as it says');

  // The loader's own tables: a size and a colour are one byte each.
  const sizeOf = new Float32Array(256);
  const colourOf = new Uint8ClampedArray(256);
  const colourScale = 0.2820947917738781 / 0.15;
  for (let i = 0; i < 256; i += 1) {
    sizeOf[i] = Math.exp(i / 16 - 10);
    colourOf[i] = ((i / 255 - 0.5) * colourScale + 0.5) * 255;
  }
  const m = matrix;
  const a00 = m === null ? 1 : m[0];
  const a10 = m === null ? 0 : m[1];
  const a20 = m === null ? 0 : m[2];
  const a01 = m === null ? 0 : m[4];
  const a11 = m === null ? 1 : m[5];
  const a21 = m === null ? 0 : m[6];
  const a02 = m === null ? 0 : m[8];
  const a12 = m === null ? 0 : m[9];
  const a22 = m === null ? 1 : m[10];
  const tx = m === null ? 0 : m[12];
  const ty = m === null ? 0 : m[13];
  const tz = m === null ? 0 : m[14];

  const center = new Float32Array(count * 4);
  const covA = new Float32Array(count * 4);
  const covB = new Float32Array(count * 4);
  const color = new Uint32Array(count);
  const fixed = 1 / (1 << fractionalBits);
  const rootHalf = Math.SQRT1_2;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  const q = [0, 0, 0, 1];
  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const i4 = i * 4;
    // The centre: three numbers of 24 bits, fixed point.
    const p = positionsAt + i * 9;
    const x =
      ((((bytes[p] ?? 0) << 8) | ((bytes[p + 1] ?? 0) << 16) | ((bytes[p + 2] ?? 0) << 24)) >> 8) *
      fixed;
    const y =
      ((((bytes[p + 3] ?? 0) << 8) | ((bytes[p + 4] ?? 0) << 16) | ((bytes[p + 5] ?? 0) << 24)) >>
        8) *
      fixed;
    const z =
      ((((bytes[p + 6] ?? 0) << 8) | ((bytes[p + 7] ?? 0) << 16) | ((bytes[p + 8] ?? 0) << 24)) >>
        8) *
      fixed;
    const wx = a00 * x + a01 * y + a02 * z + tx;
    const wy = a10 * x + a11 * y + a12 * z + ty;
    const wz = a20 * x + a21 * y + a22 * z + tz;
    center[i4] = wx;
    center[i4 + 1] = wy;
    center[i4 + 2] = wz;
    center[i4 + 3] = 1;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;

    // The turn: three bytes and the fourth worked out (version 2), or the smallest three (version 3).
    if (version === 3) {
      const r = rotationsAt + i4;
      const packed =
        ((bytes[r] ?? 0) |
          ((bytes[r + 1] ?? 0) << 8) |
          ((bytes[r + 2] ?? 0) << 16) |
          ((bytes[r + 3] ?? 0) << 24)) >>>
        0;
      const largest = packed >>> 30;
      let sum = 0;
      let word = packed;
      for (let k = 3; k >= 0; k -= 1) {
        if (k === largest) continue;
        const bits = word & 1023;
        word >>>= 10;
        const value = rootHalf * ((bits & 511) / 511);
        q[k] = (bits & 512) !== 0 ? -value : value;
        sum += value * value;
      }
      q[largest] = Math.sqrt(Math.max(0, 1 - sum));
    } else {
      const r = rotationsAt + i3;
      const qx0 = (bytes[r] ?? 0) / 127.5 - 1;
      const qy0 = (bytes[r + 1] ?? 0) / 127.5 - 1;
      const qz0 = (bytes[r + 2] ?? 0) / 127.5 - 1;
      q[0] = qx0;
      q[1] = qy0;
      q[2] = qz0;
      q[3] = Math.sqrt(Math.max(0, 1 - qx0 * qx0 - qy0 * qy0 - qz0 * qz0));
    }
    let qx = q[0] ?? 0;
    let qy = q[1] ?? 0;
    let qz = q[2] ?? 0;
    let qw = q[3] ?? 1;
    const length = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
    if (length === 0) {
      qx = 0;
      qy = 0;
      qz = 0;
      qw = 1;
    } else {
      qx /= length;
      qy /= length;
      qz /= length;
      qw /= length;
    }
    const sx = sizeOf[bytes[scalesAt + i3] ?? 0] ?? 0;
    const sy = sizeOf[bytes[scalesAt + i3 + 1] ?? 0] ?? 0;
    const sz = sizeOf[bytes[scalesAt + i3 + 2] ?? 0] ?? 0;
    // The turn times the sizes, column by column...
    const r00 = (1 - 2 * (qy * qy + qz * qz)) * sx;
    const r10 = 2 * (qx * qy + qw * qz) * sx;
    const r20 = 2 * (qx * qz - qw * qy) * sx;
    const r01 = 2 * (qx * qy - qw * qz) * sy;
    const r11 = (1 - 2 * (qx * qx + qz * qz)) * sy;
    const r21 = 2 * (qy * qz + qw * qx) * sy;
    const r02 = 2 * (qx * qz + qw * qy) * sz;
    const r12 = 2 * (qy * qz - qw * qx) * sz;
    const r22 = (1 - 2 * (qx * qx + qy * qy)) * sz;
    // ...through the matrix: B = A (R S), and the covariance is B B^T.
    const b00 = a00 * r00 + a01 * r10 + a02 * r20;
    const b01 = a00 * r01 + a01 * r11 + a02 * r21;
    const b02 = a00 * r02 + a01 * r12 + a02 * r22;
    const b10 = a10 * r00 + a11 * r10 + a12 * r20;
    const b11 = a10 * r01 + a11 * r11 + a12 * r21;
    const b12 = a10 * r02 + a11 * r12 + a12 * r22;
    const b20 = a20 * r00 + a21 * r10 + a22 * r20;
    const b21 = a20 * r01 + a21 * r11 + a22 * r21;
    const b22 = a20 * r02 + a21 * r12 + a22 * r22;
    covA[i4] = b00 * b00 + b01 * b01 + b02 * b02;
    covA[i4 + 1] = b00 * b10 + b01 * b11 + b02 * b12;
    covA[i4 + 2] = b00 * b20 + b01 * b21 + b02 * b22;
    covA[i4 + 3] = b10 * b10 + b11 * b11 + b12 * b12;
    covB[i4] = b10 * b20 + b11 * b21 + b12 * b22;
    covB[i4 + 1] = b20 * b20 + b21 * b21 + b22 * b22;

    color[i] =
      ((colourOf[bytes[coloursAt + i3] ?? 0] ?? 0) |
        ((colourOf[bytes[coloursAt + i3 + 1] ?? 0] ?? 0) << 8) |
        ((colourOf[bytes[coloursAt + i3 + 2] ?? 0] ?? 0) << 16) |
        ((bytes[alphasAt + i] ?? 0) << 24)) >>>
      0;
  }
  if (count === 0) {
    minX = minY = minZ = 0;
    maxX = maxY = maxZ = 0;
  }
  return {
    count,
    center,
    covA,
    covB,
    color,
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

/**
 * Put decoded gaussians (a splat asset's own arrays) through a matrix, into a joined object's
 * layout: each centre as a point, each covariance as `A S A^T`.
 *
 * @param position Centres, three floats each.
 * @param covariance Covariances, six floats each: `c00, c01, c02, c11, c12, c22`.
 * @param color Colours, four bytes each: red, green, blue, opacity.
 * @param matrix Sixteen numbers, column by column, to the object's frame; null leaves them.
 * @returns The gaussians.
 *
 * @example
 * ```ts
 * import { placeGaussians } from 'gameable/splat';
 *
 * const g = asset.geometry;
 * const layer = placeGaussians(
 *   g.getAttribute('position').array,
 *   g.getAttribute('covariance').array,
 *   g.getAttribute('color').array,
 *   [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 0, 0, 1], // twice the size, ten metres along x
 * );
 * ```
 */
export function placeGaussians(
  position: ArrayLike<number>,
  covariance: ArrayLike<number>,
  color: ArrayLike<number>,
  matrix: ArrayLike<number> | null,
): JoinedGaussians {
  const count = Math.floor(position.length / 3);
  const m = matrix;
  const a00 = m === null ? 1 : m[0];
  const a10 = m === null ? 0 : m[1];
  const a20 = m === null ? 0 : m[2];
  const a01 = m === null ? 0 : m[4];
  const a11 = m === null ? 1 : m[5];
  const a21 = m === null ? 0 : m[6];
  const a02 = m === null ? 0 : m[8];
  const a12 = m === null ? 0 : m[9];
  const a22 = m === null ? 1 : m[10];
  const tx = m === null ? 0 : m[12];
  const ty = m === null ? 0 : m[13];
  const tz = m === null ? 0 : m[14];
  const center = new Float32Array(count * 4);
  const covA = new Float32Array(count * 4);
  const covB = new Float32Array(count * 4);
  const out = new Uint32Array(count);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const i4 = i * 4;
    const i6 = i * 6;
    const x = position[i3] ?? 0;
    const y = position[i3 + 1] ?? 0;
    const z = position[i3 + 2] ?? 0;
    const wx = a00 * x + a01 * y + a02 * z + tx;
    const wy = a10 * x + a11 * y + a12 * z + ty;
    const wz = a20 * x + a21 * y + a22 * z + tz;
    center[i4] = wx;
    center[i4 + 1] = wy;
    center[i4 + 2] = wz;
    center[i4 + 3] = 1;
    if (wx < min[0]) min[0] = wx;
    if (wy < min[1]) min[1] = wy;
    if (wz < min[2]) min[2] = wz;
    if (wx > max[0]) max[0] = wx;
    if (wy > max[1]) max[1] = wy;
    if (wz > max[2]) max[2] = wz;
    const s00 = covariance[i6] ?? 0;
    const s01 = covariance[i6 + 1] ?? 0;
    const s02 = covariance[i6 + 2] ?? 0;
    const s11 = covariance[i6 + 3] ?? 0;
    const s12 = covariance[i6 + 4] ?? 0;
    const s22 = covariance[i6 + 5] ?? 0;
    // T = A S (S is symmetric), then T A^T.
    const t00 = a00 * s00 + a01 * s01 + a02 * s02;
    const t01 = a00 * s01 + a01 * s11 + a02 * s12;
    const t02 = a00 * s02 + a01 * s12 + a02 * s22;
    const t10 = a10 * s00 + a11 * s01 + a12 * s02;
    const t11 = a10 * s01 + a11 * s11 + a12 * s12;
    const t12 = a10 * s02 + a11 * s12 + a12 * s22;
    const t20 = a20 * s00 + a21 * s01 + a22 * s02;
    const t21 = a20 * s01 + a21 * s11 + a22 * s12;
    const t22 = a20 * s02 + a21 * s12 + a22 * s22;
    covA[i4] = t00 * a00 + t01 * a01 + t02 * a02;
    covA[i4 + 1] = t00 * a10 + t01 * a11 + t02 * a12;
    covA[i4 + 2] = t00 * a20 + t01 * a21 + t02 * a22;
    covA[i4 + 3] = t10 * a10 + t11 * a11 + t12 * a12;
    covB[i4] = t10 * a20 + t11 * a21 + t12 * a22;
    covB[i4 + 1] = t20 * a20 + t21 * a21 + t22 * a22;
    out[i] =
      ((color[i4] ?? 0) |
        ((color[i4 + 1] ?? 0) << 8) |
        ((color[i4 + 2] ?? 0) << 16) |
        ((color[i4 + 3] ?? 0) << 24)) >>>
      0;
  }
  if (count === 0) {
    min.fill(0);
    max.fill(0);
  }
  return { count, center, covA, covB, color: out, min, max };
}

/** A layer as it came from its file: the gaussians, and how large the file was. */
export interface LoadedSplatLayer extends JoinedGaussians {
  /** The file's size, bytes. */
  readonly bytes: number;
}

/** Fetches layers and puts them in a joined object's frame, off the page's own thread. */
export interface SplatLayerLoader {
  /**
   * Fetch a layer's file and unpack it into the joined object's frame.
   *
   * @param url The file (`.spz`).
   * @param matrix Sixteen numbers, column by column, from the file's frame to the object's.
   * @returns The gaussians and the file's size.
   */
  load(url: string, matrix: ArrayLike<number> | null): Promise<LoadedSplatLayer>;
  /**
   * Stop the workers; loads still out never answer.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/** What the worker is asked. */
interface LayerRequest {
  readonly id: number;
  readonly url: string;
  readonly matrix: number[] | null;
}

/** What it answers. */
interface LayerReply extends Partial<LoadedSplatLayer> {
  readonly id: number;
  readonly error?: string;
}

/**
 * The worker's own loop: fetch, gunzip (the browser's own, off the page's thread), unpack.
 * Stands by itself, as its source text is the worker.
 *
 * @param scope The worker's global.
 * @param decode {@link decodeSpzGaussians}.
 * @returns Nothing.
 */
function layerWorkerMain(
  scope: {
    onmessage: ((event: { data: LayerRequest }) => void) | null;
    postMessage(message: LayerReply, transfer?: Transferable[]): void;
  },
  decode: (bytes: Uint8Array, matrix: ArrayLike<number> | null) => JoinedGaussians,
): void {
  scope.onmessage = (event) => {
    const { id, url, matrix } = event.data;
    void (async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`the server answered ${String(response.status)}`);
      const file = await response.arrayBuffer();
      const head = new Uint8Array(file, 0, Math.min(2, file.byteLength));
      if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error('not a gzip stream');
      const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const out = decode(bytes, matrix);
      scope.postMessage({ id, bytes: file.byteLength, ...out }, [
        out.center.buffer,
        out.covA.buffer,
        out.covB.buffer,
        out.color.buffer,
      ]);
    })().catch((error: unknown) => {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    });
  };
}

/**
 * A loader for the layers of a joined splat: each file is fetched, unpacked and put through its
 * matrix in a worker, so the page's own thread does none of it. A file the worker cannot read
 * (not an `.spz` of version 2 or 3, or no workers here) is read on the page's thread instead,
 * by the package's own loader.
 *
 * @param options `workers`: how many (default 2).
 * @returns The loader.
 *
 * @example
 * ```ts
 * import { createSplatLayerLoader } from 'gameable/splat';
 *
 * const loader = createSplatLayerLoader();
 * const layer = await loader.load('worlds/estate/places/court/place.spz', null);
 * console.log(layer.count, layer.bytes);
 * loader.dispose();
 * ```
 */
export function createSplatLayerLoader(options: { workers?: number } = {}): SplatLayerLoader {
  interface Pending {
    readonly url: string;
    readonly matrix: ArrayLike<number> | null;
    readonly resolve: (layer: LoadedSplatLayer) => void;
    readonly reject: (error: Error) => void;
  }
  const pending = new Map<number, Pending>();
  const workers: { worker: Worker; busy: number }[] = [];
  let nextId = 1;
  let disposed = false;
  let blobUrl: string | null = null;

  /**
   * Read a layer on the page's own thread, with the package's own loader.
   *
   * @param url The file.
   * @param matrix To the object's frame.
   * @returns The layer.
   */
  const inPlace = async (
    url: string,
    matrix: ArrayLike<number> | null,
  ): Promise<LoadedSplatLayer> => {
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`@gameable/splat: ${url} did not load (${String(response.status)})`);
    const file = await response.arrayBuffer();
    const asset = await loadSplat(url, {
      fetch: () => Promise.resolve(new Response(file)),
    });
    const g = asset.geometry;
    const layer = placeGaussians(
      g.getAttribute('position').array,
      g.getAttribute('covariance').array,
      g.getAttribute('color').array,
      matrix,
    );
    g.dispose();
    return { ...layer, bytes: file.byteLength };
  };

  const want = Math.max(1, Math.floor(options.workers ?? 2));
  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
    try {
      const source = [
        decodeSpzGaussians.toString(),
        layerWorkerMain.toString(),
        `${layerWorkerMain.name}(self, ${decodeSpzGaussians.name});`,
      ].join('\n');
      blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      for (let i = 0; i < want; i += 1) {
        const worker = new Worker(blobUrl, { name: `gameable-layer-${String(i)}` });
        const entry = { worker, busy: 0 };
        worker.onmessage = (event: MessageEvent<LayerReply>) => {
          const reply = event.data;
          const asked = pending.get(reply.id);
          if (asked === undefined) return;
          pending.delete(reply.id);
          entry.busy -= 1;
          if (reply.error !== undefined || reply.center === undefined) {
            // Not a file the worker reads: the package's own loader takes it, on this thread.
            inPlace(asked.url, asked.matrix).then(asked.resolve, asked.reject);
            return;
          }
          asked.resolve(reply as LoadedSplatLayer);
        };
        workers.push(entry);
      }
    } catch {
      workers.length = 0;
    }
  }

  return {
    load(url, matrix) {
      url = gameUrl(url);
      if (disposed) return Promise.reject(new Error('@gameable/splat: this loader was disposed'));
      if (workers.length === 0) return inPlace(url, matrix);
      // The worker has no page to resolve an address against.
      const base = typeof location !== 'undefined' ? location.href : undefined;
      const absolute = new URL(url, base).href;
      return new Promise<LoadedSplatLayer>((resolve, reject) => {
        const id = nextId;
        nextId += 1;
        pending.set(id, { url, matrix, resolve, reject });
        let least = workers[0] as (typeof workers)[number] | undefined;
        for (const entry of workers)
          if (least === undefined || entry.busy < least.busy) least = entry;
        if (least === undefined) {
          pending.delete(id);
          inPlace(url, matrix).then(resolve, reject);
          return;
        }
        least.busy += 1;
        const request: LayerRequest = {
          id,
          url: absolute,
          matrix: matrix === null ? null : Array.from(matrix),
        };
        least.worker.postMessage(request);
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of workers) entry.worker.terminate();
      workers.length = 0;
      pending.clear();
      if (blobUrl !== null) URL.revokeObjectURL(blobUrl);
    },
  };
}

/**
 * Take room for a number of gaussians from an allocator, in as many runs as it needs: a layer
 * let go leaves a run a larger layer does not fit, and a layer is written a piece at a time
 * anyway, so it need not be in one run.
 *
 * @param slots The allocator.
 * @param count How many gaussians.
 * @returns The runs, in the order the layer fills them; null (nothing taken) when there is not
 *   room for all of it.
 *
 * @example
 * ```ts
 * import { createSlotAllocator, takeSlotRuns } from 'gameable/splat';
 *
 * const slots = createSlotAllocator(1000);
 * const runs = takeSlotRuns(slots, 400);
 * console.log(runs); // [{ offset: 0, count: 400 }]
 * ```
 */
export function takeSlotRuns(
  slots: {
    readonly available: number;
    readonly largestFree: number;
    allocate(count: number): SlotRange;
  },
  count: number,
): SlotRange[] | null {
  const n = Math.floor(count);
  if (n <= 0) return [];
  if (slots.available < n) return null;
  const runs: SlotRange[] = [];
  let left = n;
  while (left > 0) {
    const run = slots.allocate(Math.min(left, slots.largestFree));
    runs.push(run);
    left -= run.count;
  }
  return runs;
}

/** One layer in a joined splat. */
export interface JoinedLayer {
  /** How many gaussians it has. */
  readonly count: number;
  /** How many are in the object so far. */
  readonly uploaded: number;
  /** Resolves when all of it is drawn; rejects when it is removed first. */
  readonly done: Promise<void>;
}

/** Options for {@link createJoinedSplat}. */
export interface JoinedSplatOptions {
  /** Gaussians the layers may hold at once, all together. */
  readonly capacity: number;
  /** Room for moving parts (loose things that come as points): gaussians each. WebGPU only. */
  readonly parts?: readonly number[];
  /**
   * A sphere, in the object's own frame, that holds every layer there will ever be: the sort's
   * depth range is built from it, so it is told before anything arrives.
   */
  readonly bounds: { readonly center: readonly [number, number, number]; readonly radius: number };
  /** What the colour bytes mean. Defaults to `'srgb'`. */
  readonly colorSpace?: 'linear' | 'srgb';
  /** Draw order. Defaults to one before {@link SPLAT_RENDER_ORDER}: a place draws first. */
  readonly renderOrder?: number;
  /**
   * Depth, in the object's units, below which the sort's bins stay nearly even (the fork's
   * `setSortDepthCurve`): one object spans a whole world, and even bins across hundreds of
   * metres are too coarse for two surfaces a hand apart near the eye. Defaults to 1.
   */
  readonly sortNearScale?: number;
  /** Told each time the scene object is made anew (the WebGL fallback does at every change). */
  readonly onObject?: (object: Object3D) => void;
}

/** Several layers of points as one splat. */
export interface JoinedSplat {
  /** The scene object now, or null before the WebGL fallback has its first layer. */
  readonly object: Object3D | null;
  /** True on WebGPU: layers are written into the one object; false on the WebGL fallback. */
  readonly incremental: boolean;
  /** Gaussians the layers may hold at once (less than asked for when the card binds less). */
  readonly capacity: number;
  /** Gaussians the layers in it hold now. */
  readonly used: number;
  /** The moving parts, bound to the object, or null (none asked for, or the WebGL fallback). */
  readonly parts: SplatPartsIn | null;
  /** Gaussians written to the card in a frame at most, on WebGPU. Change it at any time. */
  uploadPerFrame: number;
  /**
   * Add a layer. Its gaussians are already in the object's frame.
   *
   * @param gaussians The layer.
   * @returns The layer in the object, or null when there is not room for it.
   */
  add(gaussians: JoinedGaussians): JoinedLayer | null;
  /**
   * Take a layer out: it is drawn no more and its room is free.
   *
   * @param layer A layer from `add`.
   * @returns Nothing.
   */
  remove(layer: JoinedLayer): void;
  /**
   * One frame's work: write the next piece of a layer that is arriving, sort again when the
   * view has moved, move the parts. Call it once a frame, before the render.
   *
   * @param camera The camera the frame is drawn with.
   * @returns Nothing.
   */
  update(camera: Camera): void;
  /**
   * Take the object out of the scene and free what it holds.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * How far (the object's units) the view moves before the object is sorted again: sideways or
 * backwards (what was out of view comes in), and straight on (only the bins grow stale).
 */
const SORT_MOVE_DISTANCE = 0.25;
const SORT_AHEAD_DISTANCE = 2;

/**
 * Whether a joined splat must be sorted again after the view has moved (without turning: a
 * turn sorts by itself).
 *
 * Two things are worked out when the object is sorted and go stale as the eye moves: which
 * centres are in view (the rest are not drawn), and the depth bins, finest at the eye. A move
 * towards a point that is on the screen brings nothing new into view (the view is a cone, and
 * a cone moved along a line inside itself stays inside itself) and keeps the order, so it only
 * coarsens the bins near the eye, slowly: such a move is let run two metres. Any other move
 * (sideways, back) sorts again after a quarter of a metre. At racing speed this is the
 * difference between a sort every frame and one every sixth.
 *
 * @param x The move since the last sort in the camera's own frame: to its right.
 * @param y Up.
 * @param z Towards the viewer (a move straight on is negative).
 * @param scaleX The projection's x scale (`projectionMatrix.elements[0]`).
 * @param scaleY The projection's y scale (`projectionMatrix.elements[5]`).
 * @returns True when a sort is due.
 *
 * @example
 * ```ts
 * import { moveNeedsSort } from 'gameable/splat';
 *
 * console.log(moveNeedsSort(0, 0, -1, 1, 1.8)); // false: a metre straight on
 * console.log(moveNeedsSort(0.3, 0, 0, 1, 1.8)); // true: 30 cm to the side
 * ```
 */
export function moveNeedsSort(
  x: number,
  y: number,
  z: number,
  scaleX: number,
  scaleY: number,
): boolean {
  const distance = Math.hypot(x, y, z);
  if (distance <= SORT_MOVE_DISTANCE) return false;
  if (distance > SORT_AHEAD_DISTANCE) return true;
  const ahead = -z;
  const onScreen = ahead > 0 && Math.abs(x * scaleX) <= ahead && Math.abs(y * scaleY) <= ahead;
  return !onScreen;
}
/** How far beyond the screen's edge (clip units) a centre may be and still be drawn. */
const SORT_CULL_MARGIN = 2;
/** Gaussians written in a frame at most, by default. */
const UPLOAD_PER_FRAME = 131_072;
/** The most a frame is ever asked to write (the staging buffers are sized for it). */
const UPLOAD_PER_FRAME_MOST = 1 << 19;

/** One gaussian in this many is kept on the page's side as a sample of what is drawn. */
const SAMPLE_EVERY = 16;

/** A layer and where it is. */
interface Held {
  /** A sample of its centres (three floats each) and colours (four bytes each). */
  sample?: { positions: Float32Array; colors: Uint8Array };
  readonly layer: JoinedLayer & { uploaded: number };
  gaussians: JoinedGaussians | null;
  runs: SlotRange[];
  resolve: () => void;
  reject: (error: Error) => void;
  gone: boolean;
}

/**
 * Make a handle for a layer.
 *
 * @param gaussians The layer.
 * @param runs Its room.
 * @returns The record.
 */
function hold(gaussians: JoinedGaussians, runs: SlotRange[]): Held {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const done = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  // A layer removed before it is all in is nobody's error.
  done.catch(() => undefined);
  return {
    layer: { count: gaussians.count, uploaded: 0, done },
    gaussians,
    runs,
    resolve,
    reject,
    gone: false,
  };
}

/**
 * Several layers of points as one splat: one object, one sort.
 *
 * On WebGPU the object is there at once, empty, with room for `capacity` gaussians and the
 * parts; each layer is written into it a piece a frame. On the WebGL fallback the object is
 * built again from every layer whenever one comes or goes.
 *
 * @param renderer The renderer, initialised.
 * @param parent Where the object goes (the scene).
 * @param options The room, the bounds, the colour space.
 * @returns The joined splat.
 *
 * @example
 * ```ts
 * import { createJoinedSplat, createSplatLayerLoader } from 'gameable/splat';
 *
 * const joined = createJoinedSplat(renderer, scene, {
 *   capacity: 6_000_000,
 *   bounds: { center: [60, 20, 90], radius: 180 },
 * });
 * const loader = createSplatLayerLoader();
 * const court = joined.add(await loader.load('worlds/estate/places/court/place.spz', courtMatrix));
 * // each frame, before the render: joined.update(camera)
 * await court?.done;
 * ```
 */
export function createJoinedSplat(
  renderer: WebGPURenderer,
  parent: Object3D,
  options: JoinedSplatOptions,
): JoinedSplat {
  initCountingSortPatch();
  const colorSpace = options.colorSpace ?? 'srgb';
  const renderOrder = options.renderOrder ?? SPLAT_RENDER_ORDER - 1;
  const boundsCenter = new Vector3(...options.bounds.center);
  const boundsRadius = Math.max(1e-3, options.bounds.radius);
  const held = new Set<Held>();
  const byLayer = new Map<JoinedLayer, Held>();
  let disposed = false;
  let used = 0;

  if (!isWebGPUBackend(renderer)) {
    // ---- the WebGL fallback: one static splat, built again at every change
    let object: ReturnType<typeof createSplatObject> | null = null;
    let geometry: BufferGeometry | null = null;
    let dirty = false;
    const capacity = Math.max(1, Math.floor(options.capacity));

    const drop = (): void => {
      if (object !== null) {
        object.removeFromParent();
        (object as { dispose?: (release?: (attribute: object) => void) => void }).dispose?.(
          (attribute) => {
            releaseStorageAttribute(renderer, attribute);
          },
        );
        object = null;
      }
      geometry?.dispose();
      geometry = null;
    };

    const rebuild = (): void => {
      dirty = false;
      drop();
      let total = 0;
      for (const one of held) total += one.gaussians?.count ?? 0;
      if (total === 0) return;
      const centers = new Float32Array(total * 3);
      const covariances = new Float32Array(total * 6);
      const colors = new Uint8ClampedArray(total * 4);
      let at = 0;
      for (const one of held) {
        const g = one.gaussians;
        if (g === null) continue;
        for (let i = 0; i < g.count; i += 1, at += 1) {
          const i4 = i * 4;
          centers[at * 3] = g.center[i4] ?? 0;
          centers[at * 3 + 1] = g.center[i4 + 1] ?? 0;
          centers[at * 3 + 2] = g.center[i4 + 2] ?? 0;
          covariances[at * 6] = g.covA[i4] ?? 0;
          covariances[at * 6 + 1] = g.covA[i4 + 1] ?? 0;
          covariances[at * 6 + 2] = g.covA[i4 + 2] ?? 0;
          covariances[at * 6 + 3] = g.covA[i4 + 3] ?? 0;
          covariances[at * 6 + 4] = g.covB[i4] ?? 0;
          covariances[at * 6 + 5] = g.covB[i4 + 1] ?? 0;
          const word = g.color[i] ?? 0;
          colors[at * 4] = word & 255;
          colors[at * 4 + 1] = (word >>> 8) & 255;
          colors[at * 4 + 2] = (word >>> 16) & 255;
          colors[at * 4 + 3] = word >>> 24;
        }
      }
      geometry = createGaussianSplatGeometry(centers, covariances, colors);
      const sphere = geometry.boundingSphere ?? new Sphere(boundsCenter.clone(), boundsRadius);
      const asset: SplatAsset = {
        geometry,
        count: total,
        shDegree: 0,
        boundingSphere: sphere,
        format: 'spz',
        url: 'joined',
      };
      object = createSplatObject(asset, { colorSpace, renderOrder, receiveShadows: true });
      object.name = 'splat:joined';
      parent.add(object);
      options.onObject?.(object);
      for (const one of held) {
        one.layer.uploaded = one.layer.count;
        one.resolve();
      }
    };

    return {
      get object() {
        return object;
      },
      incremental: false,
      capacity,
      get used() {
        return used;
      },
      parts: null,
      uploadPerFrame: 0,
      add(gaussians) {
        if (disposed || used + gaussians.count > capacity) return null;
        const one = hold(gaussians, []);
        held.add(one);
        byLayer.set(one.layer, one);
        used += gaussians.count;
        dirty = true;
        return one.layer;
      },
      remove(layer) {
        const one = byLayer.get(layer);
        if (one === undefined) return;
        byLayer.delete(layer);
        held.delete(one);
        used -= layer.count;
        one.gone = true;
        one.gaussians = null;
        one.reject(new Error('@gameable/splat: the layer was removed'));
        dirty = true;
      },
      update() {
        if (dirty && !disposed) rebuild();
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        for (const one of held) one.reject(new Error('@gameable/splat: the joined splat is gone'));
        held.clear();
        byLayer.clear();
        drop();
      },
    };
  }

  // ---- WebGPU: one dynamic splat, each layer written into it a piece a frame
  const device = getGPUDevice(renderer);
  const partCounts = (options.parts ?? []).map((count) => Math.max(0, Math.floor(count)));
  const partsTotal = partCounts.reduce((sum, count) => sum + count, 0);
  // Every buffer must fit one storage binding: a vec4 a gaussian is the widest.
  const fits = Math.floor(device.limits.maxStorageBufferBindingSize / 16);
  let capacity = Math.max(1, Math.floor(options.capacity));
  while (capacity > 1 && padStorageCapacity(capacity + partsTotal) > fits) {
    capacity = Math.max(1, Math.min(capacity - 1, fits - partsTotal - 4096));
  }
  if (capacity < Math.floor(options.capacity)) {
    console.warn(
      `@gameable/splat: this card binds at most ${String(device.limits.maxStorageBufferBindingSize)} ` +
        `bytes a buffer: the joined splat holds ${String(capacity)} gaussians, not the ` +
        `${String(Math.floor(options.capacity))} asked for`,
    );
  }
  const sink = new AnimatedSplat(renderer, {
    capacity: capacity + partsTotal,
    boundingSphere: {
      center: [boundsCenter.x, boundsCenter.y, boundsCenter.z],
      radius: boundsRadius,
    },
    colorSpace,
    renderOrder,
  });
  sink.splat.name = 'splat:joined';
  // The bins are finest near the eye; free room and what is out of view are not drawn.
  sink.splat.setSortDepthCurve(options.sortNearScale ?? 1, SORT_CULL_MARGIN);
  parent.add(sink.splat);
  options.onObject?.(sink.splat);
  const buffers = sink.buffers;
  const slots = createSlotAllocator(capacity);
  const parts = partsTotal > 0 ? createSplatPartsIn(capacity, partCounts) : null;
  parts?.bind(sink.splat);
  const staging = new StagingUploader(device, (UPLOAD_PER_FRAME_MOST * 52) / 2, 4);
  const arriving: Held[] = [];
  /**
   * The object keeps no copy of its points on the page's side; whoever reads a place's own
   * points there (the shadows read a place's light from them) gets a sample of every layer
   * that is in, as the geometry a static place would have had: one gaussian in sixteen.
   *
   * @returns Nothing.
   */
  const resample = (): void => {
    let total = 0;
    for (const one of held) if (one.gaussians === null) total += one.sample?.positions.length ?? 0;
    const positions = new Float32Array(total);
    const colors = new Uint8Array((total / 3) * 4);
    let at = 0;
    for (const one of held) {
      if (one.gaussians !== null || one.sample === undefined) continue;
      positions.set(one.sample.positions, at * 3);
      colors.set(one.sample.colors, at * 4);
      at += one.sample.positions.length / 3;
    }
    const sample = new Geometry();
    sample.setAttribute('position', new BufferAttribute(positions, 3));
    sample.setAttribute('color', new BufferAttribute(colors, 4, true));
    sink.splat.splatGeometry?.dispose();
    sink.splat.splatGeometry = sample;
  };
  const lastSortAt = new Vector3(Infinity, 0, 0);
  const eye = new Vector3();
  const moved = new Vector3();
  let releasing = true;
  let frames = 0;

  const self: JoinedSplat = {
    get object() {
      return sink.splat;
    },
    incremental: true,
    capacity,
    get used() {
      return used;
    },
    parts,
    uploadPerFrame: UPLOAD_PER_FRAME,
    add(gaussians) {
      if (disposed) return null;
      const runs = takeSlotRuns(slots, gaussians.count);
      if (runs === null) return null;
      const one = hold(gaussians, runs);
      const kept = Math.ceil(gaussians.count / SAMPLE_EVERY);
      const positions = new Float32Array(kept * 3);
      const colors = new Uint8Array(kept * 4);
      for (let k = 0; k < kept; k += 1) {
        const i = k * SAMPLE_EVERY;
        positions[k * 3] = gaussians.center[i * 4] ?? 0;
        positions[k * 3 + 1] = gaussians.center[i * 4 + 1] ?? 0;
        positions[k * 3 + 2] = gaussians.center[i * 4 + 2] ?? 0;
        const word = gaussians.color[i] ?? 0;
        colors[k * 4] = word & 255;
        colors[k * 4 + 1] = (word >>> 8) & 255;
        colors[k * 4 + 2] = (word >>> 16) & 255;
        colors[k * 4 + 3] = word >>> 24;
      }
      one.sample = { positions, colors };
      held.add(one);
      byLayer.set(one.layer, one);
      used += gaussians.count;
      if (gaussians.count === 0) {
        one.gaussians = null;
        one.resolve();
      } else arriving.push(one);
      return one.layer;
    },
    remove(layer) {
      const one = byLayer.get(layer);
      if (one === undefined || disposed) return;
      byLayer.delete(layer);
      held.delete(one);
      used -= layer.count;
      one.gone = true;
      one.gaussians = null;
      const at = arriving.indexOf(one);
      if (at >= 0) arriving.splice(at, 1);
      // Its slots draw nothing (a colour word of 0) and are free again; in order with any
      // piece of it still on its way to the card.
      for (const run of one.runs) {
        staging.clear(buffers.color, run.offset * 4, run.count * 4);
        slots.free(run);
      }
      one.runs = [];
      one.reject(new Error('@gameable/splat: the layer was removed'));
      resample();
      sink.markGaussiansChanged();
    },
    update(camera) {
      if (disposed) return;
      frames += 1;
      // The next piece of the layer that is arriving, as much as this frame may write.
      let budget = Math.max(1, Math.min(UPLOAD_PER_FRAME_MOST, Math.floor(self.uploadPerFrame)));
      let wrote = false;
      while (budget > 0 && arriving.length > 0) {
        const one = arriving[0];
        const g = one.gaussians;
        if (g === null) {
          arriving.shift();
          continue;
        }
        // Which run the next gaussian goes in, and how far along it.
        let skip = one.layer.uploaded;
        let run: SlotRange | undefined;
        for (const candidate of one.runs) {
          if (skip < candidate.count) {
            run = candidate;
            break;
          }
          skip -= candidate.count;
        }
        if (run === undefined) {
          arriving.shift();
          continue;
        }
        // No more than the staging buffers mapped now can carry: the rest goes next frame.
        const n = Math.min(
          budget,
          run.count - skip,
          g.count - one.layer.uploaded,
          Math.floor(staging.room / 52),
        );
        if (n <= 0) break;
        const from = one.layer.uploaded;
        const slot = run.offset + skip;
        staging.write(buffers.center, slot * 16, g.center.subarray(from * 4, (from + n) * 4));
        staging.write(buffers.covarianceA, slot * 16, g.covA.subarray(from * 4, (from + n) * 4));
        staging.write(buffers.covarianceB, slot * 16, g.covB.subarray(from * 4, (from + n) * 4));
        staging.write(buffers.color, slot * 4, g.color.subarray(from, from + n));
        one.layer.uploaded += n;
        budget -= n;
        wrote = true;
        if (one.layer.uploaded >= g.count) {
          arriving.shift();
          // The card has it: the page's copy goes.
          one.gaussians = null;
          resample();
          one.resolve();
        }
      }
      staging.flush();
      if (wrote) sink.markGaussiansChanged();

      // The bins are finest at the eye and what is out of view is not drawn: both are worked
      // out when the object is sorted, so a move sorts it again (a turn does by itself).
      eye.setFromMatrixPosition(camera.matrixWorld);
      moved.subVectors(eye, lastSortAt).transformDirection(camera.matrixWorldInverse);
      const far = eye.distanceTo(lastSortAt);
      const projection = camera.projectionMatrix.elements;
      if (
        !Number.isFinite(far) ||
        moveNeedsSort(moved.x * far, moved.y * far, moved.z * far, projection[0], projection[5])
      ) {
        lastSortAt.copy(eye);
        sink.markGaussiansChanged();
      }
      parts?.flush(renderer);
      // three's own copies of the buffers (zeros) go once the card holds them.
      if (releasing && frames > 2 && sink.releaseCpuCopies().waiting === 0) releasing = false;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const one of held) one.reject(new Error('@gameable/splat: the joined splat is gone'));
      held.clear();
      byLayer.clear();
      arriving.length = 0;
      parts?.dispose();
      staging.dispose();
      sink.dispose();
    },
  };
  return self;
}
