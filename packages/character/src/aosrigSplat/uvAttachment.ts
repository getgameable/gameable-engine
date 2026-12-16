/** Runtime GUV2/GUVZ expression attachments. Wire layout and equations follow the studio's
 * uvBindMath.ts / uvBindGlsl.ts. No body skinning, shading or decoder data is reinterpreted here. */
const HEADER_BYTES = 32;
const MAGIC = 'GUV2';
const COMPACT_MAGIC = 'GUVZ';
const ROWS = 8;
const NO_CANDIDATE = 0xffffffff;
const COMPACT_QUANT: readonly (readonly [number, number])[] = [
  [0, 3],
  [1, 0],
  [1, 1],
  [1, 2],
];

/** Expand the companion's current ROW2 compact wire format; GUV2 passes through unchanged.
 *
 * @param bin GUVZ or GUV2 bytes, including the cage and optional tail blocks.
 * @returns GUV2 bytes. Quantized channels are rounded to float32 exactly as in the studio.
 */
export function expandCompactBinding(bin: ArrayBuffer): ArrayBuffer {
  return runSteps(expandSteps(bin));
}

/** {@link expandCompactBinding}, the page given back between blocks of its rows (`pause`). */
export function expandCompactBindingSliced(
  bin: ArrayBuffer,
  pause: () => Promise<void>,
): Promise<ArrayBuffer> {
  return runStepsSliced(expandSteps(bin), pause);
}

/** Blocks of rows between pauses, for the sliced forms: small enough that a block is well under a frame. */
const STEP_ROWS = 8192;

/** Run a job's steps to their end in one go. */
export function runSteps<T>(steps: Generator<void, T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/**
 * Run a job's steps, the page given back between them (`pause`, a frame budget: it yields only when the time is up).
 * A pause that throws ends the job there, its own `finally` run (what it made so far let go).
 */
export async function runStepsSliced<T>(
  steps: Generator<void, T>,
  pause: () => Promise<void>,
): Promise<T> {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    try {
      await pause();
    } catch (error) {
      steps.return(undefined as T);
      throw error;
    }
  }
}

