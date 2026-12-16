/**
 * The views, and the one piece of geometry behind all of them.
 *
 * A headset or a phone reports the head in *real* metres from a fixed origin on the real floor (`local-floor`).
 * The scene stays exactly as the game built it: nothing in it moves or scales. Instead the camera is given a
 * parent, the rig, whose transform maps real metres to the scene. Life-size is the identity up to a shift and
 * a turn; the tabletop view is the same rig scaled up, which makes the scene look small (the eyes, far apart in
 * scene units, see a model). Every view is one call of {@link rigFor}, pure, tested in node:
 *
 * - `lifeSize`: the content's anchor stands `standBack` metres in front of the viewer, facing them (a headset),
 *   or at the tapped floor point (a phone).
 * - `tabletop`: the content at `tabletopScale` of its size, on a table (`tableHeight` metres up, or the tapped
 *   table point), `standBack` ahead.
 * - `overShoulder` and `throughEyes`: the rig follows the floor point and the facing the game gives each frame
 *   (under its hero) through {@link followRig}, standing behind the shoulder ({@link shoulderPoint}) or at the eyes;
 *   the game keeps its own camera logic and only says where its hero stands. The real floor is always the floor.
 *   How the rig catches up with a moving hero (hold still, then glide or snap, the view narrowed meanwhile) is
 *   `comfort.ts`.
 */

/** The plain words for each view, as the buttons say them. */
export const VIEW_WORDS: Readonly<Record<XrView, string>> = Object.freeze({
  lifeSize: 'Life size',
  tabletop: 'Table size',
  overShoulder: 'Over the shoulder',
  throughEyes: 'Through the eyes',
});

/** The named views a game can offer. */
export type XrView = 'lifeSize' | 'tabletop' | 'overShoulder' | 'throughEyes';

/** Every view, in the order the module offers them by default. */
export const XR_VIEWS: readonly XrView[] = ['lifeSize', 'tabletop', 'overShoulder', 'throughEyes'];

/** A point as three numbers. */
export type Vec3 = readonly [number, number, number];

/** The camera parent's transform, in scene units. */
export interface RigPose {
  /** Where the real-space origin lands in the scene. */
  readonly position: [number, number, number];
  /** The turn about the vertical, radians. */
  readonly yaw: number;
  /** Scene units per real metre (10 on a tabletop at a tenth of the size). */
  readonly scale: number;
}

/** What the content is: where it stands and which way it faces, in the scene. */
export interface ContentFrame {
  /** The floor point under the content (under the characters' feet, between them), scene units. */
  readonly anchor: Vec3;
  /** The way the content faces, as a yaw about the vertical (0 faces +z, pi/2 faces +x), radians. */
  readonly facing: number;
}

/** Where the content should appear in the real room. */
export interface RealTarget {
  /** The real point the anchor lands on, metres from the real origin on the floor. */
  readonly point: Vec3;
  /** The real yaw the content should face (0 faces +z, towards a viewer standing at the origin). */
  readonly yaw: number;
  /** Real metres per scene unit: 1 life-size, 0.1 at a tenth of the size. */
  readonly size: number;
}

/**
 * The yaw of a horizontal direction: 0 along +z, pi/2 along +x.
 *
 * @param x The direction's x.
 * @param z The direction's z.
 * @returns The yaw, radians.
 * @example
 * ```ts
 * import { yawOf } from 'gameable/xr';
 *
 * console.log(yawOf(0, 1)); // 0
 * console.log(yawOf(1, 0)); // Math.PI / 2
 * ```
 */
export function yawOf(x: number, z: number): number {
  return Math.atan2(x, z);
}

/**
 * The camera parent's transform that puts the content where the viewer should see it.
 *
 * Real point `r` appears at scene point `anchor + R(yaw) * (r - point) / size`, so the content's anchor lands on
 * the real point and its facing lands on the real yaw.
 *
 * @param content Where the content stands and faces in the scene.
 * @param target Where it should appear in the room.
 * @returns The rig's position, yaw and scale.
 * @example
 * ```ts
 * import { rigFor } from 'gameable/xr';
 *
 * // A hero at the scene origin facing +z, shown life-size 2 m in front of a viewer at the real origin:
 * const rig = rigFor({ anchor: [0, 0, 0], facing: 0 }, { point: [0, 0, -2], yaw: 0, size: 1 });
 * console.log(rig.position); // [0, 0, 2]: the viewer stands 2 m behind the hero's spot... facing them
 * ```
 */
