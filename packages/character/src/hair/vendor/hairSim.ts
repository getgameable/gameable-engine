/**
 * STRAND HAIR: a smart, simplified strand-based approach, like games where hair cards are simulated to move. The guide
 * strands of tools/hair_strands.py, simulated as game hair is (TressFX / follow-the-leader chains), and the hair
 * gaussians skinned to them as hair cards are:
 *
 * - every strand point has a REFERENCE frame M_ref: the blend of the rig bones the hair around it rides in the
 *   package's binding (hair_strands.py: Head at the scalp, Chest / Shoulders where long hair lies on the back), and a
 *   REST TARGET T = M_ref p_bind: where the capture's own skinning puts it now. Held still, the strands move exactly
 *   as the skinned hair did; the swing comes on top (rooted on the head alone, the long hair lifted off the back as the
 *   head bowed in the walk);
 * - every strand point is a BONE (a slot of a slotted BoneFollow): S = [Q A_ref | x - Q A_ref p_bind], Q the minimal
 *   rotation of its rest-target segment (T_b - T_a) onto the live one. At rest every slot equals its M_ref exactly, so
 *   the splat is unchanged until the hair moves;
 * - each hair gaussian blends its OWN two strongest bones (proxy slots) and its nearest strand's two segment bones by
 *   hair_strands.py's weights (on the strands down the hair; its own skinning at the scalp and for the inner layer on the
 *   skin), on the GPU in the page's skinning mode, as the body's bones (no shader change);
 * - per substep (<= 1/120 s), in this order: HAIR-HAIR COHESION (velocities and offsets pulled to the neighbouring
 *   strands': the hair moves as one mass); velocity with damping and GRAVITY PRE-STRESS a = g - R_rel g (the
 *   captured shape already hangs under gravity, so only the change acts as the point's reference frame turns: when it
 *   tilts the hair falls towards the new vertical); global shape (pull to the rest target, strong at the root, weak at
 *   the tip); local shape (each segment keeps its rest bend in its parent's frame); collisions (each point keeps
 *   min(its rest clearance, margin, its rest target's clearance now) off the live skin and every garment's live cloth:
 *   hairOver.ts's rule, never pulled in, exact at rest, nothing past a cloth's open edge; inelastic); the TENSION, the
 *   part of gravity along the rest direction (pulling only; taken back by the length: without it a bob of the head
 *   buckles the strand); follow-the-leader lengths (inextensible); velocities with Müller 2012's correction, less what
 *   the tension and the collisions alone moved. Exact at rest by construction;
 * - pinned points (the strand's run over the scalp, from the crown) ride their reference bones rigidly; every frame is
 *   interpolated across the frame's substeps.
 *
 * The page calls advance(dt) once per tick; the body source's setBones -> update(M) runs the pending time and writes
 * the slots. A reset snaps the strands to their rest targets.
 */
import type { BoneFollow } from './boneFollow';
import { ClothSurface, SkinGrid, querySkin } from './skinCollider';
import type { HairData } from './hairData';

export interface HairParams {
  /** m/s^2 */
  gravity: number;
  /** Longest substep, s. */
  substep: number;
  /** Velocity damping, 1/s. */
  damping: number;
  /** Global shape pull per substep near the scalp and far from it (eased by the point's s, its distance from the scalp, over `globalRange`). */
  globalRoot: number;
  globalTip: number;
  globalRange: number;
  /** Local shape pull per substep. */
  local: number;
  /** Follow-the-leader velocity correction (0..1, Müller 2012: ~0.9; without it the chain gains energy and whips). */
  ftl: number;
  /** Clearance kept off the skin / the cloth (at most the rest one: the hair layer under a strand keeps its thickness), m. */
  skinMargin: number;
  clothMargin: number;
  /**
   * HAIR-HAIR COHESION per substep (0..1): each point's velocity and its offset from its rest target are pulled to its
   * neighbours' on the other strands (within `cohesionReach` at rest). Hair is a mass, not 60 separate ropes: without it
   * the strands swung out of step and the back squirmed. Zero at rest.
   */
  /**
   * STIFF NEAR THE ROOT (so the hair keeps its volume, with some movement shortly after the roots): a
   * point's stiffness w is 1 within `stiffLayer` of the scalp skin (its rest distance, the strand file's s), easing to
   * 0 over `stiffBlend` further (by DISTANCE, alike on long and short strands); it is pulled to its rest shape at least
   * w x stiffPull a substep and bent back at least w x stiffLocal. All live (the page's Hair simulation sliders).
   */
  stiffPull: number;
  stiffLocal: number;
  stiffLayer: number;
  stiffBlend: number;
  cohesion: number;
  cohesionShape: number;
  cohesionReach: number;
  /** Collision correction per substep (0..1): soft, so a point on the jiggling dress does not jitter every frame. */
  collide: number;
  /**
   * 1: the strands keep off the body's skin; 0: they pass through it (garments still collide). A wrong body
   * collision makes the hair simulation hard to judge (Marnie's package body has shoulders far wider than her splat),
   * and the body is not the hair's to fix. OFF by default (the bodies are being refitted and are not good yet): off,
   * the sim never searches the skin at all.
   */
  bodyCollide: number;
  /**
   * CALM IN THE RUN (the hair moved far too much in the run, and was fine in the walk): the most
   * acceleration of its rest target a strand point feels as inertia, m/s^2. Each frame the target's acceleration past
   * it is handed to the point too (it moves with its target for that part, as hair simulated partly in the body's
   * frame): a walk's head and chest never reach it (Jamila's strand targets: 9.5 m/s^2 at most in the walk, 12 median
   * and 53 at most in the run), so the walk is exactly as before. 0: no limit.
   */
  inertiaMax: number;
  /**
   * ... and the INERTIA SCALE BY SPEED (local-frame simulation, as games blend it): from `calmFrom` to `calmTo` m/s of
   * its rest target's speed (smoothed over a quarter second) the share of its target's acceleration a point still
   * feels eases from 1 to `calmInertia`; the rest moves it with its target. No pull towards the rest shape: the hair
   * swings freely, only less (with a pull that rose with speed, Marnie's run looked as if the hair was trying to stay
   * in its base position the whole time instead of just limiting the movement). The walk's targets never reach
   * calmFrom (Jamila's: 0.38 m/s at most in the walk, 1.2 median and 2.6 at most in the run): the walk is exactly as
   * before. calmInertia 1: off.
   */
  calmFrom: number;
  calmTo: number;
  calmInertia: number;
  /**
   * The share of the body's acceleration a TIED TAIL feels at any speed (Marnie's pigtails bounced too much in the
   * walk and needed 25 percent less movement): the rest moves it with its tie, as the inertia scale
   * above. 1: as loose hair.
   */
  tailInertia: number;
  /**
   * The share of the cohesion a FREE LOCK of its own keeps (a curl hooking below the hairline, a mustache's curve). Not
   * short locks: Dorian's fringe, on its own, tore 28 mm from the hair beside it (16 with full cohesion).
   */
  lockCohesion: number;
}

