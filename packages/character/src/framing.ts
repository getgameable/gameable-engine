/**
 * Framing presets from a character's own measures, for every template and game.
 *
 * Hollow Reign hard-coded every camera number (the head's top at the head joint plus 0.24 m,
 * the lens 37.85 degrees "the studio's 35 mm", the play camera's heights and pitches tuned
 * by hand over a day), and the framing came out too top-down and too close. These are the
 * rules instead, as plain numbers:
 *
 * - the lens: the studio's 35 mm on a full frame, 37.85 degrees top to bottom
 *   ({@link LENS_35MM_VFOV_DEG}); any focal length through {@link lensVfovDeg};
 * - portrait / half / body: the studio's three framings (its HostPanel `FRAMING_TAKES_IN`,
 *   what each takes in at the character: 0.70, 1.39 and 2.55 m of height, the camera at the
 *   character's eye height looking at the eyes, the chest or the body's middle, the distance
 *   whatever the lens needs for that amount; Wide backs away for a character too tall to
 *   fit, `proFlow.wideDistance`) with the visit page's widths for a narrow screen;
 * - room: the visit page's own (`templates/visit` `rules.views.room`: from a quarter of a
 *   head below the feet to 1.9 heads up, a 50 degree lens, looking down 0.2 rad);
 * - the selector's turntable: the speed curve chosen for Hollow Reign (slow at the
 *   front, fast round the back: {@link TURN_CURVE});
 * - the play camera: low enough and far enough that 15 m ahead is in frame, facing forward,
 *   a touch wider ({@link playCameraFor}, its numbers in {@link PLAY_CAMERA_RULE}).
 *
 * The character's measures come from {@link CharacterMeasures} (the bridge reads them off
 * the rig and the points at load). Everything here is pure and runs in node.
 */
import type { CharacterMeasures } from './characters';

const DEG = Math.PI / 180;

/**
 * The vertical field of view a focal length gives on a sensor of this height, degrees.
 *
 * @param focalMm The focal length, millimetres.
 * @param sensorHeightMm The sensor's height, millimetres; a full frame's 24 by default.
 * @returns Degrees top to bottom.
 *
 * @example
 * ```ts
 * import { lensVfovDeg } from 'gameable/host/characters';
 *
 * console.log(lensVfovDeg(35).toFixed(2)); // '37.85'
 * ```
 */
export function lensVfovDeg(focalMm: number, sensorHeightMm = 24): number {
  return (2 * Math.atan(sensorHeightMm / (2 * Math.max(0.1, focalMm)))) / DEG;
}

/** The studio's lens: a 35 mm on a full frame, 37.85 degrees top to bottom. */
export const LENS_35MM_VFOV_DEG: number = lensVfovDeg(35);

/** The four named framings. */
export type FramingName = 'portrait' | 'half' | 'body' | 'room';

/** How a framing is built from the character. */
export interface FramingRule {
  /**
   * The height the framing takes in at the character, metres (the studio's amount), or, for
   * the room, as shares of the crown's height from `low` to `high`.
   */
  takesIn: number | { low: number; high: number };
  /** The least width kept in frame side to side, as a share of the crown's height (the visit page's). */
  width: number;
  /** Where the framing looks: the eyes (a little over), the chest, the body's middle, or the room's span. */
  target: 'eyes' | 'chest' | 'middle' | 'span';
  /** Where the camera stands in height: the eyes' height, or a pitch down onto the target (radians). */
  camera: 'eyes' | { pitch: number };
  /** The lens, degrees top to bottom; the studio's 35 mm unless the rule says. */
  fovDeg: number;
  /** Wide backs away until the body fills at most this share of the height (the studio's 0.66). */
  fitsShare?: number;
}

/**
 * The studio's three framings and the visit page's room.
 *
 * The amounts taken in are the heights the studio's Close, Medium and Wide have always drawn
 * (`2 * distance * tan(fov / 2)` of its old 85 / 50 / 35 mm presets at 2.5 / 2.9 / 3.7 m):
 * 0.7027, 1.3923 and 2.5480 m. Through the 35 mm lens those stand 1.02, 2.03 and 3.72 m back.
 */