export function rigFor(content: ContentFrame, target: RealTarget): RigPose {
  const size = target.size > 0 ? target.size : 1;
  const scale = 1 / size;
  const yaw = content.facing - target.yaw;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const [px, py, pz] = target.point;
  // R(yaw) * point: a yaw about y maps (x, z) to (x cos + z sin, -x sin + z cos).
  const rx = px * c + pz * s;
  const rz = -px * s + pz * c;
  return {
    position: [
      content.anchor[0] - rx * scale,
      content.anchor[1] - py * scale,
      content.anchor[2] - rz * scale,
    ],
    yaw,
    scale,
  };
}

/** What the fixed views need beyond the content. */
export interface ViewNumbers {
  /** How far in front of the viewer the content stands in a headset, real metres. Default 2.2. */
  readonly standBack?: number;
  /** The tabletop view's size, real metres per scene unit. Default 0.1. */
  readonly tabletopScale?: number;
  /** The table's height when no real table was detected, real metres. Default 0.75. */
  readonly tableHeight?: number;
}

/** The documented defaults of {@link ViewNumbers}. */
export const VIEW_DEFAULTS: Required<ViewNumbers> = Object.freeze({
  standBack: 2.2,
  tabletopScale: 0.1,
  tableHeight: 0.75,
});

/**
 * Where a fixed view puts the content in a headset: ahead of a viewer standing at the real origin, facing them.
 *
 * @param view `lifeSize` or `tabletop`.
 * @param numbers The distances; the defaults where omitted.
 * @returns The real target for {@link rigFor}.
 * @example
 * ```ts
 * import { headsetTarget } from 'gameable/xr';
 *
 * console.log(headsetTarget('tabletop')); // { point: [0, 0.75, -2.2], yaw: 0, size: 0.1 }
 * ```
 */
export function headsetTarget(view: 'lifeSize' | 'tabletop', numbers: ViewNumbers = {}): RealTarget {
  const n = { ...VIEW_DEFAULTS, ...numbers };
  // Facing +z in the real room is facing the viewer, who stands at the origin looking down -z.
  if (view === 'tabletop')
    return { point: [0, n.tableHeight, -n.standBack], yaw: 0, size: n.tabletopScale };
  return { point: [0, 0, -n.standBack], yaw: 0, size: 1 };
}

/**
 * Where a view puts the content on a phone: at the real point the person tapped, facing the phone.
 *
 * @param view `lifeSize` or `tabletop`.
 * @param hit The tapped real point (a floor for life-size, a floor or a table for the tabletop).
 * @param viewer The phone's real position, so the content faces it.
 * @param numbers The sizes; the defaults where omitted.
 * @returns The real target for {@link rigFor}.
 * @example
 * ```ts
 * import { placedTarget } from 'gameable/xr';
 *
 * const t = placedTarget('lifeSize', [0, 0, -1.5], [0, 1.4, 0]);
 * console.log(t.yaw); // 0: the content faces +z, back towards the phone
 * ```
 */
export function placedTarget(
  view: 'lifeSize' | 'tabletop',
  hit: Vec3,
  viewer: Vec3,
  numbers: ViewNumbers = {},
): RealTarget {
  const n = { ...VIEW_DEFAULTS, ...numbers };
  const dx = viewer[0] - hit[0];
  const dz = viewer[2] - hit[2];
  const yaw = dx * dx + dz * dz > 1e-8 ? yawOf(dx, dz) : 0;
  return { point: hit, yaw, size: view === 'tabletop' ? n.tabletopScale : 1 };
}

/** How far behind and beside a hero the over-the-shoulder view stands, real metres. */
export interface ShoulderNumbers {
  /** Behind the hero. Default 1.6. */
  readonly back?: number;
  /** To the hero's right (negative: left). Default 0.45. */
  readonly right?: number;
}

/** The documented defaults of {@link ShoulderNumbers}. */
export const SHOULDER_DEFAULTS: Required<ShoulderNumbers> = Object.freeze({ back: 1.6, right: 0.45 });

/**
 * The floor point behind a hero's shoulder: where the viewer stands in the over-the-shoulder view.
 *
 * @param floor The floor point under the hero.
 * @param facing The hero's yaw (0 faces +z, pi/2 faces +x).
 * @param numbers How far behind and beside; the defaults where omitted.
 * @returns The floor point behind the shoulder.
 * @example
 * ```ts
 * import { shoulderPoint } from 'gameable/xr';
 *
 * // A hero at the origin facing -z (yaw pi): the viewer stands 1.6 m behind (+z) and 0.45 m to the right (-x).
 * console.log(shoulderPoint([0, 0, 0], Math.PI)); // [-0.45, 0, 1.6] (within rounding)
 * ```
 */
