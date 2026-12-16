/**
 * actionLayer — "do this action", or "do this action at that object".
 *
 * An action is a range of a take in the character's motion set ({@link ./actionData}). This
 * layer sits beside the motion layer and directs it ({@link MotionLayer.direction}): it never
 * writes the body's pose itself, so an action comes in and goes out by the same carried
 * jumps as every other move (inertial, never a cross-fade).
 *
 * - **the way in is chosen by the feet.** A body that runs or walks comes into the action's
 *   run-up at the frame whose feet and hips are nearest its own (so on the right foot), and,
 *   at an object, at the distance from which the take's own strides, lengthened or shortened
 *   within the action's range, put the take-off on its mark: no stutter step, no slide. A
 *   body that stands comes in at the action's own start.
 * - **the take is fitted to the real object.** The strides of the run-up are scaled and the
 *   body is steered so the take-off lands where it must; the height is fitted so the feet
 *   clear the object as the performer's cleared his. Outside the action's range the request
 *   is refused with a reason a game can read.
 * - **the time in the air is the physics'.** A body that leaves the floor rises and falls as
 *   gravity has it and keeps the speed it left with: the hips follow that arc, the take's
 *   frames are played in the time it takes, and the body travels at the run's speed across
 *   it (`air: 'ballistic'` in the action list). The performer's shapes, the engine's timing.
 * - **the way out is the search's.** From the action's exit the motion layer searches again
 *   and takes the body into the run, the walk or the stand by the pose it lands in.
 * - **things happen, and are said**: started, a hand or a foot on the object, a release (with
 *   the hand's speed, for a throw), landed, done, failed (hit, clipped the object, no floor
 *   under the landing, no way in), for game code and for the physics.
 *
 * Off (`on = false`) it does nothing and the motion layer is as it was. Allocation-free
 * after construction.
 */
import { type Object3D, Vector3 } from 'three/webgpu';

import type { MotionFrame, MotionLayer } from '../motionLayer';
import { wrapAngle } from '../quat';
import {
  ACTION_POINT_HEAD,
  ACTION_POINTS,
  poseCost,
  type ActionClip,
  type ActionSet,
} from './actionData';
import { actionKindOf, type ActionKind } from './actionList';

/** The object an action is asked at, as the game has it. */
export interface ActionTarget {
  /** The game's own number for it (a physics body's id), said back in events. */
  id: number;
  /** Its middle, on the floor it stands on: world metres. */
  x: number;
  y: number;
  z: number;
  /** The way across it, radians about +Y (0 is +Z); the character may come from either side. */
  yaw: number;
  /** Its top over that floor (a beam: its underside), metres. */
  height: number;
  /** Across the way, and along it, metres. */
  width: number;
  depth: number;
}

/** What an action says while it happens. */
export type ActionEventName = 'started' | 'contact' | 'release' | 'landed' | 'done' | 'failed';

/** Why a request was refused or an action failed (`''`: it was not). */
export type ActionReason =
  | ''
  | 'unknown-action'
  | 'needs-object'
  | 'too-high'
  | 'too-low'
  | 'too-close'
  | 'too-far'
  | 'not-lined-up'
  | 'wrong-foot'
  | 'busy'
  | 'seated'
  | 'hit'
  | 'clipped'
  | 'no-floor'
  | 'cancelled';

/** An event. One object is reused: copy what you keep. */
export interface ActionEvent {
  name: ActionEventName;
  /** The action's name. */
  action: string;
  /** The limb, for a contact, a release or a clip (an index into `ACTION_LIMBS`), or -1. */
  limb: number;
  /** The target's `id`, or -1. */
  target: number;
  reason: ActionReason;
  /**
   * Where, world metres: the contact point, the hand at a release, the limb that clipped.
   * For `landed`: where the body landed (its own place over the ground), at the height of
   * the floor it landed on. For the rest: where the body is, at the height of its floor.
   */
  x: number;
  y: number;
  z: number;
  /** How fast that point moves, world metres a second (a release gives the object this). */
  vx: number;
  vy: number;
  vz: number;
}

/** The answer to a request. One object is reused. */
export interface ActionAnswer {
  ok: boolean;
  reason: ActionReason;
  /** The reason in plain words, with the numbers ("the bar is 0.95 m; this hurdle clears 0.4 to 0.8 m"). */
  words: string;
}

/**
 * Hands and feet held to points in the world: what the layer needs of a limb hold (limbs in
 * the order of `ACTION_LIMBS`). `hold` is called every frame a limb is held, with where it
 * must be now.
 */
export interface ActionHolds {
  hold(limb: number, x: number, y: number, z: number): void;
  release(limb: number): void;
}

/** How a request is carried out. */
export interface ActionRequestOptions {
  /**
   * The plain way, for a comparison: the clip simply started at its distance, on whatever
   * foot, as recorded, with a plain ease; nothing fitted.
   */
  plain?: boolean;
}

/** Options for {@link createActionLayer}. */
export interface ActionLayerOptions {
  /** The rig root: the character's own frame, the bones under it. */
  root: Object3D;
  /** The motion layer it directs. */
  motion: MotionLayer;
  /** The set's actions, read on this rig ({@link buildActions}). */
  actions: ActionSet;
  /** Holds hands and feet to their contact points, when the character has it. */
  holds?: ActionHolds | null;
  /** The pelvis, by this rig's name. Default `Hips`. */
  hips?: string;
  /** The joints the action's points are (the order of `ACTION_POINTS`). Default SOMA's. */
  points?: readonly string[];
  /**
   * The ground's height under a world point (as the feet's layer takes it); absent, the
   * floor under the root: a landing is then never without a floor.
   */
  ground?: ((x: number, y: number, z: number) => number) | null;
  /** Told every event. */
  onEvent?: ((event: Readonly<ActionEvent>) => void) | null;
}