function* expandSteps(bin: ArrayBuffer): Generator<void, ArrayBuffer> {
  if (
    bin.byteLength < HEADER_BYTES + 12 ||
    new TextDecoder().decode(new Uint8Array(bin, 0, 4)) !== COMPACT_MAGIC
  )
    return bin;
  const view = new DataView(bin);
  const count = view.getUint32(HEADER_BYTES + 4, true);
  const triBytes = view.getUint8(HEADER_BYTES + 8),
    efgBytes = view.getUint8(HEADER_BYTES + 9);
  const nBw = view.getUint8(HEADER_BYTES + 10),
    nH = view.getUint8(HEADER_BYTES + 11);
  let o = HEADER_BYTES + 12;
  const nQuant = COMPACT_QUANT.length + 3;
  const scales = Array.from({ length: nQuant }, (_, k) => view.getFloat32(o + 4 * k, true));
  o += 4 * nQuant;
  const nEfg = view.getUint32(o, true);
  const candAt = view.getUint32(o + 4, true),
    nCand = view.getUint32(o + 8, true),
    per = view.getUint32(o + 12, true);
  const nSets = view.getUint32(o + 16, true),
    setBytes = view.getUint8(o + 20),
    idxBytes = view.getUint8(o + 21);
  o += 24;
  const take = <T>(make: (b: ArrayBuffer) => T, bytes: number): T => {
    const out = make(bin.slice(o, o + bytes));
    o += bytes;
    return out;
  };
  const ids = (bytes: number, n: number): Uint16Array | Uint32Array =>
    bytes === 2 ? take((b) => new Uint16Array(b), n * 2) : take((b) => new Uint32Array(b), n * 4);
  const tri = ids(triBytes, count);
  const quant = Array.from({ length: nQuant }, () => take((b) => new Int16Array(b), count * 2));
  const bwIndex = take((b) => new Uint8Array(b), count);
  const hIndex = take((b) => new Uint8Array(b), count);
  const efgIndex = ids(efgBytes, count);
  const sets = nCand ? ids(setBytes, nSets * per) : null;
  const setIndex = nCand ? ids(idxBytes, nCand) : null;
  o += (4 - (o % 4)) % 4;
  const bwTable = take((b) => new Float32Array(b), nBw * 4);
  const hTable = take((b) => new Float32Array(b), nH * 16);
  const efgTable = take((b) => new Float32Array(b), nEfg * 48);
  // the cage and the blocks after it, SHD1's candidates put back where they were
  const tail = new Uint8Array(bin, o);
  const candBytes = nCand * per * 4;
  const rest = new Uint8Array(tail.byteLength + candBytes);
  rest.set(tail.subarray(0, candAt), 0);
  rest.set(tail.subarray(candAt), candAt + candBytes);
  if (sets && setIndex) {
    const cand = new Uint32Array(rest.buffer, rest.byteOffset + candAt, nCand * per);
    const none = setBytes === 2 ? 0xffff : NO_CANDIDATE;
    for (let r = 0; r < nCand; r++) {
      if (r % STEP_ROWS === 0) yield;
      const s = setIndex[r] * per;
      for (let k = 0; k < per; k++) {
        const v = sets[s + k];
        cand[r * per + k] = v === none ? NO_CANDIDATE : v;
      }
    }
  }
  const vertices = view.getUint32(8, true);
  const restView = new DataView(rest.buffer);
  const triangles = new Uint32Array(
    rest.buffer,
    vertices * 44 + 8,
    restView.getUint32(vertices * 44 + 4, true) * 3,
  );
  const rowFloats = count * 4;
  const out = new ArrayBuffer(HEADER_BYTES + ROWS * rowFloats * 4 + rest.byteLength);
  const head = new Uint8Array(out, 0, HEADER_BYTES);
  head.set(new Uint8Array(bin, 0, HEADER_BYTES));
  head.set(new TextEncoder().encode(MAGIC), 0);
  const rows = new Float32Array(out, HEADER_BYTES, ROWS * rowFloats);
  for (let i = 0; i < count; i++) {
    if (i % STEP_ROWS === 0) yield;
    const t = tri[i] * 3,
      at = i * 4;
    rows[at] = triangles[t];
    rows[at + 1] = triangles[t + 1];
    rows[at + 2] = triangles[t + 2];
    rows[rowFloats + at + 3] = bwTable[bwIndex[i]];
    rows[3 * rowFloats + at + 3] = 1; // no turn: C is the offset in the world
    const e = efgIndex[i] * 12;
    for (let k = 0; k < 12; k++) rows[(4 + (k >> 2)) * rowFloats + at + (k & 3)] = efgTable[e + k];
    const h = hIndex[i] * 4;
    for (let k = 0; k < 4; k++) rows[7 * rowFloats + at + k] = hTable[h + k];
  }
  const lanes: (readonly [number, number])[] = [...COMPACT_QUANT, [2, 0], [2, 1], [2, 2]];
  for (const [k, [row, lane]] of lanes.entries()) {
    const q = quant[k],
      s = Math.fround(scales[k]),
      base = row * rowFloats + lane;
    for (let i = 0; i < count; i++) {
      if (i % (STEP_ROWS * 4) === 0) yield;
      rows[base + i * 4] = Math.fround(q[i] * s);
    }
  }
  new Uint8Array(out, HEADER_BYTES + ROWS * rowFloats * 4).set(rest);
  return out;
}

/** The expression-relevant prefix of the studio's binding. Views retain the supplied bytes only during setup. */
export interface UvAttachment {
  antialiased: boolean;
  count: number;
  vertices: number;
  outward: number;
  rows: Float32Array[];
  rest: Float32Array;
  triangles: Uint32Array;
  first: number;
  ids: Uint32Array;
}

/**
 * How a UV binding draws its points (`UvAttachment.antialiased`), from its first 32 bytes alone (the header a GUVZ
 * file keeps when it is expanded): a character that stands before its binding comes is drawn as the binding will draw
 * it.
 *
 * @param head The file's first bytes (32 or more).
 * @returns Whether its points are antialiased, or null for bytes that are not a GUV2 or GUVZ header.
 */
