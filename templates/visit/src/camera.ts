/**
 * The visit's framing and camera choices, kept out of `game.ts` and `visit.ts` (whose text is the visit bundle,
 * `llms-visit.txt`, under a size budget). Pure: tested in `tests/camera.test.ts` and `tests/visit.test.ts`.
 *
 * The figure (so the head is not left in the middle of the screen, the character framed low): the lookup's
 * `figure` {bottom, top}, metres, measured by the studio from the character's own points (the soles and the top of the
 * hair), sent to the game as `figure:<bottom>,<top>`. Every start view is framed from it: the top of the hair
 * `TOP_MARGIN` of the screen's height below the screen's top edge (the credit chip stays clear), the view's lowest
 * share of the figure at the bottom edge, and for a view that takes in the soles `BOTTOM_MARGIN` under them. A lookup
 * without it: the top is taken as `WHOLE_IN_HEADS` head-joint heights.
 *
 * Zooming (a page opened on the whole figure must zoom into the head, not the hips): at the start
 * view's distance the camera aims where the start view aims. Zooming in, the aim rises toward the face, reaching it at
 * the nearest zoom (`ZOOM.near`): the face is in the middle of the screen whatever the start view, and a turn there
 * goes round it. Zooming out, the aim slides down to the figure's middle, reaching it where the whole figure fills the
 * screen, and stays there. Both blends are smooth and meet at the start view, so zooming back brings the start view
 * back exactly. The face: `FACE_IN_HEAD` of the way up from the head joint (`ready:<headY>`) to the top of the hair.
 *
 * The owner's choices (the studio's Publish sheet): the lookup's `inputs.camera` {move, free}, sent
 * as `camera:<move>,<free>`. `move` 0: no drag turns and no wheel or pinch zooms. `free` 1: all the way round and from
 * almost straight above (`PITCH.free`); else a little way either side. A lookup that names none (a page
 * published before the Publish sheet had these choices): movable and limited, as those pages were.
 *
 * The owner's saved view ("Your view"): the lookup's `pose` {yaw, elev (radians), radius, fov (degrees), target (the
 * character's space)}, the studio's own orbit as the studio's companion turns it into the page's terms
 * (publish_api.page_pose): the first view is that pose, on every screen (the same height of view; a narrower screen
 * sees less to the sides). Sent as `pose:<yaw>,<elev>,<radius>,<fov>,<x>,<y>,<z>`. None saved, or saved without a
 * target of its own: the start view the lookup names.
 *
 * The owner's lens (the page frames the character as the owner set the camera up in the studio, focal length and
 * camera type, not with a fixed lens of its own): the lookup's `inputs.lens` {fov, phone}, the vertical field of view in
 * degrees of the
 * camera the owner gave the character in the studio (its type and focal length: `host.cameraRig`, the same angle the
 * studio's stage draws with), and the one a phone gets; a character given no camera of its own carries the studio's two
 * defaults (a 35 mm on full frame, a phone's portrait lens). The page sends the one for its screen as `lens:<fov>`,
 * and every start view is framed with it instead of the view's own fixed lens; a saved view carries its own.
 *
 * Moving the view (a zoom toward a fixed aim at the hip, with no way to move the aim, never reaches the face): the
 * studio's stage lets a person turn (a drag), zoom toward what the camera looks at (the wheel, a pinch) and move what it
 * looks at (a right-button drag, two fingers). The page does the same: the host sends a move as `pan:<x>,<y>`, shares of
 * the screen's height (`controls.ts`), and the aim follows it as the stage's does (`panMove`); from then on the zoom goes
 * toward where the visitor put the aim, never back to the figure's middle, so the face is a drag and a zoom away.
 */

import { isVisitFov, POSE_RADIUS_RANGE, poseFromNumbers, type VisitPose } from './cameraPose';

export type { VisitPose } from './cameraPose';

/** The share of the screen's height left above the top of the hair, and under the soles where a view takes them in. */
export const TOP_MARGIN = 0.08;
export const BOTTOM_MARGIN = 0.05;
/** The top of the hair in head-joint heights, for a lookup that does not measure the figure. */
export const WHOLE_IN_HEADS = 1.13;

/** The tilt allowed when limited and when free (radians), and the zoom's nearest and farthest (metres). */
export const PITCH = { limited: { low: -0.25, high: 0.9 }, free: { low: -0.6, high: 1.5 } };
export const ZOOM = { near: 0.5, far: 12 };
/**
 * Where the middle of the face sits between the head joint and the top of the hair, as a share of that height. The
 * head joint is at the base of the skull, level with the jaw; the eyes are 5 cm above it and the top of the hair 17 to
 * 21 cm (three characters measured), so the nearest zoom frames chin to hairline, the eyes a little above
 * the middle of the frame.
 */
