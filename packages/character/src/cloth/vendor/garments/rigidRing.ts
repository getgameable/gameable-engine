/**
 * WAIST BELTS ARE RIGID (a belt round the waist must be rigid). A belt rides its lower garment's
 * cloth (segment_parse.py gives its rows to that piece), and Sabine's lies under the trousers' 6 cm skinned waistband,
 * in free cloth: it squashed and folded as she walked. tools/garment_belt.py records the belt's BAND round the waist
 * (belts.json in the character's folder: per 15-degree sector its height and outer radius); here the garment's cloth in
 * that band becomes ONE RIGID RING: its particles are pinned, each frame to the best RIGID fit (rotation + translation,
 * no stretch, no fold) of where the body's skin carries them (their smooth skin-pin targets). The ring follows the waist
 * the way the waistband does on average, and every gaussian riding its triangles keeps its shape. Garment.setRigidRing.
 */

/** One belt's band (tools/garment_belt.py; belts.json). */
export interface BeltBand {
  name: string;
  /** The lower piece it rides (an entry's `pieces`). */
  piece: string;
  /** Waist centre (x, z) the sectors are measured round; sector 0 starts at +z (the front), going towards +x. */
  centre: [number, number];
  sectors: number;
  yMin: number[];
  yMax: number[];
  rMax: number[];
  /** The ring's vertices when the file lists them (garment_belt.py rigid_anchors: the band's + every vertex of a
   * triangle a belt gaussian rides, so the whole belt moves rigidly); else the band test below. */
  vertices?: number[];
}

/** The garment's vertices (rest positions, xyz flat) inside the belt's band. */
export function beltVertices(pos: ArrayLike<number>, band: BeltBand): number[] {
  if (band.vertices?.length) return band.vertices.filter((v) => Number.isInteger(v) && v >= 0 && v < pos.length / 3);
  const out: number[] = [];
  const n = pos.length / 3, S = band.sectors, [cx, cz] = band.centre;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3] - cx, y = pos[i * 3 + 1], z = pos[i * 3 + 2] - cz;
    let a = (Math.atan2(x, z) * 180) / Math.PI;
    if (a < 0) a += 360;
    const s = Math.min(S - 1, Math.floor(a / (360 / S)));
    if (y >= band.yMin[s] && y <= band.yMax[s] && Math.hypot(x, z) <= band.rMax[s]) out.push(i);
  }
  return out;
}

/**
 * A rigid body fitted to target points each frame (shape matching: Mueller et al. 2005; the rotation is the polar part
 * of A = sum (t - c)(r - c0)^T, found with Mueller et al. 2016's quaternion iteration, warm-started from the last frame).
 */
export class RigidRing {
  readonly rest: Float32Array;
  private readonly c0: [number, number, number];
  /** The current rotation (unit quaternion x, y, z, w) and translation (the targets' centroid). */
  q: [number, number, number, number] = [0, 0, 0, 1];
  c: [number, number, number] = [0, 0, 0];

