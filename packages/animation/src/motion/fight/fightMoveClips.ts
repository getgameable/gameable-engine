// Moves played from motion clips. A clip is re-timed so its moment of impact (found in the clip: the
// frame its fist or foot is furthest forward) lands on the move's first hitting frame, holds there
// while the move can hit, and plays out over the recovery. A clip that strikes with the other side
// than the move says is mirrored. Hit reactions are clips too, added on top of the fighter's stance.
import { Quaternion, Vector3 } from 'three/webgpu';
import type { Body } from './fightBody';
import { sampleClip, sharedClip, type Clip } from './fightClips';
import { Mirror, ModelPose, Pose, fk } from './fightPose';
import type { FightTake } from './fightPack';

/** what a move's clip needs of the move: its id, the limb it strikes with, the take it plays and the part of it */
export interface MoveClipLike {
  id: string;
  limb: string;
  clip?: FightTake;
}

export interface ClipInfo {
  clip: Clip;
  /** the clip frame of impact */
  contact: number;
  /** the clip strikes with the other side: mirror it */
  flip: boolean;
}

const cache = new Map<string, ClipInfo | null>();
const scratch = new WeakMap<Body, { pose: Pose; model: ModelPose; mirror: Mirror }>();

function tools(body: Body) {
  let t = scratch.get(body);
  if (!t) {
    t = { pose: new Pose(body.n), model: new ModelPose(body.n), mirror: new Mirror(body) };
    scratch.set(body, t);
  }
  return t;
}

export function mirrorOf(body: Body): Mirror {
  return tools(body).mirror;
}