export const FACE_IN_HEAD = 0.18;

/** What the owner lets visitors do with the camera. */
export interface VisitCamera {
  move: boolean;
  free: boolean;
}

/** The figure's soles and the top of its hair, metres. */
export interface VisitFigure {
  bottom: number;
  top: number;
}

/** The owner's lens: the vertical field of view, degrees, for a computer's screen and for a phone's. */
export interface VisitLens {
  fov: number;
  phone: number;
}

/** What the page tells the game about the camera (`camera:`, `figure:`, `pose:`, `lens:`), as the game keeps it. */
export interface Owner {
  move: boolean;
  free: boolean;
  figure: VisitFigure | null;
  pose: VisitPose | null;
  /** The lens for this screen, degrees; null: the view's own. */
  lens: number | null;
}

/** The camera as it is before the page says anything: movable, limited, nothing measured, nothing saved, no lens. */
export const owner = (): Owner => ({
  move: true,
  free: false,
  figure: null,
  pose: null,
  lens: null,
});

/**
 * Take one status line into the owner's camera.
 *
 * @param o The game's copy.
 * @param key The line's word.
 * @param value What follows the colon.
 * @returns Whether the line was one of these.
 */
export function ownerLine(o: Owner, key: string, value: string): boolean {
  const n = value.split(',').map(Number);
  if (key === 'camera') [o.move, o.free] = [n[0] !== 0, n[0] !== 0 && n[1] === 1];
  else if (key === 'figure') o.figure = { bottom: n[0], top: n[1] };
  else if (key === 'pose') {
    // `pose:` alone takes the owner's view away (the studio's preview going back to a named view: look.ts)
    const pose = poseFromNumbers(n);
    if (pose || value === '') o.pose = pose;
  } else if (key === 'lens') o.lens = isVisitFov(n[0]) ? n[0] : null;
  else return false;
  return true;
}

/**
 * The figure as measured, else its top from the head joint.
 *
 * @param o The game's copy.
 * @param head The head joint's height, metres.
 * @returns The soles and the top of the hair.
 */
export const figureOf = (o: Owner, head: number): VisitFigure =>
  o.figure ?? { bottom: 0, top: head * WHOLE_IN_HEADS };

/**
 * The face's height: `FACE_IN_HEAD` of the way up from the head joint to the top of the hair.
 *
 * @param fig The figure.
 * @param head The head joint's height, metres.
 * @returns The height the nearest zoom aims at, metres.
 */
export const faceHeight = (fig: VisitFigure, head: number): number =>
  head + (fig.top - head) * FACE_IN_HEAD;

/** The page's camera inputs from the lookup. */
export interface PageCamera {
  camera: VisitCamera;
  figure: VisitFigure | null;
  pose: VisitPose | null;
  lens: VisitLens | null;
}

/**
 * All four from the lookup.
 *
 * @param doc The lookup.
 * @returns The owner's choices, the figure, the saved view and the lens.
 */
export function readPageCamera(doc: unknown): PageCamera {
  return {
    camera: readCamera(doc),
    figure: readFigure(doc),
    pose: readPose(doc),
    lens: readLens(doc),
  };
}

/**
 * The owner's lens from the lookup (`inputs.lens`), or null: none (an older lookup), or an angle that is
 * not one. A phone's angle that is missing or nonsense is the computer's.
 *
 * @param doc The lookup.
 * @returns The two vertical fields of view, degrees.
 */
export function readLens(doc: unknown): VisitLens | null {
  const l = obj(obj(obj(doc).inputs).lens);
  if (!isVisitFov(l.fov)) return null;
  return { fov: l.fov, phone: isVisitFov(l.phone) ? l.phone : l.fov };
}

/**
 * Where the aim goes for a move of the view: the stage's own rule (three's OrbitControls, screen-space panning), the
 * picture following the finger. A drag of the screen's whole height moves the aim by what that height shows at the
 * aim's distance, along the camera's own right and up.
 *
 * @param yaw The orbit's yaw, radians.
 * @param pitch The orbit's pitch, radians.
 * @param dist The camera's distance from the aim, metres.
 * @param fov The lens, degrees.
 * @param sx The drag across, as a share of the screen's height (right positive).
 * @param sy The drag down, as a share of the screen's height (down positive).
 * @returns The aim's shift, metres.
 */
