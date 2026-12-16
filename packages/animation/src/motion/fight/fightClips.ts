/**
 * fightClips — the fight pack's takes as clips on a fighter's body (moved from Fight Lab
 * unchanged): a clip sampled at a time onto a body (its rotations as they are, its hips scaled to the body's own
 * height), the clips a fight shares (the pack's, once loaded), and the pack's takes read as clips (a take says which
 * joints it animates; the rest carry the packer's still track and are left out, so the body keeps its own rest).
 */
import { Quaternion } from 'three/webgpu';

import type { MotionSetSource, MotionTakeSource } from '../motionData';
import type { Body } from './fightBody';
import type { Pose } from './fightPose';

export class Clip {
  readonly duration: number;
  constructor(
    readonly name: string,
    readonly fps: number,
    readonly frames: number,
    readonly loop: boolean,
    readonly root: Float32Array,
    readonly bones: Map<string, Float32Array>,
    readonly restHipsY: number,
    /** the pack's tags for the take: where it came from (shared, mixamo, getup, strikes) */
    readonly tags: readonly string[] = [],
  ) {
    this.duration = (frames - 1) / fps;
  }
}

export class ClipLibrary {
  readonly clips = new Map<string, Clip>();
  get(name: string): Clip {
    const c = this.clips.get(name);
    if (!c) throw new Error(`no clip ${name}`);
    return c;
  }
}

const _a = new Quaternion();
const _b = new Quaternion();

/** the clip at time t (seconds) onto this body: rotations as they are, the hips moved to its height */
export function sampleClip(body: Body, clip: Clip, t: number, out: Pose): Pose {
  let f = t * clip.fps;
  const last = clip.frames - 1;
  if (clip.loop) f = ((f % last) + last) % last;
  else f = Math.min(Math.max(f, 0), last);
  const f0 = Math.floor(f);
  const f1 = Math.min(f0 + 1, last);
  const w = f - f0;
  for (let i = 0; i < body.n; i++) {
    const track = clip.bones.get(body.names[i]);
    if (!track) {
      out.local[i].copy(body.restLocalRot[i]);
      continue;
    }
    _a.fromArray(track, f0 * 4);
    _b.fromArray(track, f1 * 4);
    out.local[i].slerpQuaternions(_a, _b, w);
  }
  const s = body.hipsY / clip.restHipsY;
  const r = clip.root;
  out.hips.set(
    (r[f0 * 3] * (1 - w) + r[f1 * 3] * w) * s,
    (r[f0 * 3 + 1] * (1 - w) + r[f1 * 3 + 1] * w) * s,
    (r[f0 * 3 + 2] * (1 - w) + r[f1 * 3 + 2] * w) * s,
  );
  return out;
}

// ---------------------------------------------------------------- the clips every fighter can use
let shared: ClipLibrary | null = null;

/** the pack's clips, once loaded (a move without its clip plays its key poses, where it has them) */
export function setSharedClips(lib: ClipLibrary | null): void {
  shared = lib;
}

export function sharedClip(name: string): Clip | null {
  return shared?.clips.get(name) ?? null;
}

/** a take's own words beside the engine's: the hips' rest height it was read at, whether it loops, the joints it animates */
type FightTake = MotionTakeSource & {
  restHipsY?: number;
  loop?: boolean;
  animated?: string[];
  tags?: string[];
};

/**
 * The takes of a motion set as clips. A take says which joints it animates (`animated`); the others carry a still
 * filler the set's packer needs and are left out here, so the body keeps its own rest for them.
 */
export function clipsFromSet(set: MotionSetSource): ClipLibrary {
  const lib = new ClipLibrary();
  for (const take of set.takes as FightTake[]) {
    const bones = new Map<string, Float32Array>();
    const names = take.animated ?? Object.keys(take.bones);
    for (const k of names) {
      if (k in take.bones) bones.set(k, Float32Array.from(take.bones[k]));
    }
    lib.clips.set(
      take.name,
      new Clip(
        take.name,
        take.fps,
        take.frames,
        take.loop === true,
        Float32Array.from(take.root),
        bones,
        take.restHipsY ?? 1,
        take.tags ?? [],
      ),
    );
  }
  return lib;
}