export const FRAMINGS: Readonly<Record<FramingName, Readonly<FramingRule>>> = Object.freeze({
  portrait: Object.freeze({
    takesIn: 2 * 2.5 * Math.tan(8 * DEG),
    width: 0.34,
    target: 'eyes' as const,
    camera: 'eyes' as const,
    fovDeg: LENS_35MM_VFOV_DEG,
  }),
  half: Object.freeze({
    takesIn: 2 * 2.9 * Math.tan(13.5 * DEG),
    width: 0.45,
    target: 'chest' as const,
    camera: 'eyes' as const,
    fovDeg: LENS_35MM_VFOV_DEG,
  }),
  body: Object.freeze({
    takesIn: 2 * 3.7 * Math.tan(19 * DEG),
    width: 0.56,
    target: 'middle' as const,
    camera: 'eyes' as const,
    fovDeg: LENS_35MM_VFOV_DEG,
    fitsShare: 0.66,
  }),
  room: Object.freeze({
    takesIn: Object.freeze({ low: -0.25, high: 1.9 }),
    width: 1.9,
    target: 'span' as const,
    camera: Object.freeze({ pitch: 0.2 }),
    fovDeg: 50,
  }),
});

/** The studio's Close looks a little over the eyes, so the hair clears the top of the picture. */
const OVER_THE_EYES = 0.04;
/** The studio's Medium looks this far above the body's middle: the chest. */
const CHEST_ABOVE_MIDDLE = 0.3;
/** A framing never stands farther back than this (the studio's `WIDE_MAX`). */
const FARTHEST = 25;

/** A framing on a character: where the camera stands and looks, for a character at the origin facing +Z. */
export interface FramingView {
  name: FramingName;
  /** The camera, metres: `x` and `z` for a view from the front (turn them by the yaw wanted). */
  eye: [number, number, number];
  /** What it looks at. */
  target: [number, number, number];
  /** How far back it stands. */
  distance: number;
  /** The lens, degrees top to bottom. */
  fovDeg: number;
  /** The height taken in at the character, metres. */
  takesIn: number;
}

/** A framing view with a name, as {@link framingFor} returns it. */
export type Framing = FramingView;

/**
 * A framing on a character, from its own measures.
 *
 * @param name The framing.
 * @param m The character's measures.
 * @param aspect The picture's width over its height (1 when unknown).
 * @param yawDeg Where the camera stands round the character: 0 in front, 90 at its left, 180 behind.
 * @param fovDeg A lens other than the rule's, degrees top to bottom.
 * @returns The camera and the target, for a character standing at the origin facing +Z.
 *
 * @example
 * ```ts
 * import { framingFor } from 'gameable/host/characters';
 *
 * const m = { eyeY: 1.6, headY: 1.54, headTopY: 1.7, crownY: 1.77, hipsY: 1.0, hipsX: 0, hipsZ: 0, feetY: 0.1, stature: 1.77, width: 0.6 };
 * const view = framingFor('portrait', m, 16 / 9);
 * console.log(view.distance.toFixed(2), view.eye[1]); // '1.02' 1.6
 * ```
 */
