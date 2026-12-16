/**
 * One wearable: the simulated mesh, its solver, its three.js mesh and the rules that
 * tie it to the skeleton (a waistband welded to the hips, a collar welded to the neck).
 */

import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, MeshStandardMaterial, Vector3,
} from 'three/webgpu';
import type { Body } from '../body/body';
import type { SkinProxy } from '../body/skinProxy';
import { ClothSolver, queryCapsule } from '../sim/pbd';
import { kNearest, querySkin, type SkinGrid } from '../sim/skinCollider';
import type { BonePin, Capsule, ClothGeometry, SolverParams } from '../sim/types';
import { RigidRing } from './rigidRing';
import { clothDistance } from './skinHold';

/** The k skin vertices nearest cloth vertex i's rest position that `accept` takes, within `reach` (nearest first). */
function kNearestAccepted(skin: SkinGrid, rest: Float32Array, i: number, k: number, reach: number,
  accept: (i: number, v: number) => boolean, outIdx: Int32Array, outDist: Float32Array): number {
  const P = skin.positions, px = rest[i * 3], py = rest[i * 3 + 1], pz = rest[i * 3 + 2];
  const bestD = new Float64Array(k).fill(reach * reach), bestI = new Int32Array(k).fill(-1);
  for (let v = 0; v < skin.count; v++) {
    const dx = P[v * 3] - px, dy = P[v * 3 + 1] - py, dz = P[v * 3 + 2] - pz, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= bestD[k - 1] || !accept(i, v)) continue;
    let j = k - 1;
    while (j > 0 && bestD[j - 1] > d2) { bestD[j] = bestD[j - 1]; bestI[j] = bestI[j - 1]; j--; }
    bestD[j] = d2; bestI[j] = v;
  }
  let found = 0;
  for (let j = 0; j < k; j++) { outIdx[j] = bestI[j]; outDist[j] = bestI[j] >= 0 ? Math.sqrt(bestD[j]) : Infinity; if (bestI[j] >= 0) found++; }
  return found;
}

/** Bone bindings (4 joints + weights per particle) smoothed over `nbrs` (`passes` Jacobi passes, half own, half the
 * neighbours' mean), each kept to its 4 heaviest joints; a particle with no neighbours keeps its own. */
function smoothBindings(J: Uint16Array, W: Float32Array, nbrs: number[][], passes: number): void {
  const n = nbrs.length;
  if (passes <= 0 || !n) return;
  let nb = 0;
  for (let q = 0; q < J.length; q++) nb = Math.max(nb, J[q] + 1);
  let D = new Float32Array(n * nb), D2 = new Float32Array(n * nb);
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) D[i * nb + J[i * 4 + c]] += W[i * 4 + c];
  for (let it = 0; it < passes; it++) {
    for (let i = 0; i < n; i++) {
      const L = nbrs[i], o = i * nb;
      if (!L.length) { for (let j = 0; j < nb; j++) D2[o + j] = D[o + j]; continue; }
      for (let j = 0; j < nb; j++) {
        let m = 0;
        for (const q of L) m += D[q * nb + j];
        D2[o + j] = 0.5 * D[o + j] + 0.5 * m / L.length;
      }
    }
    const t = D; D = D2; D2 = t;
  }
  for (let i = 0; i < n; i++) {
    if (!nbrs[i].length) continue;
    const row = Array.from(D.subarray(i * nb, (i + 1) * nb), (v, j) => [j, v] as [number, number]).filter((x) => x[1] > 0)
      .sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sw = row.reduce((a, x) => a + x[1], 0) || 1;
    for (let c = 0; c < 4; c++) { J[i * 4 + c] = row[c]?.[0] ?? 0; W[i * 4 + c] = row[c] ? row[c][1] / sw : 0; }
  }
}

/**
 * A SMOOTH SKIN BINDING of points at rest (Garment.setShapeMemory 'smooth', Garment.bindSkinned): each point's 4 joints
 * and weights from its `k` nearest skin vertices' bones (gaussian in their distance, `sigma`; skin vertices `accept`
 * refuses left out; none in reach: its nearest skin vertex `bind[i]`, -1: skipped), then smoothed over `nbrs`.
 */
function blendedBinding(skin: SkinGrid, proxy: SkinProxy, rest: Float32Array, bind: Int32Array, nbrs: number[][],
  accept: (skinVertex: number) => boolean, k: number, sigma: number, smooth: number, reach: number): { J: Uint16Array; W: Float32Array } {
  const n = bind.length, J = new Uint16Array(n * 4), W = new Float32Array(n * 4);
  const ids = new Int32Array(k), dist = new Float32Array(k), w = new Float32Array(k);
  for (let i = 0; i < n; i++) {
    if (bind[i] < 0) continue;
    const got = kNearest(skin, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], k, reach, ids, dist);
    let sum = 0;
    for (let c = 0; c < k; c++) { w[c] = c < got && ids[c] >= 0 && accept(ids[c]) ? Math.exp(-(((dist[c] - dist[0]) / sigma) ** 2)) : 0; sum += w[c]; }
    if (sum === 0) { ids.fill(-1); ids[0] = bind[i]; w.fill(0); w[0] = 1; }
    proxy.blendBinding(ids, w, J, W, i * 4);
  }
  smoothBindings(J, W, nbrs, smooth);
  return { J, W };
}

const _v = new Vector3();

/** How far off the skin a bone-pinned vertex is held, metres. */
const PIN_CLEARANCE = 0.012;
/** A smooth-bound pin is kept out of the planes of up to this many of its nearest skin vertices (Garment.blendSkinPins)... */
const PIN_FLOOR_K = 4;
/** ...those within this distance of it at rest: a pin standing further off the skin has room to lag it. */
const PIN_FLOOR_REACH = 0.03;
/** Mesh mode: how far from the skin a band vertex may start (a garment fitted to another body). */
const PIN_SKIN_REACH = 0.3;
/** Broadphase reach while dressing: the cloth can start well inside the body. */
const DRESS_REACH = 0.25;
/** Along the cloth (m) from a belt's rigid ring over which the pins next to it fade from its rigid motion to their own. */
const RIGID_RAMP = 0.05;
const _rigidTmp = new Float32Array(3);
/** Relative collision: the rest distance minus this is the particle's floor (neighbouring skin planes differ by mm). */
const REST_MARGIN = 0.005;

/** What pinTopBand actually did — the app logs it, which is how an asymmetry shows up. */
export interface PinReport {
  /** Highest vertex of the garment, metres. */
  topY: number;
  /** Vertices inside the band. */
  candidates: number;
  pinned: number;
  /** Pins per holding joint. */
  perJoint: Map<string, number>;
  /** Pins at x >= 0 (the body's left) and x < 0 (its right). */
  left: number;
  right: number;
}