export function panMove(
  yaw: number,
  pitch: number,
  dist: number,
  fov: number,
  sx: number,
  sy: number,
): { x: number; y: number; z: number } {
  const seen = 2 * dist * Math.tan((fov * Math.PI) / 360);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const sinP = Math.sin(pitch);
  const cosP = Math.cos(pitch);
  // the camera's right (cosY, 0, -sinY) and up (-sinY sinP, cosP, -cosY sinP) for an eye at
  // target + dist (sinY cosP, sinP, cosY cosP) looking at the target
  const across = -sx * seen;
  const up = sy * seen;
  return {
    x: across * cosY - up * sinY * sinP,
    y: up * cosP,
    z: -across * sinY - up * cosY * sinP,
  };
}

const obj = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * The owner's camera choices from the lookup (`inputs.camera`); a lookup without them: movable, limited.
 *
 * @param doc The lookup.
 * @returns Whether visitors may move the camera, and whether freely.
 */
export function readCamera(doc: unknown): VisitCamera {
  const c = obj(obj(obj(doc).inputs).camera);
  const move = c.move !== false;
  return { move, free: move && c.free === true };
}

/**
 * The figure from the lookup (`figure`), or null when it names none or names nonsense.
 *
 * @param doc The lookup.
 * @returns The soles and the top of the hair, metres.
 */
export function readFigure(doc: unknown): VisitFigure | null {
  const f = obj(obj(doc).figure);
  return finite(f.bottom) && finite(f.top) && f.top - f.bottom > 0.2 && f.top - f.bottom < 20
    ? { bottom: f.bottom, top: f.top }
    : null;
}

/**
 * The owner's saved view from the lookup (`pose`), or null: none, or a number that is not one.
 *
 * @param doc The lookup.
 * @returns The pose.
 */
export function readPose(doc: unknown): VisitPose | null {
  const p = obj(obj(doc).pose);
  const t = p.target;
  if (!Array.isArray(t) || t.length !== 3) return null;
  return poseFromNumbers([p.yaw, p.elev, p.radius, p.fov, t[0], t[1], t[2]]);
}

/** A start view, in shares of the figure (0 the soles, 1 the top of the hair), and its lens. */
export interface ViewSpan {
  low: number;
  high: number;
  width: number;
  fov: number;
}

/**
 * Where the camera stands and aims for a start view: the span from `low` to `high` fills the screen under the top
 * margin (and over the bottom one when the view takes in the soles), at least `width` across when the
 * saved-pose radius range allows it.
 *
 * @param v The view.
 * @param fig The figure.
 * @param aspect The screen's width over its height.
 * @returns The camera's distance and its aim's height.
 */
export function frameSpan(
  v: ViewSpan,
  fig: VisitFigure,
  aspect: number,
): { dist: number; aimY: number } {
  const h = fig.top - fig.bottom;
  const tan = Math.tan((v.fov * Math.PI) / 360);
  const below = v.low <= 0 ? BOTTOM_MARGIN : 0;
  const high = fig.bottom + v.high * h;
  const seen = Math.max(
    (high - (fig.bottom + v.low * h)) / (1 - TOP_MARGIN - below),
    (v.width * h) / Math.max(0.2, aspect),
  );
  const dist = Math.min(POSE_RADIUS_RANGE.max, Math.max(POSE_RADIUS_RANGE.min, seen / (2 * tan)));
  return { dist, aimY: high + TOP_MARGIN * seen - seen / 2 };
}

/** The ease both blends of the aim use: level at either end, so neither end is a jump. */
const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * The height the camera turns and zooms about at this distance (see the file's note): the start view's aim at its
 * distance, the face at the nearest zoom, the figure's middle far out.
 *
 * @param fov The lens, degrees.
 * @param width The view's least width, figure heights.
 * @param aspect The screen's width over its height.
 * @param fig The figure.
 * @param head The head joint's height, metres.
 * @param dist The camera's distance now.
 * @param start The start view's distance and aim height.
 * @returns The aim's height, metres.
 */
export function aimHeight(
  fov: number,
  width: number,
  aspect: number,
  fig: VisitFigure,
  head: number,
  dist: number,
  start: { dist: number; y: number },
): number {
  if (dist < start.dist) {
    // Zooming in: from the start view's aim to the face at the nearest zoom.
    if (start.dist <= ZOOM.near) return start.y;
    const t = Math.min(1, (start.dist - dist) / (start.dist - ZOOM.near));
    return start.y + (faceHeight(fig, head) - start.y) * smooth(t);
  }
  const whole = frameSpan({ low: 0, high: 1, width, fov }, fig, aspect);
  const far = Math.max(whole.dist, start.dist * 1.5);
  const t = Math.min(1, (dist - start.dist) / (far - start.dist));
  return start.y + ((fig.bottom + fig.top) / 2 - start.y) * smooth(t);
}