export function uvAttachmentAntialiased(head: Uint8Array): boolean | null {
  if (head.length < HEADER_BYTES) return null;
  const tag = new TextDecoder().decode(head.subarray(0, 4));
  if (tag !== MAGIC && tag !== COMPACT_MAGIC) return null;
  return (new DataView(head.buffer, head.byteOffset, HEADER_BYTES).getUint32(24, true) & 1) !== 0;
}

/** Parse the wire file, including its optional closed-lid block before GNM1. */
export function parseUvAttachment(bytes: ArrayBuffer): UvAttachment {
  return readUvAttachment(expandCompactBinding(bytes));
}

/** {@link parseUvAttachment}, the page given back between blocks of the expansion's rows (`pause`). */
export async function parseUvAttachmentSliced(
  bytes: ArrayBuffer,
  pause: () => Promise<void>,
): Promise<UvAttachment> {
  return readUvAttachment(await expandCompactBindingSliced(bytes, pause));
}

/** An expanded (GUV2) wire file read. */
function readUvAttachment(bytes: ArrayBuffer): UvAttachment {
  try {
    const v = new DataView(bytes);
    const tag = (at: number) => new TextDecoder().decode(new Uint8Array(bytes, at, 4));
    if (bytes.byteLength < 32 || tag(0) !== MAGIC) throw new Error('expected GUV2 or GUVZ');
    const count = v.getUint32(4, true),
      vertices = v.getUint32(8, true);
    const cageAt = 32 + count * 128;
    const rest = new Float32Array(bytes, cageAt, vertices * 3);
    let at = cageAt + vertices * 44;
    if (tag(at) !== 'TRI1') throw new Error('missing TRI1');
    const triangles = new Uint32Array(bytes, at + 8, v.getUint32(at + 4, true) * 3);
    at += 8 + triangles.byteLength;
    if (tag(at) === 'EYE1') at += 8 + v.getUint32(at + 4, true) * 208;
    if (tag(at) !== 'GNM1') throw new Error('missing GNM1 head correspondence');
    const first = v.getUint32(at + 4, true),
      n = v.getUint32(at + 8, true);
    const ids = new Uint32Array(bytes, at + 12, n);
    const outward = v.getFloat32(16, true);
    if (
      !count ||
      !vertices ||
      first + n > vertices ||
      Math.abs(outward) !== 1 ||
      triangles.some((i) => i >= vertices) ||
      rest.some((x) => !Number.isFinite(x))
    )
      throw new Error('invalid cage');
    return {
      antialiased: (v.getUint32(24, true) & 1) !== 0,
      count,
      vertices,
      outward,
      rest,
      triangles,
      first,
      ids,
      rows: Array.from(
        { length: 8 },
        (_, r) => new Float32Array(bytes, 32 + r * count * 16, count * 4),
      ),
    };
  } catch (error) {
    throw new Error(`setUvAttachment: ${String(error)}`, { cause: error });
  }
}

type V3 = readonly number[];
const sub = (a: V3, b: V3) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3) => {
  const n = Math.hypot(...a) || 1;
  return a.map((x) => x / n);
};
const point = (a: Float32Array, i: number) => Array.from(a.subarray(i * 3, i * 3 + 3));

/** Area-weighted, normalized cage normals (same triangle order as the studio). Setup/test helper. */
export function uvAttachmentNormals(b: UvAttachment, positions: Float32Array): Float32Array {
  return runSteps(normalSteps(b, positions));
}

function* normalSteps(b: UvAttachment, positions: Float32Array): Generator<void, Float32Array> {
  const out = new Float32Array(positions.length);
  for (let t = 0; t < b.triangles.length; t += 3) {
    if (t % (STEP_ROWS * 3) === 0) yield;
    const ids = b.triangles.subarray(t, t + 3);
    const n = cross(
      sub(point(positions, ids[1]), point(positions, ids[0])),
      sub(point(positions, ids[2]), point(positions, ids[0])),
    );
    for (const i of ids) for (let c = 0; c < 3; c++) out[i * 3 + c] += n[c] * b.outward;
  }
  for (let i = 0; i < b.vertices; i++) {
    if (i % STEP_ROWS === 0) yield;
    const n = unit(point(out, i));
    out.set(n, i * 3);
  }
  return out;
}

