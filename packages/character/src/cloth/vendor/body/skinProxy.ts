/**
 * CPU copy of the posed body skin, for mesh collision (src/sim/skinCollider.ts).
 *
 * The GPU skins the body for drawing, but the cloth needs the posed vertices on the CPU.
 * This repeats three's skinning shader exactly, with 4 influences per vertex:
 *
 *   p_local = bindMatrixInverse x  sum_i w_i (boneMatrix_i x bindMatrix x p)
 *   p_world = matrixWorld x p_local
 *
 * folded per bone into one matrix M_b = matrixWorld x bindMatrixInverse x boneMatrix_b x
 * bindMatrix, so a vertex is just sum_i w_i (M_{j_i} p). Then area-weighted vertex
 * normals from the index buffer (the unnormalised cross product of each triangle, added
 * to its three corners, normalised once). Vertices that share a position (uv seams) are
 * welded for the normal sum, so a seam does not show up as a crease in the collider.
 *
 * POSITION / JOINTS_0 / WEIGHTS_0 are read once into typed arrays; update() allocates
 * nothing.
 */

import { LineSegments, BufferAttribute, BufferGeometry, LineBasicMaterial, Matrix4, type SkinnedMesh } from 'three/webgpu';
import type { SkinSurface } from '../sim/skinCollider';

const _pre = new Matrix4();
const _m = new Matrix4();

export class SkinProxy implements SkinSurface {
  readonly mesh: SkinnedMesh;
  readonly count: number;
  readonly triangles: number;
  /** Posed world positions, 3 per vertex. */
  readonly positions: Float32Array;
  /** The previous update()'s positions: the solver slides the skin from these to `positions` over the substeps. */
  readonly previous: Float32Array;
  private posed = false;
  /** Unit area-weighted normals, 3 per vertex. */
  readonly normals: Float32Array;

  /** The bind-pose positions the skinning starts from (the mesh's own, un-posed). */
  readonly rest: Float32Array;
  private readonly joints: Uint16Array;
  private readonly weights: Float32Array;
  private readonly indices: Uint32Array;
  /** Canonical (first) vertex of each position-welded group; weld[v] === v when unique. */
  private readonly weld: Uint32Array;
  private readonly hasSeams: boolean;
  /** 16 floats per bone: the folded skinning matrix M_b of the current frame. */
  private readonly boneMats: Float32Array;

  /** Wall-clock ms of the last update(): skinning, then normals. */
  ms = 0;
  skinMs = 0;
  normalMs = 0;

  constructor(mesh: SkinnedMesh) {
    this.mesh = mesh;
    const g = mesh.geometry;
    const pos = g.getAttribute('position');
    const jnt = g.getAttribute('skinIndex');
    const wgt = g.getAttribute('skinWeight');
    const n = (this.count = pos.count);

    // getX/getY/... de-quantise normalised attributes, so this is right for any accessor type.
    this.rest = new Float32Array(n * 3);
    this.joints = new Uint16Array(n * 4);
    this.weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      this.rest[i * 3] = pos.getX(i); this.rest[i * 3 + 1] = pos.getY(i); this.rest[i * 3 + 2] = pos.getZ(i);
      this.joints[i * 4] = jnt.getX(i); this.joints[i * 4 + 1] = jnt.getY(i);
      this.joints[i * 4 + 2] = jnt.getZ(i); this.joints[i * 4 + 3] = jnt.getW(i);
      this.weights[i * 4] = wgt.getX(i); this.weights[i * 4 + 1] = wgt.getY(i);
      this.weights[i * 4 + 2] = wgt.getZ(i); this.weights[i * 4 + 3] = wgt.getW(i);
    }

    if (g.index) {
      this.indices = new Uint32Array(g.index.count);
      for (let i = 0; i < g.index.count; i++) this.indices[i] = g.index.getX(i);
    } else {
      this.indices = new Uint32Array(n);
      for (let i = 0; i < n; i++) this.indices[i] = i;
    }
    this.triangles = this.indices.length / 3;

    // Weld by exact rest position (seam duplicates are bit-identical copies).
    this.weld = new Uint32Array(n);
    const seen = new Map<string, number>();
    let dupes = 0;
    for (let i = 0; i < n; i++) {
      const key = `${this.rest[i * 3]},${this.rest[i * 3 + 1]},${this.rest[i * 3 + 2]}`;
      const first = seen.get(key);
      if (first === undefined) { seen.set(key, i); this.weld[i] = i; } else { this.weld[i] = first; dupes++; }
    }
    this.hasSeams = dupes > 0;