export interface GarmentInit {
  name: string;
  geometry: ClothGeometry;
  colour: number;
  massPerVertex: number;
  /** Pins declared by the builder, resolved against the body's rest pose. */
  bonePins?: { vertex: number; bone: string }[];
}

export class Garment {
  readonly name: string;
  readonly geo: ClothGeometry;
  readonly solver: ClothSolver;
  readonly mesh: Mesh;
  readonly material: MeshStandardMaterial;
  private readonly bufferGeometry: BufferGeometry;
  private readonly positionAttr: BufferAttribute;
  private pins: BonePin[] = [];
  /**
   * Particles captured INSIDE the fitted body mesh (body.glb is fitted to the clothed capture, so there the mesh IS
   * the cloth's surface): skinned with their nearest skin vertex's bone weights instead of simulated, so the chest
   * of a loose shirt moves exactly as the fitted body's chest does and the simulated parts (hem, sleeves, collar)
   * hang from them. Rest position in the bind frame.
   */
  private skinPins: { vertex: number; skinVertex: number; x: number; y: number; z: number }[] = [];
  /** blendSkinPins: per skin pin four joints and weights (null: each pin follows its one nearest skin vertex). */
  private pinJoints: Uint16Array | null = null;
  private pinWeights: Float32Array | null = null;
  /** blendSkinPins: per skin pin its PIN_FLOOR_K nearest skin vertices (-1: none) and the floor over each one's plane. */
  private pinFloorIds: Int32Array | null = null;
  private pinFloor: Float32Array | null = null;
  private readonly massPerVertex: number;
  /**
   * Shape memory (stage 2): every particle's nearest skin vertex at rest, whose bone weights skin its REST position
   * into this frame's target (`ClothSolver.shapeTarget`), exactly as the skin pins are skinned; -1 = no skin in reach.
   */
  private shapeSkin: Int32Array | null = null;
  /** The SMOOTH shape binding (setShapeMemory with a proxy): per particle 4 joints and weights, else null (one vertex). */
  private shapeJoints: Uint16Array | null = null;
  private shapeWeights: Float32Array | null = null;
  /** "Sim blend": every vertex's nearest skin vertex at rest, so its rest position can be skinned (-1: none in reach). */
  private displaySkin: Int32Array | null = null;
  private displayBuf: Float32Array | null = null;
  private shapeColoured = false;

  constructor(init: GarmentInit, body: Body) {
    this.name = init.name;
    this.geo = init.geometry;
    this.massPerVertex = init.massPerVertex;
    this.solver = new ClothSolver(init.geometry, init.massPerVertex);

    this.bufferGeometry = new BufferGeometry();
    this.positionAttr = new BufferAttribute(new Float32Array(init.geometry.positions), 3);
    this.positionAttr.setUsage(DynamicDrawUsage);
    this.bufferGeometry.setAttribute('position', this.positionAttr);
    this.bufferGeometry.setAttribute('uv', new BufferAttribute(init.geometry.uvs, 2));
    this.bufferGeometry.setIndex(new BufferAttribute(init.geometry.indices, 1));
    this.bufferGeometry.computeVertexNormals();

    this.material = new MeshStandardMaterial({
      color: init.colour, side: DoubleSide, roughness: 0.92, metalness: 0.0,
    });
    this.mesh = new Mesh(this.bufferGeometry, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;   // the cloth leaves its initial bounds constantly

    if (init.bonePins?.length) this.setBonePins(init.bonePins, body);
  }

  get vertexCount(): number { return this.geo.positions.length / 3; }
  get pinCount(): number { return this.pins.length + this.skinPins.length; }
  get bonePinCount(): number { return this.pins.length; }
  get skinPinCount(): number { return this.skinPins.length; }

  /** Weld the listed vertices to bones, capturing each offset in the bone's local frame. */
  setBonePins(list: { vertex: number; bone: string }[], body: Body): void {
    const pins: BonePin[] = [];
    for (const p of list) {
      const m = body.getBoneMatrixWorld(p.bone);
      if (!m) continue;
      const i3 = p.vertex * 3;
      _v.set(this.solver.pos[i3], this.solver.pos[i3 + 1], this.solver.pos[i3 + 2]);
      _v.applyMatrix4(m.clone().invert());
      pins.push({ vertex: p.vertex, bone: p.bone, local: [_v.x, _v.y, _v.z] });
    }
    this.pins = pins;
    this.skinPins = [];
    this.pinJoints = null; this.pinWeights = null; this.pinFloorIds = null; this.pinFloor = null;
    this.solver.clearPins(this.massPerVertex);
    this.solver.setBonePinVertices(Uint32Array.from(pins.map((p) => p.vertex)));
  }

  /** Vertices that were never captured (a built garment's `guessed` fill): never skinned, always simulated. */
  guessed: Set<number> = new Set();

  /**
   * Add the skin pins (particles inside the body at rest by more than `depth`) on top of the bone pins. Particles
   * below `freeBelowY` are never skinned: a shirt's hem band has to stay simulated so it can be pushed OVER the shorts
   * (a skinned particle skips collision, so a lifted thigh drove the shorts' front over a skinned hem on Rob).
   */
  private setSkinPins(depth: number, freeBelowY = -Infinity): number {
    const s = this.solver, pos = s.pos;
    const list: typeof this.skinPins = [];
    for (let i = 0; i < this.vertexCount; i++) {
      if (s.invMass[i] === 0 || this.guessed.has(i)) continue;
      if (pos[i * 3 + 1] < freeBelowY) continue;
      const d = s.restSkinDistance(i), v = s.restSkinVertex(i);
      if (!(d < -depth) || v < 0) continue;
      list.push({ vertex: i, skinVertex: v, x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2] });
    }
    this.skinPins = [...this.skinPins, ...list];
    this.pinJoints = null; this.pinWeights = null; this.pinFloorIds = null; this.pinFloor = null;
    const all = [...this.pins.map((p) => p.vertex), ...this.skinPins.map((p) => p.vertex)];
    s.setBonePinVertices(Uint32Array.from(all));
    return list.length;
  }

