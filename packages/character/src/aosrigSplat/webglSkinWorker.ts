/**
 * The WebGL path's worker: the head's expression blend on the CPU, the points' posed centres
 * through the one skin reference (`skinRules.ts` skinPoint) and the draw order from them.
 *
 * The worker's code is the text of the functions below and of `skinPoint` and `sortByDepth`,
 * joined (`workerSource`): no second copy of any rule, no bundler step, no file of its own. Every
 * function here is self-contained for that reason: no import, no closure, nothing but its
 * arguments and the language. `workerMain` is what runs in the worker; a test runs it on a fake
 * `self` in-process.
 *
 * Messages in:
 * - `{ init }`: the records (44 floats a point, transferred), the rules, the head's pack arrays
 *   (the basis is digested into sparse lists here, off the main thread), the head at rest, the
 *   band shapes.
 * - `{ head, headExt, buffer }`: blend the head for a rig vector; the vertices come back in
 *   `buffer` (transferred both ways).
 * - `{ mask }`: one byte a point, 0 for a point a live bone mask leaves out: every order from now on puts those
 *   after the kept ones (an empty array clears the mask).
 * - `{ sort, bones, params, view, order }`: pose every centre with the latest head and
 *   sort; the order comes back in `order` (transferred both ways).
 *
 * Messages out: `{ head: Float32Array }` and `{ order: Uint32Array, ms }`.
 */
import { depthRange, skinPoint, sortByDepth, type SkinRules } from './skinRules.js';

/** What the main thread sends first. */
export interface WebglSkinWorkerInit {
  readonly count: number;
  readonly records: Float32Array;
  readonly rules: SkinRules;
  readonly restHead: Float32Array;
  readonly bandShapes: Float32Array;
  readonly head: {
    readonly vertexCount: number;
    readonly coeffCount: number;
    readonly exprDim: number;
    readonly neutral: Float32Array;
    readonly basis: Uint32Array;
    readonly basisScale: Float32Array;
    readonly eyePositions: Float32Array;
    readonly eyeWeights: Float32Array;
    readonly stitch: Float32Array | null;
    readonly bind: Float32Array;
    readonly weightSum: Float32Array;
  };
}

/** The head's basis as sparse lists: per coefficient the vertices it moves and by how much. */
export interface HeadDigest {
  readonly start: Uint32Array;
  readonly vertex: Uint32Array;
  readonly delta: Float32Array;
}

/**
 * The basis's non-zero lanes as sparse lists, coefficient by coefficient: the vertex and its
 * three deltas already scaled by the coefficient's scale. Exact zeros are the only entries
 * dropped (a signed zero counts as zero), so the blend is the dense one to the last bit.
 *
 * @param basis fp16 pairs, vertex-major `(V, E, 3)`.
 * @param basisScale One scale a coefficient.
 * @param vertexCount V.
 * @param coeffCount E.
 * @returns The lists.
 */
export function digestBasis(
  basis: Uint32Array,
  basisScale: Float32Array,
  vertexCount: number,
  coeffCount: number,
): HeadDigest {
  // fp16 bits to a number
  const half = (lane: number): number => {
    const word = basis[lane >>> 1];
    const h = (lane & 1) === 1 ? word >>> 16 : word & 0xffff;
    const s = h & 0x8000 ? -1 : 1;
    const e = (h >> 10) & 0x1f;
    const m = h & 0x3ff;
    if (e === 0) return s * m * 2 ** -24;
    if (e === 31) return m === 0 ? s * Infinity : NaN;
    return s * (1 + m / 1024) * 2 ** (e - 15);
  };
  // whether the three lanes from `o` are all zero bits (the sign bit aside), on the words
  const zero = (o: number): boolean => {
    const w1 = basis[o >>> 1] & 0x7fff7fff,
      w2 = basis[(o + 2) >>> 1] & 0x7fff7fff;
    return (o & 1) === 0 ? w1 === 0 && (w2 & 0xffff) === 0 : w1 >>> 16 === 0 && w2 === 0;
  };
  const counts = new Uint32Array(coeffCount);
  for (let v = 0; v < vertexCount; v++) {
    const row = v * coeffCount * 3;
    for (let c = 0; c < coeffCount; c++) if (!zero(row + c * 3)) counts[c]++;
  }
  const start = new Uint32Array(coeffCount + 1);
  for (let c = 0; c < coeffCount; c++) start[c + 1] = start[c] + counts[c];
  const total = start[coeffCount];
  const vertex = new Uint32Array(total);
  const delta = new Float32Array(total * 3);
  const fill = new Uint32Array(coeffCount);
  for (let v = 0; v < vertexCount; v++) {
    const row = v * coeffCount * 3;
    for (let c = 0; c < coeffCount; c++) {
      const o = row + c * 3;
      if (zero(o)) continue;
      const at = start[c] + fill[c]++;
      vertex[at] = v;
      const s = basisScale[c];
      delta[at * 3] = half(o) * s;
      delta[at * 3 + 1] = half(o + 1) * s;
      delta[at * 3 + 2] = half(o + 2) * s;
    }
  }
  return { start, vertex, delta };
}