/** The sampled frame in the shader, with its first-edge and fixed-axis fallbacks. */
export function uvAttachmentFrame(e1: V3, e2: V3, n: V3, u: number, v: number): number[][] {
  const across = (a: V3) => a.map((x, c) => x - n[c] * dot(n, a));
  let t = across(e1.map((x, c) => u * x + v * e2[c]));
  if (Math.hypot(...t) < 1e-8) t = across(e1);
  if (Math.hypot(...t) < 1e-8) t = cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  t = unit(t);
  return [t, cross(n, t), Array.from(n)];
}

/** Per-row data is prepared once; triangle inverses are shared by all rows on that triangle. */
export interface PreparedUvAttachment {
  binding: UvAttachment;
  normals: Float32Array;
  /** 16 floats a triangle: cage ids + rest area, then three inverse-basis rows. */
  triangles: Float32Array;
  /** 12 floats a covered row: triangle/barycentrics/class, tangent/local xy, world offset/local z. */
  rows: Float32Array;
  /** Original splat row -> prepared row + 1; 0 leaves today's motion. */
  map: Uint32Array;
}

/**
 * Build stable attachment tables. Only triangles touching the GNM1 head have expression motion.
 *
 * Scalar arithmetic into preallocated arrays, in the same order as `uvAttachmentFrame` and the vector helpers
 * above, so the tables are the same to the bit: built with small arrays a row, string keys and a growing list it took
 * about 2.5 s of the page thread for a 1.57 M-row binding (Intel Core Ultra 7), the largest single step
 * of a character's load.
 *
 * @param b The parsed binding.
 * @param headVertices The GNM head's vertex count.
 * @returns The prepared tables.
 */
export function prepareUvAttachment(b: UvAttachment, headVertices: number): PreparedUvAttachment {
  return runSteps(prepareSteps(b, headVertices));
}

/**
 * {@link prepareUvAttachment}, the page given back between blocks of its triangles and rows (`pause`): the same
 * tables to the bit, for a binding put on a character already on screen (it stands first, its face after).
 *
 * @param b The parsed binding.
 * @param headVertices The GNM head's vertex count.
 * @param pause Awaited between blocks.
 * @returns The prepared tables.
 */
export function prepareUvAttachmentSliced(
  b: UvAttachment,
  headVertices: number,
  pause: () => Promise<void>,
): Promise<PreparedUvAttachment> {
  return runStepsSliced(prepareSteps(b, headVertices), pause);
}

