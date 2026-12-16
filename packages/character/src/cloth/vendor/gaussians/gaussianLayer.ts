/**
 * Gaussian garment layer — Gaussian Garments, Appendix B equations 10-12
 * (docs/gaussian-garments-brief.md section 2.2).
 *
 * Per triangle j with corners v0, v1, v2:
 *
 *     a0 = normalize(v1 - v0)                  tangent, along the first edge
 *     a1 = normalize(cross(a0, v2 - v0))       THE NORMAL — the second column
 *     a2 = -normalize(cross(a1, a0))           in-plane bitangent, det(R_j) = +1
 *     R_j = [ a0 | a1 | a2 ]  (columns)
 *     k_j = (|v1 - v0| + |dot(a2, v2 - v0)|)/2 scalar face size
 *
 * Per gaussian i, anchored on triangle j with constant barycentrics (α, β, γ), a
 * constant local offset μ, a constant local rotation r and constant log-scales s:
 *
 *     τ   = α·v0 + β·v1 + γ·v2
 *     μ'  = k_j · (R_j · μ) + τ            (eq. 10)
 *     q'  = q_j ⊗ r                        (eq. 11, face quaternion on the LEFT)
 *     s'  = exp(s) · k_j                   (eq. 12)
 *
 * Because the local rotation is constant, we never touch a quaternion at runtime:
 * we keep the three columns of R(r), each pre-multiplied by its exp(s), and the world
 * axes are just k_j · (R_j · m_c). q' ⊗ is exactly R_j · R(r), column by column.
 *
 * The normal is the SECOND column, so a flat splat is thin along LOCAL Y. The thin
 * axis is 0.15, the in-plane axes 0.9, of the face size as a RADIUS — splats lie ON the cloth.
 *
 * Colour is garment albedo modulated by a pattern in REST-SPACE position, then shaded
 * in the fragment shader with the scene's own two lights, so splat mode and mesh mode
 * of the same frame agree to within a few per cent.
 *
 * k_j is clamped to [0.9, 1.1] of its rest value (brief, pitfall 3): a PBD solver that
 * lets a triangle stretch would otherwise make the splats balloon.
 *
 * The whole re-anchor is stateless: given the deformed vertex buffer and the constant
 * tuple per gaussian, every frame is rebuilt from scratch. That is what makes it
 * portable to a vertex shader later.
 *
 * Two sources for the constant tuple:
 *  - SYNTHETIC (the default): scattered here, N per triangle by area, flat discs with a
 *    random spin, coloured by a pattern;
 *  - REGISTERED: read from a `.gaussians.bin` that tools/register_garment.py wrote from a
 *    character's splat (GGAN0001, docs/asset-contract.md): each gaussian's triangle,
 *    barycentrics, local offset mu, local rotation r (wxyz), local log-scales s, opacity and
 *    colour, exactly the paper's per-gaussian parameters. The per-frame maths is the same;
 *    only the sigmas are the splat's own (exp(s) k_j IS the sigma, no radius halving) and the
 *    colour is the splat's (pattern 'registered').
 *
 * The layer only COMPUTES (it is a SplatSource: world centres, axes, colours); the drawing and the
 * depth sort live in splatRenderer.ts, which sorts every garment's gaussians and a character's body splat together.
 */

import { Color, SRGBColorSpace } from 'three/webgpu';
import type { ClothGeometry } from '../sim/types';
import type { SplatSource } from './splatRenderer';

/** 'registered' = the registered splat's own colours (only meaningful with registered gaussians). */
export type GaussianPattern = 'registered' | 'solid' | 'stripes' | 'checker';

export interface GaussianOptions {
  /** Target total splat count; the real count lands within a few per cent. */
  target: number;
  colour: number;
  pattern: GaussianPattern;
  /** Multiplies the 0.9 / 0.15 face-size factors. */
  sizeScale: number;
  opacity: number;
  /** Checker cell / stripe period, metres of REST-SPACE position. */
  patternCell: number;
  /**
   * Light the splats with the scene's lights (true) or draw their colour as it is (false).
   * Synthetic and pattern colours are albedo and want the light; a captured splat's colours
   * already carry the light of the capture, the way a 3DGS renderer draws them.
   */
  relight: boolean;
}

