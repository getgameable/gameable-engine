/**
 * A tap on the floor once the content stands in the room: the rule and its geometry, with no DOM and no session,
 * so a test can state it. On a phone the tap is a finger on the screen, the spot the ring shows (the hit test on the
 * phone's own ray); in a headset it is the trigger, the spot where the controller's ray meets the real floor.
 *
 * The rule (the room view and the table view alike):
 *
 * | The content is | The tap is | What happens |
 * | --- | --- | --- |
 * | not placed yet | anywhere | it is placed where the ring shows (as before) |
 * | placed | on a character | nothing (`press` took it: a character tapped is chosen, not moved) |
 * | placed, a game listens for the floor | on the floor | the game is told (`floor`): it sends the character walking there |
 * | placed, nobody listens | on the floor | it is placed again (as before: a game without the rule is unchanged) |
 */
import type { Vec3 } from './views.js';

/** What a tap does. */
export type TapAction = 'nothing' | 'place' | 'send';

/** The facts a tap is decided on. */
export interface TapFacts {
  /** The content stands somewhere already (a phone: a tap placed it; a headset: always). */
  placed: boolean;
  /** The ring shows a floor spot this frame. */
  hitFresh: boolean;
  /** A game listens for `floor` (the visit page's walk rule does). */
  listening: boolean;
  /** The tap's own ray passes through a character (`press` was taken). */
  onCharacter: boolean;
}

/**
 * Decide a tap.
 *
 * @param facts The facts.
 * @returns What happens.
 *
 * @example
 * ```ts
 * tapAction({ placed: true, hitFresh: true, listening: true, onCharacter: false }); // 'send'
 * ```
 */
export function tapAction(facts: TapFacts): TapAction {
  if (facts.onCharacter) return 'nothing';
  if (!facts.hitFresh) return 'nothing';
  if (!facts.placed) return 'place';
  return facts.listening ? 'send' : 'place';
}

/** How far along a controller's ray the floor may be and still count (metres, the real room). */
export const FLOOR_REACH = 10;

/**
 * Where a ray meets the floor (the plane y = 0 of the frame the ray is given in), or null when it points up, runs
 * level, or meets it beyond `reach`.
 *
 * @param origin The ray's start.
 * @param direction The ray's direction (need not be unit length).
 * @param reach The furthest hit that counts, metres along the ray.
 * @returns The floor point, or null.
 *
 * @example
 * ```ts
 * rayFloorHit([0, 1.2, 0], [0, -1, -1]); // [0, 0, -1.2]
 * ```
 */
export function rayFloorHit(origin: Vec3, direction: Vec3, reach = FLOOR_REACH): Vec3 | null {
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = direction;
  if (dy >= -1e-6 || oy <= 0) return null;
  const t = -oy / dy;
  const length = Math.hypot(dx, dy, dz) * t;
  if (length > reach) return null;
  return [ox + dx * t, 0, oz + dz * t];
}

/**
 * Whether a ray passes through a standing character: within `radius` of the upright segment from its feet up by
 * `height`. The nearest point of the ray to that segment decides (the ray's own closest approach, never behind
 * its start).
 *
 * @param origin The ray's start.
 * @param direction The ray's direction (need not be unit length).
 * @param feet Where the character stands (its feet, on the floor).
 * @param height How tall it is, in the same units.
 * @param radius How far from its axis still counts as "on it".
 * @returns True when the ray is on the character.
 *
 * @example
 * ```ts
 * rayNearStanding([0, 1.4, 2], [0, 0, -1], [0, 0, 0], 1.7, 0.35); // true
 * ```
 */
export function rayNearStanding(
  origin: Vec3,
  direction: Vec3,
  feet: Vec3,
  height: number,
  radius: number,
): boolean {
  const len = Math.hypot(direction[0], direction[1], direction[2]);
  if (len < 1e-9 || height <= 0) return false;
  const d: Vec3 = [direction[0] / len, direction[1] / len, direction[2] / len];
  // Closest approach of two lines: the ray (o + s d) and the axis (f + t u), u = up.
  const r: Vec3 = [origin[0] - feet[0], origin[1] - feet[1], origin[2] - feet[2]];
  const b = d[1]; // d . u
  const c = r[0] * d[0] + r[1] * d[1] + r[2] * d[2]; // r . d
  const e = r[1]; // r . u
  const denominator = 1 - b * b;
  // The axis point nearest the ray's line (an upright ray: level with the ray's start), kept on the segment.
  let t = denominator < 1e-9 ? e : (e - b * c) / denominator;
  if (t < 0) t = 0;
  if (t > height) t = height;
  // With t fixed, the ray's own nearest point to that axis point, never behind its start.
  const ax = feet[0];
  const ay = feet[1] + t;
  const az = feet[2];
  const s = Math.max(0, (ax - origin[0]) * d[0] + (ay - origin[1]) * d[1] + (az - origin[2]) * d[2]);
  const px = origin[0] + d[0] * s;
  const py = origin[1] + d[1] * s;
  const pz = origin[2] + d[2] * s;
  // That ray point against the segment (the axis point may move once s is fixed).
  const ty = Math.min(height, Math.max(0, py - feet[1]));
  return Math.hypot(px - ax, py - (feet[1] + ty), pz - az) <= radius;
}