  /**
   * Pin by proximity: a vertex within `maxDist` of one of the named capsules, and
   * inside the height band, is welded to that capsule's bone. This is how an exported
   * t-shirt gets a shoulder yoke and a pair of trousers gets a waistband without the
   * exporter declaring any.
   *
   * The height band matters more than the distance: the torso capsule is 14 cm thick,
   * so "within 3 cm of the chest" alone would weld a quarter of a t-shirt rigid and
   * there would be nothing left to simulate.
   *
   * With `skin` (Body mesh collision) the clearance push-out is against the posed skin
   * instead of the capsules. That matters at the shoulders: the fitted capsules bulge
   * there, and a band lifted 12 mm clear of THEM floats visibly above the real shoulder.
   * The holding bone is still chosen by capsule distance, which is only a label.
   */
  pinTopBand(body: Body, joints: string[], bandHeight: number, maxDist: number, skin: SkinGrid | null = null, pushOut = true): PinReport {
    const pos = this.solver.pos;
    const all = body.getCapsules();
    const holders = all.filter((c) => joints.includes(c.joint));

    // The band is measured on the GARMENT, not on the body: a shirt's collar is the top
    // of the shirt wherever the body happens to be, which is what makes this symmetric.
    // A band keyed off a body joint height silently misses one shoulder as soon as the
    // garment hangs a couple of centimetres lower on that side.
    let topY = -Infinity;
    for (let i = 0; i < this.vertexCount; i++) topY = Math.max(topY, pos[i * 3 + 1]);
    const minY = topY - bandHeight;

    const candidates: number[] = [];
    for (let i = 0; i < this.vertexCount; i++) if (pos[i * 3 + 1] >= minY) candidates.push(i);

    // Push out FIRST, against every capsule, not only the holders: a pinned vertex has
    // invMass 0, so collision never touches it again. One that starts inside the skin
    // stays inside and the body pokes through the garment for ever — and the distance
    // used to choose its bone would be measured from inside the body.
    // A garment BUILT on the character (builtFrom gaussians) is already where the capture has it, inside body.glb
    // or not: its band is welded where it is (pushOut false).
    for (const v of pushOut ? candidates : []) {
      const i3 = v * 3;
      if (skin) {
        // A few rounds: after one push the nearest skin vertex may be a different one.
        for (let round = 0; round < 4; round++) {
          const s = skin.nearest(pos[i3], pos[i3 + 1], pos[i3 + 2], PIN_SKIN_REACH);
          if (s < 0) break;
          const hit = querySkin(pos[i3], pos[i3 + 1], pos[i3 + 2], skin, s);
          if (hit.dist >= PIN_CLEARANCE) break;
          const d = PIN_CLEARANCE - hit.dist;
          pos[i3] += hit.nx * d; pos[i3 + 1] += hit.ny * d; pos[i3 + 2] += hit.nz * d;
        }
        continue;
      }
      for (const c of all) {
        const hit = queryCapsule(pos[i3], pos[i3 + 1], pos[i3 + 2], c);
        if (!hit || hit.dist >= PIN_CLEARANCE) continue;
        const d = PIN_CLEARANCE - hit.dist;
        pos[i3] += hit.nx * d; pos[i3 + 1] += hit.ny * d; pos[i3 + 2] += hit.nz * d;
      }
    }

    const list: { vertex: number; bone: string }[] = [];
    const perJoint = new Map<string, number>();
    let left = 0, right = 0;
    for (const v of candidates) {
      const i3 = v * 3;
      let best = Infinity, bestJoint = '';
      for (const c of holders) {
        const hit = queryCapsule(pos[i3], pos[i3 + 1], pos[i3 + 2], c);
        if (hit && hit.dist < best) { best = hit.dist; bestJoint = c.joint; }
      }
      if (!bestJoint || best >= maxDist) continue;
      list.push({ vertex: v, bone: bestJoint });
      perJoint.set(bestJoint, (perJoint.get(bestJoint) ?? 0) + 1);
      if (pos[i3] >= 0) left++; else right++;
    }
    this.setBonePins(list, body);
    return { topY, candidates: candidates.length, pinned: list.length, perJoint, left, right };
  }

  /**
   * A BUILT garment's holding band (the top `bandHeight` of it: a top's collar and yoke, a lower garment's waistband)
   * skinned with the nearest skin vertex's bone weights instead of welded to one capsule's bone. With bone pins the
   * band's vertices went to whichever of Chest / LeftShoulder / RightShoulder was nearest, and an edge between two
   * neighbours on different bones stretched 6-7x as the shoulders moved against the chest (the worst edges of every
   * walk). Skinning blends the bones per vertex exactly as the body's own skin does, so neighbours move together.
   * The band is welded where the capture has it (no push-out).
   */
  pinTopBandSkinned(bandHeight: number, skin: SkinGrid, reach = 0.3): PinReport {
    const pos = this.solver.pos;
    let topY = -Infinity;
    for (let i = 0; i < this.vertexCount; i++) topY = Math.max(topY, pos[i * 3 + 1]);
    const minY = topY - bandHeight;
    const list: typeof this.skinPins = [];
    let left = 0, right = 0, candidates = 0;
    for (let i = 0; i < this.vertexCount; i++) {
      const i3 = i * 3;
      if (pos[i3 + 1] < minY) continue;
      candidates++;
      const v = skin.nearest(pos[i3], pos[i3 + 1], pos[i3 + 2], reach);
      if (v < 0) continue;
      list.push({ vertex: i, skinVertex: v, x: pos[i3], y: pos[i3 + 1], z: pos[i3 + 2] });
      if (pos[i3] >= 0) left++; else right++;
    }
    this.pins = [];
    this.skinPins = list;
    this.pinJoints = null; this.pinWeights = null; this.pinFloorIds = null; this.pinFloor = null;
    this.solver.clearPins(this.massPerVertex);
    this.solver.setBonePinVertices(Uint32Array.from(list.map((p) => p.vertex)));
    return { topY, candidates, pinned: list.length, perJoint: new Map([['skinned', list.length]]), left, right };
  }