/**
 * The defaults: the settings chosen on the Hair simulation panel (its Copy settings), except `local`: 0. Past the
 * stiff zone, holding each segment's bend in its parent's frame passed every wobble of the strand above down the chain
 * and drove it at the free end: Marnie's pigtails (an arc over the bunch, then 45 cm down) "squirrely" at their ends,
 * the tip segment turning 49 deg a frame in the walk (1.2 with none; the swing 141 -> 69 mm); more substeps made it
 * worse. Jamila's tips: 2.9 -> 2.4 deg a frame. The stiff zone keeps its own bend hold.
 */
export const HAIR_DEFAULTS: HairParams = {
  gravity: 9.81, substep: 1 / 120, damping: 5.0, globalRoot: 0.05, globalTip: 0.005, globalRange: 0.1,
  local: 0, ftl: 0.9, skinMargin: 0.05, clothMargin: 0.05,
  stiffPull: 0.5, stiffLocal: 0.5, stiffLayer: 0.02, stiffBlend: 0.05, cohesion: 0.6, cohesionShape: 0.2, cohesionReach: 0.08, collide: 0.3,
  bodyCollide: 0, inertiaMax: 12, calmFrom: 0.5, calmTo: 1.5, calmInertia: 0.4, tailInertia: 0.75, lockCohesion: 0.3,
};

export interface HairCloth {
  /** The solver's live positions. */
  pos: Float32Array;
  normals: () => ArrayLike<number>;
  /** Outward signs per vertex (ClothSurface.orient at rest). */
  sign: Int8Array;
  beyond?: (v: number, x: number, y: number, z: number) => boolean;
}

export interface HairSimInput {
  data: HairData;
  /** The body source's bone matrices now (12 per bone, bind -> world): the recording is taken against them. */
  boneMats: Float32Array;
  /** The page's skin grid this frame (rebuilt by the page), or null. */
  skin: () => SkinGrid | null;
  cloths: HairCloth[];
  params?: Partial<HairParams>;
}

const SKIN_REACH = 0.06, CLOTH_REACH = 0.04;

/** out (row-major 3x3) = Q, the minimal rotation taking unit a onto unit b. */
function minRot(ax: number, ay: number, az: number, bx: number, by: number, bz: number, out: Float64Array): void {
  let c = ax * bx + ay * by + az * bz;
  if (c < -0.9999) c = -0.9999;
  const kx = ay * bz - az * by, ky = az * bx - ax * bz, kz = ax * by - ay * bx, f = 1 / (1 + c);
  out[0] = c + f * kx * kx; out[1] = -kz + f * kx * ky; out[2] = ky + f * kx * kz;
  out[3] = kz + f * ky * kx; out[4] = c + f * ky * ky; out[5] = -kx + f * ky * kz;
  out[6] = -ky + f * kz * kx; out[7] = kx + f * kz * ky; out[8] = c + f * kz * kz;
}

