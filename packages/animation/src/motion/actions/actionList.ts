/**
 * actionList — the actions a character can be asked to do, version 1, in one place.
 *
 * Each entry says what the action is, what it needs of an object, how far the engine may
 * fit the performer's take to an object that differs from the one in the take (beyond that
 * the request is refused, with a reason a game can read), how it is entered, and where it
 * stands today. The takes themselves live in a motion set's `actions` list
 * ({@link ./actionData}); an action whose take does not exist yet is still stated here, so a
 * game can see the whole set and the take can be dropped in.
 */

/** What an action is done at. */
export type ActionObjectKind =
  'none' | 'bar' | 'beam' | 'box' | 'ledge' | 'low-box' | 'gap' | 'seat' | 'crate' | 'ball';

/**
 * Where an action stands today. `built-seen`: built and seen on screen (the note says when
 * it does not yet read as meant: today only the hurdle and the jump do); `built-not-seen`:
 * built, run, not yet right on screen; `designed`: stated, never run; `waiting-for-take`:
 * it needs a take that does not exist yet, or one remade.
 */
export type ActionStatus = 'built-seen' | 'built-not-seen' | 'designed' | 'waiting-for-take';

/** How the time off the ground is played. */
export type ActionAir =
  /** As the take has it. */
  | 'as-recorded'
  /** As long as a body takes to rise and fall that far, the run's speed carried across. */
  | 'ballistic';

/** One action of the list. */
export interface ActionKind {
  /** What a game asks for. */
  readonly kind: string;
  /** In plain words. */
  readonly title: string;
  /** Whether it is used at speed, in stride (the first class), or from standing. */
  readonly inStride: boolean;
  /** What a body may be doing when it is asked: the entry is chosen by pose and foot. */
  readonly from: readonly ('standing' | 'walking' | 'running')[];
  /** The object it needs (`none`: it is done anywhere). */
  readonly object: ActionObjectKind;
  /** What of the object the take is fitted to. */
  readonly fits: readonly (
    'take-off spot' | 'height' | 'hand placement' | 'seat height' | 'length'
  )[];
  /** Metres the real object's height may be under (negative) and over the take's. */
  readonly height: readonly [number, number];
  /** How far the strides of the run-up may be shortened and lengthened (1 is as recorded). */
  readonly stride: readonly [number, number];
  /** Metres the body may be off the line through the object's middle when it comes in. */
  readonly aside: number;
  /** Radians its heading may be off the way across the object. */
  readonly heading: number;
  /** How the time off the ground is played. */
  readonly air: ActionAir;
  /** The limbs that touch the object (held to their contact points). */
  readonly touches: readonly ('left-hand' | 'right-hand' | 'left-foot' | 'right-foot')[];
  /** What the physics does in it. */
  readonly physics: string;
  /** Where it stands today. */
  readonly status: ActionStatus;
  /** What is missing, when something is. */
  readonly note: string;
}

const RUN_IN: readonly ('standing' | 'walking' | 'running')[] = ['running', 'walking', 'standing'];
const STRIDE: readonly [number, number] = [0.8, 1.25];

/**
 * The list, version 1. The first class is what a running game uses in stride; the second is
 * done from standing or a walk.
 *
 * @example
 * ```ts
 * import { ACTION_LIST } from 'gameable/animation';
 *
 * for (const action of ACTION_LIST) console.log(action.kind, action.status, action.title);
 * ```
 */