export function framingFor(
  name: FramingName,
  m: CharacterMeasures,
  aspect = 1,
  yawDeg = 0,
  fovDeg?: number,
): FramingView {
  const rule = FRAMINGS[name];
  const fov = fovDeg ?? rule.fovDeg;
  const tan = Math.tan((fov / 2) * DEG);
  const crown = Math.max(0.3, m.crownY);
  // The height taken in: the studio's amount, or the room's span; and the width across.
  let takesIn: number;
  let targetY: number;
  if (typeof rule.takesIn === 'number') {
    takesIn = rule.takesIn;
    if (rule.fitsShare !== undefined) {
      // Wide backs away for a character too tall to fit (the studio's `wideDistance`).
      const fits = crown / rule.fitsShare;
      takesIn = Math.max(takesIn, Math.min(FARTHEST * 2 * tan, fits));
    }
    targetY =
      rule.target === 'eyes'
        ? m.eyeY + OVER_THE_EYES
        : rule.target === 'chest'
          ? crown / 2 + CHEST_ABOVE_MIDDLE
          : crown / 2;
  } else {
    takesIn = (rule.takesIn.high - rule.takesIn.low) * crown;
    targetY = ((rule.takesIn.high + rule.takesIn.low) / 2) * crown;
  }
  const seen = Math.max(takesIn, (rule.width * crown) / Math.max(0.2, aspect));
  const distance = Math.min(FARTHEST, seen / (2 * tan));
  const yaw = yawDeg * DEG;
  let eyeY: number;
  let reach: number;
  if (rule.camera === 'eyes') {
    // The studio's presets stand the camera at the eyes' height and look at the target from there.
    eyeY = m.eyeY;
    const dy = eyeY - targetY;
    reach = Math.sqrt(Math.max(0, distance * distance - dy * dy));
  } else {
    eyeY = targetY + distance * Math.sin(rule.camera.pitch);
    reach = distance * Math.cos(rule.camera.pitch);
  }
  return {
    name,
    eye: [reach * Math.sin(yaw), eyeY, reach * Math.cos(yaw)],
    target: [0, targetY, 0],
    distance,
    fovDeg: fov,
    takesIn: seen,
  };
}

// ---- the selector's turntable

/** The turntable's speed curve: how fast a character on it turns, by its angle to the camera. */
export interface TurnCurve {
  /** Degrees a second while the character faces the camera. */
  frontDeg: number;
  /** Degrees a second while its back is to it. */
  backDeg: number;
  /** Degrees either side of the front over which the speed stays at the front's. */
  lingerDeg: number;
  /** Degrees from the front by which the speed has reached the back's. */
  fullByDeg: number;
}

/**
 * The curve chosen for Hollow Reign, from three settings side by side:
 * 38 degrees a second at the front, 200 round the back, the front's speed kept 20 degrees
 * either side, the back's reached by 150.
 */
export const TURN_CURVE: Readonly<TurnCurve> = Object.freeze({
  frontDeg: 38,
  backDeg: 200,
  lingerDeg: 20,
  fullByDeg: 150,
});

/**
 * Smoothstep from `a` to `b`.
 *
 * @param a Where it starts rising.
 * @param b Where it reaches 1.
 * @param x The input.
 * @returns 0 to 1, no step in the value or its slope.
 */
function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The turntable's speed with the camera `offDeg` degrees off the character's front, either side.
 *
 * @param c The curve.
 * @param offDeg The camera's angle off the front, degrees (any sign).
 * @returns Degrees a second.
 *
 * @example
 * ```ts
 * import { TURN_CURVE, turnSpeedDeg } from 'gameable/host/characters';
 *
 * console.log(turnSpeedDeg(TURN_CURVE, 0), turnSpeedDeg(TURN_CURVE, 180)); // 38 200
 * ```
 */
export function turnSpeedDeg(c: TurnCurve, offDeg: number): number {
  const off = Math.abs(((((offDeg + 180) % 360) + 360) % 360) - 180);
  return c.frontDeg + (c.backDeg - c.frontDeg) * smoothstep(c.lingerDeg, c.fullByDeg, off);
}

/**
 * Seconds one whole turn takes on the curve.
 *
 * @param c The curve.
 * @returns Seconds.
 *
 * @example
 * ```ts
 * import { TURN_CURVE, wholeTurnSeconds } from 'gameable/host/characters';
 *
 * console.log(wholeTurnSeconds(TURN_CURVE).toFixed(1)); // '4.0'
 * ```
 */
export function wholeTurnSeconds(c: TurnCurve): number {
  const step = 0.25;
  let s = 0;
  for (let a = 0; a < 360; a += step) s += step / turnSpeedDeg(c, a + step / 2);
  return s;
}

// ---- the play camera

/** What the play camera keeps in the picture. */
export interface PlayCameraRule {
  /** The line of sight, degrees down from level: how far from facing forward. */
  pitchDeg: number;
  /** Where the character's chest sits up the picture, 0 the bottom, 1 the top. */
  chestUp: number;
  /** The lens, degrees top to bottom. */
  fovDeg: number;
  /** How far the camera is from the chest, metres. */
  distance: number;
  /** How far ahead of the character must be in frame, metres (the check). */
  aheadM: number;
  /** The least room kept above that point, as a share of the picture's height. */
  aheadRoom: number;
}