function* prepareSteps(
  b: UvAttachment,
  headVertices: number,
): Generator<void, PreparedUvAttachment> {
  if (b.ids.some((id) => id >= headVertices))
    throw new Error('setUvAttachment: GNM1 names an absent head vertex');
  const normals = yield* normalSteps(b, b.rest);
  const rest = b.rest,
    outward = b.outward,
    V = b.vertices;
  const triangles = new Float32Array((b.triangles.length / 3) * 16);
  // a triangle by its three ids in order (a later triangle with the same ids wins, as a Map.set did)
  const byTriangle = new Map<number | string, number>();
  // the number key is exact while V³ fits a double's integers (a cage under about 208,000 vertices); past that, text
  const key =
    V * V * V <= Number.MAX_SAFE_INTEGER
      ? (a: number, c: number, d: number): number | string => (a * V + c) * V + d
      : (a: number, c: number, d: number): number | string =>
          `${String(a)},${String(c)},${String(d)}`;
  for (let t = 0; t < b.triangles.length / 3; t++) {
    if (t % STEP_ROWS === 0) yield;
    const i0 = b.triangles[t * 3],
      i1 = b.triangles[t * 3 + 1],
      i2 = b.triangles[t * 3 + 2];
    const e1x = rest[i1 * 3] - rest[i0 * 3],
      e1y = rest[i1 * 3 + 1] - rest[i0 * 3 + 1],
      e1z = rest[i1 * 3 + 2] - rest[i0 * 3 + 2];
    const e2x = rest[i2 * 3] - rest[i0 * 3],
      e2y = rest[i2 * 3 + 1] - rest[i0 * 3 + 1],
      e2z = rest[i2 * 3 + 2] - rest[i0 * 3 + 2];
    const nx = e1y * e2z - e1z * e2y,
      ny = e1z * e2x - e1x * e2z,
      nz = e1x * e2y - e1y * e2x;
    const area = Math.hypot(nx, ny, nz);
    const nl = area || 1;
    const nnx = (nx / nl) * outward,
      nny = (ny / nl) * outward,
      nnz = (nz / nl) * outward;
    if (area < 1e-12) continue;
    // cross(e2, nn), cross(nn, e1), cross(e1, e2), each over det = e1 . cross(e2, nn)
    const r0x = e2y * nnz - e2z * nny,
      r0y = e2z * nnx - e2x * nnz,
      r0z = e2x * nny - e2y * nnx;
    const det = e1x * r0x + e1y * r0y + e1z * r0z;
    const r1x = nny * e1z - nnz * e1y,
      r1y = nnz * e1x - nnx * e1z,
      r1z = nnx * e1y - nny * e1x;
    const o = t * 16;
    triangles[o] = i0;
    triangles[o + 1] = i1;
    triangles[o + 2] = i2;
    triangles[o + 3] = area;
    triangles[o + 4] = r0x / det;
    triangles[o + 5] = r0y / det;
    triangles[o + 6] = r0z / det;
    triangles[o + 8] = r1x / det;
    triangles[o + 9] = r1y / det;
    triangles[o + 10] = r1z / det;
    triangles[o + 12] = nx / det;
    triangles[o + 13] = ny / det;
    triangles[o + 14] = nz / det;
    byTriangle.set(key(i0, i1, i2), t);
  }
  const map = new Uint32Array(b.count);
  const [A, B, C, D, , , , H] = b.rows;
  const first = b.first,
    last = b.first + b.ids.length;
  const rows = new Float32Array(b.count * 12);
  let n = 0;
  for (let r = 0; r < b.count; r++) {
    if (r % STEP_ROWS === 0) yield;
    const at = r * 4;
    const i0 = A[at],
      i1 = A[at + 1],
      i2 = A[at + 2];
    if (
      H[at] > 1.5 ||
      !((i0 >= first && i0 < last) || (i1 >= first && i1 < last) || (i2 >= first && i2 < last))
    )
      continue;
    if (
      !Number.isInteger(i0) ||
      i0 < 0 ||
      i0 >= V ||
      !Number.isInteger(i1) ||
      i1 < 0 ||
      i1 >= V ||
      !Number.isInteger(i2) ||
      i2 < 0 ||
      i2 >= V
    )
      throw new Error('setUvAttachment: invalid row vertex');
    const tri = byTriangle.get(key(i0, i1, i2));
    if (tri === undefined)
      throw new Error('setUvAttachment: head row is not on a nondegenerate TRI1 triangle');
    const b1 = A[at + 3],
      b2 = B[at],
      cls = B[at + 3];
    const e1x = rest[i1 * 3] - rest[i0 * 3],
      e1y = rest[i1 * 3 + 1] - rest[i0 * 3 + 1],
      e1z = rest[i1 * 3 + 2] - rest[i0 * 3 + 2];
    const e2x = rest[i2 * 3] - rest[i0 * 3],
      e2y = rest[i2 * 3 + 1] - rest[i0 * 3 + 1],
      e2z = rest[i2 * 3 + 2] - rest[i0 * 3 + 2];
    // n = unit(cross(e1, e2)) * outward, or the sampled normal for a row that is not its triangle's own frame
    let nx = e1y * e2z - e1z * e2y,
      ny = e1z * e2x - e1x * e2z,
      nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx = (nx / nl) * outward;
    ny = (ny / nl) * outward;
    nz = (nz / nl) * outward;
    if (cls !== 1) {
      const w0 = 1 - b1 - b2;
      const sx = w0 * normals[i0 * 3] + b1 * normals[i1 * 3] + b2 * normals[i2 * 3],
        sy = w0 * normals[i0 * 3 + 1] + b1 * normals[i1 * 3 + 1] + b2 * normals[i2 * 3 + 1],
        sz = w0 * normals[i0 * 3 + 2] + b1 * normals[i1 * 3 + 2] + b2 * normals[i2 * 3 + 2];
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 1e-8) {
        const ul = sl || 1;
        nx = sx / ul;
        ny = sy / ul;
        nz = sz / ul;
      }
    }
    // uvAttachmentFrame(e1, e2, n, u, v): the tangent across n, its fallbacks, then cross(n, t)
    const u = B[at + 1],
      v = B[at + 2];
    const px = u * e1x + v * e2x,
      py = u * e1y + v * e2y,
      pz = u * e1z + v * e2z;
    let d = nx * px + ny * py + nz * pz;
    let tx = px - nx * d,
      ty = py - ny * d,
      tz = pz - nz * d;
    if (Math.hypot(tx, ty, tz) < 1e-8) {
      d = nx * e1x + ny * e1y + nz * e1z;
      tx = e1x - nx * d;
      ty = e1y - ny * d;
      tz = e1z - nz * d;
    }
    if (Math.hypot(tx, ty, tz) < 1e-8) {
      const ax = Math.abs(nx) < 0.9 ? 1 : 0,
        ay = Math.abs(nx) < 0.9 ? 0 : 1;
      // cross(n, a) with a = (ax, ay, 0)
      tx = ny * 0 - nz * ay;
      ty = nz * ax - nx * 0;
      tz = nx * ay - ny * ax;
    }
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    const bx = ny * tz - nz * ty,
      by = nz * tx - nx * tz,
      bz = nx * ty - ny * tx;
    // the offset turned into the world: off + q.w * 2 cross(q, off) + cross(q, 2 cross(q, off))
    const ox = C[at],
      oy = C[at + 1],
      oz = C[at + 2];
    const qx = D[at],
      qy = D[at + 1],
      qz = D[at + 2],
      qw = D[at + 3];
    const cx = 2 * (qy * oz - qz * oy),
      cy = 2 * (qz * ox - qx * oz),
      cz = 2 * (qx * oy - qy * ox);
    const xx = qy * cz - qz * cy,
      xy = qz * cx - qx * cz,
      xz = qx * cy - qy * cx;
    const wx = ox + qw * cx + xx,
      wy = oy + qw * cy + xy,
      wz = oz + qw * cz + xz;
    map[r] = n + 1;
    const o = n * 12;
    rows[o] = tri;
    rows[o + 1] = b1;
    rows[o + 2] = b2;
    rows[o + 3] = cls + (H[at] > 0.5 ? 4 : 0);
    rows[o + 4] = u;
    rows[o + 5] = v;
    rows[o + 6] = tx * wx + ty * wy + tz * wz;
    rows[o + 7] = bx * wx + by * wy + bz * wz;
    rows[o + 8] = wx;
    rows[o + 9] = wy;
    rows[o + 10] = wz;
    rows[o + 11] = nx * wx + ny * wy + nz * wz;
    n++;
  }
  return { binding: b, normals, triangles, rows: rows.slice(0, n * 12), map };
}