export class HairSim implements BoneFollow {
  readonly idx: Int32Array;
  readonly joints: Uint16Array;
  readonly weights: Float32Array;
  readonly mats: Float32Array;
  readonly params: HairParams;
  readonly strandCount: number;
  readonly pointCount: number;
  /** Last update's wall ms, pushed points and the largest push, m. */
  ms = 0;
  pushed = 0;
  maxPush = 0;
  /** Last update's points whose inertia was limited or scaled (inertiaMax, calmInertia): 0 in a walk. */
  limited = 0;
  /** Called after every update (the debug view: hairView.ts). */
  onUpdate: (() => void) | null = null;
  private readonly data: HairData;
  private readonly npx: number;
  private readonly first: Int32Array;
  /** Per point: bind position, live position / velocity, global pull, pinned. */
  private readonly pb: Float32Array;
  private readonly x: Float64Array;
  private readonly v: Float64Array;
  private readonly p: Float64Array;
  private readonly dFtl: Float64Array;
  private readonly tens: Float64Array;
  /** This substep's collision push per point: a position fix, not velocity (inelastic: no bounce off the dress). */
  private readonly cpush: Float64Array;
  /** Per point its neighbours on the other strands at rest (nbStart..nbStart+1 into nb / nbW, weights summing to 1). */
  private nbStart = new Int32Array(1);
  private nb = new Int32Array(0);
  private nbW = new Float32Array(0);
  private readonly vTmp: Float64Array;
  private readonly eTmp: Float64Array;
  private readonly gs: Float32Array;
  /** Per point: the stiffness 0..1 from hair_strands.py, and the bend pull it gives. */
  private readonly stiff: Float32Array;
  private readonly ls: Float32Array;
  private readonly pinned: Uint8Array;
  /**
   * Per point: on a TIED TAIL (tailInertia), and on a FREE LOCK of its own (a curl hooking below the hairline in short
   * hair, a mustache's curve): less cohesion with the strands round it (lockCohesion). Held to the guides' stiff roots beside
   * it, Wendell's forehead curl swung 3 mm in the walk against the top guides' 7-11, and the mustache's middle did not
   * move at all; with none, the curl swung 9 mm but tore 39 mm from the hair beside it and the mustache tips flicked.
   */
  private readonly tail: Uint8Array;
  /** Per point: its strand's own inertia share (hair.json, mid-length hair; 1 when absent). */
  private readonly inert: Float32Array;
  private readonly ownClump: Uint8Array;
  /** Per point: the parent strand point a branch's pinned root rides (its displacement from rest), or -1. */
  private readonly parentOf: Int32Array;
  /** Per point: g . its rest segment direction at the recording (the tension kept, pulling only). */
  private readonly gt: Float32Array;
  /** Per point: its reference bones and weights (4 each); its reference 3x4 last frame, now, this substep. */
  private readonly refJ: Uint16Array;
  private readonly refW: Float32Array;
  private readonly prevRef: Float32Array;
  private readonly curRef: Float32Array;
  private readonly subRef: Float32Array;
  /** Per point: its reference 3x3 at the recording, inverted (the pre-stress's frame). */
  private readonly recInv: Float64Array;
  /** The rest targets of the last frames computed (3 per point). */
  private readonly T: Float64Array;
  /** The bone matrices of the last update (the proxies' slots). */
  private M: Float32Array;
  private readonly skin: () => SkinGrid | null;
  private readonly cloths: HairCloth[];
  private readonly surfs: ClothSurface[];
  private readonly grids: SkinGrid[];
  private readonly restSkin: Float32Array;
  private readonly restCloth: Float32Array;
  private readonly nearSkin: Int32Array;
  private readonly nearCloth: Int32Array;
  /** Per point, its rest target's clearance off its skin vertex (0) and each cloth's (1 + c), at the frame's start / end. */
  private readonly clr0: Float64Array;
  private readonly clr1: Float64Array;
  /** Whether nearSkin was kept up last frame (body collision on); switched back on, every point looks again at once. */
  private skinKept = true;
  /** Per point: its rest target's velocity over the last frame simulated (inertiaMax), valid after one frame. */
  private readonly vT: Float64Array;
  private readonly T0: Float64Array;
  /** Per point: its rest target's speed, smoothed (calmFrom), and the share of its velocity the hair is carried by. */
  private readonly sT: Float64Array;
  private readonly vC: Float64Array;
  /** The body's travel: its strand targets' mean velocity, smoothed over half a second (about 0 when it runs in place). */
  private readonly vBody = new Float64Array(3);
  private vTok = false;
  private pending = 0;
  private started = false;

  constructor(inp: HairSimInput) {
    const d = (this.data = inp.data);
    this.params = { ...HAIR_DEFAULTS, ...inp.params };
    this.idx = d.idx; this.joints = d.joints; this.weights = d.weights;
    this.npx = d.proxies.length;
    this.strandCount = d.strands.length;
    const n = (this.pointCount = d.strands.reduce((a, s) => a + s.s.length, 0));
    this.mats = new Float32Array((this.npx + n) * 12);
    this.first = new Int32Array(this.strandCount + 1);
    this.pb = new Float32Array(n * 3); this.x = new Float64Array(n * 3); this.v = new Float64Array(n * 3);
    this.p = new Float64Array(n * 3); this.dFtl = new Float64Array(n * 3); this.tens = new Float64Array(n * 3); this.cpush = new Float64Array(n * 3);
    this.vTmp = new Float64Array(n * 3); this.eTmp = new Float64Array(n * 3);
    this.gs = new Float32Array(n); this.stiff = new Float32Array(n); this.ls = new Float32Array(n); this.pinned = new Uint8Array(n); this.tail = new Uint8Array(n); this.inert = new Float32Array(n); this.ownClump = new Uint8Array(n); this.parentOf = new Int32Array(n).fill(-1); this.gt = new Float32Array(n);
    this.refJ = new Uint16Array(n * 4); this.refW = new Float32Array(n * 4);
    this.prevRef = new Float32Array(n * 12); this.curRef = new Float32Array(n * 12); this.subRef = new Float32Array(n * 12);
    this.recInv = new Float64Array(n * 9); this.T = new Float64Array(n * 3);
    this.M = inp.boneMats;
    let k = 0;
    d.strands.forEach((s, si) => {
      this.first[si] = k;
      for (let j = 0; j < s.s.length; j++, k++) {
        this.pb.set(s.points.subarray(j * 3, j * 3 + 3), k * 3);
        this.pinned[k] = j < Math.max(1, s.pinned) ? 1 : 0;
        this.tail[k] = s.kind === 'tail' ? 1 : 0;
        this.inert[k] = s.inertia ?? 1;
        this.ownClump[k] = s.kind === 'hook' || s.kind === 'mustache' ? 1 : 0;

        if (s.refJ && s.refW) { this.refJ.set(s.refJ.subarray(j * 4, j * 4 + 4), k * 4); this.refW.set(s.refW.subarray(j * 4, j * 4 + 4), k * 4); }
        else { this.refJ[k * 4] = s.root; this.refW[k * 4] = 1; }
      }
    });
    this.first[this.strandCount] = k;
    d.strands.forEach((s, si) => {
      if (s.parent && s.parent[0] < si) this.parentOf[this.first[si]] = this.first[s.parent[0]] + Math.min(s.parent[1], d.strands[s.parent[0]].s.length - 1);
    });
    this.setParams({});
    this.skin = inp.skin;
    this.cloths = inp.cloths;
    this.surfs = inp.cloths.map((c) => { const s = new ClothSurface(c.sign.length); s.setSigns(c.sign); s.beginFrame(c.pos); s.endFrame(c.pos, c.normals()); return s; });
    this.grids = inp.cloths.map(() => new SkinGrid(0.03));
    this.restSkin = new Float32Array(n).fill(Infinity);
    this.restCloth = new Float32Array(n * inp.cloths.length).fill(Infinity);
    this.nearSkin = new Int32Array(n).fill(-1);
    this.nearCloth = new Int32Array(n * inp.cloths.length).fill(-1);
    this.clr0 = new Float64Array(n * (1 + inp.cloths.length)); this.clr1 = new Float64Array(n * (1 + inp.cloths.length));
    this.vT = new Float64Array(n * 3); this.T0 = new Float64Array(n * 3); this.sT = new Float64Array(n); this.vC = new Float64Array(n * 3);
    // the recording: the strands at their rest targets, the pre-stress frames, the tension, the clearances now
    this.readRefs(inp.boneMats, this.curRef);
    this.prevRef.set(this.curRef);
    for (let i = 0; i < n; i++) this.invert3(this.curRef, i, this.recInv);
    this.targets(this.curRef);
    for (let si = 0; si < this.strandCount; si++) {
      for (let i = this.first[si] + 1; i < this.first[si + 1]; i++) {
        const T = this.T, o = i * 3;
        const dx = T[o] - T[o - 3], dy = T[o + 1] - T[o - 2], dz = T[o + 2] - T[o - 1];
        // pulling only: a segment that rises at rest (over a shoulder, up the crown) would push at its parent
        this.gt[i] = Math.max(0, -this.params.gravity * dy / (Math.hypot(dx, dy, dz) || 1));
      }
    }
    this.neighbours();
    this.snap();
    this.started = true;
    this.findNear();
    const sk = this.skin();
    for (let i = 0; i < n; i++) {
      const x = this.x[i * 3], y = this.x[i * 3 + 1], z = this.x[i * 3 + 2];
      if (sk && this.nearSkin[i] >= 0) this.restSkin[i] = querySkin(x, y, z, sk, this.nearSkin[i]).dist;
      for (let c = 0; c < this.cloths.length; c++) {
        const v = this.nearCloth[i * this.cloths.length + c];
        if (v >= 0) this.restCloth[i * this.cloths.length + c] = querySkin(x, y, z, this.grids[c], v).dist;
      }
    }
    this.writeMats();
  }