/**
 * The rule, in numbers (the camera must not be too top-down or too close to see ahead: more
 * down and facing forward so the player sees what is coming, and a touch wider): the line of
 * sight 12 degrees down (Hollow Reign's near view looked 17.5 down, its far one 28), the
 * chest at 42 % up the picture (the game's own place for it), a 52 degree lens (a touch
 * wider than the game's 50), 9.5 m from the chest (a touch farther than the game's 8.9),
 * and the ground 15 m ahead in frame with a quarter of the picture kept above it.
 */
export const PLAY_CAMERA_RULE: Readonly<PlayCameraRule> = Object.freeze({
  pitchDeg: 12,
  chestUp: 0.42,
  fovDeg: 52,
  distance: 9.5,
  aheadM: 15,
  aheadRoom: 0.25,
});

/** The play camera, solved: where it stands behind and above the character, and how far it looks down. */
export interface PlayCamera {
  /** Metres above the character's feet. */
  up: number;
  /** Metres behind the character along its way forward. */
  back: number;
  /** The line of sight, degrees down from level. */
  pitchDeg: number;
  /** The lens, degrees top to bottom. */
  fovDeg: number;
  /** The chest's height the solve used. */
  chestY: number;
  /** Where the ground `aheadM` ahead lands up the picture. */
  aheadUp: number;
  /** Where the chest lands up the picture (the rule's `chestUp`). */
  chestUp: number;
  /** Where the horizon lands up the picture. */
  horizonUp: number;
  /** True when the ground `aheadM` ahead is in frame with the rule's room above it. */
  aheadInFrame: boolean;
}

/**
 * The play camera for a character: `rule.distance` from the chest, behind and above it, its
 * line of sight `rule.pitchDeg` down, its height whatever puts the chest at `rule.chestUp`
 * up the picture through the `rule.fovDeg` lens; then where the ground `rule.aheadM` ahead
 * lands, and whether that is in frame with the room the rule asks for.
 *
 * The chest is taken midway between the hips and the eyes.
 *
 * @param m The character's measures.
 * @param rule The rule; {@link PLAY_CAMERA_RULE} by default.
 * @returns The camera's numbers.
 *
 * @example
 * ```ts
 * import { playCameraFor } from 'gameable/host/characters';
 *
 * const m = { eyeY: 1.6, headY: 1.54, headTopY: 1.7, crownY: 1.77, hipsY: 1.0, hipsX: 0, hipsZ: 0, feetY: 0.1, stature: 1.77, width: 0.6 };
 * const cam = playCameraFor(m);
 * console.log(cam.pitchDeg, cam.aheadInFrame, cam.chestUp.toFixed(2)); // 12 true '0.42'
 * ```
 */
export function playCameraFor(
  m: CharacterMeasures,
  rule: PlayCameraRule = PLAY_CAMERA_RULE,
): PlayCamera {
  const chestY = (m.hipsY + m.eyeY) / 2;
  const half = Math.tan((rule.fovDeg / 2) * DEG);
  const pitch = rule.pitchDeg * DEG;
  // The chest this far below the line of sight puts it where the rule says.
  const chestBelow = Math.atan((0.5 - rule.chestUp) * 2 * half);
  // So the camera stands this far above the chest, as seen from the chest.
  const e = pitch + chestBelow;
  const D = rule.distance;
  const up = chestY + D * Math.sin(e);
  const back = D * Math.cos(e);
  const aheadDown = Math.atan2(up, rule.aheadM + back);
  const aheadUp = 0.5 + Math.tan(pitch - aheadDown) / (2 * half);
  return {
    up,
    back,
    pitchDeg: rule.pitchDeg,
    fovDeg: rule.fovDeg,
    chestY,
    aheadUp,
    chestUp: 0.5 - Math.tan(e - pitch) / (2 * half),
    horizonUp: 0.5 + Math.tan(pitch) / (2 * half),
    aheadInFrame: aheadUp > 0 && aheadUp <= 1 - rule.aheadRoom,
  };
}