/**
 * The head's vertices for one rig vector, in the character's space: `neutral + the expression
 * blend + the gaze + the seam`, then the bind transform (the skin at rest), as the compute pass
 * `gnm_blend` and the CPU reference `gnmPose` have it with the joints at rest.
 *
 * @param head The pack's arrays (`WebglSkinWorkerInit.head`).
 * @param digest The sparse basis.
 * @param headExt The rig vector: `exprDim` coefficients then the four gaze angles (pitch L, yaw L, pitch R, yaw R).
 * @param out `V * 3` floats, written.
 * @returns Nothing; `out` is written.
 */
export function blendHead(
  head: WebglSkinWorkerInit['head'],
  digest: HeadDigest,
  headExt: ArrayLike<number>,
  out: Float32Array,
): void {
  const V = head.vertexCount;
  out.set(head.neutral);
  for (let c = 0; c < head.coeffCount; c++) {
    const w = c < headExt.length ? headExt[c] : 0;
    if (w === 0) continue;
    const from = digest.start[c],
      to = digest.start[c + 1];
    for (let e = from; e < to; e++) {
      const v = digest.vertex[e] * 3;
      out[v] += w * digest.delta[e * 3];
      out[v + 1] += w * digest.delta[e * 3 + 1];
      out[v + 2] += w * digest.delta[e * 3 + 2];
    }
  }
  for (let eye = 0; eye < 2; eye++) {
    const pitch = headExt[head.exprDim + eye * 2] ?? 0;
    const yaw = headExt[head.exprDim + eye * 2 + 1] ?? 0;
    if (pitch === 0 && yaw === 0) continue;
    // q = qx(pitch) qy(yaw) as (w, x, y, z)
    const hp = pitch * 0.5,
      hy = yaw * 0.5;
    const cp = Math.cos(hp),
      sp = Math.sin(hp),
      cy = Math.cos(hy),
      sy = Math.sin(hy);
    const qw = cp * cy,
      qx = sp * cy,
      qy = cp * sy,
      qz = sp * sy;
    const px = head.eyePositions[eye * 3],
      py = head.eyePositions[eye * 3 + 1],
      pz = head.eyePositions[eye * 3 + 2];
    const base = eye * V;
    for (let v = 0; v < V; v++) {
      const w = head.eyeWeights[base + v];
      if (w === 0) continue;
      const o = v * 3;
      const rx = out[o] - px,
        ry = out[o + 1] - py,
        rz = out[o + 2] - pz;
      const cx = 2 * (qy * rz - qz * ry),
        cy2 = 2 * (qz * rx - qx * rz),
        cz = 2 * (qx * ry - qy * rx);
      const mx = rx + qw * cx + (qy * cz - qz * cy2);
      const my = ry + qw * cy2 + (qz * cx - qx * cz);
      const mz = rz + qw * cz + (qx * cy2 - qy * cx);
      out[o] += w * (mx - rx);
      out[o + 1] += w * (my - ry);
      out[o + 2] += w * (mz - rz);
    }
  }
  const stitch = head.stitch;
  if (stitch !== null) for (let i = 0; i < out.length; i++) out[i] += stitch[i];
  const m = head.bind;
  for (let v = 0; v < V; v++) {
    const o = v * 3;
    const x = out[o],
      y = out[o + 1],
      z = out[o + 2];
    const s = head.weightSum[v];
    out[o] = s * (m[0] * x + m[1] * y + m[2] * z + m[3]);
    out[o + 1] = s * (m[4] * x + m[5] * y + m[6] * z + m[7]);
    out[o + 2] = s * (m[8] * x + m[9] * y + m[10] * z + m[11]);
  }
}

/** The worker's side of the messages. */
export interface WorkerScope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

/**
 * The worker's loop: `init` once, then heads and orders on request. Runs on `self` in the
 * worker, or on a fake in a test.
 *
 * @param scope The worker's global (or a fake).
 * @param skin The one skin reference (`skinPoint`), handed in so the text of this function names nothing outside it.
 * @param sort The sort (`sortByDepth`), the same way.
 * @param digestFn The basis digest (`digestBasis`).
 * @param blendFn The head blend (`blendHead`).
 * @returns Nothing.
 */