export function shoulderPoint(floor: Vec3, facing: number, numbers: ShoulderNumbers = {}): Vec3 {
  const n = { ...SHOULDER_DEFAULTS, ...numbers };
  const s = Math.sin(facing);
  const c = Math.cos(facing);
  // The hero's forward is (sin, cos) in (x, z); its right is (cos, -sin).
  return [
    floor[0] - n.back * s + n.right * c,
    floor[1],
    floor[2] - n.back * c - n.right * s,
  ];
}

/**
 * The rig for a view that follows a thing in the scene (a hero seen over the shoulder, or through their eyes): the
 * followed FLOOR point, moved by the offset, lands under the viewer's own head, and the followed facing becomes the
 * room's forward. The real floor stays the floor: a viewer 1.6 m tall sees from 1.6 m above the hero's floor,
 * whatever the hero's height, so nothing moves the view up or down that the head did not.
 *
 * @param floor The followed floor point in the scene (under the hero).
 * @param facing The view's yaw in the scene, radians, so that way is the room's forward.
 * @param head The head's real position this frame, metres from the real origin (only its x and z are used).
 * @param offset Where the viewer stands from the followed point, in the view's own frame: metres to the right, up
 *   and back (`[0.45, 0, 1.6]` stands behind a shoulder, the same point {@link shoulderPoint} gives; `[0, 0, -0.25]`
 *   a hand's width ahead). It turns with `facing`, so a turn of the view carries the viewer round the followed
 *   thing; its `up` raises the floor the viewer stands on.
 * @returns The rig's position, yaw and scale (always life-size).
 * @example
 * ```ts
 * import { followRig } from 'gameable/xr';
 *
 * const rig = followRig([3, 0, -4], Math.PI, [0.2, 1.6, 0.1]);
 * console.log(rig.scale); // 1
 * ```
 */
export function followRig(floor: Vec3, facing: number, head: Vec3, offset: Vec3 = [0, 0, 0]): RigPose {
  // Forward along the facing is (sin, 0, cos); right is (cos, 0, -sin); back is the opposite of forward.
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  const anchor: Vec3 = [
    floor[0] + fz * offset[0] - fx * offset[2],
    floor[1] + offset[1],
    floor[2] - fx * offset[0] - fz * offset[2],
  ];
  // The real forward is -z (yaw pi); the view's forward should be that. The real floor is y = 0.
  return rigFor({ anchor, facing }, { point: [head[0], 0, head[2]], yaw: Math.PI, size: 1 });
}

/**
 * A pinch and a twist applied to a placed content's size and yaw: the size scales by the fingers' distance
 * ratio within bounds, the yaw turns by the fingers' angle change.
 *
 * @param current The placed size and yaw.
 * @param gesture The fingers' distance ratio (1 unchanged) and angle change (radians).
 * @param bounds The smallest and largest size allowed. Defaults to 0.02 to 2.
 * @returns The new size and yaw.
 * @example
 * ```ts
 * import { applyGesture } from 'gameable/xr';
 *
 * console.log(applyGesture({ size: 0.1, yaw: 0 }, { ratio: 2, turn: 0.5 })); // { size: 0.2, yaw: 0.5 }
 * ```
 */
export function applyGesture(
  current: { size: number; yaw: number },
  gesture: { ratio: number; turn: number },
  bounds: { min: number; max: number } = { min: 0.02, max: 2 },
): { size: number; yaw: number } {
  const ratio = Number.isFinite(gesture.ratio) && gesture.ratio > 0 ? gesture.ratio : 1;
  const size = Math.min(bounds.max, Math.max(bounds.min, current.size * ratio));
  const turn = Number.isFinite(gesture.turn) ? gesture.turn : 0;
  return { size, yaw: current.yaw + turn };
}

/**
 * Two fingers' distance and angle, for {@link applyGesture}: compare one frame's reading with the last.
 *
 * @param a The first finger, page pixels.
 * @param b The second finger, page pixels.
 * @returns The distance between them and the angle of the line between them.
 * @example
 * ```ts
 * import { fingers } from 'gameable/xr';
 *
 * console.log(fingers([0, 0], [3, 4])); // { distance: 5, angle: Math.atan2(4, 3) }
 * ```
 */
export function fingers(
  a: readonly [number, number],
  b: readonly [number, number],
): { distance: number; angle: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return { distance: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) };
}