/** CPU oracle for the GPU equations. Used by fixtures and numerical comparison, never on a frame. */
export function evaluateUvAttachment(
  p: PreparedUvAttachment,
  row: number,
  posed: Float32Array,
  normals: Float32Array,
): { delta: number[]; jacobian: number[][]; trained: boolean } | null {
  const index = p.map[row] - 1;
  if (index < 0) return null;
  const d = p.rows.subarray(index * 12, index * 12 + 12),
    t = p.triangles.subarray(d[0] * 16, d[0] * 16 + 16);
  const ids = Array.from(t.subarray(0, 3)),
    b1 = d[1],
    b2 = d[2],
    kind = d[3] % 4;
  const a = point(posed, ids[0]),
    e1 = sub(point(posed, ids[1]), a),
    e2 = sub(point(posed, ids[2]), a);
  const n0 = cross(e1, e2),
    area = Math.hypot(...n0);
  const trained = kind > 1.5 && area >= 1e-12;
  const sampled = [0, 1, 2].map(
    (c) =>
      (1 - b1 - b2) * normals[ids[0] * 3 + c] +
      b1 * normals[ids[1] * 3 + c] +
      b2 * normals[ids[2] * 3 + c],
  );
  const hasSample = kind !== 1 && Math.hypot(...sampled) > 1e-8;
  if (area < 1e-12 && !hasSample)
    return {
      delta: [0, 0, 0],
      jacobian: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      trained,
    };
  const flat = area < 1e-12 ? unit(sampled) : unit(n0).map((x) => x * p.binding.outward);
  let n = flat;
  if (kind !== 1) {
    const s = [0, 1, 2].map(
      (c) =>
        (1 - b1 - b2) * normals[ids[0] * 3 + c] +
        b1 * normals[ids[1] * 3 + c] +
        b2 * normals[ids[2] * 3 + c],
    );
    if (Math.hypot(...s) > 1e-8) n = unit(s);
  }
  const frame = uvAttachmentFrame(e1, e2, n, d[4], d[5]);
  const nn = flat.map((x) => x * (trained ? Math.sqrt(area / t[3]) : 1));
  const J = [0, 1, 2].map((c) =>
    e1.map((x, k) => x * t[4 + c] + e2[k] * t[8 + c] + nn[k] * t[12 + c]),
  );
  const off = Array.from(d.subarray(8, 11));
  const lifted = trained
    ? [0, 1, 2].map((c) => J[0][c] * off[0] + J[1][c] * off[1] + J[2][c] * off[2])
    : [0, 1, 2].map((c) => frame[0][c] * d[6] + frame[1][c] * d[7] + frame[2][c] * d[11]);
  const ra = point(p.binding.rest, ids[0]),
    re1 = sub(point(p.binding.rest, ids[1]), ra),
    re2 = sub(point(p.binding.rest, ids[2]), ra);
  const delta = [0, 1, 2].map(
    (c) => a[c] - ra[c] + b1 * (e1[c] - re1[c]) + b2 * (e2[c] - re2[c]) + lifted[c] - off[c],
  );
  if (!trained) {
    let rn = unit(cross(re1, re2)).map((x) => x * p.binding.outward);
    if (kind !== 1) {
      const sampledRest = [0, 1, 2].map(
        (c) =>
          (1 - b1 - b2) * p.normals[ids[0] * 3 + c] +
          b1 * p.normals[ids[1] * 3 + c] +
          b2 * p.normals[ids[2] * 3 + c],
      );
      if (Math.hypot(...sampledRest) > 1e-8) rn = unit(sampledRest);
    }
    const rf = uvAttachmentFrame(re1, re2, rn, d[4], d[5]);
    const turn = [0, 1, 2].map((k) =>
      [0, 1, 2].map(
        (c) => frame[0][c] * rf[0][k] + frame[1][c] * rf[1][k] + frame[2][c] * rf[2][k],
      ),
    );
    // The studio defaults to stretch=false: ordinary rows rotate, surfels always stretch.
    if (d[3] < 4 || area < 1e-12) return { delta, jacobian: turn, trained };
    const reach = Math.max(
      ...[0, 1, 2].map((k) =>
        Math.hypot(
          ...[0, 1, 2].map(
            (c) => J[0][c] * turn[0][k] + J[1][c] * turn[1][k] + J[2][c] * turn[2][k],
          ),
        ),
      ),
    );
    if (reach > 1.5) for (const col of J) for (let c = 0; c < 3; c++) col[c] *= 1.5 / reach;
  }
  return { delta, jacobian: J, trained };
}
