// A move's motion: key poses at frames (60 a second). Each key says only what differs from the
// base pose (the stance, or the crouch); between keys the numbers ease. The easing named on a key
// is the way INTO it: 'snap' for the strike (fast out, settles on the contact pose), 'smooth' for
// the recovery.
import { PARAM_KEYS, type Params, type PartialParams } from './fightPose';

export type Ease = 'lin' | 'snap' | 'smooth' | 'in' | 'hold';
export interface Key {
  f: number;
  p: PartialParams;
  e?: Ease;
}
export type Track = readonly Key[];

export function ease(e: Ease | undefined, t: number): number {
  switch (e) {
    case 'snap':
      return 1 - (1 - t) * (1 - t) * (1 - t);
    case 'in':
      return t * t;
    case 'hold':
      return t < 1 ? 0 : 1;
    case 'lin':
      return t;
    default:
      return t * t * (3 - 2 * t);
  }
}

/** out = the track at frame f over base; speed stretches the key times (1 = as written) */
export function evalTrack(track: Track, f: number, base: Params, out: Params, speed = 1): Params {
  const n = track.length;
  if (n === 0) {
    for (const k of PARAM_KEYS) out[k] = base[k];
    return out;
  }
  let i = 0;
  while (i < n - 1 && track[i + 1].f * speed <= f) i++;
  const a = track[i];
  const b = i < n - 1 ? track[i + 1] : a;
  const fa = a.f * speed;
  const fb = b.f * speed;
  const t = b === a || f <= fa ? (f < fa ? 0 : 1) : ease(b.e, Math.min(1, (f - fa) / (fb - fa)));
  const before = f < fa && i === 0;
  for (const k of PARAM_KEYS) {
    const va = a.p[k] ?? base[k];
    const vb = b.p[k] ?? base[k];
    out[k] = before ? va : va + (vb - va) * (b === a ? 0 : t);
  }
  return out;
}

export function lastFrame(track: Track): number {
  return track.length ? track[track.length - 1].f : 0;
}
