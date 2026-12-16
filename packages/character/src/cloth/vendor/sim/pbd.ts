/**
 * XPBD cloth solver.
 *
 * Position-based dynamics with compliance (Macklin et al. 2016): per substep we
 * predict, then project distance constraints (stretch on unique edges, bending as a
 * distance between the opposite corners of adjacent triangles), then resolve contacts,
 * then derive velocities from the position change. Compliance alpha~ = compliance/dt^2
 * makes stiffness independent of the substep count, which is what lets the substep
 * slider change quality without changing how the cloth feels.
 *
 * Two body colliders, chosen by SolverParams.collision: the posed skinned mesh itself
 * ('mesh', skinCollider.ts — one tangent plane per particle, from its nearest skin vertex)
 * or the fitted capsule proxy ('capsules'). Both share the broadphase-once-per-frame
 * structure, the friction model and the frame-end collision-only sweep.
 *
 * No three.js and no DOM in here on purpose: everything is typed arrays, so this file
 * can be moved into a Worker later by transferring the buffers.
 */

import type { Capsule, ClothGeometry, SolverParams } from './types';
import { assignNearest, kNearest, querySkin, type SkinGrid } from './skinCollider';

/** Relative collision: rest skin planes remembered per particle. */
const REST_K = 8;

/** Max capsules considered per particle per frame (broadphase cap). */
const MAX_CONTACTS = 6;
/** Mesh collision while dressing: substeps between refreshes of each particle's nearest skin vertex. */
const DRESS_RENEAREST = 10;

/** Result of the capsule query, reused to keep the solver allocation-free. */
export interface SurfaceHit { nx: number; ny: number; nz: number; dist: number }
const _hit: SurfaceHit = { nx: 0, ny: 1, nz: 0, dist: Infinity };

/**
 * Signed distance from a point to a tapered capsule (round cone) plus the outward
 * surface normal. The lateral surface is the common outer tangent of the two end
 * spheres; its normal in the (axis, radial) half-plane is (nh, nr) with
 * nh = (r0 - r1)/L, so the sphere/cone switch sits at h = r0*nh and h = L + r1*nh.
 * Returns null for a degenerate capsule or a point exactly on a sphere centre.
 *
 * `inflate` grows both radii. A round cone offset by a constant is still a round cone
 * with both radii raised, so the normal is unchanged and the distance just drops by it —
 * which is why the skin-offset slider costs nothing here.
 */
export function queryCapsule(px: number, py: number, pz: number, cap: Capsule, inflate = 0): SurfaceHit | null {
  const ux0 = cap.bx - cap.ax, uy0 = cap.by - cap.ay, uz0 = cap.bz - cap.az;
  const L = Math.sqrt(ux0 * ux0 + uy0 * uy0 + uz0 * uz0);
  if (L < 1e-6) return null;
  const ux = ux0 / L, uy = uy0 / L, uz = uz0 / L;
  const vx = px - cap.ax, vy = py - cap.ay, vz = pz - cap.az;
  const h = vx * ux + vy * uy + vz * uz;
  let wx = vx - h * ux, wy = vy - h * uy, wz = vz - h * uz;
  const rho = Math.sqrt(wx * wx + wy * wy + wz * wz);

  const nh = Math.max(-0.999, Math.min(0.999, (cap.radiusStart - cap.radiusEnd) / L));
  const nr = Math.sqrt(1 - nh * nh);

  if (h < cap.radiusStart * nh) {
    const d = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (d < 1e-6) return null;
    _hit.nx = vx / d; _hit.ny = vy / d; _hit.nz = vz / d;
    _hit.dist = d - cap.radiusStart - inflate;
    return _hit;
  }
  if (h > L + cap.radiusEnd * nh) {
    const ex = px - cap.bx, ey = py - cap.by, ez = pz - cap.bz;
    const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (d < 1e-6) return null;
    _hit.nx = ex / d; _hit.ny = ey / d; _hit.nz = ez / d;
    _hit.dist = d - cap.radiusEnd - inflate;
    return _hit;
  }
  if (rho < 1e-6) {
    // Dead on the axis: no preferred direction, pick any perpendicular.
    const tx = Math.abs(ux) < 0.9 ? 1 : 0, ty = Math.abs(ux) < 0.9 ? 0 : 1;
    wx = ty * uz; wy = -tx * uz; wz = tx * uy - ty * ux;
    const wl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
    wx /= wl; wy /= wl; wz /= wl;
  } else {
    wx /= rho; wy /= rho; wz /= rho;
  }
  _hit.nx = nh * ux + nr * wx; _hit.ny = nh * uy + nr * wy; _hit.nz = nh * uz + nr * wz;
  _hit.dist = nh * h + nr * rho - cap.radiusStart - inflate;
  return _hit;
}

export interface StepStats {
  /** Wall-clock milliseconds of the last step() call. */
  ms: number;
  /** Wall-clock milliseconds of the last setCapsules() / setSkin() broadphase. */
  broadphaseMs: number;
}

export class ClothSolver {
  readonly count: number;
  readonly pos: Float32Array;
  readonly prev: Float32Array;
  readonly vel: Float32Array;
  readonly invMass: Float32Array;
  /** Copy of the initial positions, for reset(). */
  private readonly rest: Float32Array;

  readonly edges: Uint32Array;
  readonly edgeRest: Float32Array;
  private readonly bendPairs: Uint32Array;
  private readonly bendRest: Float32Array;
  private readonly lambdaStretch: Float32Array;
  private readonly lambdaBend: Float32Array;

  /** Vertices held by a bone; their world target is written by the app each frame. */
  pinVertices: Uint32Array = new Uint32Array(0);
  pinTargets: Float32Array = new Float32Array(0);

  /** Broadphase: candidate capsule indices per particle, rebuilt once per frame. */
  private readonly contactIds: Int32Array;
  private readonly contactCount: Uint8Array;
  private capsules: Capsule[] = [];

  /** Mesh collision: the posed skin and each particle's nearest skin vertex (-1 = none in reach). */
  private skin: SkinGrid | null = null;
  private readonly skinNearest: Int32Array;
  private skinReach = 0.07;