    this.positions = new Float32Array(n * 3);
    this.previous = new Float32Array(n * 3);
    this.normals = new Float32Array(n * 3);
    this.boneMats = new Float32Array(mesh.skeleton.bones.length * 16);
  }

  /**
   * Skin a point (bind frame) with skin vertex `v`'s joints and weights, using the bone matrices of the last update():
   * a garment particle captured INSIDE the fitted body mesh follows that skin exactly (garment.ts skin pins).
   */
  skinPoint(v: number, x: number, y: number, z: number, out: Float32Array, o: number): void {
    const { joints, weights, boneMats: M } = this;
    const v4 = v * 4;
    let ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 4; k++) {
      const w = weights[v4 + k];
      if (w === 0) continue;
      const b = joints[v4 + k] * 16;
      ox += w * (M[b] * x + M[b + 4] * y + M[b + 8] * z + M[b + 12]);
      oy += w * (M[b + 1] * x + M[b + 5] * y + M[b + 9] * z + M[b + 13]);
      oz += w * (M[b + 2] * x + M[b + 6] * y + M[b + 10] * z + M[b + 14]);
    }
    out[o] = ox; out[o + 1] = oy; out[o + 2] = oz;
  }

  /**
   * A smooth binding (garments/attach.ts): the bone weights of skin vertices `vs` blended with `w` (any scale), the
   * four largest kept and renormalised, written to `j4` / `w4` at `o4`. At the crotch the nearest skin vertex is on one
   * thigh or the other and its neighbour's on the other: bound to one vertex each, two neighbouring cloth particles
   * swung apart with the two thighs; the blend of several gives the pelvis-and-both-thighs mix the skin has there.
   */
  blendBinding(vs: ArrayLike<number>, w: ArrayLike<number>, j4: Uint16Array, w4: Float32Array, o4: number): void {
    const acc = new Map<number, number>();
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k];
      if (v < 0 || !(w[k] > 0)) continue;
      for (let c = 0; c < 4; c++) {
        const wt = this.weights[v * 4 + c] * w[k];
        if (wt > 0) acc.set(this.joints[v * 4 + c], (acc.get(this.joints[v * 4 + c]) ?? 0) + wt);
      }
    }
    const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = top.reduce((a, t) => a + t[1], 0) || 1;
    for (let c = 0; c < 4; c++) { j4[o4 + c] = top[c]?.[0] ?? 0; w4[o4 + c] = top[c] ? top[c][1] / s : 0; }
  }

  /** skinPoint with an explicit binding (four joints and weights at `o4`, from blendBinding). */
  skinPointWith(j4: Uint16Array, w4: Float32Array, o4: number, x: number, y: number, z: number, out: Float32Array, o: number): void {
    const M = this.boneMats;
    let ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 4; k++) {
      const w = w4[o4 + k];
      if (w === 0) continue;
      const b = j4[o4 + k] * 16;
      ox += w * (M[b] * x + M[b + 4] * y + M[b + 8] * z + M[b + 12]);
      oy += w * (M[b + 1] * x + M[b + 5] * y + M[b + 9] * z + M[b + 13]);
      oz += w * (M[b + 2] * x + M[b + 6] * y + M[b + 10] * z + M[b + 14]);
    }
    out[o] = ox; out[o + 1] = oy; out[o + 2] = oz;
  }

  /** The name of the bone with the largest weight on skin vertex `v` (garments/attach.ts: which cloth is a sleeve). */
  dominantBone(v: number): string {
    let best = 0, bj = 0;
    for (let k = 0; k < 4; k++) if (this.weights[v * 4 + k] > best) { best = this.weights[v * 4 + k]; bj = this.joints[v * 4 + k]; }
    return this.mesh.skeleton.bones[bj]?.name ?? '';
  }

  /**
   * Pose the copy for the current frame. Call after the body's world matrices are fresh
   * (body.update / body.restPose); it runs skeleton.update() itself so boneMatrices are
   * this frame's and not the last render's.
   */
  update(): void {
    const t0 = performance.now();
    const { mesh, rest, joints, weights, positions: out, boneMats: M, count } = this;
    const sk = mesh.skeleton;
    sk.update();
    this.previous.set(out);

    // M_b = matrixWorld x bindMatrixInverse x boneMatrix_b x bindMatrix
    _pre.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
    const bm = sk.boneMatrices as Float32Array;
    const nb = sk.bones.length;
    for (let b = 0; b < nb; b++) {
      _m.fromArray(bm, b * 16).multiply(mesh.bindMatrix).premultiply(_pre);
      M.set(_m.elements, b * 16);
    }

    for (let v = 0; v < count; v++) {
      const v3 = v * 3, v4 = v * 4;
      const x = rest[v3], y = rest[v3 + 1], z = rest[v3 + 2];
      let ox = 0, oy = 0, oz = 0;
      for (let k = 0; k < 4; k++) {
        const w = weights[v4 + k];
        if (w === 0) continue;
        const o = joints[v4 + k] * 16;
        // Column-major, as three stores Matrix4.elements.
        ox += w * (M[o] * x + M[o + 4] * y + M[o + 8] * z + M[o + 12]);
        oy += w * (M[o + 1] * x + M[o + 5] * y + M[o + 9] * z + M[o + 13]);
        oz += w * (M[o + 2] * x + M[o + 6] * y + M[o + 10] * z + M[o + 14]);
      }
      out[v3] = ox; out[v3 + 1] = oy; out[v3 + 2] = oz;
    }
    // The very first pose has no predecessor: treat the skin as still.
    if (!this.posed) { this.previous.set(out); this.posed = true; }
    const t1 = performance.now();
    this.computeNormals();
    const t2 = performance.now();
    this.skinMs = t1 - t0;
    this.normalMs = t2 - t1;
    this.ms = t2 - t0;
  }

  private computeNormals(): void {
    const { positions: P, normals: N, indices: I, weld, count } = this;
    N.fill(0);
    for (let t = 0; t < I.length; t += 3) {
      const a = weld[I[t]] * 3, b = weld[I[t + 1]] * 3, c = weld[I[t + 2]] * 3;
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
      const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      // |cross| is twice the triangle area: summing it unnormalised IS the area weighting.
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      N[a] += nx; N[a + 1] += ny; N[a + 2] += nz;
      N[b] += nx; N[b + 1] += ny; N[b + 2] += nz;
      N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
    }
    for (let v = 0; v < count; v++) {
      const w3 = weld[v] * 3, v3 = v * 3;
      if (this.hasSeams && w3 !== v3) continue;
      const l = Math.sqrt(N[w3] * N[w3] + N[w3 + 1] * N[w3 + 1] + N[w3 + 2] * N[w3 + 2]);
      if (l > 0) { N[v3] /= l; N[v3 + 1] /= l; N[v3 + 2] /= l; } else { N[v3 + 1] = 1; }
    }
    if (this.hasSeams) {
      for (let v = 0; v < count; v++) {
        const w3 = weld[v] * 3, v3 = v * 3;
        if (w3 === v3) continue;
        N[v3] = N[w3]; N[v3 + 1] = N[w3 + 1]; N[v3 + 2] = N[w3 + 2];
      }
    }
  }
}