  setParams(p: Partial<HairParams>): void {
    const reach = this.params.cohesionReach;
    Object.assign(this.params, p);
    if (this.params.cohesionReach !== reach && this.started) this.neighbours();
    const P = this.params;
    for (let si = 0; si < this.strandCount; si++) {
      const s = this.data.strands[si].s;
      for (let k = this.first[si], j = 0; k < this.first[si + 1]; k++, j++) {
        const t = Math.min(1, s[j] / P.globalRange), e = t * t * (3 - 2 * t);
        const u = Math.min(1, Math.max(0, (s[j] - P.stiffLayer) / Math.max(P.stiffBlend, 1e-4)));
        this.stiff[k] = 1 - u * u * (3 - 2 * u);
        this.gs[k] = Math.max(P.globalRoot + (P.globalTip - P.globalRoot) * e, P.stiffPull * this.stiff[k]);
        this.ls[k] = Math.max(P.local, P.stiffLocal * this.stiff[k]);
      }
    }
  }

  /** Time for the next update, s (the page's tick). */
  advance(dt: number): void { this.pending = Math.min(this.pending + dt, 0.1); }

  /** The strands back at their rest targets under the current bones (next update). */
  reset(): void { this.started = false; }

  /** Live strand points (3 per point) for views and probes. */
  get points(): Float64Array { return this.x; }

  /** The rest targets last computed (3 per point). */
  get restTargets(): Float64Array { return this.T; }

  update(M: Float32Array): void {
    const t0 = performance.now();
    this.M = M;
    this.prevRef.set(this.curRef);
    this.readRefs(M, this.curRef);
    if (!this.started) { this.targets(this.curRef); this.snap(); this.started = true; this.pending = 0; this.vTok = false; this.vBody.fill(0); }
    else if (this.pending > 0) { this.simulate(this.pending); this.pending = 0; this.settle(); }
    this.writeMats();
    this.ms = performance.now() - t0;
    this.onUpdate?.();
  }

  /**
   * SETTLED = AT REST: when the bones did not move this frame and every point is within 0.2 mm of its rest target and
   * slower than 2 mm/s, the strands snap to the rest exactly (the float noise of the steady tension never builds up
   * into a difference from the capture while the pose is held).
   */
  private settle(): void {
    for (let e = 0; e < this.curRef.length; e++) if (this.curRef[e] !== this.prevRef[e]) return;
    this.targets(this.curRef);
    const T = this.T, X = this.x, V = this.v;
    for (let i = 0; i < this.pointCount; i++) {
      const o = i * 3;
      if (Math.hypot(V[o], V[o + 1], V[o + 2]) > 0.002) return;
      if (Math.hypot(X[o] - T[o], X[o + 1] - T[o + 1], X[o + 2] - T[o + 2]) > 0.0002) return;
    }
    this.snap();
  }

  /** Every free point's neighbours on the OTHER strands within cohesionReach of it at rest (this.T), at most 6. */
  private neighbours(): void {
    const n = this.pointCount, T = this.T, R = this.params.cohesionReach, start = [0], nb: number[] = [], w: number[] = [];
    const strandOf = new Int32Array(n);
    for (let si = 0; si < this.strandCount; si++) for (let k = this.first[si]; k < this.first[si + 1]; k++) strandOf[k] = si;
    for (let i = 0; i < n; i++) {
      const cand: [number, number][] = [];
      if (!this.pinned[i]) for (let j = 0; j < n; j++) {
        if (this.pinned[j] || strandOf[j] === strandOf[i]) continue;
        const d = Math.hypot(T[i * 3] - T[j * 3], T[i * 3 + 1] - T[j * 3 + 1], T[i * 3 + 2] - T[j * 3 + 2]);
        if (d < R) cand.push([j, 1 / (d + 0.01)]);
      }
      cand.sort((a, b) => b[1] - a[1]);
      const take = cand.slice(0, 6), sum = take.reduce((a, c) => a + c[1], 0);
      for (const [j, wj] of take) { nb.push(j); w.push(wj / sum); }
      start.push(nb.length);
    }
    this.nbStart = Int32Array.from(start); this.nb = Int32Array.from(nb); this.nbW = Float32Array.from(w);
  }