  /**
   * Layering: an under-garment's posed cloth surface (ClothSurface binned in a SkinGrid) this garment is kept
   * OUTSIDE of, one way (the under-garment never feels this one). Its nearest-vertex search is once per frame like the
   * skin's. `layerClearance` is the gap kept off that surface; particles more than `layerDepth` inside it are left
   * alone (they are on the far side of a limb, not under the cloth).
   */
  private layer: SkinGrid | null = null;
  private readonly layerNearest: Int32Array;
  private layerReach = 0.05;
  private layerClearance = 0.006;
  private layerDepth = 0.03;
  /**
   * The other way round (two-way layering): the garment OVER this one, which the particles that were under
   * it at rest must stay under (a ceiling per particle, `underCeiling`: its rest depth + margin, never shallower than
   * -clearance). A lifted thigh drove the shorts' front up through the shirt's hem; now the shorts stay under the shirt
   * where the capture had them under it, and the shirt is kept outside the shorts: each sees the other's last surface.
   */
  private under: SkinGrid | null = null;
  private readonly underNearest: Int32Array;
  private restUnderIds: Int32Array | null = null;
  private restUnderDist: Float32Array | null = null;
  private readonly underCeiling: Float32Array;
  /** Ceilings only against the upper garment's vertices above this height at rest (not its hem band: the hem's planes extend
   *  past the free edge, and the shirt's hem hangs INTO the shorts' leg region). */
  private underAboveY = -Infinity;
  /** Layer particles that were OUTSIDE the layer surface at rest: never left alone however deep they get (no depth cut-off). */
  private readonly layerOutsideAtRest: Uint8Array;
  /** This frame: the layer's picked vertex is one of the particle's rest vertices (set by resolveFloors). */
  private readonly layerPickIsRest: Uint8Array;
  /** This frame: the skin's picked vertex is one of the particle's rest vertices (set by resolveFloors). */
  private readonly skinPickIsRest: Uint8Array;
  /**
   * Mesh collision, a FREE particle: a reading deeper than this behind the plane of a skin vertex that is NOT one of its
   * rest vertices is a wrong pick and is left alone (Infinity = never; the page sets it, main.ts layerRules). Sasha's
   * puffer hem at the hip: the swinging hand became the hem's nearest skin, its plane read the hem centimetres "inside"
   * the hand and dragged one particle 8 cm back (edges 6-7x their rest).
   */
  freeDepthCutoff = Infinity;
  /**
   * Per skin vertex its LIMB (main.ts skinLimbs: 0 the trunk and head, then each arm with its hand and shoulder, each
   * leg with its foot), or null. THE OWN-LIMB RULE: the wrong-pick cut-off above is not applied to a pick
   * that is the particle's own skin moved (sameLimb: its rest vertex's limb, facing the same way); a hand passing a hem,
   * the other leg and the far side of a crease are still cut off. With the cut-off on every pick that was not one of the
   * 8 rest vertices, a bending knee slid off them and came 5-13 cm through Orla's pant legs in the walk.
   */
  skinLimb: Uint8Array | null = null;
  /**
   * THE SQUEEZE: per skin vertex 1 on the shoulders and upper arms (the page sets it; null = off). A particle
   * whose pick is upper-arm skin also reads the nearest OTHER skin (`squeezeNearest`); when it is inside the clearance of
   * both (cloth pinched between the upper arm and the ribs) it goes midway between the two planes instead of being shoved
   * the full clearance off the arm into the trunk. Real fabric pinched under the arm is squeezed thin and stays between
   * them. In the walk the upper arm comes within 16-25 mm of the trunk at the back, inside the 16 mm clearance of each:
   * the pick flipping between the two shoved the torso's side panel back and forth and the back sides under the arms
   * tore 2.2-3.7x on every tucked top.
   */
  upperArmSkin: Uint8Array | null = null;
  private readonly squeezeNearest: Int32Array;
  /** ... and only while the reading is no deeper than this: a deeper one on the same limb is a vertex plane read far
   * from its vertex (a skirt particle beside a swinging thigh; Jamila's skirt edge was dragged 10x its rest without it). */
  ownLimbDepth = 0.02;
  /** ... and only for a particle that sat within this of its skin at rest (cloth ON the limb: a pant leg, a sleeve; not a
   * skirt hanging 5 cm off the knee, which the swinging leg passes inside). */
  ownLimbReach = 0.04;
  /** The no-cut-off rule above, switchable for the measurements. */
  layerNoCutoff = true;
  /**
   * THE LAYER RE-PICK: before the frame's last collision sweep the nearest vertex of the layer under this
   * garment is picked again from where the particles are now (and its floor resolved as at the frame's start). Off: the
   * vertex picked at the frame's start is used all frame. Where the garment under it folds (Sasha's dress's back below
   * its pinned band), the start's pick read the jacket 10-17 mm outside while the dress's nearest sheet had it 11-14 mm
   * inside. The page sets it (main.ts layerRules.repick).
   */
  layerRepick = false;

  /**
   * Long-range attachments ("tethers", the cheap anti-sag of game cloth): each free vertex is kept within its rest
   * distance (times `tetherSlack`) of the nearest pinned vertex, as an inequality constraint projected after the
   * distance constraints. With only a few Gauss-Seidel iterations on ~7k particles the edge chain alone lets the hem
   * creep down a few centimetres a second; a tether to the band holds the overall length whatever the iteration count.
   */
  tetherVertex: Uint32Array = new Uint32Array(0);
  tetherAnchor: Uint32Array = new Uint32Array(0);
  tetherRest: Float32Array = new Float32Array(0);
  tetherSlack = 1.0;
  /**
   * Pair tethers (an OPEN FRONT: Sasha's jacket swung far open in the walk): two particles kept within their
   * rest distance x `pairSlack` of each other (closer is free), each moved half the excess. The page pairs the two front
   * edges of a garment whose neck opening runs below the chest (garments/attach.ts frontEdgePairs).
   */
  pairA: Uint32Array = new Uint32Array(0);
  pairB: Uint32Array = new Uint32Array(0);
  pairRest: Float32Array = new Float32Array(0);
  pairSlack = 1.1;
  /**
   * RELATIVE collision (a garment built on the character): per particle the minimum signed distance it is allowed
   * from the skin, min(clearance, its own signed distance at rest): a particle captured 3 cm inside body.glb (fitted
   * to the clothed capture) is only pushed when it goes deeper than that, so the dressing pushes nothing at rest.
   * NaN = the plain clearance. Same for the layer surface (`restLayer`).
   */
  restSkin: Float32Array | null = null;
  restLayer: Float32Array | null = null;
  /**
   * Per particle, its REST_K nearest skin vertices at rest and its signed plane distance to each: when the frame's
   * broadphase picks one of them the floor is that rest distance; when it picks any other vertex (a different facet
   * of a crease: the armpit, the crotch, whose plane can read centimetres deeper) the particle keeps its rest vertex
   * instead. Without this a re-pick in a crease yanked sleeve-cap particles 6 cm in a settle.
   */
  private restSkinIds: Int32Array | null = null;
  private restSkinDist: Float32Array | null = null;
  private restLayerIds: Int32Array | null = null;
  private restLayerDist: Float32Array | null = null;
  /** This frame's floor per particle (filled by the broadphase from the rest planes). */
  private readonly skinFloor: Float32Array;
  private readonly layerFloor: Float32Array;
  private restClearance = 0;
  private restLayerClearance = 0;
  private restMargin = 0;
  /** Per second, how fast restSkin relaxes toward the plain clearance (0 = never). */
  relaxRate = 0;

  /**
   * SHAPE MEMORY (stage 2; the APEX idea): per particle a target position = its fitted rest
   * position skinned with the body's bones (the app writes `shapeTarget` every frame, as it writes the pin targets),
   * a MAX DISTANCE it may stray from that target (`shapeMaxDist`, metres) and a weak SHAPE SPRING toward it
   * (`shapeSpring`, 0..1). Both come from a per-vertex weight map the tool writes (collar, lapels and yoke nearly
   * locked; chest and back moderate; the hem band and the sleeve hems free). `shapeMemory` scales the whole map:
   * 0 = pure simulation (no spring, no limit), 1 = the map as written; in between the limits open up as 1/memory.
   */
  shapeTarget: Float32Array | null = null;
  shapeMaxDist: Float32Array | null = null;
  shapeSpring: Float32Array | null = null;
  shapeMemory = 0;
  /** The spring at weight 1: the fraction of the gap to the target closed per substep. */
  shapeSpringRate = 0.08;

  /**
   * SKIN ATTACHMENT (one-piece garments; garments/attach.ts): the listed particles may stray at most
   * `attachMax` from their target (their rest position skinned with the body: the app writes `attachTarget` every frame,
   * one xyz per listed particle, as it writes the pin targets), and a weak spring `attachSpring` (the fraction of the gap
   * closed per substep) pulls them back. Independent of the shape memory and its slider.
   */
  attachVertex: Uint32Array = new Uint32Array(0);
  attachMax: Float32Array = new Float32Array(0);
  attachSpring: Float32Array = new Float32Array(0);
  attachTarget: Float32Array = new Float32Array(0);
  /** Switch for the measurements (dev hook `attach`). */
  attachOn = true;
  /**
   * HARD HOLD (the tucked hem): attached particles whose max distance is at most this are projected into
   * their sphere once more after the frame's last collision sweep, so no collision (the layer under them, the skin)
   * carries them out of it: a tucked shirt's hem stays at the waistband (Jericho's rose 1.5-7 cm in the walk, pushed
   * up over the trousers' rim). 0 = off (the one-piece attachment, as before).
   */
  attachHardMax = 0;
  /**
   * Mesh collision: an ATTACHED particle (garments/attach.ts) deeper than this behind its picked skin plane is left alone
   * (default: never, every depth is pushed out; the free particles always are). The attachment holds those particles
   * near the body, so they cannot tunnel far: a deep reading is a wrong pick: a hand passing the hip whose nearest vertex is a finger,
   * whose plane shoved the thigh's cloth 4-5 cm into the thigh (the worst edges of Blake's walk, 5-10x).
   */
  skinDepthCutoff = Infinity;
  /** 1 for the particles listed in `attachVertex` (the depth cut-off applies to them only). */
  private attached: Uint8Array;

  /**
   * THE TARGETS SLIDE ACROSS THE SUBSTEPS, as the skin collider does: the pins, the attachment and the
   * shape-memory targets the app writes once a frame are moved from last frame's to this frame's over the frame's
   * substeps. Set whole in the first substep, a frame's motion of the collar (2-4 cm at 30 fps) yanked the cloth next
   * to it at 10 m/s for one substep, every frame: at 30 fps Rob's shirt edges shook 6.1 mm rms above 8 Hz (2.3 with this).
   * Last frame's copies; `targetsFresh` = take this frame's as last frame's too (after a dress or a reset).
   */
  private pinPrev: Float32Array = new Float32Array(0);
  private attachPrev: Float32Array = new Float32Array(0);
  private shapePrev: Float32Array = new Float32Array(0);
  private targetsFresh = true;
  /** Off: every target set whole from the first substep, as before (dev hook material({ slide: false }), for the measurements). */
  slideTargets = true;