export const DEFAULT_GAUSSIAN_OPTIONS: GaussianOptions = {
  target: 30000, colour: 0x7a4fd8, pattern: 'checker', sizeScale: 1, opacity: 0.95,
  patternCell: 0.04, relight: true,
};

// ---------------------------------------------------------------- registered gaussians (GGAN0001)

/**
 * The constant per-gaussian tuple of a registered garment, as tools/register_garment.py writes
 * it: little-endian, "GGAN0001", u32 count, then per gaussian 72 bytes:
 * u32 triangle, f32x3 barycentrics, f32x3 mu, f32x4 rotation (wxyz), f32x3 log-scale,
 * f32 opacity (0..1), f32x3 colour (sRGB 0..1, from SH DC). Sorted by triangle.
 */
export interface RegisteredGaussians {
  count: number;
  tri: Uint32Array;
  bary: Float32Array;     // 3 per gaussian
  mu: Float32Array;       // 3
  rot: Float32Array;      // 4, wxyz
  logScale: Float32Array; // 3
  opacity: Float32Array;  // 1
  colour: Float32Array;   // 3, sRGB 0..1
  /** The optional GGPW0001 block (tools/anchor_patches.py): REGIONAL frames for the gaussians that sit far off their
   * triangle, so they move with the patch of cloth they sit over instead of one triangle (the fray fix). */
  patches?: PatchFrames;
}

/**
 * Per patch a weighted set of cloth vertices: at any pose its frame is c = sum w_i x_i, u = sum a_i x_i, v = sum b_i x_i,
 * R = [normalize(u) | normalize(u x v) | col0 x col1] (the paper's layout, the normal second), k = 1; u and v are the
 * patch's in-plane principal axes at rest exactly. `patchOf[g]` is the gaussian's patch, or -1 (it rides its triangle).
 */
export interface PatchFrames {
  count: number;
  patchOf: Int32Array;
  start: Uint32Array;
  length: Uint32Array;
  vertex: Uint32Array;
  w: Float32Array;
  a: Float32Array;
  b: Float32Array;
  thresholdM: number;
}

export const GGAN_MAGIC = 'GGAN0001';
export const GGAN_HEADER_BYTES = 12;
export const GGAN_RECORD_BYTES = 72;
export const GGPW_MAGIC = 'GGPW0001';

function readMagic(dv: DataView, o: number): string {
  let m = '';
  for (let i = 0; i < 8 && o + i < dv.byteLength; i++) m += String.fromCharCode(dv.getUint8(o + i));
  return m;
}

/** The GGPW0001 block at byte `o` (docs/asset-contract.md), or null when the file ends there. */
function parsePatchBlock(dv: DataView, o: number, n: number): PatchFrames | null {
  if (o + 8 > dv.byteLength || readMagic(dv, o) !== GGPW_MAGIC) return null;
  const gaussians = dv.getUint32(o + 8, true), count = dv.getUint32(o + 12, true), entries = dv.getUint32(o + 16, true);
  const thresholdM = dv.getFloat32(o + 20, true);
  if (gaussians !== n) throw new Error(`${GGPW_MAGIC}: ${gaussians} gaussians, the records have ${n}`);
  let p = o + 28;
  const patchOf = new Int32Array(n);
  for (let i = 0; i < n; i++, p += 4) { const v = dv.getUint32(p, true); patchOf[i] = v === 0xffffffff ? -1 : v; }
  const start = new Uint32Array(count), length = new Uint32Array(count);
  for (let i = 0; i < count; i++, p += 4) start[i] = dv.getUint32(p, true);
  for (let i = 0; i < count; i++, p += 4) length[i] = dv.getUint32(p, true);
  const vertex = new Uint32Array(entries), w = new Float32Array(entries), a = new Float32Array(entries), b = new Float32Array(entries);
  for (let i = 0; i < entries; i++, p += 16) {
    vertex[i] = dv.getUint32(p, true); w[i] = dv.getFloat32(p + 4, true); a[i] = dv.getFloat32(p + 8, true); b[i] = dv.getFloat32(p + 12, true);
  }
  return { count, patchOf, start, length, vertex, w, a, b, thresholdM };
}