  constructor(rest: ArrayLike<number>) {
    this.rest = Float32Array.from(rest);
    const n = this.rest.length / 3;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < n; i++) { x += this.rest[i * 3]; y += this.rest[i * 3 + 1]; z += this.rest[i * 3 + 2]; }
    this.c0 = [x / n, y / n, z / n];
    this.c = [...this.c0];
  }

  get count(): number { return this.rest.length / 3; }

  /** A rest point carried by the ring's current rigid motion, written to out[o..o+2]. */
  carry(x: number, y: number, z: number, out: Float32Array, o: number): void {
    const M = quatToMat(this.q), [ax, ay, az] = this.c0, [cx, cy, cz] = this.c;
    const rx = x - ax, ry = y - ay, rz = z - az;
    out[o] = cx + M[0] * rx + M[1] * ry + M[2] * rz;
    out[o + 1] = cy + M[3] * rx + M[4] * ry + M[5] * rz;
    out[o + 2] = cz + M[6] * rx + M[7] * ry + M[8] * rz;
  }

  /**
   * Fit to `targets` (count x 3, read through `slot`: point k at targets[slot[k] * 3]) and write the fitted, rigid
   * positions back there. Returns the largest move a target made (m): how far the rigid ring departs from the skin.
   */
  fitInPlace(targets: Float32Array, slot: ArrayLike<number>): number {
    const n = this.count, R = this.rest, [ax, ay, az] = this.c0;
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < n; k++) { const o = slot[k] * 3; cx += targets[o]; cy += targets[o + 1]; cz += targets[o + 2]; }
    cx /= n; cy /= n; cz /= n;
    // A (row-major): a_ij = sum (t - c)_i (r - c0)_j
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k < n; k++) {
      const o = slot[k] * 3, tx = targets[o] - cx, ty = targets[o + 1] - cy, tz = targets[o + 2] - cz;
      const rx = R[k * 3] - ax, ry = R[k * 3 + 1] - ay, rz = R[k * 3 + 2] - az;
      A[0] += tx * rx; A[1] += tx * ry; A[2] += tx * rz;
      A[3] += ty * rx; A[4] += ty * ry; A[5] += ty * rz;
      A[6] += tz * rx; A[7] += tz * ry; A[8] += tz * rz;
    }
    this.q = extractRotation(A, this.q);
    this.c = [cx, cy, cz];
    const M = quatToMat(this.q);
    let worst = 0;
    for (let k = 0; k < n; k++) {
      const o = slot[k] * 3, rx = R[k * 3] - ax, ry = R[k * 3 + 1] - ay, rz = R[k * 3 + 2] - az;
      const x = cx + M[0] * rx + M[1] * ry + M[2] * rz;
      const y = cy + M[3] * rx + M[4] * ry + M[5] * rz;
      const z = cz + M[6] * rx + M[7] * ry + M[8] * rz;
      worst = Math.max(worst, Math.hypot(x - targets[o], y - targets[o + 1], z - targets[o + 2]));
      targets[o] = x; targets[o + 1] = y; targets[o + 2] = z;
    }
    return worst;
  }
}

/** Row-major 3x3 of a unit quaternion (x, y, z, w). */
export function quatToMat([x, y, z, w]: readonly number[]): number[] {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

/** The rotation of A's polar decomposition (row-major A), from the guess `q` (Mueller, Bender, Chentanez, Macklin 2016). */
export function extractRotation(A: readonly number[], q: readonly number[], iterations = 20): [number, number, number, number] {
  let [x, y, z, w] = q;
  for (let it = 0; it < iterations; it++) {
    const M = quatToMat([x, y, z, w]);
    // omega = sum_j col_j(R) x col_j(A) / |sum_j col_j(R) . col_j(A)|
    let ox = 0, oy = 0, oz = 0, d = 0;
    for (let j = 0; j < 3; j++) {
      const r0 = M[j], r1 = M[3 + j], r2 = M[6 + j], a0 = A[j], a1 = A[3 + j], a2 = A[6 + j];
      ox += r1 * a2 - r2 * a1; oy += r2 * a0 - r0 * a2; oz += r0 * a1 - r1 * a0;
      d += r0 * a0 + r1 * a1 + r2 * a2;
    }
    const s = 1 / (Math.abs(d) + 1e-9);
    ox *= s; oy *= s; oz *= s;
    const ang = Math.hypot(ox, oy, oz);
    if (ang < 1e-9) break;
    const h = Math.sin(ang / 2) / ang, dx = ox * h, dy = oy * h, dz = oz * h, dw = Math.cos(ang / 2);
    // q = dq * q
    const nx = dw * x + dx * w + dy * z - dz * y;
    const ny = dw * y - dx * z + dy * w + dz * x;
    const nz = dw * z + dx * y - dy * x + dz * w;
    const nw = dw * w - dx * x - dy * y - dz * z;
    const l = Math.hypot(nx, ny, nz, nw);
    x = nx / l; y = ny / l; z = nz / l; w = nw / l;
  }
  return [x, y, z, w];
}