export const ACTION_LIST: readonly ActionKind[] = Object.freeze([
  {
    kind: 'hurdle',
    title: 'Hurdle a low bar at a run and keep running',
    inStride: true,
    from: RUN_IN,
    object: 'bar',
    fits: ['take-off spot', 'height'],
    height: [-0.2, 0.2],
    stride: STRIDE,
    aside: 0.45,
    heading: 0.45,
    air: 'ballistic',
    touches: [],
    physics:
      'the bar is a body: a clipped bar is knocked off its posts and the runner flinches; a hit in the air hands over to the fall',
    status: 'built-seen',
    note: '',
  },
  {
    kind: 'jump-over',
    title: 'Jump over a gap or a low object at a run and keep running',
    inStride: true,
    from: RUN_IN,
    object: 'gap',
    fits: ['take-off spot', 'length'],
    height: [-0.3, 0.15],
    stride: STRIDE,
    aside: 0.45,
    heading: 0.45,
    air: 'ballistic',
    touches: [],
    physics: 'a landing with no floor under it hands over to the fall',
    status: 'waiting-for-take',
    note: 'from a run it fails with the reason wrong-foot: the only forward jump take starts from a slow step; the running gap take read as a crouch and is to be remade',
  },
  {
    kind: 'vault',
    title: 'Vault a waist-high box at a run, a hand on it, and keep running',
    inStride: true,
    from: RUN_IN,
    object: 'box',
    fits: ['take-off spot', 'height', 'hand placement'],
    height: [-0.15, 0.15],
    stride: STRIDE,
    aside: 0.3,
    heading: 0.35,
    air: 'as-recorded',
    touches: ['left-hand', 'right-hand'],
    physics: 'the hand is held on the box; a box that is not fixed is pushed by it',
    status: 'built-seen',
    note: 'works, but reads as a crouch over the box, not yet a clean vault; the read of a body off the floor sits about half a metre low: the hands on the box set the height',
  },
  {
    kind: 'jump-onto',
    title: 'Jump up onto a box at a run and off the far side',
    inStride: true,
    from: RUN_IN,
    object: 'low-box',
    fits: ['take-off spot', 'height'],
    height: [-0.15, 0.2],
    stride: STRIDE,
    aside: 0.3,
    heading: 0.35,
    air: 'ballistic',
    touches: ['left-foot', 'right-foot'],
    physics: 'the feet land on the box as the physics has it; a missed box hands over to the fall',
    status: 'waiting-for-take',
    note: 'a take exists (one foot on a 0.4 m box and off the far side); `landed` now says the height of the floor landed on, for a game to move its walker to; the drawn body is not yet eased over that change of floor',
  },
  {
    kind: 'slide-under',
    title: 'Slide or duck under a bar at a run',
    inStride: true,
    from: RUN_IN,
    object: 'beam',
    fits: ['take-off spot', 'height'],
    height: [-0.15, 0.6],
    stride: STRIDE,
    aside: 0.45,
    heading: 0.45,
    air: 'as-recorded',
    touches: [],
    physics: 'a head or a shoulder that meets the beam is a hit: the runner flinches or falls',
    status: 'waiting-for-take',
    note: 'a take exists (a dive under a 1.0 m bar on his front); its read stalls where he lies, so the engine must carry the body',
  },
  {
    kind: 'spin',
    title: 'A full turn on the move, as a dodge',
    inStride: true,
    from: ['running', 'walking'],
    object: 'none',
    fits: [],
    height: [0, 0],
    stride: STRIDE,
    aside: 0,
    heading: 0,
    air: 'as-recorded',
    touches: [],
    physics: 'a hit in the turn hands over to the flinch or the fall',
    status: 'waiting-for-take',
    note: 'a take exists (one full turn on the move); its read lifts him 20 cm off the floor through the turn',
  },
  {
    kind: 'cut',
    title: 'A sharp cut to either side at a run',
    inStride: true,
    from: ['running'],
    object: 'none',
    fits: [],
    height: [0, 0],
    stride: STRIDE,
    aside: 0,
    heading: 0,
    air: 'as-recorded',
    touches: [],
    physics: 'none of its own',
    status: 'waiting-for-take',
    note: 'the movement search already takes a sharp turn from the running takes; a cut take makes it a named move',
  },
  {
    kind: 'drop-landing',
    title: 'Land from a drop into a run',
    inStride: true,
    from: ['running', 'walking', 'standing'],
    object: 'ledge',
    fits: ['height'],
    height: [-0.5, 1.0],
    stride: STRIDE,
    aside: 0.6,
    heading: 0.6,
    air: 'ballistic',
    touches: [],
    physics: 'the fall is the physics; the landing is entered when the feet meet the floor',
    status: 'waiting-for-take',
    note: '',
  },
  {
    kind: 'jump',
    title: 'Jump on the spot',
    inStride: false,
    from: ['standing', 'walking'],
    object: 'none',
    fits: [],
    height: [0, 0],
    stride: [1, 1],
    aside: 0,
    heading: 0,
    air: 'ballistic',
    touches: [],
    physics: 'a hit in the air hands over to the fall',
    status: 'built-seen',
    note: '',
  },
  {
    kind: 'duck-under',
    title: 'Duck under a beam at a walk and walk on',
    inStride: false,
    from: ['walking', 'standing'],
    object: 'beam',
    fits: ['take-off spot', 'height'],
    height: [-0.1, 0.5],
    stride: STRIDE,
    aside: 0.45,
    heading: 0.45,
    air: 'as-recorded',
    touches: [],
    physics: 'a head that meets the beam is a hit',
    status: 'built-not-seen',
    note: 'plays on screen from a walk, but his head and shoulders knock the beam off its posts: the place of the beam against the lowest point of the take is not right yet',
  },
  {
    kind: 'climb',
    title: 'Climb onto a ledge',
    inStride: false,
    from: ['walking', 'standing'],
    object: 'ledge',
    fits: ['take-off spot', 'height', 'hand placement'],
    height: [-0.15, 0.2],
    stride: STRIDE,
    aside: 0.3,
    heading: 0.3,
    air: 'as-recorded',
    touches: ['left-hand', 'right-hand', 'left-foot', 'right-foot'],
    physics: 'the hands are held on the ledge; the body ends standing on it',
    status: 'designed',
    note: 'the take exists; `landed` says the height of the floor the body ends on, for a game to move its walker to; the drawn body is not yet eased over that change of floor',
  },
  {
    kind: 'step-up',
    title: 'Step up onto a low box and down the far side',
    inStride: false,
    from: ['walking', 'standing'],
    object: 'low-box',
    fits: ['take-off spot', 'height'],
    height: [-0.15, 0.15],
    stride: STRIDE,
    aside: 0.3,
    heading: 0.3,
    air: 'as-recorded',
    touches: ['left-foot', 'right-foot'],
    physics: 'the feet stand on the box as the physics has it',
    status: 'designed',
    note: 'the take exists; the same need as the climb',
  },
  {
    kind: 'tumble',
    title: 'A forward roll and back to the feet',
    inStride: false,
    from: ['walking', 'standing'],
    object: 'none',
    fits: [],
    height: [0, 0],
    stride: [1, 1],
    aside: 0,
    heading: 0,
    air: 'as-recorded',
    touches: ['left-hand', 'right-hand'],
    physics: 'none of its own',
    status: 'designed',
    note: 'designed only: the take exists (a slow roll) but the action was never run; not a running ability',
  },
  {
    kind: 'sit',
    title: 'Sit down and stand up',
    inStride: false,
    from: ['standing'],
    object: 'seat',
    fits: ['seat height'],
    height: [-0.1, 0.1],
    stride: [1, 1],
    aside: 0.15,
    heading: 0.3,
    air: 'as-recorded',
    touches: [],
    physics: 'the hips rest on the seat',
    status: 'designed',
    note: 'the take exists',
  },
  {
    kind: 'pick-up',
    title: 'Pick up and put down',
    inStride: false,
    from: ['standing', 'walking'],
    object: 'ball',
    fits: ['hand placement', 'height'],
    height: [-0.2, 0.6],
    stride: STRIDE,
    aside: 0.3,
    heading: 0.5,
    air: 'as-recorded',
    touches: ['left-hand', 'right-hand'],
    physics:
      'the object is a body: it goes into the hand at the contact and is let go at the release',
    status: 'designed',
    note: 'the take exists (with the throw)',
  },
  {
    kind: 'push',
    title: 'Push a crate',
    inStride: false,
    from: ['standing', 'walking'],
    object: 'crate',
    fits: ['hand placement', 'height'],
    height: [-0.15, 0.15],
    stride: STRIDE,
    aside: 0.3,
    heading: 0.3,
    air: 'as-recorded',
    touches: ['left-hand', 'right-hand'],
    physics:
      'the crate is a body moved by the hands, never animated; the hands follow where it goes',
    status: 'designed',
    note: "the take exists; the crate's path in it is not known, only its start",
  },
  {
    kind: 'throw',
    title: 'Throw',
    inStride: false,
    from: ['standing', 'walking'],
    object: 'ball',
    fits: [],
    height: [0, 0],
    stride: [1, 1],
    aside: 0,
    heading: 0,
    air: 'as-recorded',
    touches: ['right-hand'],
    physics: "the object leaves the hand at the release frame with the hand's own speed",
    status: 'designed',
    note: 'designed only: the take exists (with the pick-up) but the action was never run; the release is to be said with the speed of the hand, for the game to give the object',
  },
]);

/**
 * An action of the list by its kind.
 *
 * @param kind What a game asks for.
 * @returns The entry, or null when the list has none of that kind.
 *
 * @example
 * ```ts
 * import { actionKindOf } from 'gameable/animation';
 *
 * console.log(actionKindOf('hurdle')?.height); // [-0.2, 0.2]
 * ```
 */
export function actionKindOf(kind: string): ActionKind | null {
  for (const entry of ACTION_LIST) if (entry.kind === kind) return entry;
  return null;
}