export function workerMain(
  scope: WorkerScope,
  skin: typeof skinPoint,
  sort: typeof sortByDepth,
  range: typeof depthRange,
  digestFn: typeof digestBasis,
  blendFn: typeof blendHead,
): void {
  let init: WebglSkinWorkerInit | null = null;
  let records: Float32Array | null = null;
  let u32: Uint32Array | null = null;
  let digest: HeadDigest | null = null;
  let head: Float32Array | null = null;
  let centers: Float32Array | null = null;
  let scratch: Uint32Array | null = null;
  /** One byte a point under a live bone mask (0 = left out), null without one. */
  let keep: Uint8Array | null = null;
  const rangeOut = { near: 0, far: 1 };
  scope.onmessage = (event) => {
    const d = event.data as {
      init?: WebglSkinWorkerInit;
      head?: true;
      headExt?: Float32Array;
      buffer?: Float32Array;
      sort?: true;
      centers?: true;
      bones?: Float32Array;
      params?: Float32Array;
      view?: Float32Array;
      order?: Uint32Array;
      share?: number;
      /** A live bone mask: one byte a point, 0 for a point left out; an empty array clears it. */
      mask?: Uint8Array;
      focalPx?: number;
      eyeW?: number;
      eyeH?: number;
      extentScale?: number;
      capPx?: number;
    };
    if (d.init) {
      init = d.init;
      records = init.records;
      u32 = new Uint32Array(records.buffer, records.byteOffset, records.length);
      digest = digestFn(
        init.head.basis,
        init.head.basisScale,
        init.head.vertexCount,
        init.head.coeffCount,
      );
      head = new Float32Array(init.restHead);
      centers = new Float32Array(init.count * 3);
      scratch = new Uint32Array(init.count + 2 * (init.rules.sortBins + 1));
      scope.postMessage({ ready: true, entries: digest.vertex.length });
      return;
    }
    if (!init || !records || !u32 || !digest || !head || !centers || !scratch) return;
    if (d.mask) {
      keep = d.mask.length === init.count ? d.mask : null;
      return;
    }
    if (d.head && d.headExt && d.buffer) {
      blendFn(init.head, digest, d.headExt, d.buffer);
      head.set(d.buffer);
      scope.postMessage({ head: d.buffer }, [d.buffer.buffer]);
      return;
    }
    if (d.centers && d.bones && d.params) {
      // every centre through the reference, for a measurement (the lab's parity check)
      const out = new Float32Array(init.count * 3);
      for (let i = 0; i < init.count; i++) {
        skin(init.rules, records, u32, i * 44, d.bones, head, init.restHead, init.bandShapes, d.params, out, i * 3, false);
      }
      scope.postMessage({ centers: out }, [out.buffer]);
      return;
    }
    if (d.sort && d.bones && d.params && d.view && d.order) {
      const t0 = performance.now();
      const f = records;
      for (let i = 0; i < init.count; i++) {
        skin(
          init.rules,
          f,
          u32,
          i * 44,
          d.bones,
          head,
          init.restHead,
          init.bandShapes,
          d.params,
          centers,
          i * 3,
          false,
        );
      }
      const posed = performance.now() - t0;
      // the depth range of the points AS POSED, in this view: never a rest sphere (a pose far from rest, or an eye
      // inside the points, left every depth outside such a sphere's range and the order collapsed to one bin)
      const r = range(centers, init.count, d.view, rangeOut);
      const kept = sort(centers, init.count, d.view, r.near, r.far, init.rules.sortBins, d.order, scratch, d.share ?? 1, keep);
      // how many depth bins the points fell into: one means every depth was outside the range (the index order)
      let bins = 0;
      for (let b = 0; b < init.rules.sortBins; b++) if (scratch[init.count + b] > 0) bins++;
      // The drawn area, estimated: every 16th point's square on screen (its rest covariance's largest diagonal as
      // the sigma, the focal length over its posed depth), each clamped to the eye, times 16: the blended fragments
      // are this times the disc's share of the square (pi / 4), on the main thread with the eye's size.
      let areaPx = 0;
      if (d.focalPx !== undefined && d.focalPx > 0) {
        const v = d.view;
        const eyeArea = (d.eyeW ?? 0) * (d.eyeH ?? 0);
        const extent = d.extentScale ?? 1;
        for (let i = 0; i < init.count; i += 16) {
          const i3 = i * 3;
          const depth = -(v[2] * centers[i3] + v[6] * centers[i3 + 1] + v[10] * centers[i3 + 2] + v[14]);
          if (depth <= 0.01) continue;
          const base = i * 44;
          const sigma2 = Math.max(f[base + 4], f[base + 7], f[base + 9]);
          const sigmaPx = (d.focalPx * Math.sqrt(Math.max(sigma2, 0))) / depth;
          let side = 4 * sigmaPx * extent;
          if (d.capPx !== undefined && d.capPx > 0) side = Math.min(side, 2 * d.capPx);
          areaPx += eyeArea > 0 ? Math.min(side * side, eyeArea) : side * side;
        }
        areaPx *= 16;
      }
      scope.postMessage(
        { order: d.order, ms: performance.now() - t0, poseMs: posed, kept, bins, near: r.near, far: r.far, areaPx },
        [d.order.buffer],
      );
    }
  };
}

/**
 * The worker's whole source: the functions above and the two rules it runs, as text, then the
 * call that starts it.
 *
 * @returns JavaScript for a `Blob` worker.
 */
export function workerSource(): string {
  return [
    skinPoint.toString(),
    sortByDepth.toString(),
    depthRange.toString(),
    digestBasis.toString(),
    blendHead.toString(),
    workerMain.toString(),
    `${workerMain.name}(self, ${skinPoint.name}, ${sortByDepth.name}, ${depthRange.name}, ${digestBasis.name}, ${blendHead.name});`,
  ].join('\n');
}