  /** Cohesion: velocities and offsets from the rest targets pulled to the neighbours' (Jacobi, from copies). */
  private cohere(): void {
    const P = this.params, { v, x, T, nbStart, nb, nbW, vTmp, eTmp } = this, cv = P.cohesion, ce = P.cohesionShape;
    if (cv <= 0 && ce <= 0) return;
    vTmp.set(v);
    for (let i = 0; i < eTmp.length; i++) eTmp[i] = x[i] - T[i];
    for (let i = 0; i < this.pointCount; i++) {
      const a = nbStart[i], b = nbStart[i + 1];
      if (a === b) continue;
      let vx = 0, vy = 0, vz = 0, ex = 0, ey = 0, ez = 0;
      for (let q = a; q < b; q++) {
        const j = nb[q] * 3, w = nbW[q];
        vx += w * vTmp[j]; vy += w * vTmp[j + 1]; vz += w * vTmp[j + 2];
        ex += w * eTmp[j]; ey += w * eTmp[j + 1]; ez += w * eTmp[j + 2];
      }
      const o = i * 3, kv = this.ownClump[i] ? cv * P.lockCohesion : cv, ke = this.ownClump[i] ? ce * P.lockCohesion : ce;
      v[o] += kv * (vx - vTmp[o]); v[o + 1] += kv * (vy - vTmp[o + 1]); v[o + 2] += kv * (vz - vTmp[o + 2]);
      x[o] += ke * (ex - eTmp[o]); x[o + 1] += ke * (ey - eTmp[o + 1]); x[o + 2] += ke * (ez - eTmp[o + 2]);
    }
  }

  /** Every point's reference 3x4: the blend of its bones' matrices M. */
  private readRefs(M: Float32Array, out: Float32Array): void {
    const J = this.refJ, W = this.refW;
    out.fill(0);
    for (let i = 0; i < this.pointCount; i++) {
      const o = i * 12;
      for (let j = 0; j < 4; j++) {
        const w = W[i * 4 + j];
        if (w === 0) continue;
        const b = J[i * 4 + j] * 12;
        for (let e = 0; e < 12; e++) out[o + e] += w * M[b + e];
      }
    }
  }