  /**
   * THE BODY REFERENCE (without it the cloth was too bouncy, Sasha's jacket rippling and swaying): per particle
   * where the body carries it this frame, written by the app every frame as it writes the pin targets (Garment.bindBodyRef:
   * its rest position skinned with the skin it sits on, or with the trunk where it stands off the body), or null. Two
   * material terms act on the cloth's motion RELATIVE to it, so they slow neither a walk nor a turn, only the cloth's own
   * swinging and wobbling:
   * - `damping` (1/s): the velocity relative to the reference decays as exp(-damping t), the same at any substep count;
   * - `stiffness` (1/s^2): an acceleration toward the reference (the padding or a heavy cloth holding its built shape,
   *   an animation drive); 0 = none.
   * Without a reference, `damping` acts on the absolute velocity and `stiffness` not at all. The page sets both from the
   * garment's material (garments/material.ts); the defaults are the old 0.995 per 1/60 s.
   */
  bodyRef: Float32Array | null = null;
  private bodyRefPrev = new Float32Array(0);
  private bodyRefVel = new Float32Array(0);
  private bodyRefFresh = true;
  damping = -60 * Math.log(0.995);
  stiffness = 0;
  /**
   * The stiffness pull's reach, m (garments/material.ts SHAPE_REACH): further than this from its reference a
   * particle is pulled as hard as at this distance and no harder; Infinity = a plain spring.
   */
  stiffnessReach = Infinity;

  readonly stats: StepStats = { ms: 0, broadphaseMs: 0 };

  constructor(geo: ClothGeometry, massPerVertex = 0.02) {
    this.count = geo.positions.length / 3;
    this.pos = Float32Array.from(geo.positions);
    this.rest = Float32Array.from(geo.positions);
    this.prev = Float32Array.from(geo.positions);
    this.vel = new Float32Array(this.count * 3);
    this.invMass = new Float32Array(this.count).fill(1 / massPerVertex);

    this.edges = geo.edges;
    this.edgeRest = geo.edgeRest;
    this.bendPairs = geo.bendPairs;
    this.bendRest = geo.bendRest;
    this.lambdaStretch = new Float32Array(this.edgeRest.length);
    this.lambdaBend = new Float32Array(this.bendRest.length);

    this.contactIds = new Int32Array(this.count * MAX_CONTACTS);
    this.contactCount = new Uint8Array(this.count);
    this.skinNearest = new Int32Array(this.count).fill(-1);
    this.squeezeNearest = new Int32Array(this.count).fill(-1);
    this.layerNearest = new Int32Array(this.count).fill(-1);
    this.underNearest = new Int32Array(this.count).fill(-1);
    this.underCeiling = new Float32Array(this.count).fill(NaN);
    this.layerOutsideAtRest = new Uint8Array(this.count);
    this.layerPickIsRest = new Uint8Array(this.count);
    this.skinPickIsRest = new Uint8Array(this.count);
    this.skinFloor = new Float32Array(this.count).fill(NaN);
    this.layerFloor = new Float32Array(this.count).fill(NaN);
    this.attached = new Uint8Array(this.count);
  }

  /** Put every particle back on its rest position and clear velocities. */
  reset(): void {
    this.pos.set(this.rest);
    this.prev.set(this.rest);
    this.vel.fill(0);
    this.targetsFresh = true;
    this.bodyRefFresh = true;
  }

  /** Switch the body reference on (allocates `bodyRef`, which the app then writes every frame) or off. */
  setBodyRef(on: boolean): void {
    this.bodyRef = on ? new Float32Array(this.count * 3) : null;
    this.bodyRefPrev = new Float32Array(on ? this.count * 3 : 0);
    this.bodyRefVel = new Float32Array(on ? this.count * 3 : 0);
    this.bodyRefFresh = true;
  }

  /**
   * Move the whole garment, rest shape included. The exported OBJ garments were fitted
   * to another body, so the app needs to slide them up or down to meet ours.
   */
  translate(dx: number, dy: number, dz: number): void {
    for (const buf of [this.pos, this.prev, this.rest]) {
      for (let i = 0; i < buf.length; i += 3) { buf[i] += dx; buf[i + 1] += dy; buf[i + 2] += dz; }
    }
  }

  /** Mark a vertex as immovable (invMass 0). */
  setPinned(vertex: number, pinned: boolean, massPerVertex = 0.02): void {
    this.invMass[vertex] = pinned ? 0 : 1 / massPerVertex;
  }

  clearPins(massPerVertex = 0.02): void {
    this.invMass.fill(1 / massPerVertex);
    this.pinVertices = new Uint32Array(0);
    this.pinTargets = new Float32Array(0);
  }

  /** Declare the bone-driven vertices; the app writes `pinTargets` before each step. */
  setBonePinVertices(vertices: Uint32Array): void {
    this.pinVertices = vertices;
    this.pinTargets = new Float32Array(vertices.length * 3);
    for (let i = 0; i < vertices.length; i++) this.invMass[vertices[i]] = 0;
  }

  /** Tethers: every free vertex to its nearest pinned vertex (Euclidean, at the current = rest positions). */
  buildTethers(slack = 1.0): number {
    const { pos, invMass, count } = this;
    const pinned: number[] = [];
    for (let i = 0; i < count; i++) if (invMass[i] === 0) pinned.push(i);
    if (!pinned.length) { this.clearTethers(); return 0; }
    const v: number[] = [], a: number[] = [], r: number[] = [];
    for (let i = 0; i < count; i++) {
      if (invMass[i] === 0) continue;
      const i3 = i * 3;
      let best = Infinity, bi = -1;
      for (const p of pinned) {
        const p3 = p * 3;
        const dx = pos[i3] - pos[p3], dy = pos[i3 + 1] - pos[p3 + 1], dz = pos[i3 + 2] - pos[p3 + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) { best = d; bi = p; }
      }
      v.push(i); a.push(bi); r.push(Math.sqrt(best));
    }
    this.tetherVertex = Uint32Array.from(v);
    this.tetherAnchor = Uint32Array.from(a);
    this.tetherRest = Float32Array.from(r);
    this.tetherSlack = slack;
    return v.length;
  }

  setPairTethers(a: Uint32Array, b: Uint32Array, rest: Float32Array, slack = 1.1): void {
    this.pairA = a; this.pairB = b; this.pairRest = rest; this.pairSlack = slack;
  }

  /** Inequality on pairs: never further apart than rest x slack; the excess split by the inverse masses. */
  private applyPairTethers(): void {
    const { pos, invMass, pairA: A, pairB: B, pairRest: R } = this;
    const slack = this.pairSlack;
    for (let t = 0; t < A.length; t++) {
      const a3 = A[t] * 3, b3 = B[t] * 3;
      const dx = pos[b3] - pos[a3], dy = pos[b3 + 1] - pos[a3 + 1], dz = pos[b3 + 2] - pos[a3 + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz), max = R[t] * slack;
      if (len <= max || len < 1e-9) continue;
      const wa = invMass[A[t]], wb = invMass[B[t]], w = wa + wb;
      if (w <= 0) continue;
      const c = (len - max) / (len * w);
      pos[a3] += dx * c * wa; pos[a3 + 1] += dy * c * wa; pos[a3 + 2] += dz * c * wa;
      pos[b3] -= dx * c * wb; pos[b3 + 1] -= dy * c * wb; pos[b3 + 2] -= dz * c * wb;
    }
  }

  clearTethers(): void {
    this.tetherVertex = new Uint32Array(0);
    this.tetherAnchor = new Uint32Array(0);
    this.tetherRest = new Float32Array(0);
  }

  /** The shape-memory map (per particle: max distance in metres, spring weight 0..1); the targets buffer is allocated here. */
  setShape(maxDist: Float32Array | null, spring: Float32Array | null): void {
    if (!maxDist || !spring || maxDist.length !== this.count || spring.length !== this.count) {
      this.shapeTarget = null; this.shapeMaxDist = null; this.shapeSpring = null;
      return;
    }
    this.shapeMaxDist = maxDist;
    this.shapeSpring = spring;
    this.shapeTarget = new Float32Array(this.count * 3);
  }