/** What the layer is doing, for a measurement and a debug view. */
export interface ActionMeasures {
  /** The frame the body came in at (within its take), and what the feet were off by. */
  entryFrame: number;
  entryCost: number;
  /** The strides' scale and the clock's rate in force. */
  stride: number;
  rate: number;
  /** Metres the take-off was from its mark, along the way and across it. */
  missAlong: number;
  missAside: number;
  /** Seconds in the air: the take's, and as played. */
  airTake: number;
  airPlayed: number;
  /** Metres the hips' arc rises, and metres travelled in the air. */
  rise: number;
  airMetres: number;
  /** Metres the feet clear the object by, as planned. */
  clearance: number;
  /** The speed carried, metres a second. */
  carried: number;
}

/** Actions on a character. */
export interface ActionLayer {
  /** The switch: off, the layer does nothing. */
  on: boolean;
  /** `idle`; `armed` (asked, waiting for the right foot and distance); `playing`. */
  readonly state: 'idle' | 'armed' | 'playing';
  /** Where in the action: `approach`, `entry`, `windup`, `act`, `recovery`, or `''`. */
  readonly phase: '' | 'approach' | 'entry' | 'windup' | 'act' | 'recovery';
  /** The action asked for or playing, or `''`. */
  readonly action: string;
  /** Metres the hips are lifted (or lowered) over the take's own height this frame. */
  readonly lift: number;
  readonly measures: ActionMeasures;
  /** The set's actions in force. */
  readonly actions: ActionSet;
  /**
   * Ask for an action, at an object when it needs one.
   *
   * @param name The action's name in the set.
   * @param target The object, as the game has it.
   * @param options How it is carried out.
   * @returns Whether it was taken, and if not, why.
   */
  request(
    name: string,
    target?: Readonly<ActionTarget> | null,
    options?: ActionRequestOptions,
  ): Readonly<ActionAnswer>;
  /**
   * Take a request back. An action already in its act cannot be taken back.
   *
   * @returns Whether it was.
   */
  cancel(): boolean;
  /**
   * Direct the motion layer for this frame. Before `motion.update`.
   *
   * @param frame The game's place, facing and wanted velocity (the motion layer's own frame).
   */
  direct(frame: Readonly<MotionFrame>): void;
  /** Take last frame's lift off the hips. Before the motion layer's own `restore`. */
  restore(): void;
  /**
   * Lay the fit over the pose (the hips' arc), hold the limbs, say what happened. After
   * `motion.update`.
   *
   * @param dt Seconds.
   */
  apply(dt: number): void;
  /**
   * Another set's actions (the motion layer moved to another table).
   *
   * @param actions The actions.
   */
  setActions(actions: ActionSet): void;
  /** Forget everything at once. */
  reset(): void;
}

/** Gravity, metres a second squared. */
const G = 9.81;
/** A body slower than this stands. */
const STANDING_MPS = 0.35;
/** The feet are in step when a way in costs less than this; it is taken at once. */
const ENTRY_GOOD = 14;
/** The most a way in may cost: over it the feet are on the wrong side of their stride. */
const ENTRY_MOST = 40;
/** How much a stride scaled to the end of its range counts beside the feet. */
const STRIDE_COUNTS = 6;
/** The room kept between a foot and the object's top, metres. */
const ROOM = 0.08;
/** The least and the most a ballistic arc rises, metres, and the least seconds it lasts. */
const RISE_LEAST = 0.1;
const RISE_MOST = 0.38;
const AIR_LEAST = 0.3;
/** The most a foot is tucked up, metres. */
const TUCK_MOST = 0.28;
/** How far either side of the object a foot is tucked up over it, metres. */
const TUCK_REACH = 0.5;
/** How far the body's own strides are shortened and lengthened on the approach. */
const APPROACH_LEAST = 0.86;
const APPROACH_MOST = 1.16;
/** With less of the run-up than this left, the strides keep the scale they have, metres. */
const FIT_UNTIL = 0.5;
/** The clock's range in a run-up, to carry the body's speed. */
const RATE_LEAST = 0.85;
const RATE_MOST = 1.5;
/** A landing with the floor further below than this has no floor. */
const NO_FLOOR = 0.4;
/** The points of each foot: its ankle and its toes. */
const LEFT_FOOT: readonly number[] = [2, 5];
const RIGHT_FOOT: readonly number[] = [3, 6];

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * Put actions on a character.
 *
 * @param options See {@link ActionLayerOptions}.
 * @returns The layer; set `on` to let it work.
 *
 * @example
 * ```ts
 * import { buildActions, createActionLayer, parseActionSources } from 'gameable/animation';
 *
 * const actions = createActionLayer({
 *   root: rigRoot,
 *   motion,
 *   actions: buildActions(parseActionSources(json).actions, motion.table, rigRoot),
 *   onEvent: (event) => console.log(event.name, event.action, event.reason),
 * });
 * actions.on = true;
 * // the game: hurdle that bar
 * const answer = actions.request('hurdle', { id: 7, x: 0, y: 0, z: 12, yaw: 0, height: 0.7, width: 1.2, depth: 0.04 });
 * if (!answer.ok) console.log(answer.words);
 * // every frame: actions.direct(frame); motion.update(frame); actions.apply(dt);
 * ```
 */