/** what a move's clip is, where its impact is, and whether it is the other side's */
export function clipInfo(body: Body, m: MoveClipLike): ClipInfo | null {
  if (!m.clip) return null;
  const key = `${String(body.names.length)}:${m.id}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const clip = sharedClip(m.clip.name);
  if (!clip) return null; // not loaded yet: the key poses play
  const { pose, model } = tools(body);
  const j = body.j;
  const hand = m.limb[1] === 'h';
  // the part that lands: the fist, the elbow, the knee, the toes
  const k = m.limb[1];
  const ends = hand
    ? [j.LeftHand, j.RightHand]
    : k === 'e'
      ? [j.LeftForeArm, j.RightForeArm]
      : k === 'k'
        ? [j.LeftShin, j.RightShin]
        : [j.LeftToeEnd, j.RightToeEnd];
  const from = m.clip.from ?? 0;
  const to = m.clip.to ?? clip.frames - 1;
  const best = [-1e9, -1e9];
  const at = [from, from];
  for (let f = from; f <= to; f++) {
    sampleClip(body, clip, f / clip.fps, pose);
    fk(body, pose, model);
    for (let k = 0; k < 2; k++) {
      const z = model.pos[ends[k]].z - model.pos[j.Hips].z;
      if (z > best[k]) {
        best[k] = z;
        at[k] = f;
      }
    }
  }
  const striking = best[0] >= best[1] ? 'l' : 'r';
  const info: ClipInfo = {
    clip,
    contact: m.clip.contact ?? (striking === 'l' ? at[0] : at[1]),
    flip: striking !== m.limb[0],
  };
  cache.set(key, info);
  return info;
}

/**
 * The clip frame for a move's frame f: the wind-up runs from the clip's start to its impact by the
 * first hitting frame, holds the impact while it can hit, then plays out over the recovery (quick at first).
 */
export function clipFrame(
  info: ClipInfo,
  m: MoveClipLike,
  f: number,
  startup: number,
  activeEnd: number,
  total: number,
): number {
  const from = m.clip?.from ?? 0;
  const to = m.clip?.to ?? info.clip.frames - 1;
  if (f <= startup) return from + (info.contact - from) * (f / Math.max(1, startup));
  if (f <= activeEnd)
    return info.contact + 0.6 * ((f - startup) / Math.max(1, activeEnd - startup));
  // the recovery fast out of the strike, settling into the guard (a fist comes back first, then rests)
  const u = Math.min(1, (f - activeEnd) / Math.max(1, total - activeEnd));
  return info.contact + 0.6 + (to - info.contact - 0.6) * (1 - (1 - u) * (1 - u));
}

/** the move's clip at frame f into out (mirrored as the move and the fighter need) */
export function sampleMove(
  body: Body,
  info: ClipInfo,
  clipF: number,
  mirrored: boolean,
  out: Pose,
  m?: MoveClipLike,
): Pose {
  sampleClip(body, info.clip, clipF / info.clip.fps, out);
  // a clip that steps in: only part of the step, so its reach stays the move's
  const keep = m?.clip?.step ?? 1;
  if (keep !== 1) {
    const r = info.clip.root;
    const s = body.hipsY / info.clip.restHipsY;
    out.hips.x = r[0] * s + (out.hips.x - r[0] * s) * keep;
    out.hips.z = r[2] * s + (out.hips.z - r[2] * s) * keep;
  }
  // a clip that leaps: only part of its rise (and of its drop on landing), so it stays in the fight
  const lift = m?.clip?.lift ?? 1;
  if (lift !== 1) out.hips.y = body.hipsY + (out.hips.y - body.hipsY) * lift;
  // a clip that turns the body further than the move should: only part of its turn about the vertical, from its
  // first frame (the whole body turns with the hips; the legs and the strike follow their aims)
  const turn = m?.clip?.turn ?? 1;
  if (turn !== 1) {
    const q = out.local[body.j.Hips];
    if (turnPose.local.length !== body.n) turnPose = new Pose(body.n);
    const first = sampleClip(body, info.clip, 0, turnPose).local[body.j.Hips];
    const delta = yawOf(q) - yawOf(first);
    const d = Math.atan2(Math.sin(delta), Math.cos(delta));
    _t.setFromAxisAngle(UP, (turn - 1) * d);
    q.premultiply(_t);
  }
  if (info.flip !== mirrored) tools(body).mirror.apply(out, out);
  return out;
}

const _a = new Quaternion();
const _id = new Quaternion();
const _t = new Quaternion();
const UP = new Vector3(0, 1, 0);
let turnPose = new Pose(0);
/** a rotation's turn about the vertical (its twist about +y) */
function yawOf(q: Quaternion): number {
  return 2 * Math.atan2(q.y, q.w);
}

const _h = new Quaternion();
/** of the hips' own turn in a reaction, the share the pelvis takes (the rest goes to the spine above it) */
const PELVIS_SHARE = 0.25;

/**
 * A hit reaction clip added on top of a pose: each joint above the belt turned by how far the clip
 * is from its last frame (where the body has settled back), times weight. A hit clip starts at the
 * impact, so the reaction is full on the first frame and settles to nothing. The legs keep the pose
 * under them (a blow to the head never bends a knee): most of the clip's turn of the hips goes to the
 * spine, and the hips move only a little of the clip's way.
 */
export class Reaction {
  private readonly first: Pose;
  private readonly now: Pose;
  /** the joints of the legs, thigh down */
  private readonly leg: boolean[];

  constructor(readonly body: Body) {
    this.first = new Pose(body.n);
    this.now = new Pose(body.n);
    const j = body.j;
    this.leg = Array.from({ length: body.n }, (_, i) => {
      for (let k = i; k >= 0; k = body.parent[k])
        if (k === j.LeftLeg || k === j.RightLeg) return true;
      return false;
    });
  }

  addTo(pose: Pose, clip: Clip, t: number, weight: number, mirrored: boolean): void {
    const b = this.body;
    sampleClip(b, clip, clip.duration, this.first);
    sampleClip(b, clip, t, this.now);
    if (mirrored) {
      const m = mirrorOf(b);
      m.apply(this.first, this.first);
      m.apply(this.now, this.now);
    }
    const j = b.j;
    for (let i = 0; i < b.n; i++) {
      if (this.leg[i]) continue;
      // delta = inverse(first) * now, scaled by weight
      _a.copy(this.first.local[i]).invert().multiply(this.now.local[i]);
      if (weight < 1) _a.slerpQuaternions(_id, _a, weight);
      if (i === j.Hips) {
        // the pelvis a quarter of the way; the spine above it the rest (the chest ends where the clip has it)
        _h.slerpQuaternions(_id, _a, PELVIS_SHARE);
        pose.local[i].multiply(_h);
        pose.local[j.Spine1].premultiply(_h.invert().multiply(_a));
      } else pose.local[i].multiply(_a);
    }
    // the clip's step of the hips, only a little of it: the feet stay planted under them
    pose.hips.x += (this.now.hips.x - this.first.hips.x) * weight * 0.3;
    pose.hips.y += Math.max(
      -0.04,
      Math.min(0.02, (this.now.hips.y - this.first.hips.y) * weight * 0.5),
    );
    pose.hips.z += (this.now.hips.z - this.first.hips.z) * weight * 0.3;
  }
}