/** "Show skin normals": a few hundred short lines along the proxy's normals. Cheap. */
export class SkinNormalsView {
  readonly object: LineSegments;
  private readonly attr: BufferAttribute;
  private readonly sample: Uint32Array;
  private readonly length: number;

  constructor(proxy: SkinProxy, lines = 600, length = 0.03) {
    const stride = Math.max(1, Math.floor(proxy.count / lines));
    const ids: number[] = [];
    for (let v = 0; v < proxy.count; v += stride) ids.push(v);
    this.sample = Uint32Array.from(ids);
    this.length = length;
    const geo = new BufferGeometry();
    this.attr = new BufferAttribute(new Float32Array(ids.length * 6), 3);
    geo.setAttribute('position', this.attr);
    this.object = new LineSegments(geo, new LineBasicMaterial({ color: 0x66ff99 }));
    this.object.frustumCulled = false;
    this.object.renderOrder = 3;
  }

  update(proxy: SkinProxy): void {
    const a = this.attr.array as Float32Array, P = proxy.positions, N = proxy.normals, L = this.length;
    for (let i = 0; i < this.sample.length; i++) {
      const v3 = this.sample[i] * 3, o = i * 6;
      a[o] = P[v3]; a[o + 1] = P[v3 + 1]; a[o + 2] = P[v3 + 2];
      a[o + 3] = P[v3] + N[v3] * L; a[o + 4] = P[v3 + 1] + N[v3 + 1] * L; a[o + 5] = P[v3 + 2] + N[v3 + 2] * L;
    }
    this.attr.needsUpdate = true;
  }

  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as LineBasicMaterial).dispose();
  }
}