export function parseRegisteredGaussians(buf: ArrayBuffer): RegisteredGaussians {
  const dv = new DataView(buf);
  const magic = readMagic(dv, 0);
  if (magic !== GGAN_MAGIC) throw new Error(`not a ${GGAN_MAGIC} file (magic "${magic}")`);
  const n = dv.getUint32(8, true);
  const want = GGAN_HEADER_BYTES + n * GGAN_RECORD_BYTES;
  if (buf.byteLength < want) throw new Error(`${GGAN_MAGIC}: ${buf.byteLength} bytes, expected ${want} for ${n} gaussians`);
  const g: RegisteredGaussians = {
    count: n, tri: new Uint32Array(n), bary: new Float32Array(n * 3), mu: new Float32Array(n * 3),
    rot: new Float32Array(n * 4), logScale: new Float32Array(n * 3), opacity: new Float32Array(n),
    colour: new Float32Array(n * 3),
  };
  const patches = parsePatchBlock(dv, want, n);
  if (patches) g.patches = patches;
  for (let i = 0; i < n; i++) {
    let o = GGAN_HEADER_BYTES + i * GGAN_RECORD_BYTES;
    g.tri[i] = dv.getUint32(o, true); o += 4;
    for (let k = 0; k < 3; k++, o += 4) g.bary[i * 3 + k] = dv.getFloat32(o, true);
    for (let k = 0; k < 3; k++, o += 4) g.mu[i * 3 + k] = dv.getFloat32(o, true);
    for (let k = 0; k < 4; k++, o += 4) g.rot[i * 4 + k] = dv.getFloat32(o, true);
    for (let k = 0; k < 3; k++, o += 4) g.logScale[i * 3 + k] = dv.getFloat32(o, true);
    g.opacity[i] = dv.getFloat32(o, true); o += 4;
    for (let k = 0; k < 3; k++, o += 4) g.colour[i * 3 + k] = dv.getFloat32(o, true);
  }
  return sortByTriangle(g);
}

/** The layer walks gaussians triangle by triangle; the tool writes them sorted, but do not trust it. */
export function sortByTriangle(g: RegisteredGaussians): RegisteredGaussians {
  let sorted = true;
  for (let i = 1; i < g.count && sorted; i++) if (g.tri[i] < g.tri[i - 1]) sorted = false;
  if (sorted) return g;
  const order = Array.from({ length: g.count }, (_, i) => i).sort((a, b) => g.tri[a] - g.tri[b] || a - b);
  const pickF = (src: Float32Array, w: number): Float32Array => {
    const out = new Float32Array(src.length);
    order.forEach((s, d) => { for (let k = 0; k < w; k++) out[d * w + k] = src[s * w + k]; });
    return out;
  };
  const tri = new Uint32Array(g.count);
  order.forEach((s, d) => { tri[d] = g.tri[s]; });
  const out: RegisteredGaussians = {
    count: g.count, tri, bary: pickF(g.bary, 3), mu: pickF(g.mu, 3), rot: pickF(g.rot, 4),
    logScale: pickF(g.logScale, 3), opacity: pickF(g.opacity, 1), colour: pickF(g.colour, 3),
  };
  if (g.patches) {
    const patchOf = new Int32Array(g.count);
    order.forEach((s, d) => { patchOf[d] = g.patches!.patchOf[s]; });
    out.patches = { ...g.patches, patchOf };
  }
  return out;
}

export async function loadRegisteredGaussians(url: string): Promise<RegisteredGaussians> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return parseRegisteredGaussians(await res.arrayBuffer());
}

/** Mean sRGB colour of a registered set, as a hex number (the garment mesh's colour in mesh mode). */
export function meanColourHex(g: RegisteredGaussians): number {
  let r = 0, gg = 0, b = 0;
  for (let i = 0; i < g.count; i++) { r += g.colour[i * 3]; gg += g.colour[i * 3 + 1]; b += g.colour[i * 3 + 2]; }
  const n = Math.max(g.count, 1);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round((v / n) * 255)));
  return (c(r) << 16) | (c(gg) << 8) | c(b);
}

/**
 * Equations 10-12 for every gaussian, from the current vertex positions. Pure: the layer calls it
 * every frame, the tests call it directly. Gaussians must be sorted by triangle. `local` holds,
 * per gaussian, the three columns of R(r) each multiplied by its sigma in face-size units.
 * k_j is clamped to [0.9, 1.1] of `kRest` (brief, pitfall 3).
 */