  /**
   * A SMOOTH binding for the skin pins: each pinned particle follows the blend of its `k` nearest skin
   * vertices' bones (gaussian in their distance, `sigma`) instead of its one nearest vertex, skipping skin vertices
   * `accept` refuses (the head's: a collar is carried by the neck and the shoulders). Sasha's puffer collar stands 8 cm
   * off her neck: neighbouring pins bound to a Neck2, a Head and a LeftShoulder vertex parted in the walk (pinned
   * edges 3.4x their rest). Call after pinTopBandSkinned, on the rest pose.
   *
   * THE FLOOR (`floor`): each frame the smooth target is kept out of the planes of the pin's PIN_FLOOR_K
   * nearest skin vertices within PIN_FLOOR_REACH at rest (head included) as far as it was at rest, at most the pin
   * clearance (writePinTargets: the solver's relative collision rule, for the particles collision never moves). The
   * smooth binding departs from the skin under the pin, and a pin close to the skin has no room for that: Orla's
   * turtleneck rim (about 1 cm off her neck), smoothed with her chest and shoulders, lagged the turning neck by 1-2 cm
   * and the neck came through it (her sweater's skin poke-through 1.1 % of the walk on one-vertex pins, 3.8 % smooth,
   * 1.35 % smooth with the floor). Sasha's collar (its pins 2-8 cm off) keeps its fix (pinned edges 1.6x, 4.2x on
   * one vertex each).
   * Four planes, not twelve: more of them pushed tight bands about where the shoulder skin folds (Sasha's dress band
   * 1.4 -> 1.8x its rest).
   */
  blendSkinPins(skin: SkinGrid, proxy: SkinProxy, accept: (skinVertex: number) => boolean, k = 12, sigma = 0.04, smooth = 30, reach = 0.3,
                floor = true): number {
    const n = this.skinPins.length;
    if (!n) { this.pinJoints = null; this.pinWeights = null; this.pinFloorIds = null; this.pinFloor = null; return 0; }
    const J = new Uint16Array(n * 4), W = new Float32Array(n * 4);
    const ids = new Int32Array(k), dist = new Float32Array(k), w = new Float32Array(k);
    const FK = PIN_FLOOR_K, fIds = new Int32Array(n * FK).fill(-1), fl = new Float32Array(n * FK);
    const SP = proxy.positions, SN = proxy.normals;
    let blended = 0;
    for (let i = 0; i < n; i++) {
      const p = this.skinPins[i];
      const got = kNearest(skin, p.x, p.y, p.z, k, reach, ids, dist);
      for (let c = 0; c < Math.min(FK, got); c++) {
        const v = ids[c];
        if (v < 0 || dist[c] > PIN_FLOOR_REACH) continue;
        fIds[i * FK + c] = v;
        fl[i * FK + c] = Math.min(PIN_CLEARANCE, (p.x - SP[v * 3]) * SN[v * 3] + (p.y - SP[v * 3 + 1]) * SN[v * 3 + 1] + (p.z - SP[v * 3 + 2]) * SN[v * 3 + 2]);
      }
      let sum = 0;
      for (let c = 0; c < k; c++) { w[c] = c < got && ids[c] >= 0 && accept(ids[c]) ? Math.exp(-(((dist[c] - dist[0]) / sigma) ** 2)) : 0; sum += w[c]; }
      if (sum === 0) { ids.fill(-1); ids[0] = p.skinVertex; w.fill(0); w[0] = 1; } else blended++;
      proxy.blendBinding(ids, w, J, W, i * 4);
    }
    // then the bindings are SMOOTHED over the band's own edges (`smooth` Jacobi passes, half own, half the neighbours'
    // mean): a point standing 8 cm off the neck and the shoulder alike has its nearest skin on one or the other, and two
    // neighbours 1.2 cm apart could still be bound to different bones (the k nearest are all on one side)
    if (smooth > 0) {
      let nb = 0;
      for (let q = 0; q < J.length; q++) nb = Math.max(nb, J[q] + 1);
      let D = new Float32Array(n * nb), D2 = new Float32Array(n * nb);
      for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) D[i * nb + J[i * 4 + c]] += W[i * 4 + c];
      const slot = new Int32Array(this.vertexCount).fill(-1);
      for (let i = 0; i < n; i++) slot[this.skinPins[i].vertex] = i;
      const nbrs: number[][] = Array.from({ length: n }, () => []);
      const E = this.solver.edges;
      for (let e = 0; e < E.length; e += 2) {
        const a = slot[E[e]], b = slot[E[e + 1]];
        if (a >= 0 && b >= 0) { nbrs[a].push(b); nbrs[b].push(a); }
      }
      for (let it = 0; it < smooth; it++) {
        for (let i = 0; i < n; i++) {
          const L = nbrs[i], o = i * nb;
          if (!L.length) { for (let j = 0; j < nb; j++) D2[o + j] = D[o + j]; continue; }
          for (let j = 0; j < nb; j++) {
            let m = 0;
            for (const q of L) m += D[q * nb + j];
            D2[o + j] = 0.5 * D[o + j] + 0.5 * m / L.length;
          }
        }
        const t = D; D = D2; D2 = t;
      }
      for (let i = 0; i < n; i++) {
        const row = Array.from(D.subarray(i * nb, (i + 1) * nb), (v, j) => [j, v] as [number, number]).filter((x) => x[1] > 0)
          .sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sw = row.reduce((a, x) => a + x[1], 0) || 1;
        for (let c = 0; c < 4; c++) { J[i * 4 + c] = row[c]?.[0] ?? 0; W[i * 4 + c] = row[c] ? row[c][1] / sw : 0; }
      }
    }
    this.pinJoints = J; this.pinWeights = W;
    this.pinFloorIds = floor ? fIds : null; this.pinFloor = floor ? fl : null;
    return blended;
  }

  /**
   * The shape-memory map of a fitted garment (tools/garment_fit.py `shape`): per vertex the max distance from its
   * skinned rest position and the spring weight. Each particle is bound to its nearest skin vertex at rest (call on
   * the rest pose, after the pins), so its target follows that vertex's bones. Returns how many are bound.
   *
   * SMOOTH (`proxy` given; the file's shape.bind 'smooth', library_fit.py's bound edges): each particle's
   * target follows the blend of its `k` nearest skin vertices' bones (gaussian in their distance, `sigma`, skin vertices
   * `accept` refuses left out), the blends then smoothed over the cloth's edges (`smooth` passes), as blendSkinPins
   * binds the pins. Bound one-to-one, Elena's camisole neckline band followed its own skin vertices and the free panel
   * under it did not: a fold under the band (a droop) in the walk.
   */
  setShapeMemory(maxDist: Float32Array | null, spring: Float32Array | null, skin: SkinGrid | null, reach = 0.3,
                 proxy: SkinProxy | null = null, accept: (skinVertex: number) => boolean = () => true, k = 12, sigma = 0.04, smooth = 20): number {
    this.shapeJoints = null; this.shapeWeights = null;
    if (!maxDist || !spring || !skin) { this.shapeSkin = null; this.solver.setShape(null, null); return 0; }
    const rest = this.geo.positions, n = this.vertexCount;
    const bind = new Int32Array(n);
    let bound = 0;
    for (let i = 0; i < n; i++) {
      bind[i] = skin.nearest(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], reach);
      if (bind[i] >= 0) bound++;
    }
    this.shapeSkin = bind;
    if (proxy) {
      const { J, W } = blendedBinding(skin, proxy, rest, bind, this.boundNeighbours(bind), accept, k, sigma, smooth, reach);
      this.shapeJoints = J; this.shapeWeights = W;
    }
    this.solver.setShape(maxDist, spring);
    return bound;
  }

  /** The body reference (ClothSolver.bodyRef): per particle its skin vertex (-1: none) and its position at binding. */
  private bodyRefSkin: Int32Array | null = null;
  private bodyRefRest: Float32Array | null = null;

  /**
   * THE BODY REFERENCE (ClothSolver.bodyRef, the material's damping and stiffness act on the motion relative
   * to it): every free particle's position now carried by its nearest skin vertex at rest (a sleeve, even a balloon one,
   * by its arm; a puffer standing off the chest by the chest), except that a LEG carries only a garment with a tube round
   * it (`legs`: a pant leg); a skirt, a dress or a jacket hem hanging over the thighs is carried by the nearest TRUNK
   * vertex (`limb` 0), the hips, not by whichever leg swings nearest (bound to a thigh, the jacket's hem was dragged
   * along with each stride and stretched against its trunk-carried neighbours). Call on the rest pose after the dress
   * (its positions are the reference's rest). Null skin: off. Returns how many particles a leg would have carried.
   */
  bindBodyRef(skin: SkinProxy | null, grid: SkinGrid | null, limb: Uint8Array | null, legs: boolean): number {
    if (!skin || !grid) { this.bodyRefSkin = null; this.bodyRefRest = null; this.solver.setBodyRef(false); return 0; }
    const s = this.solver, X = s.pos, n = s.count, S = skin.rest, nS = skin.count;
    const trunk: number[] = [];
    if (limb) for (let v = 0; v < nS; v++) if (limb[v] === 0) trunk.push(v);
    const bind = new Int32Array(n).fill(-1);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      if (s.invMass[i] === 0) continue;
      const x = X[i * 3], y = X[i * 3 + 1], z = X[i * 3 + 2];
      let v = grid.nearest(x, y, z, 0.5);
      if ((v < 0 || (limb && !legs && limb[v] >= 3)) && trunk.length) {
        if (v >= 0) moved++;
        let bd = Infinity;
        for (const u of trunk) {
          const dx = S[u * 3] - x, dy = S[u * 3 + 1] - y, dz = S[u * 3 + 2] - z, q = dx * dx + dy * dy + dz * dz;
          if (q < bd) { bd = q; v = u; }
        }
      }
      bind[i] = v;
    }
    this.bodyRefSkin = bind;
    this.bodyRefRest = Float32Array.from(X);
    s.setBodyRef(true);
    this.writeBodyRef(skin);
    return moved;
  }

  /** This frame's body reference: every bound particle's rest position skinned with its skin vertex's bones. */
  private writeBodyRef(skin: SkinProxy | null): void {
    const T = this.solver.bodyRef, bind = this.bodyRefSkin, R = this.bodyRefRest;
    if (!T || !bind || !R) return;
    const n = bind.length;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3, v = bind[i];
      if (skin && v >= 0) skin.skinPoint(v, R[i3], R[i3 + 1], R[i3 + 2], T, i3);
      else { T[i3] = R[i3]; T[i3 + 1] = R[i3 + 1]; T[i3 + 2] = R[i3 + 2]; }
    }
  }

  /** The skin attachment (garments/attach.ts): per attached particle four joints and weights (a blended binding). */
  private attachJoints: Uint16Array | null = null;
  private attachWeights: Float32Array | null = null;

  /**
   * Attach the particles with a finite `maxDist` to the body (one-piece garments, garments/attach.ts): each bound to the
   * blend of its `k` nearest skin vertices at rest (gaussian weights, sigma `sigma`; call on the rest pose, after the
   * pins), its target its rest position skinned with that blend. `accept` drops skin vertices a particle must not follow
   * (a trouser leg's inner wall: the OTHER thigh) unless that leaves none; `mix` blends a second binding in by `f(i)`
   * (the crotch's own skin, so the inseam's two walls do not swing 8 cm apart with the two thighs at the crotch). Null
   * clears it. Returns how many are attached.
   */
  setSkinAttachment(maxDist: Float32Array | null, spring: Float32Array | null, skin: SkinGrid | null, proxy: SkinProxy | null = null,
                    opts: { accept?: (i: number, skinVertex: number) => boolean; mix?: { vs: ArrayLike<number>; ws: ArrayLike<number>; f: (i: number) => number };
                      reach?: number; k?: number; sigma?: number; widen?: boolean; joints?: ((joint: number) => boolean) | null } = {}): number {
    if (!maxDist || !spring || !skin || !proxy) { this.attachJoints = null; this.attachWeights = null; this.solver.clearAttachments(); return 0; }
    const { accept, mix } = opts, reach = opts.reach ?? 0.12, k = opts.k ?? 8, sigma = opts.sigma ?? 0.04;
    const rest = this.geo.positions, s = this.solver;
    const v: number[] = [], m: number[] = [], sp: number[] = [];
    const ids = new Int32Array(k), dist = new Float32Array(k), w = new Float32Array(k);
    const nm = mix ? mix.vs.length : 0, mixWs = mix ? Array.from(mix.ws) : [], mixSum = mixWs.reduce((a, b) => a + b, 0) || 1;
    const allV = new Int32Array(k + nm), allW = new Float32Array(k + nm);
    if (mix) for (let c = 0; c < nm; c++) allV[k + c] = mix.vs[c];
    const J: number[] = [], W: number[] = [];
    const j4 = new Uint16Array(4), w4 = new Float32Array(4);
    const gauss = (c: number) => Math.exp(-(((dist[c] - dist[0]) / sigma) ** 2));
    let widened = 0;
    for (let i = 0; i < this.vertexCount; i++) {
      if (!(maxDist[i] < Infinity) || s.invMass[i] === 0) continue;
      if (kNearest(skin, rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], k, reach, ids, dist) === 0) continue;
      let sum = 0;
      for (let c = 0; c < k; c++) { w[c] = ids[c] >= 0 && (!accept || accept(i, ids[c])) ? gauss(c) : 0; sum += w[c]; }
      // WIDEN: none of the k nearest accepted (an arm hanging beside the waist is nearer than the trunk):
      // the k nearest ACCEPTED ones within twice the reach instead of the arm (bound to the swinging arm, the side of
      // Orla's tucked sweater had hold targets 5-14x their rest apart in the walk)
      if (sum === 0 && accept && opts.widen && kNearestAccepted(skin, rest, i, k, reach * 2, accept, ids, dist) > 0) {
        for (let c = 0; c < k; c++) { w[c] = ids[c] >= 0 ? gauss(c) : 0; sum += w[c]; }
        widened++;
      }
      if (sum === 0) for (let c = 0; c < k; c++) { w[c] = ids[c] >= 0 ? gauss(c) : 0; sum += w[c]; }
      const f = mix ? Math.min(1, Math.max(0, mix.f(i))) : 0;
      for (let c = 0; c < k; c++) { allV[c] = ids[c]; allW[c] = ((1 - f) * w[c]) / (sum || 1); }
      for (let c = 0; c < nm; c++) allW[k + c] = (f * mixWs[c]) / mixSum;
      proxy.blendBinding(allV, allW, j4, w4, 0);
      // JOINTS: only the joints `opts.joints` takes carry the particle (renormalised; kept as blended if none does)
      if (opts.joints) {
        let keep = 0;
        for (let c = 0; c < 4; c++) if (w4[c] > 0 && opts.joints(j4[c])) keep += w4[c];
        if (keep > 0) for (let c = 0; c < 4; c++) w4[c] = w4[c] > 0 && opts.joints(j4[c]) ? w4[c] / keep : 0;
      }
      v.push(i); m.push(maxDist[i]); sp.push(spring[i]);
      J.push(...j4); W.push(...w4);
    }
    this.attachJoints = Uint16Array.from(J);
    this.attachWeights = Float32Array.from(W);
    s.setAttachments(Uint32Array.from(v), Float32Array.from(m), Float32Array.from(sp));
    this.attachWidened = widened;
    return v.length;
  }
  /** The last setSkinAttachment's particles bound by the WIDEN search (none of their k nearest skin vertices accepted). */
  attachWidened = 0;

  /** Colour the cloth mesh by its shape-memory max distance (red locked ~0.6 cm, green ~3 cm, blue free 10 cm), or back to flat. */
  setShapeColours(on: boolean): void {
    const D = this.solver.shapeMaxDist;
    if (on && D) {
      const col = new Float32Array(this.vertexCount * 3);
      for (let i = 0; i < this.vertexCount; i++) {
        const t = Math.min(1, Math.max(0, 1 - D[i] / 0.10));  // 1 = locked, 0 = free
        let r: number, g: number, b: number;
        if (t < 0.5) { const u = t * 2; r = 0.2 + (0.2 - 0.2) * u; g = 0.35 + (0.9 - 0.35) * u; b = 1.0 + (0.35 - 1.0) * u; }
        else { const u = (t - 0.5) * 2; r = 0.2 + (1.0 - 0.2) * u; g = 0.9 + (0.25 - 0.9) * u; b = 0.35 + (0.2 - 0.35) * u; }
        col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
      }
      this.bufferGeometry.setAttribute('color', new BufferAttribute(col, 3));
      this.material.vertexColors = true;
      this.material.color.setHex(0xffffff);
      this.shapeColoured = true;
    } else if (this.shapeColoured) {
      this.material.vertexColors = false;
      this.shapeColoured = false;
    }
    this.material.needsUpdate = true;
  }

  get isShapeColoured(): boolean { return this.shapeColoured; }

  /** THE RIGID RING (garments/rigidRing.ts): the belt's particles, their slots in the pin targets and the fit. */
  private rigid: { vertices: number[]; ring: RigidRing; slot: Int32Array | null; slotFor: unknown;
    /** The particles within RIGID_RAMP of the ring along the cloth: their rest position, the weight of their own target. */
    near: { vertex: number; x: number; y: number; z: number; w: number }[]; nearSlot: Int32Array | null } | null = null;
  /** The last frame's ring: the largest move of a pin off its skinned target to the rigid fit (m). */
  rigidDeparture = 0;

  /**
   * A WAIST BELT IS RIGID (garments/rigidRing.ts): the listed particles (the belt's band of this garment) become pins
   * (skin pins bound like the waistband's: call after pinTopBandSkinned and before blendSkinPins), and each frame their
   * targets are replaced by the best rigid fit of those targets, so the cloth under the belt neither folds nor stretches.
   * Every OTHER pin within RIGID_RAMP of the ring along the cloth (the waistband over the belt, which follows the skin
   * smoothly) is carried by the ring's rigid motion near it, fading into its own target (smoothstep): pinned edges between
   * the ring and the waistband compressed up to 84 % (12 mm) in Sabine's walk with a hard border. Free particles near
   * the ring are left to the solver. Null / empty clears it. Returns the particles in the ring.
   */
  setRigidRing(vertices: number[] | null, skin: SkinGrid | null, reach = 0.3): number {
    this.rigid = null;
    this.rigidDeparture = 0;
    if (!vertices?.length || !skin) return 0;
    const pos = this.solver.pos, pinned = new Set([...this.pins.map((p) => p.vertex), ...this.skinPins.map((p) => p.vertex)]);
    const add: Garment['skinPins'] = [];
    for (const i of vertices) {
      if (pinned.has(i)) continue;
      const v = skin.nearest(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], reach);
      if (v < 0) continue;
      add.push({ vertex: i, skinVertex: v, x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2] });
    }
    this.skinPins = [...this.skinPins, ...add];
    this.pinJoints = null; this.pinWeights = null; this.pinFloorIds = null; this.pinFloor = null;
    this.solver.setBonePinVertices(Uint32Array.from([...this.pins.map((p) => p.vertex), ...this.skinPins.map((p) => p.vertex)]));
    const kept = vertices.filter((i) => this.solver.invMass[i] === 0);
    const rest: number[] = [];
    for (const i of kept) rest.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const d = clothDistance(pos, this.solver.edges, kept, RIGID_RAMP), near: { vertex: number; x: number; y: number; z: number; w: number }[] = [];
    for (let i = 0; i < d.length; i++) {
      if (!(d[i] > 0 && d[i] < RIGID_RAMP)) continue;
      const u = d[i] / RIGID_RAMP;
      near.push({ vertex: i, x: pos[i * 3], y: pos[i * 3 + 1], z: pos[i * 3 + 2], w: u * u * (3 - 2 * u) });
    }
    this.rigid = { vertices: kept, ring: new RigidRing(rest), slot: null, slotFor: null, near, nearSlot: null };
    return kept.length;
  }

  get rigidVertices(): readonly number[] { return this.rigid?.vertices ?? []; }

  /** Replace the ring's pin targets by their rigid fit (writePinTargets' last step). */
  private writeRigidTargets(): void {
    const r = this.rigid;
    if (!r) return;
    if (r.slotFor !== this.skinPins) {         // the pin list was rebuilt (dress adds the deep skin pins): re-find the slots
      const at = new Map<number, number>();
      this.pins.forEach((p, k) => at.set(p.vertex, k));
      this.skinPins.forEach((p, k) => at.set(p.vertex, this.pins.length + k));
      r.slot = Int32Array.from(r.vertices, (i) => at.get(i) ?? -1);
      r.nearSlot = Int32Array.from(r.near, (p) => at.get(p.vertex) ?? -1);
      r.slotFor = this.skinPins;
      if (r.slot.some((s) => s < 0)) { this.rigid = null; return; }
    }
    const T = this.solver.pinTargets;
    this.rigidDeparture = r.ring.fitInPlace(T, r.slot!);
    const S = r.nearSlot!, c = _rigidTmp;
    for (let k = 0; k < r.near.length; k++) {
      if (S[k] < 0) continue;            // a free particle: the solver's
      const p = r.near[k], o = S[k] * 3;
      r.ring.carry(p.x, p.y, p.z, c, 0);
      T[o] = c[0] + p.w * (T[o] - c[0]); T[o + 1] = c[1] + p.w * (T[o + 1] - c[1]); T[o + 2] = c[2] + p.w * (T[o + 2] - c[2]);
    }
  }

  /** Move every pinned vertex with its bone (and every skin pin with its skin vertex); once per frame before stepping. */
  writePinTargets(body: Body, skin: SkinProxy | null = null): void {
    this.writeShapeTargets(skin);
    this.writeAttachTargets(skin);
    this.writeBodyRef(skin);
    const t = this.solver.pinTargets;
    for (let i = 0; i < this.pins.length; i++) {
      const p = this.pins[i];
      const m = body.getBoneMatrixWorld(p.bone);
      if (!m) continue;
      _v.fromArray(p.local).applyMatrix4(m);
      t[i * 3] = _v.x; t[i * 3 + 1] = _v.y; t[i * 3 + 2] = _v.z;
    }
    const base = this.pins.length;
    for (let i = 0; i < this.skinPins.length; i++) {
      const p = this.skinPins[i];
      if (skin && this.pinJoints && this.pinWeights) {
        const o = (base + i) * 3;
        skin.skinPointWith(this.pinJoints, this.pinWeights, i * 4, p.x, p.y, p.z, t, o);
        // THE FLOOR (blendSkinPins): no deeper over the planes of its nearest skin vertices than at rest (capped at the pin clearance)
        const fIds = this.pinFloorIds, fl = this.pinFloor;
        if (fIds && fl) {
          const SP = skin.positions, SN = skin.normals;
          for (let c = i * PIN_FLOOR_K; c < (i + 1) * PIN_FLOOR_K; c++) {
            const v = fIds[c];
            if (v < 0) continue;
            const v3 = v * 3;
            const d = (t[o] - SP[v3]) * SN[v3] + (t[o + 1] - SP[v3 + 1]) * SN[v3 + 1] + (t[o + 2] - SP[v3 + 2]) * SN[v3 + 2];
            if (d < fl[c]) { const e = fl[c] - d; t[o] += SN[v3] * e; t[o + 1] += SN[v3 + 1] * e; t[o + 2] += SN[v3 + 2] * e; }
          }
        }
      } else if (skin) skin.skinPoint(p.skinVertex, p.x, p.y, p.z, t, (base + i) * 3);
      else { t[(base + i) * 3] = p.x; t[(base + i) * 3 + 1] = p.y; t[(base + i) * 3 + 2] = p.z; }
    }
    this.writeRigidTargets();
  }

  /** The skin attachment's targets for this frame: each attached particle's rest position skinned with its skin vertex. */
  private writeAttachTargets(skin: SkinProxy | null): void {
    const J = this.attachJoints, W = this.attachWeights, s = this.solver, V = s.attachVertex, T = s.attachTarget;
    if (!J || !W || !V.length) return;
    const rest = this.geo.positions;
    for (let k = 0; k < V.length; k++) {
      const i3 = V[k] * 3;
      if (skin) skin.skinPointWith(J, W, k * 4, rest[i3], rest[i3 + 1], rest[i3 + 2], T, k * 3);
      else { T[k * 3] = rest[i3]; T[k * 3 + 1] = rest[i3 + 1]; T[k * 3 + 2] = rest[i3 + 2]; }
    }
  }

  /** The shape-memory targets for this frame: every particle's rest position skinned with its skin vertex's bones. */
  private writeShapeTargets(skin: SkinProxy | null): void {
    const T = this.solver.shapeTarget, bind = this.shapeSkin, J = this.shapeJoints, W = this.shapeWeights;
    if (!T || !bind) return;
    const rest = this.geo.positions, n = this.vertexCount;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3, v = bind[i];
      if (skin && v >= 0 && J && W) skin.skinPointWith(J, W, i * 4, rest[i3], rest[i3 + 1], rest[i3 + 2], T, i3);
      else if (skin && v >= 0) skin.skinPoint(v, rest[i3], rest[i3 + 1], rest[i3 + 2], T, i3);
      else { T[i3] = rest[i3]; T[i3 + 1] = rest[i3 + 1]; T[i3 + 2] = rest[i3 + 2]; }
    }
  }

  /**
   * Back to the rest shape. The pins are kept as they are: their offsets live in bone
   * local frames, so they stay correct whatever the body is doing, and re-capturing
   * them here would throw away the clearance pinByProximity worked out.
   */
  reset(): void {
    this.solver.reset();
  }

  /**
   * The dressing relaxation: body frozen, strong push-out, then the clip may run. It
   * collides with whatever the clip will collide with — the posed skin when
   * params.collision is 'mesh' and a skin is given, the capsules otherwise.
   */
  dress(body: Body, caps: Capsule[], params: SolverParams, substeps = 60, skin: SkinGrid | null = null,
        relative = false, tethers = false, tetherSlack = 1.0, skinInside: { proxy: SkinProxy; depth: number; freeBelowY?: number } | null = null,
  ): { restSkin: number; deeper: number; tethers: number; skinPins: number } {
    if (params.collision === 'mesh' && skin) {
      this.solver.setSkin(skin, DRESS_REACH);
    } else {
      this.solver.setSkin(null, 0);
      this.solver.setCapsules(caps, DRESS_REACH);
    }
    this.writePinTargets(body, skinInside?.proxy ?? null);
    // a garment built on the character: its captured positions are the truth, so every particle keeps the
    // distance it has at rest (relative collision) and the dressing's fat push-out is off
    let rest = { skin: 0, deeper: 0, layer: 0 };
    let skinPins = 0;
    if (relative) {
      rest = this.solver.captureRestDistances(params.thickness + params.skinOffset, REST_MARGIN);
      if (skinInside) { skinPins = this.setSkinPins(skinInside.depth, skinInside.freeBelowY); this.writePinTargets(body, skinInside.proxy); }
    } else this.solver.clearRestDistances();
    const n = tethers ? this.solver.buildTethers(tetherSlack) : (this.solver.clearTethers(), 0);
    this.solver.dress(params, substeps, relative ? 0 : 3);
    this.syncMesh();
    return { restSkin: rest.skin, deeper: rest.deeper, tethers: n, skinPins };
  }

  /** Per particle its cloth-edge neighbours that are bound too (bind >= 0). */
  private boundNeighbours(bind: Int32Array): number[][] {
    const nbrs: number[][] = Array.from({ length: bind.length }, () => []);
    const E = this.solver.edges;
    for (let e = 0; e < E.length; e += 2) {
      const a = E[e], b = E[e + 1];
      if (bind[a] >= 0 && bind[b] >= 0) { nbrs[a].push(b); nbrs[b].push(a); }
    }
    return nbrs;
  }

  /** The SKINNED garment's binding (bindSkinned), null when the garment is simulated. */
  private skinnedJoints: Uint16Array | null = null;
  private skinnedWeights: Float32Array | null = null;
  get skinned(): boolean { return this.skinnedJoints !== null; }

  /**
   * A SKIN-TIGHT GARMENT IS SKINNED, NOT SIMULATED (a skin-tight cami gets no cloth sim; the
   * file's `skinned`): every vertex's REST position carried by the body's bones through weights transferred
   * from the skin round it (blendedBinding: its `k` nearest skin vertices within `sigma`, smoothed `smooth` passes over
   * the cloth), each frame by writeSkinned instead of a solve. Small `k` / `sigma` and few passes follow the body's own
   * weights closely (where the arm meets the torso the skin bends with them); call on the rest pose. Null: simulated.
   */
  bindSkinned(skin: SkinGrid | null, proxy: SkinProxy | null, accept: (skinVertex: number) => boolean = () => true,
              k = 6, sigma = 0.015, smooth = 2, reach = 0.3): number {
    this.skinnedJoints = null; this.skinnedWeights = null;
    if (!skin || !proxy) return 0;
    const rest = this.geo.positions, n = this.vertexCount;
    const bind = new Int32Array(n);
    let bound = 0;
    for (let i = 0; i < n; i++) { bind[i] = skin.nearest(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], reach); if (bind[i] >= 0) bound++; }
    const { J, W } = blendedBinding(skin, proxy, rest, bind, this.boundNeighbours(bind), accept, k, sigma, smooth, reach);
    for (let i = 0; i < n; i++) if (bind[i] < 0) { J[i * 4] = 0; W[i * 4] = 0; }
    this.skinnedJoints = J; this.skinnedWeights = W;
    return bound;
  }

  /** The skinned garment's frame: the rest positions skinned into the particles (no velocity), the mesh synced. */
  writeSkinned(proxy: SkinProxy): void {
    const J = this.skinnedJoints, W = this.skinnedWeights;
    if (!J || !W) return;
    const rest = this.geo.positions, s = this.solver, pos = s.pos, prev = s.prev, n = this.vertexCount;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      if (W[i * 4] + W[i * 4 + 1] + W[i * 4 + 2] + W[i * 4 + 3] > 0) proxy.skinPointWith(J, W, i * 4, rest[i3], rest[i3 + 1], rest[i3 + 2], pos, i3);
      else { pos[i3] = rest[i3]; pos[i3 + 1] = rest[i3 + 1]; pos[i3 + 2] = rest[i3 + 2]; }
      prev[i3] = pos[i3]; prev[i3 + 1] = pos[i3 + 1]; prev[i3 + 2] = pos[i3 + 2];
    }
    s.vel.fill(0);
    this.syncMesh();
  }

  /**
   * Bind every vertex to its nearest skin vertex in the REST pose (call on the rest pose, as for the shape memory),
   * for the "Sim blend" slider: at 0 the cloth is carried by the body's bones the way skinning would carry it.
   */
  bindDisplaySkin(skin: SkinGrid | null, reach = 0.3): void {
    if (!skin) { this.displaySkin = null; return; }
    const rest = this.geo.positions, n = this.vertexCount;
    const bind = new Int32Array(n);
    for (let i = 0; i < n; i++) bind[i] = skin.nearest(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], reach);
    this.displaySkin = bind;
    if (!this.displayBuf || this.displayBuf.length !== n * 3) this.displayBuf = new Float32Array(n * 3);
  }

  /**
   * The positions the gaussians are drawn on (a slider blends between the skinned-only and the
   * simulated clothing splat). t = 1: the simulation as it is. t = 0: every vertex's rest position skinned with its
   * nearest skin vertex's bones, i.e. the cloth moving rigidly with the body, as skinning does. In between, a straight
   * blend of the two per vertex, so the gaussians move smoothly from one to the other (no cross-fade of two images).
   * The simulation itself is untouched and keeps running at full strength underneath.
   */
  blendedPositions(sim: Float32Array, t: number, skin: SkinProxy | null): Float32Array {
    const bind = this.displaySkin, out = this.displayBuf;
    if (t >= 0.999 || !bind || !out || !skin) return sim;
    const rest = this.geo.positions, n = this.vertexCount;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3, v = bind[i];
      if (v < 0) { out[i3] = sim[i3]; out[i3 + 1] = sim[i3 + 1]; out[i3 + 2] = sim[i3 + 2]; continue; }
      skin.skinPoint(v, rest[i3], rest[i3 + 1], rest[i3 + 2], out, i3);
      out[i3] += t * (sim[i3] - out[i3]);
      out[i3 + 1] += t * (sim[i3 + 1] - out[i3 + 1]);
      out[i3 + 2] += t * (sim[i3 + 2] - out[i3 + 2]);
    }
    return out;
  }

  /**
   * Draw the cloth mesh at other positions than the solver's (the Shape memory blend), without touching the solver.
   * Call AFTER anything that reads `normals` for the simulation (the layer surfaces): this overwrites the draw buffer.
   */
  drawAt(pos: Float32Array): void {
    (this.positionAttr.array as Float32Array).set(pos);
    this.positionAttr.needsUpdate = true;
    this.bufferGeometry.computeVertexNormals();
  }

  /** Copy solver positions into the draw buffer and rebuild normals. */
  syncMesh(): void {
    (this.positionAttr.array as Float32Array).set(this.solver.pos);
    this.positionAttr.needsUpdate = true;
    this.bufferGeometry.computeVertexNormals();
  }

  /** The draw buffer's vertex normals as of the last syncMesh() (winding-dependent: see ClothSurface.orient). */
  get normals(): ArrayLike<number> {
    return this.bufferGeometry.getAttribute('normal').array as Float32Array;
  }

  setWireframe(on: boolean): void { this.material.wireframe = on; }
  setColour(hex: number): void { this.material.color.setHex(hex); }
  setVisible(v: boolean): void { this.mesh.visible = v; }

  dispose(): void {
    this.bufferGeometry.dispose();
    this.material.dispose();
  }
}