  /** inverse of point i's reference 3x3 (rows of a 3x4 in F) into out[i*9..]. */
  private invert3(F: Float32Array, i: number, out: Float64Array): void {
    const o = i * 12;
    const a = F[o], b = F[o + 1], c = F[o + 2], d = F[o + 4], e = F[o + 5], f = F[o + 6], g = F[o + 8], h = F[o + 9], k = F[o + 10];
    const A = e * k - f * h, B = -(d * k - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C || 1e-12;
    const q = i * 9;
    out[q] = A / det; out[q + 1] = -(b * k - c * h) / det; out[q + 2] = (b * f - c * e) / det;
    out[q + 3] = B / det; out[q + 4] = (a * k - c * g) / det; out[q + 5] = -(a * f - c * d) / det;
    out[q + 6] = C / det; out[q + 7] = -(a * h - b * g) / det; out[q + 8] = (a * e - b * d) / det;
  }

  /** Every point's rest target T = F_ref p_bind for reference frames F. */
  private targets(F: Float32Array): void {
    const T = this.T, pb = this.pb;
    for (let i = 0; i < this.pointCount; i++) {
      const r = i * 12, x = pb[i * 3], y = pb[i * 3 + 1], z = pb[i * 3 + 2], o = i * 3;
      T[o] = F[r] * x + F[r + 1] * y + F[r + 2] * z + F[r + 3];
      T[o + 1] = F[r + 4] * x + F[r + 5] * y + F[r + 6] * z + F[r + 7];
      T[o + 2] = F[r + 8] * x + F[r + 9] * y + F[r + 10] * z + F[r + 11];
    }
  }

  /** Every point at its rest target (this.T), at rest. */
  private snap(): void {
    this.x.set(this.T);
    this.v.fill(0);
  }

  /** Each point's nearest skin and cloth vertex (once a frame; the substeps reuse them). */
  /** (every third frame each point: a third of them a frame; its nearest vertex moves little, the plane is this frame's) */
  private nearFrame = 0;
  private findNear(all = true): void {
    // the skin only while the body collides (a third of the points a frame against the ~30k skin vertices was a third of
    // Jamila's sim time, spent with body collision off too); switched back on, every point at once
    const body = all || this.params.bodyCollide > 0;
    const sk = body ? this.skin() : null, skinAll = all || !this.skinKept;
    this.skinKept = body;
    const nc = this.cloths.length, X = this.x, third = this.nearFrame++ % 3;
    for (let c = 0; c < nc; c++) {
      const s = this.surfs[c];
      s.beginFrame(s.positions);
      s.endFrame(this.cloths[c].pos, this.cloths[c].normals());
      // re-binned every other frame (the cloth moves a few mm a frame; the planes read its live positions)
      if (all || (this.nearFrame & 1) === 0) this.grids[c].build(s);
    }
    for (let i = 0; i < this.pointCount; i++) {
      if (this.pinned[i]) continue;
      const mine = all || i % 3 === third;
      if (!mine && !(body && skinAll)) continue;
      const x = X[i * 3], y = X[i * 3 + 1], z = X[i * 3 + 2];
      if (body) this.nearSkin[i] = sk ? sk.nearest(x, y, z, SKIN_REACH) : -1;
      if (!mine) continue;
      for (let c = 0; c < nc; c++) {
        let v = this.grids[c].nearest(x, y, z, CLOTH_REACH);
        if (v >= 0 && this.cloths[c].beyond?.(v, x, y, z)) v = -1;
        this.nearCloth[i * nc + c] = v;
      }
    }
  }

  /**
   * Every point's REST TARGET CLEARANCE under reference frames F, its surfaces at `t` of the frame (0 its start, 1 its
   * end), into out (1 + cloths per point). Twice a frame: a substep's target (its frame blended from last frame's to
   * this one's) and the vertex it is measured against (querySkin's slide) both move linearly across the substeps, so
   * the distance to that vertex's plane does too: the substeps blend the two (it was 2 queries a point a substep).
   */
  private clearance(F: Float32Array, t: number, sk: SkinGrid | null, out: Float64Array): void {
    this.targets(F);
    const T = this.T, nc = this.cloths.length, w = 1 + nc;
    for (let k = 0; k < this.pointCount; k++) {
      if (this.pinned[k]) continue;
      const o = k * 3, vs = this.nearSkin[k];
      if (sk && vs >= 0) out[k * w] = querySkin(T[o], T[o + 1], T[o + 2], sk, vs, t).dist;
      for (let c = 0; c < nc; c++) {
        const vc = this.nearCloth[k * nc + c];
        if (vc >= 0) out[k * w + 1 + c] = querySkin(T[o], T[o + 1], T[o + 2], this.grids[c], vc, t).dist;
      }
    }
  }

  /**
   * The INERTIA LIMIT and SCALE (inertiaMax, calmFrom / calmTo / calmInertia), once a frame: each free point's rest
   * target's acceleration this frame (its velocity over the frame against the last frame's); the share of it the point
   * is not to feel (the larger of the scale's and the part past inertiaMax) goes to its velocity as well. Nothing at
   * rest, nothing at walking speeds.
   */
  private inertia(dt: number): void {
    const P = this.params, n = this.pointCount, { T, T0, vT, sT, vC, v } = this, ease = 1 - Math.exp(-dt / 0.25);
    this.targets(this.prevRef); T0.set(T);
    this.targets(this.curRef);
    const lim = P.inertiaMax, span = Math.max(P.calmTo - P.calmFrom, 1e-6), B = this.vBody;
    // THE BODY'S TRAVEL (the page's "Move forward"): the calm is for its bobbing and twisting, not for going somewhere;
    // the speed gate and the carried velocity are taken relative to it, so a body running forward trails its hair in
    // the air as in a game (with the travel carried too its tips trailed 11 mm), and walking forward stays a walk
    if (n) {
      let mx = 0, my = 0, mz = 0;
      for (let k = 0; k < n; k++) { mx += T[k * 3] - T0[k * 3]; my += T[k * 3 + 1] - T0[k * 3 + 1]; mz += T[k * 3 + 2] - T0[k * 3 + 2]; }
      const f = this.vTok ? 1 - Math.exp(-dt / 0.5) : 0;
      B[0] += (mx / n / dt - B[0]) * f; B[1] += (my / n / dt - B[1]) * f; B[2] += (mz / n / dt - B[2]) * f;
    }
    let hits = 0;
    for (let k = 0; k < n; k++) {
      const o = k * 3;
      const vx = (T[o] - T0[o]) / dt, vy = (T[o + 1] - T0[o + 1]) / dt, vz = (T[o + 2] - T0[o + 2]) / dt;
      const rx = vx - B[0], ry = vy - B[1], rz = vz - B[2];
      sT[k] = this.vTok ? sT[k] + (Math.hypot(rx, ry, rz) - sT[k]) * ease : 0;
      const u = Math.min(1, Math.max(0, (sT[k] - P.calmFrom) / span));
      const carried = 1 - (this.tail[k] ? P.tailInertia : this.inert[k]) * (1 - (1 - P.calmInertia) * u * u * (3 - 2 * u));
      // the carried share of the target's velocity (less the body's travel): the damping (air drag) acts on the rest
      // only, or the bobbing body drags its hair out behind it (Jamila's run: 85 mm off with every acceleration
      // carried, none of the velocity)
      vC[o] = rx * carried; vC[o + 1] = ry * carried; vC[o + 2] = rz * carried;
      if (this.vTok && !this.pinned[k]) {
        const ax = (vx - vT[o]) / dt, ay = (vy - vT[o + 1]) / dt, az = (vz - vT[o + 2]) / dt, a = Math.hypot(ax, ay, az);
        const f = Math.max(carried, lim > 0 && a > lim ? 1 - lim / a : 0);
        if (f > 0) {
          hits++;
          v[o] += ax * f * dt; v[o + 1] += ay * f * dt; v[o + 2] += az * f * dt;
        }
      }
      vT[o] = vx; vT[o + 1] = vy; vT[o + 2] = vz;
    }
    this.vTok = true;
    this.limited = hits;
  }

  private simulate(dt: number): void {
    const P = this.params, n = Math.min(12, Math.max(1, Math.ceil(dt / P.substep - 1e-6))), h = dt / n;
    const { x, v, p, dFtl, tens, cpush, gs, pinned, first, T } = this;
    const nc = this.cloths.length, sk = this.skin(), np = this.pointCount;
    const damp = Math.exp(-P.damping * h), g = -P.gravity, th = h * h * damp;
    const Q = new Float64Array(9);
    this.findNear(false);
    this.inertia(dt);
    const vC = this.vC;
    const skC = P.bodyCollide > 0 ? sk : null, C0 = this.clr0, C1 = this.clr1, cw = 1 + nc;
    this.clearance(this.prevRef, 0, skC, C0);
    this.clearance(this.curRef, 1, skC, C1);
    let pushed = 0, maxPush = 0;
    for (let sub = 0; sub < n; sub++) {
      const al = (sub + 1) / n;
      const F = this.subRef, A = this.prevRef, B = this.curRef, I = this.recInv;
      for (let e = 0; e < np * 12; e++) F[e] = A[e] + (B[e] - A[e]) * al;
      this.targets(F);
      this.cohere();
      for (let si = 0; si < this.strandCount; si++) {
        const k0 = first[si], k1 = first[si + 1];
        // predict with the gravity change (a = g - R_rel g, R_rel = A_ref now x A_ref at the recording ^-1, g = (0, -G, 0):
        // its y column), pull to the rest target
        for (let k = k0; k < k1; k++) {
          const o = k * 3;
          if (pinned[k]) {
            // a branch's root rides its parent point (moved this substep already: parents come first): exact at rest
            const q = this.parentOf[k] * 3;
            if (q >= 0) { p[o] = T[o] + x[q] - T[q]; p[o + 1] = T[o + 1] + x[q + 1] - T[q + 1]; p[o + 2] = T[o + 2] + x[q + 2] - T[q + 2]; }
            else { p[o] = T[o]; p[o + 1] = T[o + 1]; p[o + 2] = T[o + 2]; }
            continue;
          }
          const r = k * 12, q = k * 9;
          const rx = F[r] * I[q + 1] + F[r + 1] * I[q + 4] + F[r + 2] * I[q + 7];
          const ry = F[r + 4] * I[q + 1] + F[r + 5] * I[q + 4] + F[r + 6] * I[q + 7];
          const rz = F[r + 8] * I[q + 1] + F[r + 9] * I[q + 4] + F[r + 10] * I[q + 7];
          const ax = -rx * g, ay = g - ry * g, az = -rz * g;
          const cx = vC[o], cy = vC[o + 1], cz = vC[o + 2];
          v[o] = cx + (v[o] - cx + ax * h) * damp; v[o + 1] = cy + (v[o + 1] - cy + ay * h) * damp; v[o + 2] = cz + (v[o + 2] - cz + az * h) * damp;
          let px = x[o] + v[o] * h, py = x[o + 1] + v[o + 1] * h, pz = x[o + 2] + v[o + 2] * h;
          const w = gs[k];
          px += w * (T[o] - px); py += w * (T[o + 1] - py); pz += w * (T[o + 2] - pz);
          p[o] = px; p[o + 1] = py; p[o + 2] = pz;
        }
        // local shape: segment k-1 -> k keeps its rest-target direction in the frame of segment k-2 -> k-1
        for (let k = k0 + 1; k < k1; k++) {
          if (pinned[k]) continue;
          const o = k * 3, o1 = o - 3;
          let tx = T[o] - T[o1], ty = T[o + 1] - T[o1 + 1], tz = T[o + 2] - T[o1 + 2];
          if (k - 2 >= k0) {
            const o2 = o1 - 3;
            let ux = T[o1] - T[o2], uy = T[o1 + 1] - T[o2 + 1], uz = T[o1 + 2] - T[o2 + 2];
            let ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
            let wx = p[o1] - p[o2], wy = p[o1 + 1] - p[o2 + 1], wz = p[o1 + 2] - p[o2 + 2];
            ul = Math.hypot(wx, wy, wz) || 1; wx /= ul; wy /= ul; wz /= ul;
            minRot(ux, uy, uz, wx, wy, wz, Q);
            const rx = Q[0] * tx + Q[1] * ty + Q[2] * tz, ry = Q[3] * tx + Q[4] * ty + Q[5] * tz, rz = Q[6] * tx + Q[7] * ty + Q[8] * tz;
            tx = rx; ty = ry; tz = rz;
          }
          const w = this.ls[k];
          p[o] += w * (p[o1] + tx - p[o]); p[o + 1] += w * (p[o1 + 1] + ty - p[o + 1]); p[o + 2] += w * (p[o1 + 2] + tz - p[o + 2]);
        }
        // collisions: keep min(rest clearance, margin, the rest target's clearance now) off the skin and every cloth,
        // outward only (never pushed further out than its own rest target stands: a strand line that cuts through the
        // shoulder, or a dress that settled over it, is no fight between the push and the pull); BEFORE the tension (its
        // g h^2 nudge along the strand, pushed off sideways, left the hair 0.7 mm off its rest on the dress) and the
        // lengths, so the length pass is the last move (pushed after it, a point broke its segment and the next velocity
        // correction threw it back in: the strands thrashed against the dress at rest)
        for (let k = k0; k < k1; k++) {
          const o = k * 3;
          cpush[o] = cpush[o + 1] = cpush[o + 2] = 0;
          if (pinned[k]) continue;
          const vs = this.nearSkin[k];
          if (skC && vs >= 0) {
            const dT = C0[k * cw] + (C1[k * cw] - C0[k * cw]) * al;
            const hit = querySkin(p[o], p[o + 1], p[o + 2], skC, vs, al);
            const keep = Math.min(this.restSkin[k], P.skinMargin, dT);
            if (hit.dist < keep) {
              const d = (keep - hit.dist) * P.collide;
              p[o] += d * hit.nx; p[o + 1] += d * hit.ny; p[o + 2] += d * hit.nz;
              cpush[o] += d * hit.nx; cpush[o + 1] += d * hit.ny; cpush[o + 2] += d * hit.nz;
              if (sub === n - 1) { pushed++; if (d > maxPush) maxPush = d; }
            }
          }
          for (let c = 0; c < nc; c++) {
            const vc = this.nearCloth[k * nc + c];
            if (vc < 0) continue;
            const q = k * cw + 1 + c, dT = C0[q] + (C1[q] - C0[q]) * al;
            const hit = querySkin(p[o], p[o + 1], p[o + 2], this.grids[c], vc, al);
            const keep = Math.min(this.restCloth[k * nc + c], P.clothMargin, dT);
            if (hit.dist < keep) {
              const d = (keep - hit.dist) * P.collide;
              p[o] += d * hit.nx; p[o + 1] += d * hit.ny; p[o + 2] += d * hit.nz;
              cpush[o] += d * hit.nx; cpush[o + 1] += d * hit.ny; cpush[o + 2] += d * hit.nz;
              if (sub === n - 1) { pushed++; if (d > maxPush) maxPush = d; }
            }
          }
        }
        // THE TENSION, after the shape constraints and the collisions (which then read undisplaced points: exact at rest):
        // g . t_rest along the segment's rest-target direction now; kept apart, as what the length takes straight back is
        // not momentum to hand up the strand
        for (let k = k0; k < k1; k++) {
          const o = k * 3;
          if (pinned[k] || k === k0) { tens[o] = tens[o + 1] = tens[o + 2] = 0; continue; }
          const tx = T[o] - T[o - 3], ty = T[o + 1] - T[o - 2], tz = T[o + 2] - T[o - 1];
          const tl = (this.gt[k] * th) / (Math.hypot(tx, ty, tz) || 1);
          tens[o] = tx * tl; tens[o + 1] = ty * tl; tens[o + 2] = tz * tl;
          p[o] += tens[o]; p[o + 1] += tens[o + 1]; p[o + 2] += tens[o + 2];
        }
        // follow the leader: every segment at its rest length, from the root down
        this.follow(k0, k1);
        // velocities (with the follow-the-leader correction), then the step
        for (let k = k0; k < k1; k++) {
          const o = k * 3;
          if (pinned[k]) { v[o] = (p[o] - x[o]) / h; v[o + 1] = (p[o + 1] - x[o + 1]) / h; v[o + 2] = (p[o + 2] - x[o + 2]) / h; }
          else {
            const nx = k + 1 < k1 ? P.ftl / h : 0, o2 = o + 3;
            // Müller's correction with the child's length move less the part that only undid its tension (on a bent
            // strand that part is not along this point's own segment, and fed back it made the strands creep at rest)
            v[o] = (p[o] - x[o] - cpush[o]) / h - (nx ? nx * (dFtl[o2] + tens[o2]) : 0);
            v[o + 1] = (p[o + 1] - x[o + 1] - cpush[o + 1]) / h - (nx ? nx * (dFtl[o2 + 1] + tens[o2 + 1]) : 0);
            v[o + 2] = (p[o + 2] - x[o + 2] - cpush[o + 2]) / h - (nx ? nx * (dFtl[o2 + 2] + tens[o2 + 2]) : 0);
          }
          x[o] = p[o]; x[o + 1] = p[o + 1]; x[o + 2] = p[o + 2];
        }
      }
    }
    this.pushed = pushed;
    this.maxPush = maxPush;

  }

  /**
   * Follow the leader: every segment of points k0..k1 at its rest-target length (the skinned hair's own: the bind lengths
   * differ from it by the rest pose's 1e-4 rad between bones at 1.5 m, 0.25 mm, which kept the strands off their rest),
   * from the root down (the moves kept, for the velocity correction).
   */
  private follow(k0: number, k1: number): void {
    const { p, dFtl, pinned, T } = this;
    for (let k = k0; k < k1; k++) {
      const o = k * 3;
      dFtl[o] = dFtl[o + 1] = dFtl[o + 2] = 0;
      if (pinned[k] || k === k0) continue;
      const o1 = o - 3;
      const dx = p[o] - p[o1], dy = p[o + 1] - p[o1 + 1], dz = p[o + 2] - p[o1 + 2];
      const s = Math.hypot(T[o] - T[o1], T[o + 1] - T[o1 + 1], T[o + 2] - T[o1 + 2]) / (Math.hypot(dx, dy, dz) || 1e-9);
      const nx = p[o1] + dx * s, ny = p[o1 + 1] + dy * s, nz = p[o1 + 2] + dz * s;
      dFtl[o] = nx - p[o]; dFtl[o + 1] = ny - p[o + 1]; dFtl[o + 2] = nz - p[o + 2];
      p[o] = nx; p[o + 1] = ny; p[o + 2] = nz;
    }
  }

  /** The slots: the proxies' rig bones, then every strand point's bone S = [Q A_ref | x - Q A_ref p_bind]. */
  private writeMats(): void {
    const out = this.mats, { x, pb, first, M } = this, R = this.curRef, Q = new Float64Array(9);
    this.data.proxies.forEach((b, k) => out.set(M.subarray(b * 12, b * 12 + 12), k * 12));
    this.targets(R);
    const T = this.T;
    for (let si = 0; si < this.strandCount; si++) {
      const k0 = first[si], k1 = first[si + 1];
      for (let k = k0; k < k1; k++) {
        // the segment from k (to its child; the last point: from its parent): its rest-target direction onto the live one
        const a = k + 1 < k1 ? k : k - 1, b = a + 1, oa = a * 3, ob = b * 3;
        let ux = T[ob] - T[oa], uy = T[ob + 1] - T[oa + 1], uz = T[ob + 2] - T[oa + 2];
        let l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
        let wx = x[ob] - x[oa], wy = x[ob + 1] - x[oa + 1], wz = x[ob + 2] - x[oa + 2];
        l = Math.hypot(wx, wy, wz) || 1; wx /= l; wy /= l; wz /= l;
        minRot(ux, uy, uz, wx, wy, wz, Q);
        const o = (this.npx + k) * 12, k3 = k * 3, ro = k * 12;
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) out[o + r * 4 + c] = Q[r * 3] * R[ro + c] + Q[r * 3 + 1] * R[ro + 4 + c] + Q[r * 3 + 2] * R[ro + 8 + c];
          out[o + r * 4 + 3] = x[k3 + r] - (out[o + r * 4] * pb[k3] + out[o + r * 4 + 1] * pb[k3 + 1] + out[o + r * 4 + 2] * pb[k3 + 2]);
        }
      }
    }
  }
}