export function reanchor(
  indices: Uint32Array, pos: Float32Array, kRest: Float32Array,
  tri: Uint32Array, bary: Float32Array, mu: Float32Array, local: Float32Array, count: number,
  centre: Float32Array, axes: Float32Array,
): void {
  const triCount = indices.length / 3;
  const R = new Float32Array(9);
  let g = 0;
  for (let t = 0; t < triCount && g < count; t++) {
    if (tri[g] !== t) continue;
    const i0 = indices[t * 3] * 3, i1 = indices[t * 3 + 1] * 3, i2 = indices[t * 3 + 2] * 3;
    const v0x = pos[i0], v0y = pos[i0 + 1], v0z = pos[i0 + 2];
    const v1x = pos[i1], v1y = pos[i1 + 1], v1z = pos[i1 + 2];
    const v2x = pos[i2], v2y = pos[i2 + 1], v2z = pos[i2 + 2];
    let e1x = v1x - v0x, e1y = v1y - v0y, e1z = v1z - v0z;
    const e2x = v2x - v0x, e2y = v2y - v0y, e2z = v2z - v0z;
    const e1l = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z) || 1e-12;
    e1x /= e1l; e1y /= e1l; e1z /= e1l;                       // a0
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1e-12;
    nx /= nl; ny /= nl; nz /= nl;                             // a1 = the normal
    // a2 = -normalize(a1 x a0) = normalize(a0 x a1)
    const bx = e1y * nz - e1z * ny, by = e1z * nx - e1x * nz, bz = e1x * ny - e1y * nx;
    const h = Math.abs(bx * e2x + by * e2y + bz * e2z);
    let k = 0.5 * (e1l + h);
    // Keep the splats the size the rest shape says, within 10%.
    const kr = kRest[t];
    k = Math.min(Math.max(k, kr * 0.9), kr * 1.1);

    R[0] = e1x; R[1] = e1y; R[2] = e1z;
    R[3] = nx; R[4] = ny; R[5] = nz;
    R[6] = bx; R[7] = by; R[8] = bz;

    while (g < count && tri[g] === t) {
      const b3 = g * 3, o = g * 9;
      const al = bary[b3], be = bary[b3 + 1], ga = bary[b3 + 2];
      const tx = al * v0x + be * v1x + ga * v2x;
      const ty = al * v0y + be * v1y + ga * v2y;
      const tz = al * v0z + be * v1z + ga * v2z;
      const m0 = mu[b3], m1 = mu[b3 + 1], m2 = mu[b3 + 2];
      centre[b3] = k * (R[0] * m0 + R[3] * m1 + R[6] * m2) + tx;
      centre[b3 + 1] = k * (R[1] * m0 + R[4] * m1 + R[7] * m2) + ty;
      centre[b3 + 2] = k * (R[2] * m0 + R[5] * m1 + R[8] * m2) + tz;
      // Three world axes = k * (R_j . column c of R(r) scaled by its sigma).
      for (let c = 0; c < 3; c++) {
        const l0 = local[o + c * 3], l1 = local[o + c * 3 + 1], l2 = local[o + c * 3 + 2];
        axes[o + c * 3] = k * (R[0] * l0 + R[3] * l1 + R[6] * l2);
        axes[o + c * 3 + 1] = k * (R[1] * l0 + R[4] * l1 + R[7] * l2);
        axes[o + c * 3 + 2] = k * (R[2] * l0 + R[5] * l1 + R[8] * l2);
      }
      g++;
    }
  }
}

/** Columns of the rotation of a wxyz quaternion (normalised here), column-major into out[o..o+8]. */
export function quatColumns(w: number, x: number, y: number, z: number, out: Float32Array | number[], o = 0): void {
  const l = Math.hypot(w, x, y, z) || 1;
  w /= l; x /= l; y /= l; z /= l;
  out[o] = 1 - 2 * (y * y + z * z); out[o + 1] = 2 * (x * y + w * z); out[o + 2] = 2 * (x * z - w * y);
  out[o + 3] = 2 * (x * y - w * z); out[o + 4] = 1 - 2 * (x * x + z * z); out[o + 5] = 2 * (y * z + w * x);
  out[o + 6] = 2 * (x * z + w * y); out[o + 7] = 2 * (y * z - w * x); out[o + 8] = 1 - 2 * (x * x + y * y);
}