export function createActionLayer(options: ActionLayerOptions): ActionLayer {
  const root = options.root;
  const motion = options.motion;
  const direction = motion.direction;
  const holds = options.holds ?? null;
  const ground = options.ground ?? null;
  const onEvent = options.onEvent ?? null;
  let set = options.actions;
  const hips = root.getObjectByName(options.hips ?? 'Hips') ?? null;
  const pointNames = options.points ?? [
    'LeftHand',
    'RightHand',
    'LeftFoot',
    'RightFoot',
    'HeadEnd',
    'LeftToeBase',
    'RightToeBase',
  ];
  const pointBones: (Object3D | null)[] = [];
  for (let i = 0; i < ACTION_POINTS; i++)
    pointBones.push(root.getObjectByName(pointNames[i] ?? '') ?? null);

  // ---- what is asked
  let state: 'idle' | 'armed' | 'playing' = 'idle';
  let phase: '' | 'approach' | 'entry' | 'windup' | 'act' | 'recovery' = '';
  let clip: ActionClip | null = null;
  let kind: ActionKind | null = null;
  let plain = false;
  let hasTarget = false;
  const target: ActionTarget = { id: -1, x: 0, y: 0, z: 0, yaw: 0, height: 0, width: 0, depth: 0 };
  /** Whether a way in was ever within the strides' range. */
  let everInRange = false;
  /** The scale on the body's own strides while it approaches, and its stride's length, metres. */
  let approaching = 1;
  let strideNow = 0;
  /** Whether the approach lengthens the strides (1), shortens them (-1), or has not chosen (0). */
  let leaning = 0;

  // ---- the plan of the act
  /** The way across the object, as the body comes at it: a unit vector, and its facing. */
  let wayX = 0;
  let wayZ = 1;
  let wayYaw = 0;
  /** Metres before the object's middle the take-off is. */
  let gap = 0;
  /** The arc: metres it rises over the line between take-off and landing, seconds it lasts. */
  let arcRise = 0;
  let arcSeconds = 0;
  /** Metres the take is lifted over its act, where the air is as recorded. */
  let raise = 0;
  /**
   * The frames between which that lift is whole, when hands on the object set it (the lift
   * comes in from the act's start to the first and goes out from the second to its end);
   * -1 when the take's own rise shapes it.
   */
  let raiseFrom = -1;
  let raiseTo = -1;
  /** The speed carried through the act, metres a second, and the way it goes. */
  let carried = 0;
  let carryX = 0;
  let carryZ = 1;
  /** Seconds since the body was handed the way out while it wants to stand. */
  let easing = 0;
  let rate = 1;
  /** The strides' scale as last fitted. */
  let fitted = 1;
  let lastCursor = -1;
  let landedSaid = false;
  /** A landing to say at the next `apply`, and whether it found no floor. */
  let landing = false;
  let floorMissing = false;

  // ---- the hips' lift, and what was under it
  let lift = 0;
  let liftApplied = NaN;
  let liftBase = 0;

  // ---- limbs
  const touching = new Uint8Array(4);
  /** Per foot (left, right), 1 while it is tucked up over the object. */
  const tucked = new Uint8Array(2);
  const pointNow = new Float32Array(ACTION_POINTS * 3);
  const pointWas = new Float32Array(ACTION_POINTS * 3);
  let pointsKnown = false;
  let clipped = false;
  const v = new Vector3();
  const floorAt = new Vector3();

  /**
   * The height of the floor the body has just landed on, world metres: its lower sole's
   * (the foot that is down), and where the ground can be read under that foot, the
   * ground's own height there. A body that lands on a box or a ledge lands at ITS height.
   * The points must be this frame's.
   *
   * @returns The height.
   */
  function landedHeight(): number {
    let at = -1;
    let sole = Infinity;
    for (let p = 2; p <= 3; p++) {
      if (pointBones[p] === null) continue;
      const y = pointNow[p * 3 + 1] - set.restY[p];
      if (y < sole) {
        sole = y;
        at = p;
      }
    }
    if (at < 0) return root.getWorldPosition(floorAt).y;
    if (ground !== null) {
      const under = ground(pointNow[at * 3], sole, pointNow[at * 3 + 2]);
      if (Number.isFinite(under) && Math.abs(under - sole) <= NO_FLOOR) return under;
    }
    return sole;
  }

  const measures: ActionMeasures = {
    entryFrame: -1,
    entryCost: 0,
    stride: 1,
    rate: 1,
    missAlong: 0,
    missAside: 0,
    airTake: 0,
    airPlayed: 0,
    rise: 0,
    airMetres: 0,
    clearance: 0,
    carried: 0,
  };
  const event: ActionEvent = {
    name: 'started',
    action: '',
    limb: -1,
    target: -1,
    reason: '',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  };
  const answer: ActionAnswer = { ok: true, reason: '', words: '' };

  /**
   * Say an event.
   *
   * @param name What happened.
   * @param reason Why, for a failure.
   * @param limb The limb, or -1.
   * @param point The point of the body it happened at (an index into the points), or -1.
   * @param dt Seconds since the last frame, for the point's speed.
   * @param height With no point: the world height said (default: the floor the body is on).
   */
  function say(
    name: ActionEventName,
    reason: ActionReason = '',
    limb = -1,
    point = -1,
    dt = 0,
    height = NaN,
  ): void {
    if (onEvent === null) return;
    event.name = name;
    event.action = clip?.name ?? '';
    event.limb = limb;
    event.target = hasTarget ? target.id : -1;
    event.reason = reason;
    if (point >= 0) {
      const o = point * 3;
      event.x = pointNow[o];
      event.y = pointNow[o + 1];
      event.z = pointNow[o + 2];
      const known = pointsKnown && dt > 1e-5;
      event.vx = known ? (pointNow[o] - pointWas[o]) / dt : 0;
      event.vy = known ? (pointNow[o + 1] - pointWas[o + 1]) / dt : 0;
      event.vz = known ? (pointNow[o + 2] - pointWas[o + 2]) / dt : 0;
    } else {
      event.x = motion.debug.root[0];
      event.y = Number.isNaN(height) ? root.getWorldPosition(floorAt).y : height;
      event.z = motion.debug.root[1];
      event.vx = 0;
      event.vy = 0;
      event.vz = 0;
    }
    onEvent(event);
  }

  /** Give the motion layer back to its search, as it was. */
  function undirect(): void {
    direction.hold = false;
    direction.jumpTo = -1;
    direction.rate = 1;
    direction.stride = 1;
    direction.plain = false;
    direction.shift.fill(0);
  }

  /** Nothing asked, nothing playing. */
  function idle(): void {
    if (holds !== null) {
      for (let k = 0; k < 4; k++) if (touching[k] === 1) holds.release(k);
      for (let k = 0; k < 2; k++) if (tucked[k] === 1) holds.release(2 + k);
    }
    touching.fill(0);
    tucked.fill(0);
    state = 'idle';
    phase = '';
    clip = null;
    kind = null;
    plain = false;
    hasTarget = false;
    everInRange = false;
    approaching = 1;
    strideNow = 0;
    leaning = 0;
    lift = 0;
    rate = 1;
    fitted = 1;
    easing = 0;
    lastCursor = -1;
    landedSaid = false;
    landing = false;
    floorMissing = false;
    clipped = false;
    measures.stride = 1;
    measures.rate = 1;
  }

  /**
   * The action ends without being done.
   *
   * @param reason Why.
   */
  function fail(reason: ActionReason): void {
    say('failed', reason);
    undirect();
    idle();
  }

  /**
   * Refuse a request.
   *
   * @param reason Why.
   * @param words The same in plain words.
   * @returns The answer.
   */
  function refuse(reason: ActionReason, words: string): Readonly<ActionAnswer> {
    answer.ok = false;
    answer.reason = reason;
    answer.words = words;
    return answer;
  }

  /**
   * Where the body is against the target: metres to its middle along the way across it,
   * metres its line is to the body's left, and how far the body's facing is off the way.
   *
   * @param out Three numbers: along, aside, the turn.
   */
  function against(out: Float32Array): void {
    const rx = motion.debug.root[0];
    const rz = motion.debug.root[1];
    const dx = target.x - rx;
    const dz = target.z - rz;
    out[0] = dx * wayX + dz * wayZ;
    out[1] = dx * wayZ - dz * wayX;
    out[2] = wrapAngle(wayYaw - motion.debug.root[2]);
  }
  const where = new Float32Array(3);

  /**
   * Plan the act for the speed the body will have: the arc's rise and length, the take-off's
   * place before the object, the lift where the air is as recorded.
   *
   * @param speed The speed carried, metres a second.
   */
  function plan(speed: number): void {
    const c = clip;
    const k = kind;
    if (c === null) return;
    const n0 = c.actFirst - c.first;
    const frames = c.actLast - c.actFirst;
    carried = speed;
    measures.carried = speed;
    measures.airTake = c.airSeconds;
    const over = hasTarget && c.object !== null ? target.height - c.object.height : 0;
    if (k === null || k.air !== 'ballistic' || plain || frames < 2) {
      // As recorded: the take's own path; the height fitted by lifting its own rise.
      arcRise = 0;
      arcSeconds = c.airSeconds;
      // (Under a beam the take goes as it is: the request's range says which beams it fits.)
      raise =
        c.object?.kind === 'beam'
          ? 0
          : over + (hasTarget && c.clearance < ROOM ? ROOM - c.clearance : 0);
      raiseFrom = -1;
      raiseTo = -1;
      if (hasTarget) {
        // Hands on the object: the body is lifted so the hand that is on it longest meets
        // the real object's top (a read can have a body off the floor too low or too high;
        // the hand on the object says where it truly was).
        let longest = 0;
        for (const contact of c.contacts) {
          const span = contact.last - contact.first;
          if (contact.limb > 1 || span <= longest) continue;
          longest = span;
          let height = 0;
          for (let f = contact.first; f <= contact.last; f++)
            height += c.points[((f - c.first) * ACTION_POINTS + contact.limb) * 3 + 1];
          raise = target.height + 0.03 - height / (span + 1);
        }
        for (const contact of c.contacts) {
          if (contact.limb > 1) continue;
          raiseFrom = raiseFrom < 0 ? contact.first : Math.min(raiseFrom, contact.first);
          raiseTo = Math.max(raiseTo, contact.last);
        }
      }
      if (plain) raise = 0;
      gap = c.object !== null ? c.object.ahead - c.path[n0 * 3 + 1] : 0;
      measures.airPlayed = c.airSeconds;
      measures.rise = c.peak + raise;
      measures.airMetres = c.travel[c.actLast - c.first] - c.travel[n0];
      measures.clearance =
        c.headroom !== Infinity
          ? c.headroom + over
          : c.clearance === Infinity
            ? 0
            : c.clearance + raise;
      return;
    }
    raise = 0;
    // Where in the air the object's middle is passed: as the take has it, kept near the top.
    let share = 0.5;
    if (c.object !== null) {
      const z0 = c.path[n0 * 3 + 1];
      const z1 = c.path[(c.actLast - c.first) * 3 + 1];
      if (z1 - z0 > 0.2) share = clamp((c.object.ahead - z0) / (z1 - z0), 0.4, 0.6);
    }
    // The arc that clears the object: found in a few rounds (a higher arc lasts longer and
    // carries further, which moves the frames a foot is over the object at).
    let riseNow = Math.max(RISE_LEAST, c.peak);
    let seconds = c.airSeconds;
    const y0 = set.table.hipsPosition[c.actFirst * 3 + 1];
    const y1 = set.table.hipsPosition[c.actLast * 3 + 1];
    let room = Infinity;
    for (let round = 0; round < 4; round++) {
      // (the take's frames are played no slower than seven tenths of their own clock)
      seconds = clamp(
        2 * Math.sqrt((2 * riseNow) / G),
        AIR_LEAST,
        Math.max(AIR_LEAST, c.airSeconds / 0.7),
      );
      if (!hasTarget || c.object === null || c.clearance === Infinity) break;
      const metres = speed * seconds;
      const half = target.depth / 2 + 0.1;
      let need = 0;
      room = Infinity;
      for (let i = 0; i <= frames; i++) {
        const u = i / frames;
        const bump = 4 * u * (1 - u);
        const rootAhead = (u - share) * metres;
        const p = (n0 + i) * ACTION_POINTS * 3;
        for (let s = 0; s < 4; s++) {
          const point = s < 2 ? 2 + s : 3 + s;
          const o = p + point * 3;
          if (Math.abs(rootAhead + c.points[o + 2]) > half) continue;
          // the sole over the floor on the arc: the hips' arc, the foot against the hips as posed
          const hipsTake = set.table.hipsPosition[(c.actFirst + i) * 3 + 1];
          const sole = c.points[o + 1] - set.restY[point] - hipsTake + y0 + (y1 - y0) * u;
          const lack = target.height + ROOM - sole;
          room = Math.min(room, sole + riseNow * bump - target.height);
          if (bump > 0.05) need = Math.max(need, lack / bump);
        }
      }
      // (No higher than a body jumps in stride: what the arc cannot clear, the feet are
      // tucked up over, as a hurdler's are.)
      const next = clamp(need, Math.max(RISE_LEAST, c.peak), Math.max(RISE_MOST, c.peak));
      if (Math.abs(next - riseNow) < 0.005) break;
      riseNow = next;
    }
    arcRise = riseNow;
    arcSeconds = seconds;
    gap = share * speed * seconds;
    measures.airPlayed = seconds;
    measures.rise = riseNow;
    measures.airMetres = speed * seconds;
    measures.clearance = room === Infinity ? 0 : room;
  }

  /**
   * Come into the action at a frame.
   *
   * @param frame The frame of the set.
   * @param cost What the feet were off by.
   */
  function enter(frame: number, cost: number): void {
    const c = clip;
    if (c === null) return;
    direction.jumpTo = frame;
    direction.hold = true;
    direction.plain = plain;
    direction.stride = 1;
    direction.rate = 1;
    approaching = 1;
    state = 'playing';
    phase = 'entry';
    lastCursor = frame;
    landedSaid = false;
    easing = 0;
    measures.entryFrame = frame - set.table.data.takes[c.take].first;
    measures.entryCost = cost;
    say('started');
  }

  /** Armed: look for the way in. */
  function seek(): void {
    const c = clip;
    const k = kind;
    if (c === null) return;
    const table = set.table;
    const cursor = motion.engaged && motion.cursor >= 0 ? Math.floor(motion.cursor) : -1;
    const speed = Math.hypot(motion.velocity[0], motion.velocity[1]);
    const standing = cursor < 0 || speed < STANDING_MPS;
    phase = 'approach';
    const n0 = c.actFirst - c.first;

    if (!hasTarget) {
      // Anywhere: now, at the frame the feet are nearest (a standing body: its own start).
      if (standing) {
        plan(0);
        enter(c.start, 0);
        return;
      }
      let best = -1;
      let bestCost = Infinity;
      for (let f = c.entryFirst; f <= c.entryLast; f++) {
        const cost = poseCost(table, cursor, f);
        if (cost < bestCost) {
          bestCost = cost;
          best = f;
        }
      }
      plan(speed);
      enter(best >= 0 ? best : c.start, bestCost);
      return;
    }

    // At an object. The way across it, from the side the body is on.
    against(where);
    if (where[0] < 0 && state === 'armed' && !everInRange) {
      wayX = -wayX;
      wayZ = -wayZ;
      wayYaw = wrapAngle(wayYaw + Math.PI);
      against(where);
    }
    const lo = k?.stride[0] ?? 0.8;
    const hi = k?.stride[1] ?? 1.25;
    const lined =
      Math.abs(where[1]) <= (k?.aside ?? 0.45) && Math.abs(where[2]) <= (k?.heading ?? 0.45);

    if (plain) {
      // The plain way: the clip started where its own distance says, on whatever foot.
      plan(speed);
      const from = Math.max(c.entryFirst, c.actFirst - Math.round(0.5 * table.data.fps));
      const reach = c.object !== null ? c.object.ahead - c.path[(from - c.first) * 3 + 1] : 0;
      if (where[0] <= reach) enter(from, 0);
      return;
    }

    if (standing) {
      // From standing: the action's own run-up, from its start, when the object is that far.
      plan(c.speedIn);
      const run = c.travel[n0] - c.travel[c.start - c.first];
      const scale = run > 0.05 ? (where[0] - gap) / run : 1;
      if (scale > hi) return; // too far: wait (the game may walk the body closer)
      if (scale < lo) {
        fail('too-close');
        return;
      }
      if (!lined) {
        fail('not-lined-up');
        return;
      }
      enter(c.start, 0);
      return;
    }

    // In motion: the frames of the run-up from which the strides, scaled within range, put
    // the take-off on its mark; of those, the one the feet are nearest.
    plan(speed);
    let best = -1;
    let bestCost = Infinity;
    let leastRun = Infinity;
    let anyInRange = false;
    for (let f = c.entryFirst; f <= c.entryLast; f++) {
      const run = c.travel[n0] - c.travel[f - c.first];
      if (run < 0.25) continue;
      leastRun = Math.min(leastRun, run);
      const scale = (where[0] - gap) / run;
      if (scale < lo || scale > hi) continue;
      anyInRange = true;
      const off = (scale - 1) / Math.max(1e-3, scale > 1 ? hi - 1 : 1 - lo);
      const cost = poseCost(table, cursor, f) + STRIDE_COUNTS * off * off;
      if (cost < bestCost) {
        bestCost = cost;
        best = f;
      }
    }
    if (anyInRange) everInRange = true;
    // ---- the approach: still out from the run-up, the body's own strides are lengthened or
    // shortened a little so that it arrives at the run-up on the foot the run-up is on (no
    // stutter step: the correction is spread over every stride left). The run-up's frame
    // the feet are in step with now says how far from the mark that foot falls in the take;
    // whole strides of the body's own gait must fill the rest.
    let approach = 1;
    if (lined) {
      let inStep = -1;
      let inStepCost = Infinity;
      for (let f = c.entryFirst; f <= c.entryLast; f++) {
        const cost = poseCost(table, cursor, f);
        if (cost < inStepCost) {
          inStepCost = cost;
          inStep = f;
        }
      }
      // the body's own stride now: how far its take travels until the feet are back in step
      const takeNow = table.data.takes[table.data.takeOf[cursor]];
      let again = -1;
      let againCost = Infinity;
      const fps = table.data.fps;
      for (let j = Math.round(fps * 0.4); j <= Math.round(fps * 0.95); j++) {
        if (cursor + j > takeNow.last) break;
        const cost = poseCost(table, cursor, cursor + j);
        if (cost < againCost) {
          againCost = cost;
          again = cursor + j;
        }
      }
      if (again >= 0) {
        const read = set.travel[again] - set.travel[cursor];
        strideNow = strideNow > 0 ? strideNow + (read - strideNow) * 0.1 : read;
      }
      if (inStep >= 0 && strideNow > 0.3) {
        const out = where[0] - gap - (c.travel[n0] - c.travel[inStep - c.first]);
        const strides = out / strideNow;
        // Longer strides (fewer of them) or shorter (one more): chosen once, by which is
        // nearer, and kept, so the body does not waver between the two; changed only when
        // the way chosen can no longer be reached and the other can.
        const fewer = Math.floor(strides);
        const longer = fewer >= 1 ? strides / fewer : Infinity;
        const shorter = strides / (fewer + 1);
        if (leaning === 0) leaning = longer - 1 < 1 - shorter ? 1 : -1;
        else if (leaning > 0 && longer > APPROACH_MOST + 0.08 && shorter >= APPROACH_LEAST)
          leaning = -1;
        else if (leaning < 0 && shorter < APPROACH_LEAST - 0.08 && longer <= APPROACH_MOST)
          leaning = 1;
        if (strides > 0.5)
          approach = clamp(leaning > 0 ? longer : shorter, APPROACH_LEAST, APPROACH_MOST);
      }
    }
    approaching += (approach - approaching) * 0.08;
    direction.stride = approaching;
    // (the cadence makes up for the strides' length: the body keeps its speed)
    direction.rate = clamp(1 / approaching, 0.9, 1.12);
    measures.stride = approaching;
    // Past the last place a way in could be: it failed.
    if (where[0] - gap < lo * leastRun) {
      fail(!everInRange ? 'too-close' : !lined ? 'not-lined-up' : 'wrong-foot');
      return;
    }
    if (best < 0 || !lined) return;
    // In step: taken. Not in step: wait for a better frame while there is room, and take the
    // best there is at the last moment if the feet are near enough.
    const lastChance = where[0] - gap - speed * 0.12 < lo * leastRun;
    if (bestCost <= ENTRY_GOOD || (lastChance && bestCost <= ENTRY_MOST)) enter(best, bestCost);
  }

  /**
   * Playing: the strides, the clock and the body's travel for this frame.
   *
   * @param frame The motion layer's frame.
   */
  function drive(frame: Readonly<MotionFrame>): void {
    const c = clip;
    const k = kind;
    if (c === null) return;
    const table = set.table;
    const dt = frame.dt > 0 ? frame.dt : 0;
    const cursor = motion.cursor >= 0 ? motion.cursor : lastCursor;
    const f = clamp(Math.floor(cursor), c.first, c.last);
    const speedNow = Math.hypot(motion.velocity[0], motion.velocity[1]);
    const wantsToMove = Math.hypot(frame.vx, frame.vz) > 0.15;
    const ballistic = k !== null && k.air === 'ballistic' && !plain;
    let wantRate = 1;
    let stride = 1;

    if (f < c.actFirst) {
      // ---- the run-up (or the gathering): fitted to the take-off's mark
      phase = f >= c.windupFirst && c.windupFirst < c.actFirst ? 'windup' : 'entry';
      if (hasTarget && !plain) {
        against(where);
        const run = c.travel[c.actFirst - c.first] - c.travel[f - c.first];
        stride = fitted;
        if (run > FIT_UNTIL) {
          const lo = (k?.stride[0] ?? 0.8) - 0.1;
          const hi = (k?.stride[1] ?? 1.25) + 0.1;
          stride = clamp((where[0] - gap) / run, lo, hi);
          fitted = stride;
          // steered onto the line and the way across, by the share of the run this frame is
          const step = Math.min(1, (table.rootSpeed[f] * stride * dt) / run);
          direction.shift[0] += where[1] * wayZ * step;
          direction.shift[1] += -where[1] * wayX * step;
          direction.shift[2] += where[2] * step;
        }
        measures.missAlong = where[0] - gap;
        measures.missAside = where[1];
      }
      // the clock: the body's speed carried through the run-up
      if (!plain && carried > STANDING_MPS && table.rootSpeed[f] > 0.8)
        wantRate = clamp(carried / (table.rootSpeed[f] * stride), RATE_LEAST, RATE_MOST);
      // the way it travels as it leaves the floor: across the object; anywhere else, as it goes
      if (hasTarget && !plain) {
        carryX = wayX;
        carryZ = wayZ;
      } else if (speedNow > 0.05) {
        carryX = motion.velocity[0] / speedNow;
        carryZ = motion.velocity[1] / speedNow;
      } else {
        carryX = Math.sin(motion.debug.root[2]);
        carryZ = Math.cos(motion.debug.root[2]);
      }
    } else if (f < c.actLast) {
      // ---- the act
      // It leaves the floor with the speed it came in with when the action is done in stride;
      // one that gathers on the spot leaves with the speed it has, on the arc for that speed.
      if (phase !== 'act' && ballistic && !k.inStride) plan(speedNow);
      phase = 'act';
      if (ballistic) {
        wantRate = c.airSeconds / Math.max(AIR_LEAST, arcSeconds);
        stride = 0;
        direction.shift[0] += carryX * carried * dt;
        direction.shift[1] += carryZ * carried * dt;
      }
    } else {
      // ---- the recovery, and the way out
      phase = 'recovery';
      if (!landedSaid) {
        landedSaid = true;
        landing = true;
        // A landing needs a floor: where the physics has none within reach, it is a fall.
        if (ground !== null && !plain) {
          const rx = motion.debug.root[0];
          const rz = motion.debug.root[1];
          root.getWorldPosition(v);
          const under = ground(rx, v.y, rz);
          floorMissing = !Number.isFinite(under) || v.y - under > NO_FLOOR;
        }
      }
      const out = f >= c.exitFirst;
      if (ballistic && carried > STANDING_MPS && k.inStride) {
        if (wantsToMove) {
          // carried on into the run: the take's own slowing is not played
          stride = 0;
          direction.shift[0] += carryX * carried * dt;
          direction.shift[1] += carryZ * carried * dt;
          wantRate = clamp(carried / Math.max(0.5, table.rootSpeed[f]), 1, 2.2);
        } else {
          // it wants to stand: the speed carried eases into the take's own stop
          easing += dt;
          const left = Math.max(0, 1 - easing / 0.45);
          stride = 1 - left;
          direction.shift[0] += carryX * carried * dt * left;
          direction.shift[1] += carryZ * carried * dt * left;
        }
      }
      if ((out && wantsToMove) || f >= c.exitLast - 1) {
        // Handed back: the search takes the body by the pose it is in.
        say('done');
        undirect();
        direction.release = true;
        idle();
        return;
      }
    }
    // The clock eases to its rate over a twentieth of a second: no joint's speed steps.
    rate += (wantRate - rate) * (dt > 0 ? 1 - Math.exp(-dt / 0.05) : 1);
    direction.rate = rate;
    direction.stride = stride;
    direction.hold = true;
    measures.rate = rate;
    measures.stride = stride;
    lastCursor = cursor;
  }

  const layer: ActionLayer = {
    on: false,
    get state() {
      return state;
    },
    get phase() {
      return phase;
    },
    get action() {
      return clip?.name ?? '';
    },
    get lift() {
      return lift;
    },
    measures,
    get actions() {
      return set;
    },

    request(name, wanted = null, how = {}) {
      if (!layer.on) return refuse('busy', 'actions are switched off on this character');
      let found: ActionClip | null = null;
      for (const c of set.clips) if (c.name === name) found = c;
      if (found === null)
        return refuse('unknown-action', `this character's set has no action named ${name}`);
      // A new request may come while armed, and while playing before the act or after its landing.
      if (state === 'playing' && clip !== null) {
        const f = Math.floor(motion.cursor);
        if (f >= clip.windupFirst && f < clip.exitFirst)
          return refuse('busy', `${clip.name} is under way and cannot be left before it lands`);
      }
      if (motion.gate <= 0 || !motion.on) return refuse('hit', 'the body is reacting to a hit');
      const k = actionKindOf(found.kind);
      if (found.object !== null && wanted === null && k !== null && k.object !== 'gap')
        return refuse('needs-object', `${name} is done at an object: none was given`);
      if (wanted !== null && found.object !== null && k !== null && how.plain !== true) {
        const over = wanted.height - found.object.height;
        if (over > k.height[1] + 1e-6)
          return refuse(
            'too-high',
            `the object is ${wanted.height.toFixed(2)} m high; ${name} takes ${(found.object.height + k.height[0]).toFixed(2)} to ${(found.object.height + k.height[1]).toFixed(2)} m`,
          );
        if (over < k.height[0] - 1e-6)
          return refuse(
            'too-low',
            `the object is ${wanted.height.toFixed(2)} m high; ${name} takes ${(found.object.height + k.height[0]).toFixed(2)} to ${(found.object.height + k.height[1]).toFixed(2)} m`,
          );
      }
      if (state !== 'idle') {
        say('failed', 'cancelled');
        undirect();
        idle();
      }
      clip = found;
      kind = k;
      plain = how.plain === true;
      hasTarget = wanted !== null && found.object !== null;
      if (wanted !== null) {
        target.id = wanted.id;
        target.x = wanted.x;
        target.y = wanted.y;
        target.z = wanted.z;
        target.yaw = wanted.yaw;
        target.height = wanted.height;
        target.width = wanted.width;
        target.depth = wanted.depth;
        wayYaw = wanted.yaw;
        wayX = Math.sin(wayYaw);
        wayZ = Math.cos(wayYaw);
      }
      everInRange = false;
      state = 'armed';
      phase = 'approach';
      answer.ok = true;
      answer.reason = '';
      answer.words = '';
      return answer;
    },

    cancel() {
      if (state === 'idle') return false;
      if (state === 'playing' && clip !== null) {
        const f = Math.floor(motion.cursor);
        if (f >= clip.windupFirst && f < clip.exitFirst) return false;
        direction.release = true;
      }
      fail('cancelled');
      return true;
    },

    direct(frame) {
      if (!layer.on || state === 'idle') return;
      // A body reacting to a hit is the physics': the action is over.
      if (motion.gate <= 0 || !motion.on) {
        fail('hit');
        return;
      }
      if (state === 'armed') seek();
      else if (motion.cursor < 0 && lastCursor >= 0 && direction.jumpTo < 0) {
        // the motion layer forgot the take (a teleport, a reset): nothing to play
        fail('cancelled');
      } else if (direction.jumpTo < 0) drive(frame);
      // (else: the motion layer has not yet gone to the action's frame; it is asked again)
    },

    restore() {
      if (hips !== null && hips.position.y === liftApplied) hips.position.y = liftBase;
      liftApplied = NaN;
    },

    apply(dt) {
      lift = 0;
      if (!layer.on || state !== 'playing' || clip === null) {
        pointsKnown = false;
        return;
      }
      const c = clip;
      const table = set.table;
      const cursor = motion.cursor;
      if (cursor < 0) return;
      const f = clamp(Math.floor(cursor), c.first, c.last);
      const i = f - c.first;
      const ballistic = kind !== null && kind.air === 'ballistic' && !plain;

      // ---- the hips' height over the act
      if (f >= c.actFirst && f <= c.actLast && c.actLast > c.actFirst) {
        const u = clamp((cursor - c.actFirst) / (c.actLast - c.actFirst), 0, 1);
        if (ballistic) {
          // the arc gravity gives, in place of the take's own height
          const y0 = table.hipsPosition[c.actFirst * 3 + 1];
          const y1 = table.hipsPosition[c.actLast * 3 + 1];
          const f1 = Math.min(c.actLast, f + 1);
          const t = cursor - f;
          const takeY =
            table.hipsPosition[f * 3 + 1] +
            (table.hipsPosition[f1 * 3 + 1] - table.hipsPosition[f * 3 + 1]) * t;
          lift = y0 + (y1 - y0) * u + 4 * arcRise * u * (1 - u) - takeY;
        } else if (raise !== 0 && raiseFrom >= 0) {
          // whole while a hand is on the object, eased in before and out after
          const before = clamp((cursor - c.actFirst) / Math.max(1, raiseFrom - c.actFirst), 0, 1);
          const after = clamp((c.actLast - cursor) / Math.max(1, c.actLast - raiseTo), 0, 1);
          const w = Math.min(before, after);
          lift = raise * w * w * (3 - 2 * w);
        } else if (raise !== 0) {
          const i1 = Math.min(c.last - c.first, i + 1);
          const own = c.rise[i] + (c.rise[i1] - c.rise[i]) * (cursor - f);
          lift = raise * (c.peak > 0.03 ? own : Math.sin(Math.PI * u) ** 2);
        }
      }
      if (hips !== null && lift !== 0) {
        liftBase = hips.position.y;
        hips.position.y += lift;
        liftApplied = hips.position.y;
      }

      // ---- the body's points in the world, now and a frame ago
      pointWas.set(pointNow);
      for (let p = 0; p < ACTION_POINTS; p++) {
        const b = pointBones[p];
        if (b === null) continue;
        b.getWorldPosition(v);
        pointNow[p * 3] = v.x;
        pointNow[p * 3 + 1] = v.y;
        pointNow[p * 3 + 2] = v.z;
      }

      // ---- hands and feet on the object
      for (const contact of c.contacts) {
        const k = contact.limb;
        const on = f >= contact.first && f <= contact.last;
        if (on && touching[k] === 0) {
          touching[k] = 1;
          // held where it comes down, on the object's top when it is over it
          if (holds !== null) {
            const o = k * 3;
            let y = pointNow[o + 1];
            if (hasTarget) {
              const dx = pointNow[o] - target.x;
              const dz = pointNow[o + 2] - target.z;
              const along = dx * wayX + dz * wayZ;
              const aside = dx * wayZ - dz * wayX;
              if (Math.abs(along) <= target.depth / 2 + 0.1 && Math.abs(aside) <= target.width / 2)
                y = target.y + target.height + (k < 2 ? 0.02 : set.restY[k]);
            }
            pointNow[o + 1] = y;
            holds.hold(k, pointNow[o], y, pointNow[o + 2]);
          }
          say('contact', '', k, k, dt);
        } else if (!on && touching[k] === 1) {
          touching[k] = 0;
          holds?.release(k);
        }
      }

      // ---- a release: the thing held goes with the hand's own speed
      if (c.release >= 0 && lastCursor < c.release && cursor >= c.release)
        say('release', '', 1, 1, dt);

      // ---- the feet tucked up over the object, where the arc alone does not clear it
      if (holds !== null && hasTarget && !plain && c.clearance !== Infinity) {
        const top = target.y + target.height + ROOM;
        for (let k = 0; k < 2; k++) {
          let up = 0;
          if (f >= c.actFirst && f <= c.actLast) {
            // the ankle and the toes: whichever is lower over the object decides
            for (const p of k === 0 ? LEFT_FOOT : RIGHT_FOOT) {
              const o = p * 3;
              const dx = pointNow[o] - target.x;
              const dz = pointNow[o + 2] - target.z;
              const along = Math.abs(dx * wayX + dz * wayZ) - target.depth / 2;
              const aside = Math.abs(dx * wayZ - dz * wayX);
              if (along >= TUCK_REACH || aside > target.width / 2 + 0.1) continue;
              const near = 1 - clamp(along / TUCK_REACH, 0, 1);
              const share = near * near * (3 - 2 * near);
              up = Math.max(up, (top - (pointNow[o + 1] - set.restY[p])) * share);
            }
          }
          const ankle = (2 + k) * 3;
          // (no further than a leg folds without its knee turning over)
          up = Math.min(up, TUCK_MOST);
          if (up > 0.005) {
            tucked[k] = 1;
            holds.hold(2 + k, pointNow[ankle], pointNow[ankle + 1] + up, pointNow[ankle + 2]);
            for (const p of k === 0 ? LEFT_FOOT : RIGHT_FOOT) pointNow[p * 3 + 1] += up;
          } else if (tucked[k] === 1) {
            tucked[k] = 0;
            holds.release(2 + k);
          }
        }
      }

      // ---- a foot through the object: clipped (the physics takes the flinch)
      if (hasTarget && !clipped && f >= c.actFirst && f <= c.actLast && c.clearance !== Infinity) {
        for (let s = 0; s < 4; s++) {
          const p = s < 2 ? 2 + s : 3 + s;
          const o = p * 3;
          const dx = pointNow[o] - target.x;
          const dz = pointNow[o + 2] - target.z;
          const along = dx * wayX + dz * wayZ;
          const aside = dx * wayZ - dz * wayX;
          if (
            Math.abs(along) <= target.depth / 2 + 0.02 &&
            Math.abs(aside) <= target.width / 2 &&
            pointNow[o + 1] - set.restY[p] < target.y + target.height - 0.01
          ) {
            clipped = true;
            say('failed', 'clipped', s < 2 ? 2 + s : s, p, dt);
            break;
          }
        }
      }
      // ---- the head against a beam it goes under: the same
      if (hasTarget && !clipped && c.headroom !== Infinity && f >= c.actFirst && f <= c.actLast) {
        const o = ACTION_POINT_HEAD * 3;
        const dx = pointNow[o] - target.x;
        const dz = pointNow[o + 2] - target.z;
        if (
          Math.abs(dx * wayX + dz * wayZ) <= target.depth / 2 + 0.02 &&
          Math.abs(dx * wayZ - dz * wayX) <= target.width / 2 &&
          pointNow[o + 1] > target.y + target.height + 0.01
        ) {
          clipped = true;
          say('failed', 'clipped', -1, ACTION_POINT_HEAD, dt);
        }
      }
      pointsKnown = true;

      // ---- the landing: said once; without a floor under it, it is a fall
      if (landing) {
        landing = false;
        if (floorMissing) fail('no-floor');
        else say('landed', '', -1, -1, dt, landedHeight());
      }
    },

    setActions(actions) {
      if (actions === set) return;
      if (state !== 'idle') fail('cancelled');
      set = actions;
    },

    reset() {
      undirect();
      idle();
      liftApplied = NaN;
      pointsKnown = false;
    },
  };
  return layer;
}
