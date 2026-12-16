/**
 * Contact on the fight line (Fight Lab's geometry, moved into the engine with the fight kit's script door): every
 * hit area is a segment with a radius in the plane of the fight (x along the line, y up); depth is ignored but for
 * how far apart off the line two areas may be and still meet, as in every 2D fighter. The fight driver builds a
 * fighter's hurt areas (the head, the trunk, the arms, the legs) and its strike's areas (the striking part and the
 * path it swept since the last step) from its posed joints; the bridge tests one fighter's strike against the
 * other's body and says where they met.
 */

/** A capsule in the plane of the fight. */
export interface FightCap {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
  /** what part of the body (hurt areas): 0 head, 1 body, 2 legs */
  zone: number;
  /** how far off the fight's line (0 on it): two areas further apart than FIGHT_DEPTH_REACH never touch */
  z: number;
  /** the ends' own z, and the floor x that goes with z: so the shape can be seen along another line (a rumble's) */
  az: number;
  bz: number;
  ox: number;
}

/** how far apart off the line (m) a strike and a body can be and still meet: a body's thickness and a little */
export const FIGHT_DEPTH_REACH = 0.45;

/**
 * A capsule.
 *
 * @param ax One end, along the line and up.
 * @param ay One end, along the line and up.
 * @param bx The other end.
 * @param by The other end.
 * @param r Its radius, metres.
 * @param zone The part of the body it is (0 head, 1 body, 2 legs).
 * @param z How far off the line.
 * @param az The ends' own z.
 * @param bz The ends' own z.
 * @param ox The floor x that goes with z.
 * @returns The capsule.
 */
export function fightCap(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  zone = 1,
  z = 0,
  az = z,
  bz = z,
  ox = (ax + bx) / 2,
): FightCap {
  return { ax, ay, bx, by, r, zone, z, az, bz, ox };
}

/**
 * Set a capsule in place (no allocation).
 *
 * @param c The capsule to fill.
 * @param ax One end, along the line and up.
 * @param ay One end, along the line and up.
 * @param bx The other end.
 * @param by The other end.
 * @param r Its radius, metres.
 * @param zone The part of the body it is.
 * @param z How far off the line.
 * @param az The ends' own z.
 * @param bz The ends' own z.
 * @param ox The floor x that goes with z.
 * @returns The same capsule.
 */
export function setFightCap(
  c: FightCap,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  zone: number,
  z: number,
  az: number,
  bz: number,
  ox: number,
): FightCap {
  c.ax = ax;
  c.ay = ay;
  c.bx = bx;
  c.by = by;
  c.r = r;
  c.zone = zone;
  c.z = z;
  c.az = az;
  c.bz = bz;
  c.ox = ox;
  return c;
}

const _ta = fightCap(0, 0, 0, 0, 0);
const _tb = fightCap(0, 0, 0, 0, 0);

/** a shape seen along a line turned `t` off the floor's: x along it, z across it */
function along(c: FightCap, t: number, out: FightCap): FightCap {
  const k = Math.cos(t);
  const s = Math.sin(t);
  out.ax = c.ax * k - c.az * s;
  out.bx = c.bx * k - c.bz * s;
  out.ay = c.ay;
  out.by = c.by;
  out.r = c.r;
  out.z = c.ox * s + c.z * k;
  return out;
}

/**
 * Whether a strike meets a body, seen along the striker's own line, turned `t` off the floor's (one on one every
 * line is the floor's, and this is `fightTouch`).
 *
 * @param a The strike's area.
 * @param b The body's area.
 * @param t The striker's line's turn, radians.
 * @param at Out: the point they meet, on the floor's own x.
 * @returns True when they touch.
 */
export function fightTouchIn(a: FightCap, b: FightCap, t: number, at?: { x: number; y: number }): boolean {
  if (t === 0) return fightTouch(a, b, at);
  const A = along(a, t, _ta);
  const B = along(b, t, _tb);
  if (!fightTouch(A, B, at)) return false;
  if (at) at.x = at.x * Math.cos(t) + A.z * Math.sin(t);
  return true;
}

/**
 * Squared distance between segments p1q1 and p2q2, and the closest points' midpoint.
 *
 * @param p1x Segment one.
 * @param p1y Segment one.
 * @param q1x Segment one.
 * @param q1y Segment one.
 * @param p2x Segment two.
 * @param p2y Segment two.
 * @param q2x Segment two.
 * @param q2y Segment two.
 * @param out The squared distance and the midpoint.
 * @returns Nothing.
 */
export function fightSegSeg(
  p1x: number,
  p1y: number,
  q1x: number,
  q1y: number,
  p2x: number,
  p2y: number,
  q2x: number,
  q2y: number,
  out: { d2: number; x: number; y: number },
): void {
  const d1x = q1x - p1x;
  const d1y = q1y - p1y;
  const d2x = q2x - p2x;
  const d2y = q2y - p2y;
  const rx = p1x - p2x;
  const ry = p1y - p2y;
  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) {
    s = t = 0;
  } else if (a <= 1e-9) {
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-9) {
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y;
      const den = a * e - b * b;
      s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const c1x = p1x + d1x * s;
  const c1y = p1y + d1y * s;
  const c2x = p2x + d2x * t;
  const c2y = p2y + d2y * t;
  out.d2 = (c1x - c2x) * (c1x - c2x) + (c1y - c2y) * (c1y - c2y);
  out.x = (c1x + c2x) / 2;
  out.y = (c1y + c2y) / 2;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

const _o = { d2: 0, x: 0, y: 0 };

/**
 * Do two capsules touch? (and where)
 *
 * @param a One capsule.
 * @param b The other.
 * @param at Out: where they meet.
 * @returns True when they touch.
 */
export function fightTouch(a: FightCap, b: FightCap, at?: { x: number; y: number }): boolean {
  if (Math.abs(a.z - b.z) > FIGHT_DEPTH_REACH) return false;
  fightSegSeg(a.ax, a.ay, a.bx, a.by, b.ax, b.ay, b.bx, b.by, _o);
  const r = a.r + b.r;
  if (_o.d2 > r * r) return false;
  if (at) {
    at.x = _o.x;
    at.y = _o.y;
  }
  return true;
}