/**
 * Splat footprint as a visible RADIUS in units of the face size k_j: 0.9 across the
 * surface, 0.15 through it. At roughly one splat per triangle and k_j ~ one edge
 * length, 0.9 k_j makes neighbours just overlap — no holes, and a 4 cm pattern cell
 * still has a crisp edge instead of being averaged into fuzz.
 */
const IN_PLANE_RADIUS = 0.9;
const OFF_SURFACE_RADIUS = 0.15;
/**
 * A gaussian's visible radius is about 2 sigma (past that the alpha is under 15 %),
 * so this turns the radii above into the sigmas the shader wants. Feeding the radius
 * straight in as sigma puts the 3-sigma quad 2.7 k_j out and the garment grows a halo.
 */
const SIGMA_PER_RADIUS = 0.5;
/** Deterministic RNG so the splat cloud looks the same every reload. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class GaussianLayer implements SplatSource {
  readonly count: number;

  private readonly geo: ClothGeometry;

  // Constant per gaussian.
  private readonly tri: Uint32Array;        // triangle index
  private readonly bary: Float32Array;      // 3 per gaussian
  private readonly mu: Float32Array;        // 3 per gaussian, local offset (brief: ~0)
  private readonly local: Float32Array;     // 9 per gaussian: exp(s_c) * column c of R(r)
  private readonly restPos: Float32Array;   // 3 per gaussian: tau in the REST shape
  private readonly kRest: Float32Array;     // per triangle
  /** The registered splat this layer was built from, or null for the synthetic scatter. */
  private readonly registered: RegisteredGaussians | null;

  // Rebuilt every frame (world space), drawn by the shared SplatRenderer.
  readonly centres: Float32Array;
  readonly axes: Float32Array;      // 9 per gaussian
  readonly colours: Float32Array;   // 4 per gaussian
  private opts: GaussianOptions;
  /** ms of the last update() (equations 10-12 for every gaussian). */
  ms = 0;

  constructor(geo: ClothGeometry, opts: GaussianOptions, registered: RegisteredGaussians | null = null) {
    this.geo = geo;
    this.opts = { ...opts };
    this.registered = registered;
    const triCount = geo.indices.length / 3;

    // K per triangle proportional to rest area, at least 1 each.
    const area = new Float32Array(triCount);
    this.kRest = new Float32Array(triCount);
    let total = 0;
    for (let t = 0; t < triCount; t++) {
      const a = this.faceAt(geo.positions, t);
      area[t] = a.area;
      this.kRest[t] = a.k;
      total += a.area;
    }
    const counts = new Uint32Array(triCount);
    let n = 0;
    if (registered) {
      for (let i = 0; i < registered.count; i++) {
        if (registered.tri[i] >= triCount) {
          throw new Error(`registered gaussian ${i} is on triangle ${registered.tri[i]}; the garment has ${triCount}`);
        }
      }
      n = registered.count;
    } else {
      const perArea = total > 0 ? opts.target / total : 1;
      for (let t = 0; t < triCount; t++) {
        counts[t] = Math.max(1, Math.round(area[t] * perArea));
        n += counts[t];
      }
    }
    this.count = n;

    this.tri = new Uint32Array(n);
    this.bary = new Float32Array(n * 3);
    this.mu = new Float32Array(n * 3);
    this.local = new Float32Array(n * 9);
    this.restPos = new Float32Array(n * 3);
    this.centres = new Float32Array(n * 3);
    this.axes = new Float32Array(n * 9);
    this.colours = new Float32Array(n * 4);

    if (registered) this.placeRegistered(registered); else this.scatter(counts);
    this.rebuildColours();
  }

  /** Captured colours are drawn as they are unless "Relight splats" asks for the scene's light. */
  get relight(): boolean { return this.opts.relight; }

  /** Face frame of triangle t from a position buffer, as in the brief. */
  private faceAt(pos: Float32Array, t: number): { area: number; k: number } {
    const i = this.geo.indices;
    const a = i[t * 3] * 3, b = i[t * 3 + 1] * 3, c = i[t * 3 + 2] * 3;
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    const cl = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const e1l = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z);
    // |dot(a2, e2)| is the triangle height: 2*area / |e1|.
    const h = e1l > 1e-12 ? cl / e1l : 0;
    return { area: 0.5 * cl, k: 0.5 * (e1l + h) };
  }

  /** Place the gaussians: barycentrics, local rotation, log-scales, uv. */
  private scatter(counts: Uint32Array): void {
    const rnd = mulberry32(0x9e3779b9);
    const triCount = counts.length;
    let g = 0;
    for (let t = 0; t < triCount; t++) {
      const n = counts[t];
      const sIn = IN_PLANE_RADIUS * SIGMA_PER_RADIUS * this.opts.sizeScale;
      const sOff = OFF_SURFACE_RADIUS * SIGMA_PER_RADIUS * this.opts.sizeScale;
      for (let q = 0; q < n; q++, g++) {
        // Uniform barycentric sample.
        let u = rnd(), v = rnd();
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const al = 1 - u - v;
        this.tri[g] = t;
        this.bary[g * 3] = al; this.bary[g * 3 + 1] = u; this.bary[g * 3 + 2] = v;
        // mu: the brief sets it to zero (or a hair off the surface along local Y).
        this.mu[g * 3 + 1] = 0.02 * (rnd() - 0.5);

        // Local rotation: spin about the surface normal (local Y) plus a small tilt, so
        // the splats do not all line up with the triangle's first edge.
        const yaw = rnd() * Math.PI * 2;
        const tilt = (rnd() - 0.5) * 0.35;
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        const ct = Math.cos(tilt), st = Math.sin(tilt);
        // R(r) = Ry(yaw) * Rx(tilt), columns.
        const col0 = [cy, 0, -sy];
        const col1 = [sy * st, ct, cy * st];
        const col2 = [sy * ct, -st, cy * ct];
        const o = g * 9;
        for (let k = 0; k < 3; k++) {
          this.local[o + k] = col0[k] * sIn;
          this.local[o + 3 + k] = col1[k] * sOff;
          this.local[o + 6 + k] = col2[k] * sIn;
        }

        // The anchor point in the REST shape. The pattern is keyed off this, not off uv:
        // the Marvelous Designer UVs are pattern-piece coordinates, so a UV checker comes
        // out at a different scale on every panel and reads as noise.
        const idx = this.geo.indices, rp = this.geo.positions;
        const i0 = idx[t * 3] * 3, i1 = idx[t * 3 + 1] * 3, i2 = idx[t * 3 + 2] * 3;
        for (let k = 0; k < 3; k++) {
          this.restPos[g * 3 + k] = al * rp[i0 + k] + u * rp[i1 + k] + v * rp[i2 + k];
        }
      }
    }
  }

  /**
   * The registered splat's own tuple: triangle, barycentrics, mu, and the local axes from its
   * rotation r and log-scales s. exp(s) k_j is the sigma itself here (a trained splat's scale is
   * a sigma), so there is no radius-to-sigma halving; "Splat size" still multiplies it.
   */
  private placeRegistered(r: RegisteredGaussians): void {
    const cols = new Float32Array(9);
    const idx = this.geo.indices, rp = this.geo.positions;
    for (let g = 0; g < r.count; g++) {
      const t = r.tri[g];
      this.tri[g] = t;
      for (let k = 0; k < 3; k++) {
        this.bary[g * 3 + k] = r.bary[g * 3 + k];
        this.mu[g * 3 + k] = r.mu[g * 3 + k];
      }
      quatColumns(r.rot[g * 4], r.rot[g * 4 + 1], r.rot[g * 4 + 2], r.rot[g * 4 + 3], cols);
      // The shader lights a splat with its axis 1 as the surface normal (the paper's frame puts the face
      // normal there, and the synthetic scatter makes axis 1 the thin one). A trained splat's thin axis can be
      // any of its three, so the thinnest column goes to slot 1. Sigma = sum of a_c a_c^T does not depend on
      // the order of the columns, so the splat's shape is unchanged.
      const ls = [r.logScale[g * 3], r.logScale[g * 3 + 1], r.logScale[g * 3 + 2]];
      const thin = ls[0] < ls[1] ? (ls[0] < ls[2] ? 0 : 2) : (ls[1] < ls[2] ? 1 : 2);
      const slotOf = thin === 1 ? [0, 1, 2] : thin === 0 ? [1, 0, 2] : [0, 2, 1];
      const o = g * 9;
      for (let c = 0; c < 3; c++) {
        const s = Math.exp(ls[c]) * this.opts.sizeScale;
        const slot = slotOf[c];
        for (let k = 0; k < 3; k++) this.local[o + slot * 3 + k] = cols[c * 3 + k] * s;
      }
      const al = r.bary[g * 3], be = r.bary[g * 3 + 1], ga = r.bary[g * 3 + 2];
      const i0 = idx[t * 3] * 3, i1 = idx[t * 3 + 1] * 3, i2 = idx[t * 3 + 2] * 3;
      for (let k = 0; k < 3; k++) {
        this.restPos[g * 3 + k] = al * rp[i0 + k] + be * rp[i1 + k] + ga * rp[i2 + k];
      }
    }
  }

  get isRegistered(): boolean { return this.registered !== null; }


  /**
   * Colour per gaussian: the garment colour, jittered, optionally modulated by a
   * procedural UV pattern. The pattern is the point of the demo — stripes that stay
   * put while the cloth folds prove the splats really are anchored to the surface.
   */
  rebuildColours(): void {
    const rnd = mulberry32(0x1234567);
    const base = new Color(this.opts.colour);
    // "About 60 % lighter", not offsetHSL: a lightness offset on an already-light colour
    // lands on white, and with splats overlapping the whole garment then reads white.
    const alt = base.clone().lerp(new Color(0xffffff), 0.6);
    const cell = Math.max(this.opts.patternCell, 1e-3);
    const reg = this.registered;
    if (this.opts.pattern === 'registered' && reg) {
      // The splat's own colour (sRGB from SH DC) into the linear working space, and its own
      // opacity, scaled so the panel's default opacity leaves it as captured.
      const c = new Color();
      const gain = this.opts.opacity / DEFAULT_GAUSSIAN_OPTIONS.opacity;
      for (let g = 0; g < this.count; g++) {
        c.setRGB(reg.colour[g * 3], reg.colour[g * 3 + 1], reg.colour[g * 3 + 2], SRGBColorSpace);
        this.colours[g * 4] = c.r;
        this.colours[g * 4 + 1] = c.g;
        this.colours[g * 4 + 2] = c.b;
        this.colours[g * 4 + 3] = Math.min(1, reg.opacity[g] * gain);
      }
      return;
    }
    for (let g = 0; g < this.count; g++) {
      const x = this.restPos[g * 3], y = this.restPos[g * 3 + 1], z = this.restPos[g * 3 + 2];
      let on = false;
      if (this.opts.pattern === 'stripes') {
        on = Math.floor(y / cell) % 2 === 0;
      } else if (this.opts.pattern === 'checker') {
        on = (Math.floor(x / cell) + Math.floor(y / cell) + Math.floor(z / cell)) % 2 === 0;
      }
      const c = on ? alt : base;
      // Just enough jitter to read as a cloud of splats; more and the hue washes out.
      const j = 0.97 + rnd() * 0.06;
      this.colours[g * 4] = c.r * j;
      this.colours[g * 4 + 1] = c.g * j;
      this.colours[g * 4 + 2] = c.b * j;
      this.colours[g * 4 + 3] = this.opts.opacity;
    }
  }

  setOptions(patch: Partial<GaussianOptions>): void {
    Object.assign(this.opts, patch);
    this.rebuildColours();
  }

  /** Rebuild every splat from the current vertex positions (the solver's live buffer); the renderer sorts and draws. */
  update(positions: Float32Array): void {
    const t0 = performance.now();
    this.anchor(positions);
    this.ms = performance.now() - t0;
  }

  /** Equations 10-12, evaluated per triangle then per gaussian (see `reanchor`). */
  private anchor(pos: Float32Array): void {
    reanchor(this.geo.indices, pos, this.kRest, this.tri, this.bary, this.mu, this.local, this.count,
      this.centres, this.axes);
  }

  dispose(): void { /* nothing on the GPU: the SplatRenderer owns the draw */ }
}