  /**
   * Shape memory, once per substep after the distance constraints: the spring moves the particle a fraction of the
   * way to its skinned target, then the max-distance constraint projects it onto the sphere of radius
   * maxDist / memory about the target. Pinned particles are left alone (they are skinned already).
   */
  private applyShape(t = 1): void {
    const T = this.shapeTarget, D = this.shapeMaxDist, S = this.shapeSpring, m = this.shapeMemory;
    if (!T || !D || !S || m <= 0) return;
    const { pos, invMass, count } = this;
    const Q = this.shapePrev.length === T.length ? this.shapePrev : T;
    const rate = this.shapeSpringRate * m;
    for (let i = 0; i < count; i++) {
      if (invMass[i] === 0) continue;
      const i3 = i * 3;
      const tx = Q[i3] + t * (T[i3] - Q[i3]), ty = Q[i3 + 1] + t * (T[i3 + 1] - Q[i3 + 1]), tz = Q[i3 + 2] + t * (T[i3 + 2] - Q[i3 + 2]);
      const k = S[i] * rate;
      if (k > 0) {
        pos[i3] += (tx - pos[i3]) * k; pos[i3 + 1] += (ty - pos[i3 + 1]) * k; pos[i3 + 2] += (tz - pos[i3 + 2]) * k;
      }
      const max = D[i] / m;
      const dx = pos[i3] - tx, dy = pos[i3 + 1] - ty, dz = pos[i3 + 2] - tz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= max * max || d2 < 1e-18) continue;
      const f = max / Math.sqrt(d2);
      pos[i3] = tx + dx * f; pos[i3 + 1] = ty + dy * f; pos[i3 + 2] = tz + dz * f;
    }
  }

  /** The skin attachment: particles, their max distance (m) and spring; the targets buffer is allocated here. */
  setAttachments(vertices: Uint32Array, maxDist: Float32Array, spring: Float32Array): void {
    this.attachVertex = vertices;
    this.attachMax = maxDist;
    this.attachSpring = spring;
    this.attachTarget = new Float32Array(vertices.length * 3);
    this.attached.fill(0);
    for (let k = 0; k < vertices.length; k++) this.attached[vertices[k]] = 1;
  }

  clearAttachments(): void { this.setAttachments(new Uint32Array(0), new Float32Array(0), new Float32Array(0)); }

  /** Once per substep after the distance constraints: the spring, then the projection onto the max-distance sphere. */
  private applyAttachments(t = 1): void {
    const V = this.attachVertex, M = this.attachMax, S = this.attachSpring, T = this.attachTarget;
    if (!this.attachOn || !V.length) return;
    const { pos, invMass } = this;
    const Q = this.attachPrev.length === T.length ? this.attachPrev : T;
    for (let k = 0; k < V.length; k++) {
      const i = V[k];
      if (invMass[i] === 0) continue;
      const i3 = i * 3, k3 = k * 3, s = S[k];
      const tx = Q[k3] + t * (T[k3] - Q[k3]), ty = Q[k3 + 1] + t * (T[k3 + 1] - Q[k3 + 1]), tz = Q[k3 + 2] + t * (T[k3 + 2] - Q[k3 + 2]);
      if (s > 0) {
        pos[i3] += (tx - pos[i3]) * s; pos[i3 + 1] += (ty - pos[i3 + 1]) * s; pos[i3 + 2] += (tz - pos[i3 + 2]) * s;
      }
      const dx = pos[i3] - tx, dy = pos[i3 + 1] - ty, dz = pos[i3 + 2] - tz;
      const d2 = dx * dx + dy * dy + dz * dz, max = M[k];
      if (d2 <= max * max) continue;
      const f = max / Math.sqrt(d2);
      pos[i3] = tx + dx * f; pos[i3 + 1] = ty + dy * f; pos[i3 + 2] = tz + dz * f;
    }
  }

  /** Per attached particle its distance to its target: mean / p95 / max in mm and the share at the limit. */
  attachStats(): { particles: number; meanMm: number; p95Mm: number; maxMm: number; atLimitShare: number } | null {
    const V = this.attachVertex, T = this.attachTarget, M = this.attachMax;
    if (!V.length) return null;
    const d = new Float32Array(V.length);
    let sum = 0, at = 0;
    for (let k = 0; k < V.length; k++) {
      const i3 = V[k] * 3;
      d[k] = Math.hypot(this.pos[i3] - T[k * 3], this.pos[i3 + 1] - T[k * 3 + 1], this.pos[i3 + 2] - T[k * 3 + 2]);
      sum += d[k];
      if (d[k] >= M[k] * 0.98) at++;
    }
    d.sort();
    return { particles: V.length, meanMm: (sum / V.length) * 1000, p95Mm: d[Math.floor(0.95 * (V.length - 1))] * 1000,
      maxMm: d[V.length - 1] * 1000, atLimitShare: at / V.length };
  }

  /** Shape memory numbers: per free particle its distance to the skinned target against its allowed max. */
  shapeStats(): { particles: number; meanMm: number; p95Mm: number; atLimitShare: number; memory: number } | null {
    const T = this.shapeTarget, D = this.shapeMaxDist, m = this.shapeMemory;
    if (!T || !D) return null;
    const { pos, invMass, count } = this;
    const d: number[] = [];
    let atLimit = 0;
    for (let i = 0; i < count; i++) {
      if (invMass[i] === 0) continue;
      const i3 = i * 3;
      const dist = Math.hypot(pos[i3] - T[i3], pos[i3 + 1] - T[i3 + 1], pos[i3 + 2] - T[i3 + 2]);
      d.push(dist);
      if (m > 0 && dist >= (D[i] / m) * 0.98) atLimit++;
    }
    d.sort((a, b) => a - b);
    const n = d.length;
    return { particles: n, meanMm: n ? (d.reduce((s, v) => s + v, 0) / n) * 1000 : 0, p95Mm: n ? d[Math.min(n - 1, Math.floor(0.95 * n))] * 1000 : 0,
      atLimitShare: n ? atLimit / n : 0, memory: m };
  }

  /** Inequality: a tethered vertex may be closer than its rest distance to its anchor, never further. */
  private applyTethers(): void {
    const { pos, tetherVertex: V, tetherAnchor: A, tetherRest: R } = this;
    const slack = this.tetherSlack;
    for (let t = 0; t < V.length; t++) {
      const i3 = V[t] * 3, a3 = A[t] * 3;
      const dx = pos[i3] - pos[a3], dy = pos[i3 + 1] - pos[a3 + 1], dz = pos[i3 + 2] - pos[a3 + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const max = R[t] * slack;
      if (len <= max || len < 1e-9) continue;
      const f = max / len;
      pos[i3] = pos[a3] + dx * f; pos[i3 + 1] = pos[a3 + 1] + dy * f; pos[i3 + 2] = pos[a3 + 2] + dz * f;
    }
  }

  /**
   * Record every particle's signed distance to the skin (and to the layer surface) in the CURRENT pose as the floor
   * of its clearance: min(clearance, rest distance - margin). Call at dressing, with the broadphase assigned.
   */
  captureRestDistances(clearance: number, margin = 0.002, layerClearance = 0.006, reach = 0.08): { skin: number; deeper: number; layer: number; under: number } {
    const { pos, count, skin, layer, under } = this;
    this.restSkin = new Float32Array(count).fill(NaN);
    this.restLayer = new Float32Array(count).fill(NaN);
    this.restSkinIds = new Int32Array(count * REST_K).fill(-1);
    this.restSkinDist = new Float32Array(count * REST_K).fill(NaN);
    this.restLayerIds = new Int32Array(count * REST_K).fill(-1);
    this.restLayerDist = new Float32Array(count * REST_K).fill(NaN);
    this.restUnderIds = new Int32Array(count * REST_K).fill(-1);
    this.restUnderDist = new Float32Array(count * REST_K).fill(NaN);
    this.underCeiling.fill(NaN);
    this.layerOutsideAtRest.fill(0);
    this.restClearance = clearance;
    this.restLayerClearance = layerClearance;
    this.restMargin = margin;
    const ids = new Int32Array(REST_K), dist = new Float32Array(REST_K);
    let n = 0, deeper = 0, nl = 0, nu = 0;
    for (let i = 0; i < count; i++) {
      if (this.invMass[i] === 0) continue;
      const i3 = i * 3, px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
      if (skin && kNearest(skin, px, py, pz, REST_K, reach, ids, dist) > 0) {
        for (let k = 0; k < REST_K; k++) {
          if (ids[k] < 0) break;
          this.restSkinIds[i * REST_K + k] = ids[k];
          this.restSkinDist[i * REST_K + k] = querySkin(px, py, pz, skin, ids[k], 1).dist;
        }
        const d = this.restSkinDist[i * REST_K];
        this.restSkin[i] = Math.min(clearance, d - margin);
        this.skinNearest[i] = ids[0];
        n++;
        if (d < clearance) deeper++;
      }
      if (layer && kNearest(layer, px, py, pz, REST_K, reach, ids, dist) > 0) {
        for (let k = 0; k < REST_K; k++) {
          if (ids[k] < 0) break;
          this.restLayerIds[i * REST_K + k] = ids[k];
          this.restLayerDist[i * REST_K + k] = querySkin(px, py, pz, layer, ids[k], 1).dist;
        }
        this.restLayer[i] = Math.min(layerClearance, this.restLayerDist[i * REST_K] - margin);
        this.layerNearest[i] = ids[0];
        if (this.restLayerDist[i * REST_K] >= 0) this.layerOutsideAtRest[i] = 1;
        nl++;
      }
      if (under && kNearest(under, px, py, pz, REST_K, reach, ids, dist) > 0 && under.positions[ids[0] * 3 + 1] >= this.underAboveY) {
        for (let k = 0; k < REST_K; k++) {
          if (ids[k] < 0) break;
          this.restUnderIds[i * REST_K + k] = ids[k];
          this.restUnderDist[i * REST_K + k] = querySkin(px, py, pz, under, ids[k], 1).dist;
        }
        this.underNearest[i] = ids[0];
        if (this.restUnderDist[i * REST_K] < 0) nu++;
      }
    }
    this.resolveFloors(this.skinNearest, this.restSkinIds, this.restSkinDist, this.skinFloor, clearance, this.skinPickIsRest);
    this.resolveFloors(this.layerNearest, this.restLayerIds, this.restLayerDist, this.layerFloor, layerClearance, this.layerPickIsRest);
    this.resolveCeilings();
    return { skin: n, deeper, layer: nl, under: nu };
  }

  /**
   * After a broadphase on the garment OVER this one: a particle that was under it at rest keeps a ceiling against the
   * picked vertex when it is one of its rest vertices (its rest depth there + margin, never shallower than
   * -clearance, never above -1 mm); against any other vertex it falls back to its rest vertex. One that was outside at
   * rest (the shorts' legs below the hem) has no ceiling.
   */
  private resolveCeilings(): void {
    const ids = this.restUnderIds, dist = this.restUnderDist, ceil = this.underCeiling;
    if (!ids || !dist) { ceil.fill(NaN); return; }
    const margin = this.restMargin, clearance = this.restLayerClearance;
    for (let i = 0; i < this.count; i++) {
      const o = i * REST_K;
      if (ids[o] < 0 || !(dist[o] < 0)) { ceil[i] = NaN; continue; }
      const v = this.underNearest[i];
      let k = 0;
      for (; k < REST_K; k++) if (ids[o + k] === v) break;
      const rest = k < REST_K ? dist[o + k] : dist[o];
      if (k >= REST_K) this.underNearest[i] = ids[o];
      ceil[i] = Math.min(-0.001, Math.max(rest + margin, -clearance));
    }
  }

  /** The garment over this one (or null), its posed surface binned like the skin; nearest vertex per particle once a frame. */
  setUnder(grid: SkinGrid | null, reach = 0.05, aboveY = -Infinity): void {
    const t0 = performance.now();
    this.under = grid;
    this.underAboveY = aboveY;
    if (grid) {
      assignNearest(grid, this.pos, this.invMass, this.count, reach, this.underNearest);
      this.resolveCeilings();
    } else this.underCeiling.fill(NaN);
    this.stats.broadphaseMs += performance.now() - t0;
  }

  /**
   * Skin vertex `v` is the SAME SURFACE as particle i's nearest skin vertex at rest, moved: on the same limb (skinLimb)
   * and facing the same way now (posed normals within 60 deg; across a crease, the inside of an elbow or the back of a
   * knee, the two sides face each other and the cut-off stays).
   */
  private sameLimb(i: number, v: number): boolean {
    const L = this.skinLimb, ids = this.restSkinIds, skin = this.skin;
    if (!L || !ids || !skin) return false;
    const r = ids[i * REST_K];
    if (r < 0 || L[r] !== L[v] || !(this.restSkinDist![i * REST_K] < this.ownLimbReach)) return false;
    const N = skin.normals;
    return N[r * 3] * N[v * 3] + N[r * 3 + 1] * N[v * 3 + 1] + N[r * 3 + 2] * N[v * 3 + 2] > 0.5;
  }

  /** A particle's signed distance to its nearest skin plane at rest (NaN without rest planes), and that vertex. */
  restSkinDistance(i: number): number { return this.restSkinDist ? this.restSkinDist[i * REST_K] : NaN; }
  restSkinVertex(i: number): number { return this.restSkinIds ? this.restSkinIds[i * REST_K] : -1; }

  clearRestDistances(): void {
    this.restSkin = null; this.restLayer = null;
    this.restSkinIds = null; this.restSkinDist = null; this.restLayerIds = null; this.restLayerDist = null;
    this.restUnderIds = null; this.restUnderDist = null;
    this.skinFloor.fill(NaN); this.layerFloor.fill(NaN); this.underCeiling.fill(NaN); this.layerOutsideAtRest.fill(0);
  }

  /**
   * After a broadphase: a particle with rest planes keeps the picked vertex when it is one of its rest vertices
   * (floor = its rest distance there). When the pick is some other vertex: a particle that was INSIDE the clearance
   * at rest (the chest cloth in body.glb, a sleeve cap in the deltoid) falls back to its rest vertex, whose plane it
   * is effectively skinned to; one that was outside takes the plain clearance against the new vertex, as any cloth
   * does (holding it to a rest vertex let a thigh swinging away drag the shirt's hem with its plane).
   */
  private resolveFloors(nearest: Int32Array, ids: Int32Array | null, dist: Float32Array | null, floor: Float32Array, clearance: number,
                        pickIsRest: Uint8Array | null = null): void {
    if (pickIsRest) pickIsRest.fill(0);
    if (!ids || !dist) { floor.fill(NaN); return; }
    const margin = this.restMargin;
    for (let i = 0; i < this.count; i++) {
      const o = i * REST_K;
      if (ids[o] < 0) { floor[i] = NaN; continue; }
      const v = nearest[i];
      let k = 0;
      for (; k < REST_K; k++) if (ids[o + k] === v) break;
      if (k < REST_K) { floor[i] = Math.min(clearance, dist[o + k] - margin); if (pickIsRest) pickIsRest[i] = 1; continue; }
      // inside the SKIN at rest (not merely inside the clearance): the crotch band of the shorts sits 4 mm off the
      // skin and must not be held to one thigh's plane while the other swings
      const insideAtRest = dist[o] < 0;
      if (insideAtRest || v < 0) { nearest[i] = ids[o]; floor[i] = Math.min(clearance, dist[o] - margin); }
      // outside the skin but inside the clearance at rest (a sleeve cap a few mm off the deltoid): its rest floor
      // against the new vertex too, never the plain clearance (a 15 mm push beside a neighbour held at its rest
      // plane tore the sleeve caps 6x in a walk)
      else floor[i] = Math.min(clearance, dist[o] - margin);
    }
  }

  /**
   * Hand the solver this frame's world-space capsules and rebuild the per-particle
   * candidate list once (instead of testing every capsule in every substep).
   */
  setCapsules(caps: Capsule[], reach: number): void {
    const t0 = performance.now();
    this.capsules = caps;
    const { pos, contactIds, contactCount, count } = this;
    contactCount.fill(0);
    for (let c = 0; c < caps.length; c++) {
      const k = caps[c];
      const r = Math.max(k.radiusStart, k.radiusEnd) + reach;
      const minX = Math.min(k.ax, k.bx) - r, maxX = Math.max(k.ax, k.bx) + r;
      const minY = Math.min(k.ay, k.by) - r, maxY = Math.max(k.ay, k.by) + r;
      const minZ = Math.min(k.az, k.bz) - r, maxZ = Math.max(k.az, k.bz) + r;
      for (let i = 0; i < count; i++) {
        const n = contactCount[i];
        if (n >= MAX_CONTACTS) continue;
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (x < minX || x > maxX || y < minY || y > maxY || z < minZ || z > maxZ) continue;
        contactIds[i * MAX_CONTACTS + n] = c;
        contactCount[i] = n + 1;
      }
    }
    this.stats.broadphaseMs = performance.now() - t0;
  }

  /**
   * Hand the solver this frame's posed skin (already binned by SkinGrid.build) and give
   * every free particle its nearest skin vertex within `reach`, once per frame. Used when
   * params.collision is 'mesh'; null drops back to the capsules.
   */
  setSkin(grid: SkinGrid | null, reach: number): void {
    const t0 = performance.now();
    this.skin = grid;
    this.skinReach = reach;
    if (grid) {
      assignNearest(grid, this.pos, this.invMass, this.count, reach, this.skinNearest);
      this.pickSqueeze(grid, reach);
      if (this.restSkinIds) this.resolveFloors(this.skinNearest, this.restSkinIds, this.restSkinDist, this.skinFloor, this.restClearance, this.skinPickIsRest);
    }
    this.stats.broadphaseMs = performance.now() - t0;
  }

  /** THE SQUEEZE: for every particle whose pick is upper-arm skin, the nearest other skin vertex (else -1). */
  private pickSqueeze(grid: SkinGrid, reach: number): void {
    const U = this.upperArmSkin, near = this.skinNearest, out = this.squeezeNearest, pos = this.pos;
    out.fill(-1);
    if (!U || U.length !== grid.count) return;
    for (let i = 0; i < this.count; i++) {
      const v = near[i];
      if (v >= 0 && U[v]) out[i] = grid.nearest(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], reach, U);
    }
  }

  /**
   * Hand the solver the under-garment it must stay outside of (or null), and give every free particle its nearest
   * vertex of that surface within `reach`, once per frame.
   */
  setLayer(grid: SkinGrid | null, reach = 0.05, clearance = 0.006, depth = 0.03): void {
    const t0 = performance.now();
    this.layer = grid;
    this.layerReach = reach;
    this.layerClearance = clearance;
    this.layerDepth = depth;
    if (grid) {
      assignNearest(grid, this.pos, this.invMass, this.count, reach, this.layerNearest);
      if (this.restLayerIds) this.resolveFloors(this.layerNearest, this.restLayerIds, this.restLayerDist, this.layerFloor, this.restLayerClearance, this.layerPickIsRest);
    }
    this.stats.broadphaseMs += performance.now() - t0;
  }

  /** True when this step will collide with the skin rather than the capsules. */
  private usesMesh(p: SolverParams): boolean {
    return p.collision === 'mesh' && this.skin !== null;
  }

  /**
   * Advance one rendered frame. `dt` is clamped at 1/30 s so a hitch cannot explode
   * the cloth; `time` only drives the wind phase.
   */
  step(dt: number, p: SolverParams, time: number): void {
    const t0 = performance.now();
    const frameDt = Math.min(dt, 1 / 30);
    const sub = Math.max(1, p.substeps | 0);
    const h = frameDt / sub;
    // Wind: a slow horizontal gust, strongest along +X with a little swirl in Z,
    // so a skirt visibly lifts instead of just jittering.
    const windX = p.wind * Math.sin(time * 1.7) * 0.5 + p.wind * 0.5;
    const windZ = p.wind * 0.35 * Math.sin(time * 1.1 + 1.3);
    const mesh = this.usesMesh(p);
    this.beginTargets();
    this.beginBodyRef(frameDt);

    for (let s = 0; s < sub; s++) {
      const ts = (s + 1) / sub, t = this.slideTargets ? ts : 1;
      this.predict(h, p.gravity, p.drag, windX, windZ, ts);
      this.lambdaStretch.fill(0);
      this.lambdaBend.fill(0);
      for (let it = 0; it < Math.max(1, p.iterations | 0); it++) {
        this.solveDistance(this.edges, this.edgeRest, this.lambdaStretch, p.stretchCompliance, h);
        if (p.enableBending) {
          this.solveDistance(this.bendPairs, this.bendRest, this.lambdaBend, p.bendCompliance, h);
        }
      }
      // the pins, the attachment and the shape targets slide from last frame's to this frame's, as the skin does
      this.applyShape(t);
      this.applyAttachments(t);
      this.applyTethers();
      this.applyPairTethers();
      this.applyPins(t);
      // Contacts resolve AFTER the last constraint iteration of the substep, so nothing
      // can project a particle back inside the body before the frame is drawn.
      // Mesh: the skin slides from last frame's pose to this frame's across the substeps.
      this.collide(p.thickness, p.friction, 1, p.skinOffset, mesh, ts);
      this.updateVelocities(h);
    }
    this.endTargets();
    if (this.bodyRef) this.bodyRefPrev.set(this.bodyRef);
    if (this.relaxRate > 0 && this.restSkinDist) {
      // relax every rest plane distance toward the plain clearance (optional: off by default, see main.ts)
      const clearance = this.restClearance, R = this.restSkinDist, k = Math.min(1, this.relaxRate * frameDt);
      for (let i = 0; i < R.length; i++) if (R[i] === R[i] && R[i] < clearance) R[i] += (clearance - R[i]) * k;
    }

    if (this.layerRepick && this.layer) {
      assignNearest(this.layer, this.pos, this.invMass, this.count, this.layerReach, this.layerNearest);
      if (this.restLayerIds) this.resolveFloors(this.layerNearest, this.restLayerIds, this.restLayerDist, this.layerFloor, this.restLayerClearance, this.layerPickIsRest);
    }
    // One extra collision-only sweep for the frame. Velocities are already derived, so
    // this correction is a teleport rather than an impulse and cannot inject energy;
    // friction is off because its tangential reference (prev) belongs to the substep.
    this.collide(p.thickness, 0, 1, p.skinOffset, mesh, 1);
    if (this.attachHardMax > 0) this.holdHard();

    this.stats.ms = performance.now() - t0;
  }

  /** HARD HOLD: the attached particles with a max distance <= attachHardMax back into their sphere (no spring). */
  private holdHard(): void {
    const V = this.attachVertex, M = this.attachMax, T = this.attachTarget, hard = this.attachHardMax;
    if (!this.attachOn || !V.length) return;
    const { pos, invMass } = this;
    for (let k = 0; k < V.length; k++) {
      if (M[k] > hard) continue;
      const i = V[k];
      if (invMass[i] === 0) continue;
      const i3 = i * 3, k3 = k * 3;
      const dx = pos[i3] - T[k3], dy = pos[i3 + 1] - T[k3 + 1], dz = pos[i3 + 2] - T[k3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz, max = M[k];
      if (d2 <= max * max) continue;
      const f = max / Math.sqrt(d2);
      pos[i3] = T[k3] + dx * f; pos[i3 + 1] = T[k3 + 1] + dy * f; pos[i3 + 2] = T[k3 + 2] + dz * f;
    }
  }

  /**
   * "Dressing" pass: the body is frozen, gravity is weak and the push-out is fat, so a
   * garment fitted to a different body climbs out of the skin before the clip starts.
   */
  dress(p: SolverParams, substeps = 60, fat = 3): void {
    const t0 = performance.now();
    const h = 1 / 120;
    const dressParams: SolverParams = { ...p, gravity: p.gravity * 0.15, wind: 0 };
    const mesh = this.usesMesh(p);
    const relative = this.restSkin !== null;
    for (let s = 0; s < substeps; s++) {
      // The cloth travels centimetres while it climbs out of the body, so the nearest skin
      // vertex picked at the start goes stale: re-pick it every few substeps. (Not with relative collision: the
      // rest distances were measured against the vertices assigned at the start.)
      if (mesh && !relative && s > 0 && s % DRESS_RENEAREST === 0 && this.skin) {
        assignNearest(this.skin, this.pos, this.invMass, this.count, this.skinReach, this.skinNearest);
      }
      if (this.layer && !relative && s > 0 && s % DRESS_RENEAREST === 0) {
        assignNearest(this.layer, this.pos, this.invMass, this.count, this.layerReach, this.layerNearest);
      }
      // Push-out shrinks from (1 + fat)x to 1x thickness so the cloth is first shoved clear,
      // then allowed to settle onto the real surface (fat 0 for a garment built on the character).
      const grow = 1 + fat * (1 - s / substeps);
      this.predict(h, dressParams.gravity, 0, 0, 0, 1, false);
      this.lambdaStretch.fill(0);
      this.lambdaBend.fill(0);
      for (let it = 0; it < 4; it++) {
        this.solveDistance(this.edges, this.edgeRest, this.lambdaStretch, p.stretchCompliance, h);
        if (p.enableBending) {
          this.solveDistance(this.bendPairs, this.bendRest, this.lambdaBend, p.bendCompliance, h);
        }
      }
      this.applyShape();
      this.applyAttachments();
      this.applyTethers();
      this.applyPairTethers();
      this.applyPins();
      this.collide(p.thickness * grow, 0.9, 2, p.skinOffset, mesh, 1);
      // Kill velocity: dressing is a relaxation, not a simulation.
      this.prev.set(this.pos);
      this.vel.fill(0);
    }
    // the first frame after a dress starts from the targets as they are (no slide from a stale pose)
    this.targetsFresh = true;
    this.bodyRefFresh = true;
    this.stats.ms = performance.now() - t0;
  }

  /** Last frame's copies of the targets, taken at the start of a frame (this frame's when fresh). */
  private beginTargets(): void {
    const keep = (prev: Float32Array, cur: Float32Array | null): Float32Array => {
      if (!cur) return new Float32Array(0);
      if (this.targetsFresh || prev.length !== cur.length) return Float32Array.from(cur);
      return prev;
    };
    this.pinPrev = keep(this.pinPrev, this.pinTargets);
    this.attachPrev = keep(this.attachPrev, this.attachTarget);
    this.shapePrev = keep(this.shapePrev, this.shapeTarget);
    this.targetsFresh = false;
  }

  /** At the end of a frame this frame's targets become last frame's. */
  private endTargets(): void {
    if (this.pinPrev.length === this.pinTargets.length) this.pinPrev.set(this.pinTargets);
    if (this.attachPrev.length === this.attachTarget.length) this.attachPrev.set(this.attachTarget);
    if (this.shapeTarget && this.shapePrev.length === this.shapeTarget.length) this.shapePrev.set(this.shapeTarget);
  }

  /**
   * The body reference's velocity this frame (its move since last frame over the frame; capped at 10 m/s so a jump of
   * the body, the rest pose snapping back, does not fling the cloth); last frame's reference stays in bodyRefPrev for the
   * spring's slide across the substeps until the frame ends.
   */
  private beginBodyRef(frameDt: number): void {
    const R = this.bodyRef;
    if (!R) return;
    const P = this.bodyRefPrev, V = this.bodyRefVel;
    if (this.bodyRefFresh) { P.set(R); V.fill(0); this.bodyRefFresh = false; return; }
    const inv = 1 / frameDt, cap = 10;
    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      let vx = (R[i3] - P[i3]) * inv, vy = (R[i3 + 1] - P[i3 + 1]) * inv, vz = (R[i3 + 2] - P[i3 + 2]) * inv;
      const s2 = vx * vx + vy * vy + vz * vz;
      if (s2 > cap * cap) { const f = cap / Math.sqrt(s2); vx *= f; vy *= f; vz *= f; }
      V[i3] = vx; V[i3 + 1] = vy; V[i3 + 2] = vz;
    }
  }

  /**
   * Gravity, wind, the material's damping relative to the body reference (or absolute without one), the stiffness
   * spring toward the reference slid to `t` of the frame, the air drag; then the explicit position step. `useRef` false
   * (the dressing pass) skips the material terms.
   */
  private predict(h: number, gravity: number, drag: number, windX: number, windZ: number, t = 1, useRef = true): void {
    const { pos, prev, vel, invMass, count } = this;
    const R = useRef ? this.bodyRef : null, RP = this.bodyRefPrev, RV = this.bodyRefVel;
    const a = useRef ? Math.exp(-Math.max(0, this.damping) * h) : 1;
    const b = Math.exp(-Math.max(0, drag) * h);
    const k = useRef && R ? Math.max(0, this.stiffness) * h : 0;
    const reach2 = this.stiffnessReach * this.stiffnessReach;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      if (invMass[i] === 0) { prev[i3] = pos[i3]; prev[i3 + 1] = pos[i3 + 1]; prev[i3 + 2] = pos[i3 + 2]; continue; }
      let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
      if (R) {
        const rx = RV[i3], ry = RV[i3 + 1], rz = RV[i3 + 2];
        vx = rx + (vx - rx) * a; vy = ry + (vy - ry) * a; vz = rz + (vz - rz) * a;
        if (k > 0) {
          let dx = RP[i3] + t * (R[i3] - RP[i3]) - pos[i3];
          let dy = RP[i3 + 1] + t * (R[i3 + 1] - RP[i3 + 1]) - pos[i3 + 1];
          let dz = RP[i3 + 2] + t * (R[i3 + 2] - RP[i3 + 2]) - pos[i3 + 2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > reach2) { const f = this.stiffnessReach / Math.sqrt(d2); dx *= f; dy *= f; dz *= f; }
          vx += dx * k; vy += dy * k; vz += dz * k;
        }
      } else { vx *= a; vy *= a; vz *= a; }
      vx *= b; vy *= b; vz *= b;
      vx += windX * h;
      vy -= gravity * h;
      vz += windZ * h;
      prev[i3] = pos[i3]; prev[i3 + 1] = pos[i3 + 1]; prev[i3 + 2] = pos[i3 + 2];
      pos[i3] += vx * h; pos[i3 + 1] += vy * h; pos[i3 + 2] += vz * h;
      vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
    }
  }

  /** Gauss-Seidel XPBD distance projection, shared by the stretch and bending sets. */
  private solveDistance(pairs: Uint32Array, rest: Float32Array, lambda: Float32Array, compliance: number, h: number): void {
    const { pos, invMass } = this;
    const alpha = compliance / (h * h);
    const n = rest.length;
    for (let e = 0; e < n; e++) {
      const a = pairs[e * 2], b = pairs[e * 2 + 1];
      const wa = invMass[a], wb = invMass[b];
      const w = wa + wb;
      if (w === 0) continue;
      const a3 = a * 3, b3 = b * 3;
      const dx = pos[a3] - pos[b3], dy = pos[a3 + 1] - pos[b3 + 1], dz = pos[a3 + 2] - pos[b3 + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 1e-9) continue;
      const c = len - rest[e];
      const dl = (-c - alpha * lambda[e]) / (w + alpha);
      lambda[e] += dl;
      const sx = (dl / len) * dx, sy = (dl / len) * dy, sz = (dl / len) * dz;
      if (wa !== 0) { pos[a3] += sx * wa; pos[a3 + 1] += sy * wa; pos[a3 + 2] += sz * wa; }
      if (wb !== 0) { pos[b3] -= sx * wb; pos[b3 + 1] -= sy * wb; pos[b3 + 2] -= sz * wb; }
    }
  }

  /** Bone-driven vertices snap to the target the app computed from the skeleton, slid to `t` of the frame from last frame's. */
  private applyPins(t = 1): void {
    const { pinVertices, pinTargets: T, pos } = this;
    const Q = this.pinPrev.length === T.length ? this.pinPrev : T;
    for (let i = 0; i < pinVertices.length; i++) {
      const v3 = pinVertices[i] * 3, t3 = i * 3;
      pos[v3] = Q[t3] + t * (T[t3] - Q[t3]); pos[v3 + 1] = Q[t3 + 1] + t * (T[t3 + 1] - Q[t3 + 1]); pos[v3 + 2] = Q[t3 + 2] + t * (T[t3 + 2] - Q[t3 + 2]);
    }
  }

  /** `t` places the skin between last frame's pose (0) and this frame's (1); mesh collision only. */
  private collide(thickness: number, friction: number, passes: number, inflate: number, mesh: boolean, t: number): void {
    const { pos, prev, invMass, count, capsules, contactIds, contactCount, skinNearest, skin, layer, layerNearest, under, underNearest } = this;
    const clearance = thickness + inflate;
    const layerClear = this.layerClearance, layerDepth = -this.layerDepth;
    const restSkin = this.skinFloor, restLayer = this.layerFloor, ceil = this.underCeiling, outsideAtRest = this.layerOutsideAtRest;
    const pickIsRest = this.layerPickIsRest;
    // relative collision: a particle's floor is min(clearance, its rest distance to the plane it is tested against),
    // so a garment built on the character is pushed nowhere at rest
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < count; i++) {
        if (invMass[i] === 0) continue;
        const i3 = i * 3;
        if (mesh) {
          // Narrowphase against the tangent plane of the nearest skin vertex. The deep case
          // (tunnelled several cm in) is the same push along the same outward normal.
          const v = skinNearest[i];
          if (v >= 0 && skin) {
            const hit = querySkin(pos[i3], pos[i3 + 1], pos[i3 + 2], skin, v, t);
            let floor = clearance;
            if (restSkin) { const r = restSkin[i]; if (r === r && r < floor) floor = r; }
            const q = this.squeezeNearest[i];
            let squeezed = false;
            if (q >= 0 && hit.dist < floor) {
              // THE SQUEEZE: inside the clearance of the upper arm and of the skin across from it -> midway between them
              const nx = hit.nx, ny = hit.ny, nz = hit.nz, hA = hit.dist;
              const h2 = querySkin(pos[i3], pos[i3 + 1], pos[i3 + 2], skin, q, t);
              const hT = h2.dist, facing = -(nx * h2.nx + ny * h2.ny + nz * h2.nz);
              querySkin(pos[i3], pos[i3 + 1], pos[i3 + 2], skin, v, t);  // restores `hit` (querySkin's result object is shared)
              if (hT < clearance && facing > 0.5 && hT > -clearance && hA > -clearance) {
                // toward the middle, never past the arm's own plane nor further off it than the floor
                const move = Math.max(-Math.max(hA, 0), Math.min(floor - hA, (hT - hA) / 2));
                if (move !== 0) {
                  pos[i3] += nx * move; pos[i3 + 1] += ny * move; pos[i3 + 2] += nz * move;
                  this.applyFriction(i3, nx, ny, nz, Math.abs(move), friction, prev);
                }
                squeezed = true;
              }
            }
            if (!squeezed && hit.dist < floor && (hit.dist > -this.skinDepthCutoff || this.attached[i] === 0) &&
                (hit.dist > -this.freeDepthCutoff || this.skinPickIsRest[i] === 1 || this.attached[i] === 1 ||
                 (hit.dist > -this.ownLimbDepth && this.sameLimb(i, v)))) {
              const depth = floor - hit.dist;
              pos[i3] += hit.nx * depth; pos[i3 + 1] += hit.ny * depth; pos[i3 + 2] += hit.nz * depth;
              this.applyFriction(i3, hit.nx, hit.ny, hit.nz, depth, friction, prev);
            }
          }
        } else {
          const n = contactCount[i];
          for (let c = 0; c < n; c++) {
            const cap = capsules[contactIds[i * MAX_CONTACTS + c]];
            if (cap === undefined) continue;
            this.projectCapsule(i3, cap, thickness, friction, inflate);
          }
        }
        // The under-garment's surface, after the body: a shirt hem is pushed out over the shorts' waistband.
        if (layer) {
          const v = layerNearest[i];
          if (v >= 0) {
            const hit = querySkin(pos[i3], pos[i3 + 1], pos[i3 + 2], layer, v, t);
            let floor = layerClear;
            if (restLayer) { const r = restLayer[i]; if (r === r && r < floor) floor = r; }
            // a particle that was OUTSIDE this surface at rest, tested against one of the vertices it was outside of, is
            // pushed out however deep it got (a fast thigh lift took the shirt's hem more than layerDepth into the
            // shorts in one frame, and it was then left there); against any other vertex the cut-off stays (the hem
            // between the legs can pick the other leg's inner panel, whose plane reads it centimetres "inside")
            if (hit.dist < floor && (hit.dist > layerDepth || (this.layerNoCutoff && outsideAtRest[i] === 1 && pickIsRest[i] === 1))) {
              const depth = floor - hit.dist;
              pos[i3] += hit.nx * depth; pos[i3 + 1] += hit.ny * depth; pos[i3 + 2] += hit.nz * depth;
              this.applyFriction(i3, hit.nx, hit.ny, hit.nz, depth, friction, prev);
            }
          }
        }
        // The garment over this one: what was under it at rest stays under it (two-way layering).
        if (under) {
          const v = underNearest[i], c = ceil[i];
          if (v >= 0 && c === c) {
            const hit = querySkin(pos[i3], pos[i3 + 1], pos[i3 + 2], under, v, t);
            if (hit.dist > c) {
              const depth = hit.dist - c;
              pos[i3] -= hit.nx * depth; pos[i3 + 1] -= hit.ny * depth; pos[i3 + 2] -= hit.nz * depth;
              this.applyFriction(i3, hit.nx, hit.ny, hit.nz, depth, friction, prev);
            }
          }
        }
        // Floor at y = 0.
        if (pos[i3 + 1] < thickness) {
          const depth = thickness - pos[i3 + 1];
          pos[i3 + 1] = thickness;
          this.applyFriction(i3, 0, 1, 0, depth, friction, prev);
        }
      }
    }
  }

  /** Push a particle out to the capsule surface, then rub off its tangential slide. */
  private projectCapsule(i3: number, cap: Capsule, thickness: number, friction: number, inflate: number): void {
    const pos = this.pos;
    const hit = queryCapsule(pos[i3], pos[i3 + 1], pos[i3 + 2], cap, inflate);
    if (hit === null || hit.dist >= thickness) return;
    const depth = thickness - hit.dist;
    pos[i3] += hit.nx * depth; pos[i3 + 1] += hit.ny * depth; pos[i3 + 2] += hit.nz * depth;
    this.applyFriction(i3, hit.nx, hit.ny, hit.nz, depth, friction, this.prev);
  }

  /**
   * Coulomb-ish friction: cancel the tangential motion made during this substep, but
   * never by more than mu * (normal correction) — so a light touch slides, a deep
   * contact sticks. The body's own velocity is ignored (cheap, and the error is small
   * at 6 substeps); that is the main shortcut in this contact model.
   *
   * Mesh collision knows each skin vertex's motion and could measure the slide relative to
   * it. Tried: it made the over-long joggers worse — a swinging foot then
   * carries the pooled hem along with it and flings it (shin left bare 55 % of sampled
   * frames vs 30 % without) — so both colliders use the same rule.
   */
  private applyFriction(i3: number, nx: number, ny: number, nz: number, depth: number, mu: number, prev: Float32Array): void {
    if (mu <= 0) return;
    const pos = this.pos;
    const dx = pos[i3] - prev[i3], dy = pos[i3 + 1] - prev[i3 + 1], dz = pos[i3 + 2] - prev[i3 + 2];
    const dn = dx * nx + dy * ny + dz * nz;
    const tx = dx - dn * nx, ty = dy - dn * ny, tz = dz - dn * nz;
    const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (tl < 1e-9) return;
    const k = Math.min(1, (mu * depth) / tl);
    pos[i3] -= tx * k; pos[i3 + 1] -= ty * k; pos[i3 + 2] -= tz * k;
  }

  private updateVelocities(h: number): void {
    const { pos, prev, vel, invMass, count } = this;
    const inv = 1 / h;
    for (let i = 0; i < count; i++) {
      if (invMass[i] === 0) continue;
      const i3 = i * 3;
      vel[i3] = (pos[i3] - prev[i3]) * inv;
      vel[i3 + 1] = (pos[i3 + 1] - prev[i3 + 1]) * inv;
      vel[i3 + 2] = (pos[i3 + 2] - prev[i3 + 2]) * inv;
    }
  }

  /** Edge stretch (length / rest) percentiles over every edge, for the acceptance numbers. */
  stretchStats(): { p50: number; p95: number; p99: number; max: number; over110: number } {
    const { pos, edges, edgeRest } = this;
    const n = edgeRest.length;
    const r = new Float32Array(n);
    let over = 0;
    for (let e = 0; e < n; e++) {
      const a3 = edges[e * 2] * 3, b3 = edges[e * 2 + 1] * 3;
      const dx = pos[a3] - pos[b3], dy = pos[a3 + 1] - pos[b3 + 1], dz = pos[a3 + 2] - pos[b3 + 2];
      r[e] = Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(edgeRest[e], 1e-9);
      if (r[e] > 1.1) over++;
    }
    r.sort();
    const q = (p: number) => r[Math.min(n - 1, Math.floor(p * n))];
    return { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: r[n - 1], over110: over / Math.max(n, 1) };
  }

  /** Mean y of the free particles whose REST y was within `band` of the garment's lowest (the hem), and the lowest of all. */
  hemY(band = 0.03): { hem: number; min: number } {
    const { pos, rest, count, invMass } = this;
    let restMin = Infinity;
    for (let i = 0; i < count; i++) if (rest[i * 3 + 1] < restMin) restMin = rest[i * 3 + 1];
    let sum = 0, n = 0, min = Infinity;
    for (let i = 0; i < count; i++) {
      if (invMass[i] === 0) continue;
      const y = pos[i * 3 + 1];
      if (y < min) min = y;
      if (rest[i * 3 + 1] < restMin + band) { sum += y; n++; }
    }
    return { hem: n ? sum / n : NaN, min };
  }

  /** True if any coordinate has gone non-finite or flown off (over 100 m): the tests and the UI guard re-dress on it. */
  hasNaN(): boolean {
    for (let i = 0; i < this.pos.length; i++) if (!Number.isFinite(this.pos[i]) || Math.abs(this.pos[i]) > 100) return true;
    return false;
  }
}
