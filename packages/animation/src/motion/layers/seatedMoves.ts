/**
 * seatedMoves — a performed move played from the seat, over the riding pose.
 *
 * A character that sits on something that moves is posed by a solver, not a clip
 * (`createSeatedPose`): its hips on the seat, each hand held to its grip and each foot to its
 * rest. This layer plays one take of a set of SEATED takes (a kick, a punch, a grab, a
 * throw, a reaction to a hit) on ONE limb of that body and gives the trunk and the head a
 * share of the take's turn; everything else stays the solver's. A take in which NO limb
 * acts (a hit or a jostle taken: `kind: 'react'` in its block) turns the trunk and the head
 * alone: both hands stay on their grips and both feet on their rests all the way.
 *
 * - **the limb that acts** (an arm with its shoulder, hand and fingers, or a leg with its
 *   foot) takes the take's pose, leaves its grip or rest by an inertial blend (no joint
 *   slides through a mix of two poses), and at the take's end is eased back ONTO the grip
 *   or rest the solver still holds for it underneath: it finds its spot again, wherever the
 *   spot has gone meanwhile (a handlebar that turned). A PERFORMED take (one that says how
 *   it starts: `startsIn` in its block) is laid as a CHANGE from the performer's own riding
 *   pose onto the rider's (`seatedFit`): its hand or foot leaves from her own spot, goes
 *   where the performer threw it from the hips, and ends on her own spot again. A take that
 *   does NOT end riding (`endsIn` in its block: the punch's arm `out`, the `carry`) keeps
 *   its last pose, limb and trunk and pelvis, until the next move or a stop ({@link
 *   SeatedMoveRequest.hold}, {@link SeatedMoves.held});
 * - **the trunk and the head** are turned by a share of what the take turns them since its
 *   first frame, laid on the solver's own lean (never the performer's own posture: a rider
 *   bent low over one machine and upright on another plays the same take);
 * - **the other three limbs** are solved after the trunk has turned, so each stays on its
 *   spot; a turn of the trunk that would pull a holding hand off its grip is taken back
 *   as far as needed (the solver's own guard);
 * - **the hips stay on the seat.** In a take that keeps the performer's pelvis' own turn
 *   beside its poses (`pelvis.hipsAsPerformed`) they ROLL AND SWIVEL on it as his did (the
 *   seat's solver turns them about the seat's spot, {@link SeatedOverlay.pelvis}), and the
 *   first joint of the spine and the two thighs are un-turned by as much, so everything
 *   above and below points as it did; in any other take they are never written.
 *
 * A take says what it is in its own `seated` block in the set's file ({@link
 * parseSeatedMoveSources}): the limb, the frame it strikes on, the frame a throw lets go
 * on, how far the limb's end may be bent to a target. With a **target** (a point in the
 * world, read every frame: it may move), the acting hand or foot is bent toward it around
 * the strike frame by a two-joint solve, blended in before the strike and out after it,
 * when the target lies within the take's stated reach of where the take itself puts the
 * limb; outside it the take plays as performed and the `contact` says so.
 *
 * It is the seated pose's overlay ({@link SeatedOverlay}): hand it to `SeatedPose.apply`,
 * and call {@link SeatedMoves.restore} before the seated pose's own `restore`.
 * Allocation-free after construction.
 */
import { Matrix4, Object3D, Quaternion, Vector3 } from 'three/webgpu';

import {
  seatedJointsFor,
  type SeatedAhead,
  type SeatedJointNames,
  type SeatedOverlay,
} from '../../procedural/seated';
import { parseMotionSet, type MotionData } from '../motionData';
import type { PoseAdjustRecord } from '../poseAdjust';
import { qdiff, qturn } from '../quat';
import { createSeatedFit, SEATED_FIT, type SeatedFitTake } from './seatedFit';
import { createUpperBodyLayer, SOMA_UPPER_BODY_MASKS } from './upperBodyLayer';

/** The part of a set's file (its takes' `module`) that holds the seated takes. */
export const SEATED_MOVES_MODULE = 'riding';

/** The limb a seated take is performed with. */
export type SeatedMoveLimb = 'left-arm' | 'right-arm' | 'left-leg' | 'right-leg';

/**
 * The limbs in the order an event numbers them: 0 the left hand, 1 the right hand, 2 the
 * left foot, 3 the right foot (as an action's contacts are numbered).
 *
 * @example
 * ```ts
 * import { SEATED_MOVE_LIMBS } from 'gameable/animation';
 *
 * console.log(SEATED_MOVE_LIMBS[3]); // 'right-leg'
 * ```
 */
export const SEATED_MOVE_LIMBS: readonly SeatedMoveLimb[] = Object.freeze([
  'left-arm',
  'right-arm',
  'left-leg',
  'right-leg',
]);

/** The seconds before its strike a bend to a target comes in over, and after it goes out over (the take's own time). */
const BEND_IN_S = 0.2;
const BEND_OUT_S = 0.25;
/** How near a moment's time counts as reached, seconds: far under a frame, far over a clock's rounding. */
const MOMENT_S = 1e-6;
/** The seconds of the take after its strike a quicker wind-up's rate comes back to the take's own over (`windUp`). */
const WIND_EASE_S = 0.1;
/** The least and the most a take's block may ask of its wind-up's rate (`windUp`). */
const WIND_UP_LEAST = 0.25;
const WIND_UP_MOST = 4;
/**
 * A rock at the hit (`recoil`), in real seconds from the drawn frame the strike is said on:
 * the spine is furthest off after the first, back and still by the second with one small
 * swing past; the head does it this much behind the chest.
 */
const RECOIL_FULL_S = 0.07;
const RECOIL_END_S = 0.35;
const RECOIL_HEAD_S = 0.03;
/** The most a take's block may ask of its rock, degrees (`recoil`). */
const RECOIL_MOST = 12;
/** The spine's bones a rock is laid on, and the neck's the head's delay is laid on. */
const RECOIL_SPINE: readonly string[] = Object.freeze(['Spine1', 'Spine2', 'Chest']);
const RECOIL_NECK: readonly string[] = Object.freeze(['Neck1', 'Neck2']);
/** The share of the take's turn of the trunk and head a take gives the rider when its block does not say. */
const TRUNK_SHARE = 0.5;
/** The `kind` of a take in which no limb acts: a hit or a jostle taken. */
const REACT = 'react';
/** How a take starts or ends when it does so in the riding pose (`startsIn`, `endsIn`). */
const RIDING = 'riding';
/**
 * A hand that goes with the body in a take laid as a change has its change counted in the
 * frame of the performer's chest and laid in the rider's own (not in the hips' and the
 * seat's frames): it goes out to her side where his goes out to his.
 */
const FOLLOW_FROM_CHEST = true;
/** The seconds a limb's place, let go of in the middle of a performed take, goes out over. */
const PLACE_OUT_S = 0.3;
/** The seconds what the seat's net moved a driven limb's end by goes out over. */
const NET_OUT_S = 0.3;
/** The take of the layer's own that holds a performed limb's pose as it is laid on the rider each frame. */
const LIVE = 'live';
const LIVE_FPS = 60;
/** The joint of the layer's own that holds the pelvis' turn on the seat. */
const PELVIS = 'SeatedPelvisTurn';

/** One seated take, as a set's file states it. */
export interface SeatedMoveSource {
  /** The take's name in the set. */
  take: string;
  /** What a game asks for (`kick`): the block's `move`, else the take's name. */
  move: string;
  /** The limb it is performed with. A move performed on the other side is another take. */
  limb: SeatedMoveLimb;
  /** Seconds into the take of its strike (the block's `strikeFrame`), or null when it has none. */
  strike: number | null;
  /** Seconds into the take a throw lets go (the block's `releaseFrame`), or null. */
  release: number | null;
  /** How far the limb's end may be bent to a target from where the take puts it at the strike, metres (`reachM`); 0: never. */
  reach: number;
  /** The share of the take's turn of the trunk and the head the rider takes, 0 to 1 (`trunk`). */
  trunk: number;
  /** What the take is, in the set's own word (`kind`: `strike`, `react`, `throw` ...); absent or `''` when it says none. */
  kind?: string;
  /**
   * Whether a limb acts in it. False for a hit or a jostle taken (`kind: 'react'`): the take
   * turns the trunk and the head alone, every hand and foot stays held to its spot, and
   * `limb` then only names the limb the set stated (it is not posed). Absent: true.
   */
  acts?: boolean;
  /**
   * The side the move goes TO (`toward`): `left` or `right` of the rider, `ahead`, or null
   * when the take says none. A move across the body goes to the side opposite its limb
   * (the right arm strikes to the left); a hit or a jostle goes to the side the body is
   * driven to. It is the side a game asks by ({@link SeatedMoveRequest.side}).
   */
  toward?: 'left' | 'right' | 'ahead' | null;
  /**
   * The pose the take starts in (`startsIn`): `riding`, or a held pose's name (`carry`,
   * `out`). A take that says it is a PERFORMED take: its first frame (for a take that starts
   * from a held pose, the first frame of the take named in `startsFrom`) is the performer's
   * own riding pose, and its acting limb is laid on the rider as a change from that pose
   * (`seatedFit`). Absent or null: the limb is posed as stored, from the rider's own chest
   * or hips, as before. A take that starts in a held pose is played only while the layer
   * holds that pose with the same limb ({@link SeatedMoves.play}).
   */
  startsIn?: string | null;
  /**
   * The pose the take ends in (`endsIn`): `riding`, or a held pose's name. Absent: `riding`.
   * A take that ends in a held pose keeps its last pose ({@link SeatedMoveRequest.hold}).
   */
  endsIn?: string | null;
  /**
   * The take whose last pose this one starts in (`startsFrom.take`), or null: the trunk's,
   * the pelvis' and the limb's turn are counted from THAT take's first frame (the performer's
   * own riding pose). A take that starts in a held pose and names none is counted from the
   * one take of the set that starts riding and ends in that pose with the same limb; when
   * there is none, or several, from its own first frame.
   */
  startsFrom?: string | null;
  /**
   * The performer's pelvis' own turn on every frame of the take, as read (`pelvis.hipsAsPerformed`:
   * `x y z w` a frame, the same convention as the take's `Hips`), or null. A take that
   * states it is stored against a STILL pelvis, the pelvis' turn since the first frame
   * carried into the first joint of the spine and the two thighs: the layer turns the
   * rider's pelvis on the seat by it and takes it back out of those three.
   */
  pelvis?: readonly number[] | null;
  /**
   * What the hands that do not act do in it ({@link SeatedMoveRequest.hands}): the block's
   * `hands`, or null when it does not say. Where a set holds one move twice for a side,
   * performed with both hands on the bars (`hold`) and with a hand let go (`follow`), it is
   * what the layer picks the take by.
   */
  hands?: 'follow' | 'hold' | null;
  /**
   * The hand that goes with the body in it (`handThatGoes`: `left` or `right`, the hand the
   * performer's own left the bar with), or null when the block does not say: the layer then
   * works it out (the hand on the far side from the lean, in a kick).
   */
  handThatGoes?: 'left' | 'right' | null;
  /**
   * SECONDS of the take's still lead-in: the frame the performer first moves on (the block's
   * `firstMovesFrame`, 4 to 10 in the first performed set) over the take's frame rate. 0 or
   * absent when the block states none, or one that is not a frame of the take. A game may
   * skip it ({@link SeatedMoveRequest.skipLead}).
   */
  lead?: number;
  /**
   * The posture the take was PERFORMED FROM (`performedFrom`): `riding` for a take whose
   * clip starts on a picture of the rider herself on her machine, so that its first frame IS
   * the rider's own pose and whatever the read's first frame differs from her rest by is the
   * reader's error. The acting hand or foot of such a performed take (one that states
   * `startsIn`) is laid as the performer's CHANGE from his first frame onto the rider's own
   * rest AT EVERY DISTANCE, its joints and fingers as his change onto her own, and a hand
   * that goes with the body the same (`seatedFit`). Null or absent (and any other word, the
   * studio's own): as before, her own spot near the rest and the performer's place from the
   * hips far from it.
   */
  performedFrom?: 'riding' | null;
  /**
   * How far the acting limb is stretched through the take (`stretch`): `performed` for a take
   * performed from the riding posture that states its strike, whose limb is to fold when the
   * performer's folds and to open when his opens: his limb's own bend, frame by frame, as a
   * share of his own range on the take (his rest, his fold, his strike) laid onto the rider's
   * (her own riding limb, her fold, the strike's stretch), never his angle itself
   * (`seatedFit`, {@link SeatedFitTake.ranged}). Absent (and any other word): the limb is
   * stretched as the place of his hand or foot asks, to his share of its length on the
   * strike frame alone.
   */
  stretch?: 'performed';
  /**
   * With `stretch: 'performed'`: the share of the performer's fold (what he bends his limb
   * from his rest to its most bent before the strike) the rider's limb takes from her own
   * riding bend, 0 to 1 (`fold`). Absent: the fit's own ({@link SEATED_FIT}, `foldShare`).
   */
  fold?: number;
  /**
   * How many times quicker than performed the take is played from its start up to its strike
   * (`windUp`, 0.25 to 4): the performer's wind-up in less time, the hit that much sooner
   * after the ask. From the strike the rate comes back to the take's own over a tenth of a
   * second of the take, so the way back lasts as performed; the drawn frame that would pass
   * the strike lands on it, so the hit is drawn on the strike's own pose. The limb, the trunk and head,
   * the pelvis and the bend to a target keep the one clock. Only a take that states its
   * strike and whose limb is laid on the rider by the fit takes it. Absent: the take's own
   * rate throughout.
   */
  windUp?: number;
  /**
   * Of the take's turn of the trunk that is taken back so that a hand holding its grip goes
   * on reaching it, the share the neck and the head keep all the same (`headKeeps`, above 0
   * up to 1): they move no shoulder, so only the spine is held back for the hands and the
   * head turns as the performer's does through a big lean. Absent: one share for the whole
   * trunk and the head.
   */
  headKeeps?: number;
  /**
   * A rock at the hit, MADE here, not performed (`recoil`, degrees above 0, beside a
   * `strikeFrame`): from the drawn frame the strike is said on the spine tips away from the
   * way the acting wrist or ankle came in, by this much at its most (0.07 s after), and is
   * back and still 0.35 s after with one small swing past; the head does it 0.03 s behind
   * the chest. In real seconds whatever the take's rate. It is laid with the take's own turn
   * of the trunk, so it is taken back like it where a holding hand could not reach. Absent:
   * no rock.
   */
  recoil?: number;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Read the seated takes a set's file states: every take of its `riding` part with a
 * `seated` block.
 *
 * ```json
 * { "name": "kick_right", "module": "riding", "fps": 30, "frames": 40, "bones": {}, "root": [],
 *   "seated": { "move": "kick", "limb": "right-leg", "strikeFrame": 14, "reachM": 0.35, "trunk": 0.5 } }
 * ```
 *
 * `limb` is needed, but for a take in which no limb acts (`kind: 'react'`, a hit or a
 * jostle taken: the trunk and the head alone are turned, and a limb it states is kept but
 * not posed); `strikeFrame` and `releaseFrame` are frames into the take as stored
 * (its first frame is 0); `reachM` is metres (absent: the limb is never bent to a target);
 * `trunk` is the share of the take's turn of the trunk and head the rider takes (absent:
 * a half); `firstMovesFrame` is the frame the performer first moves on (kept in SECONDS as
 * `lead`; absent, or not a frame of the take: 0); `stretch: "performed"` (with an optional
 * `fold`, 0 to 1) has the acting limb fold and open as the performer's does ({@link
 * SeatedMoveSource.stretch}); `windUp` (a number above 0, beside a `strikeFrame`) plays the take
 * that many times quicker up to its strike ({@link SeatedMoveSource.windUp}); `headKeeps`
 * (above 0 up to 1) has the neck and the head keep that share of what the holding hands take
 * back of the trunk's turn ({@link SeatedMoveSource.headKeeps}); `recoil` (degrees above 0,
 * beside a `strikeFrame`) lays a made rock of the spine at the hit ({@link
 * SeatedMoveSource.recoil}). Anything else in the block is the studio's own. A take that breaks a rule is
 * left out and said, never the whole file.
 *
 * @param value The file's own words (the parsed JSON, or what is kept of it once packed).
 * @returns The seated takes that can be read, and the ones refused.
 *
 * @example
 * ```ts
 * import { parseSeatedMoveSources } from 'gameable/animation';
 *
 * const { moves, refused } = parseSeatedMoveSources(await (await fetch(url)).json());
 * console.log(moves.map((m) => `${m.move} (${m.limb}): ${m.take}`), refused);
 * ```
 */
export function parseSeatedMoveSources(value: unknown): {
  moves: SeatedMoveSource[];
  refused: { name: string; reason: string }[];
} {
  const moves: SeatedMoveSource[] = [];
  const refused: { name: string; reason: string }[] = [];
  const takes = (value as { takes?: unknown } | null)?.takes;
  if (!Array.isArray(takes)) return { moves, refused };
  for (const [k, raw] of (takes as unknown[]).entries()) {
    const take = raw as {
      name?: unknown;
      module?: unknown;
      fps?: unknown;
      frames?: unknown;
      seated?: unknown;
    } | null;
    if (!take || typeof take !== 'object' || take.module !== SEATED_MOVES_MODULE) continue;
    const name = typeof take.name === 'string' && take.name ? take.name : `take ${String(k)}`;
    const mark = take.seated as Record<string, unknown> | null | undefined;
    if (!mark || typeof mark !== 'object') {
      refused.push({ name, reason: 'has no seated block (its limb)' });
      continue;
    }
    const kind = typeof mark.kind === 'string' ? mark.kind : '';
    const before = mark.startsFrom as { take?: unknown } | null | undefined;
    const track = (mark.pelvis as { hipsAsPerformed?: unknown } | null | undefined)
      ?.hipsAsPerformed;
    const acts = kind !== REACT;
    // (a take in which no limb acts need not state one; one it states is kept, and not posed)
    const stated = mark.limb as SeatedMoveLimb;
    const limb = !acts && !SEATED_MOVE_LIMBS.includes(stated) ? SEATED_MOVE_LIMBS[0] : stated;
    if (!SEATED_MOVE_LIMBS.includes(limb)) {
      refused.push({
        name,
        reason: `has a seated block whose limb is not one of ${SEATED_MOVE_LIMBS.join(', ')}`,
      });
      continue;
    }
    const fps = finite(take.fps) && take.fps > 0 ? take.fps : 0;
    const frames = finite(take.frames) ? take.frames : 0;
    const moment = (key: string): number | null | undefined => {
      const at = mark[key];
      if (at === undefined || at === null) return null;
      return finite(at) && fps > 0 && at >= 0 && at <= frames - 1 ? at / fps : undefined;
    };
    const strike = moment('strikeFrame');
    const release = moment('releaseFrame');
    if (strike === undefined || release === undefined) {
      refused.push({
        name,
        reason: `has a ${strike === undefined ? 'strikeFrame' : 'releaseFrame'} that is not a frame of the take`,
      });
      continue;
    }
    moves.push({
      take: name,
      move: typeof mark.move === 'string' && mark.move ? mark.move : name,
      limb,
      strike,
      release,
      reach: finite(mark.reachM) && mark.reachM > 0 ? mark.reachM : 0,
      trunk: finite(mark.trunk) ? Math.min(1, Math.max(0, mark.trunk)) : TRUNK_SHARE,
      kind,
      acts,
      toward:
        mark.toward === 'left' || mark.toward === 'right' || mark.toward === 'ahead'
          ? mark.toward
          : null,
      startsIn: typeof mark.startsIn === 'string' ? mark.startsIn : null,
      endsIn: typeof mark.endsIn === 'string' ? mark.endsIn : null,
      startsFrom: typeof before?.take === 'string' ? before.take : null,
      hands: mark.hands === 'follow' || mark.hands === 'hold' ? mark.hands : null,
      lead: moment('firstMovesFrame') ?? 0,
      performedFrom: mark.performedFrom === RIDING ? RIDING : null,
      handThatGoes:
        mark.handThatGoes === 'left' || mark.handThatGoes === 'right' ? mark.handThatGoes : null,
      pelvis:
        Array.isArray(track) && frames > 0 && track.length === frames * 4 && track.every(finite)
          ? track
          : null,
      // (only a take that says the word carries it: every other take's source is as it was)
      ...(mark.stretch === 'performed'
        ? {
            stretch: 'performed' as const,
            ...(finite(mark.fold) ? { fold: Math.min(1, Math.max(0, mark.fold)) } : {}),
          }
        : {}),
      // (only a take that states the number, and a strike to wind up to, carries it)
      ...(finite(mark.windUp) && mark.windUp > 0 && mark.windUp !== 1 && typeof strike === 'number'
        ? { windUp: Math.min(WIND_UP_MOST, Math.max(WIND_UP_LEAST, mark.windUp)) }
        : {}),
      // (only a take that states the share carries it)
      ...(finite(mark.headKeeps) && mark.headKeeps > 0
        ? { headKeeps: Math.min(1, mark.headKeeps) }
        : {}),
      // (only a take that states the degrees, and a strike to rock at, carries it)
      ...(finite(mark.recoil) && mark.recoil > 0 && typeof strike === 'number'
        ? { recoil: Math.min(RECOIL_MOST, mark.recoil) }
        : {}),
    });
  }
  return { moves, refused };
}

/** A point in the world, read every frame while a move bends its limb to it: it may move. */
export interface SeatedMoveTarget {
  /** World metres. */
  x: number;
  y: number;
  z: number;
}

/** What is asked of {@link SeatedMoves.play}. */
export interface SeatedMoveRequest {
  /**
   * The move's name: a take's `seated.move` (else the take's own name), or that name without
   * the side it ends in (`kick_long` for `kick_long_left` and `kick_long_right`), the side
   * then given in `side`.
   */
  move: string;
  /**
   * The side the move goes TO: the take that says it goes there (`toward`: a punch across
   * the body to the left is thrown with the right arm; a hit to the left drives the body
   * to the left). For a take that says no side, or `ahead`, the side of its limb (which
   * hand carries, which hand throws ahead); a take with neither a side nor an acting limb
   * serves either side. Absent: the first take of that move in the set. (A move performed
   * to the right is stored also as its mirror: the layer does not mirror a take.)
   */
  side?: 'left' | 'right';
  /** How fast the take is played. Default 1. */
  rate?: number;
  /**
   * Where the acting hand's wrist or foot's ankle should strike, world metres. The object
   * is read every frame around the strike: keep it and move it with what is struck.
   */
  target?: SeatedMoveTarget | null;
  /**
   * What the hands that do not act do in a performed kick whose lean a fixed grip cannot
   * follow: `'follow'`, the hand on the far side from the lean goes with the body as the
   * performer's did (he holds no real bar) and comes back onto its grip, the other hand
   * holds; `'hold'`, both hands stay on their grips and the lean is taken back as far as
   * they need. Left out: what the take says (`hands` in its block), else `'hold'` (until a move is kept out of the machine: a full lean can bring the head down onto the bars).
   *
   * It also PICKS THE TAKE where the set holds one move twice for a side: performed with
   * both hands on the bars (`hands: 'hold'` in its block, or nothing) and performed with a
   * hand let go (`hands: 'follow'`). The take whose `hands` is what is asked here (left out:
   * `'hold'`) is played; with one take of the move on that side, that take. A take that
   * states `handThatGoes` says which hand goes with the body.
   */
  hands?: 'follow' | 'hold';
  /**
   * For a take that does not end riding (its block's `endsIn` is a held pose's name: the
   * punch's arm `out`, the `carry` after a grab, `hanging` off the side): whether its LAST
   * POSE IS KEPT after its last frame (the trunk's and the head's turn, the pelvis' turn on
   * the seat, the acting limb where it was laid, a hand that went with the body) until
   * another move is played or {@link SeatedMoves.stop} is called. Left out or true: kept
   * ({@link SeatedMoves.held} then says the pose). False: it is let go of on its last frame
   * and the limb eased back onto its spot. `done` is said on the take's last frame either
   * way. For a take that ends riding it changes nothing.
   */
  hold?: boolean;
  /**
   * True: the take starts at the frame the performer first moves on (its block's
   * `firstMovesFrame`, {@link SeatedMoveSource.lead}), so its strike and every other moment
   * come that much sooner; a moment that lies in the lead-in is said on the first frame.
   * What the take's turns are counted from stays its first frame (the trunk's zero, the
   * limb's neutral). Left out or false, or for a take that states no lead-in: the take is
   * played from its first frame, as before.
   */
  skipLead?: boolean;
}

/** A move's moment, as {@link SeatedMoves.onEvent} is told it. The record is reused: copy what you keep. */
export interface SeatedMoveEvent {
  /**
   * `started`; `contact` on the take's strike frame; `release` on a throw's let-go frame;
   * `done` on the take's last frame (the limb then settles back onto its spot, or its last
   * pose is held: {@link SeatedMoveRequest.hold}); `failed` when a move is replaced by
   * another (`replaced`) or stopped (`cancelled`) before its last frame.
   */
  name: 'started' | 'contact' | 'release' | 'done' | 'failed';
  /** The move's name, as asked. */
  move: string;
  /** The limb's number ({@link SEATED_MOVE_LIMBS}); -1 for a take in which no limb acts. */
  limb: number;
  /**
   * Why, for `failed`. For `contact`: `out-of-range` when a target was given and lay
   * outside the take's reach (the take played as performed), else empty.
   */
  reason: string;
  /** Where the acting wrist or ankle is, world metres; for a take in which no limb acts, the top of the chest. */
  x: number;
  y: number;
  z: number;
  /** How fast that point moves in the world, metres a second (what it rides on included). */
  vx: number;
  vy: number;
  vz: number;
  /** `contact` with a target: how far the wrist or ankle is from it, metres. Otherwise 0. */
  amount: number;
}

/** Options for {@link createSeatedMoves}. */
export interface SeatedMovesOptions {
  /** The rig root: the character's own frame, the bones under it. */
  root: Object3D;
  /** The set, read with its `riding` part (`parseMotionSet(json, { modules: ['riding'] })`). */
  data: MotionData;
  /** The seated takes as the file states them ({@link parseSeatedMoveSources}). */
  moves: readonly SeatedMoveSource[];
  /** What the rig calls its limbs' joints; left out, found by `seatedJointsFor`. */
  joints?: SeatedJointNames;
  /** Seconds a limb takes to leave its spot and to settle back on it. Default 0.3 (up to twice that when carried far). */
  blendSeconds?: number;
  /** The character's own pose adjustment, laid on the take's pose of the acting limb. */
  poseAdjust?: PoseAdjustRecord | null;
  /**
   * The share of a take's own turn of the pelvis ({@link SeatedMoveSource.pelvis}) the
   * rider's pelvis takes on the seat, 0 to 1. Default 1: it rolls and swivels as the
   * performer's did. 0: the hips are never turned, as before.
   */
  pelvisShare?: number;
  /** Told each of a move's moments. */
  onEvent?: ((event: Readonly<SeatedMoveEvent>) => void) | null;
}

/**
 * Performed moves from the seat on one rig: the seated pose's overlay.
 *
 * @example
 * ```ts
 * import type { SeatedMoves } from 'gameable/animation';
 *
 * function kick(moves: SeatedMoves, rival: { x: number; y: number; z: number }): void {
 *   if (moves.play({ move: 'kick', side: 'right', target: rival }) === null)
 *     console.warn('this set has no kick on the right');
 * }
 * ```
 */
export interface SeatedMoves extends SeatedOverlay {
  /** The moves this body can play: the set's seated takes whose limb the rig has. */
  readonly moves: readonly SeatedMoveSource[];
  /** The takes left out, and why (a take the set did not keep, a limb the rig lacks). */
  readonly refused: readonly { name: string; reason: string }[];
  /** True while a take plays (not while a limb only settles back, nor while a take's last pose is held). */
  readonly playing: boolean;
  /**
   * The pose held: the `endsIn` of a take that did not end riding and whose last pose is
   * kept ({@link SeatedMoveRequest.hold}: `out`, `carry`, `hanging` ...), `''` when nothing
   * is held. While it is held nothing of the layer's moves, the limb counts as acting (the
   * trunk is not held back for it), and the pose follows the seat.
   */
  readonly held: string;
  /**
   * Why the last {@link SeatedMoves.play} answered null: `unknown-move` (the set has no such
   * move on that side for this body), or `not-in-pose` (the take starts from a held pose,
   * its block's `startsIn`, and the rider does not hold that pose with that limb now: play
   * the take that ends in it first). `''` after a play that was taken.
   */
  readonly refusal: '' | 'unknown-move' | 'not-in-pose';
  /** The move playing, `''` when none is. */
  readonly move: string;
  /** Where the take playing is, seconds into it in its own time (a take whose lead-in was skipped starts at its lead); 0 when none plays. */
  readonly seconds: number;
  /** How much of the bend to the target is on the limb now, 0 to 1. */
  readonly bend: number;
  /** Told each of a move's moments. */
  onEvent: ((event: Readonly<SeatedMoveEvent>) => void) | null;
  /**
   * Play a move. One that is playing is replaced (its limb is carried over or eased back,
   * never cut; it is said `failed`, `replaced`).
   *
   * A take that starts from a HELD pose (its block's `startsIn` is not `riding`: the punch's
   * way back, the carry) is played only while the layer holds that pose with the same limb
   * ({@link SeatedMoves.held}): it goes on from the held pose without a jump, its trunk's,
   * head's and pelvis' turn counted from the first frame of the take that led into the pose
   * (the performer's own riding pose), so a way out and its way back end riding. Asked in
   * any other pose it is refused. A take that starts riding may be asked at any time: asked
   * while a pose is held it replaces it, the limb carried over.
   *
   * @param request The move, its side, its rate, its target.
   * @returns The take chosen, or null (and nothing changes; {@link SeatedMoves.refusal} says why) when the set has no such move on that side for this body, or the take starts from a held pose the rider is not in.
   */
  play(request: SeatedMoveRequest): Readonly<SeatedMoveSource> | null;
  /**
   * Change the active strike's aim.
   *
   * @param target The point in world space, or null to clear it.
   */
  setTarget(target: Readonly<SeatedMoveTarget> | null): void;
  /**
   * Let go: the limb is eased back onto its spot (said `failed`, `cancelled`). A pose that is
   * held is let go of the same way; nothing is said of it (its take was said `done`).
   *
   * @returns Whether a move was playing or a pose was held.
   */
  stop(): boolean;
  /** Take last frame's writing off the bones. Before the seated pose's own `restore`. */
  restore(): void;
  /** Forget everything at once (the character left its seat): no play, no easing, nothing said. */
  reset(): void;
}

/** One limb's joints, shoulder or hip down to wrist or ankle. */
interface Chain {
  upper: Object3D;
  lower: Object3D;
  end: Object3D;
  /** Every bone from the first one the take moves under the trunk down to `end`, top first, and where each is in the set (-1: not moved). */
  bones: Object3D[];
  joints: number[];
}

/** A bend of one limb's end toward a target, around a strike. */
interface Bend {
  /** The limb, or -1 when the bend is spent. */
  limb: number;
  /** The strike, seconds into the take, and as a frame of the set. */
  strike: number;
  frame: number;
  reach: number;
  rate: number;
  target: Readonly<SeatedMoveTarget> | null;
  readonly updatedTarget: SeatedMoveTarget;
  /** The take's own time, running on after the take's end. */
  clock: number;
  /** How far in the bend is, 0 to 1, before smoothing. */
  u: number;
  /** Let go early (the move was stopped or replaced): it only goes out. */
  letting: boolean;
  /** The take's fit when it is a performed take: where it strikes is then where the fit lays it. */
  fitted: SeatedFitTake | null;
  decided: boolean;
  inRange: boolean;
  /** What it wrote over, and what it wrote, on the limb's two bones. */
  wrote: boolean;
  wasUpper: Quaternion;
  wasLower: Quaternion;
  setUpper: Quaternion;
  setLower: Quaternion;
}

const somaLeg = (side: 'Left' | 'Right'): string[] => [
  `${side}Leg`,
  `${side}Shin`,
  `${side}Foot`,
  `${side}ToeBase`,
  `${side}ToeEnd`,
];
/** The joints a seated take turns by a share: the spine, the neck and the head. */
const SOMA_TRUNK: readonly string[] = Object.freeze([
  'Spine1',
  'Spine2',
  'Chest',
  'Neck1',
  'Neck2',
  'Head',
]);
const TRUNK_MASK = 'seated-trunk';
const smooth = (x: number): number => x * x * (3 - 2 * x);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * Put performed moves from the seat on a rig.
 *
 * @param options See {@link SeatedMovesOptions}.
 * @returns The layer, or null for a rig without a body to seat (a head by itself).
 *
 * @example
 * ```ts
 * import {
 *   createSeatedMoves,
 *   createSeatedPose,
 *   parseMotionSet,
 *   parseSeatedMoveSources,
 * } from 'gameable/animation';
 *
 * const seated = createSeatedPose({ root: rig });
 * const moves = createSeatedMoves({
 *   root: rig,
 *   data: parseMotionSet(json, { modules: ['riding'] }),
 *   moves: parseSeatedMoveSources(json).moves,
 *   onEvent: (event) => console.log(event.name, event.move),
 * });
 * moves?.play({ move: 'kick', side: 'right', target: rivalHip });
 * // each frame: the layer's writing off first, then the pose's; after the animator, both on
 * moves?.restore();
 * seated?.restore();
 * mixer.update(dt);
 * seated?.apply({ seat, hands: [gripLeft, gripRight], feet: [restLeft, restRight] }, dt, moves);
 * ```
 */
export function createSeatedMoves(options: SeatedMovesOptions): SeatedMoves | null {
  const { root, data } = options;
  const names = options.joints ?? seatedJointsFor(root);
  if (names === null) return null;
  const blendSeconds = options.blendSeconds ?? 0.3;
  const table = { data, hipsJoint: data.joints.indexOf(names.hips) };

  // ---- the limbs' joints on this rig, and the masks a take is played on
  const masks: Record<SeatedMoveLimb, readonly string[]> = {
    'left-arm': SOMA_UPPER_BODY_MASKS['left-arm'],
    'right-arm': SOMA_UPPER_BODY_MASKS['right-arm'],
    'left-leg': somaLeg('Left'),
    'right-leg': somaLeg('Right'),
  };
  const chains: (Chain | null)[] = [names.arms[0], names.arms[1], names.legs[0], names.legs[1]].map(
    (limb, at) => {
      const upper = root.getObjectByName(limb.upper);
      const lower = root.getObjectByName(limb.lower);
      const end = root.getObjectByName(limb.end);
      if (upper === undefined || lower === undefined || end === undefined) return null;
      // From the wrist or ankle up to the first bone the mask does not take.
      const mask = masks[SEATED_MOVE_LIMBS[at]];
      const bones: Object3D[] = [];
      for (let bone: Object3D | null = end; bone !== null && bone !== root; bone = bone.parent) {
        if (!mask.includes(bone.name) && bones.includes(upper)) break;
        bones.unshift(bone);
      }
      if (!bones.includes(upper) || !bones.includes(lower)) return null;
      return {
        upper,
        lower,
        end,
        bones,
        // (a bone the mask does not take is not the take's to turn: it stays as it stands)
        joints: bones.map((bone) => {
          const j = mask.includes(bone.name) ? data.joints.indexOf(bone.name) : -1;
          return j === table.hipsJoint ? -1 : j;
        }),
      };
    },
  );

  // ---- the takes this body can play
  const refused: { name: string; reason: string }[] = [];
  const moves: SeatedMoveSource[] = [];
  /** Per move kept: its take's first frame in the set and its length, seconds. */
  const firstOf: number[] = [];
  const lengthOf: number[] = [];
  const familyOf: string[] = [];
  const sideOf: ('left' | 'right' | '')[] = [];
  for (const source of options.moves) {
    const take = data.takes.find((each) => each.name === source.take);
    const chain = chains[SEATED_MOVE_LIMBS.indexOf(source.limb)];
    if (take === undefined) {
      refused.push({ name: source.take, reason: 'is not among the takes the set kept' });
      continue;
    }
    // (a take in which no limb acts needs no limb of this body)
    if (source.acts !== false && (chain === null || chain.joints.every((j) => j < 0))) {
      refused.push({ name: source.take, reason: `needs a ${source.limb} this body or set lacks` });
      continue;
    }
    moves.push(source);
    firstOf.push(take.first);
    lengthOf.push((take.last - take.first) / data.fps);
    // What a game asks it by: its move's name, or that name without the side it ends in;
    // and the side it goes to (said by the take, else its limb's; none for a take with
    // neither a side nor an acting limb).
    familyOf.push(source.move.replace(/_(left|right)$/, ''));
    sideOf.push(
      source.toward === 'left' || source.toward === 'right'
        ? source.toward
        : source.acts === false
          ? ''
          : source.limb.startsWith('left')
            ? 'left'
            : 'right',
    );
  }
  /**
   * The take a request asks for: by the move's own name first, then by the name without its
   * side. Where several takes share that name and that side (one move performed with both
   * hands on the bars, and again with a hand let go), the one performed with the hands as
   * asked; the first of them when none was.
   *
   * @param move The name asked.
   * @param side The side asked, or nothing.
   * @param hands What the hands that do not act are asked to do (`'hold'` when the request says nothing).
   * @returns Its place in `moves`, or -1.
   */
  const find = (
    move: string,
    side: 'left' | 'right' | undefined,
    hands: 'follow' | 'hold',
  ): number => {
    for (let pass = 0; pass < 2; pass += 1) {
      let first = -1;
      for (let k = 0; k < moves.length; k += 1) {
        if (
          (pass === 0 ? moves[k].move : familyOf[k]) !== move ||
          !(side === undefined || sideOf[k] === '' || sideOf[k] === side)
        )
          continue;
        if (first < 0) first = k;
        // (a take that goes to another side than the first found is another move's mirror: not a choice)
        else if (sideOf[k] !== sideOf[first]) continue;
        // (a take that says nothing of its hands was performed holding, as the layer plays it)
        if ((moves[k].hands ?? 'hold') === hands) return k;
      }
      if (first >= 0) return first;
    }
    return -1;
  };
  /**
   * Per move kept: the take whose FIRST FRAME is the performer's neutral for it (his own
   * riding pose) when that is not the take's own first frame, or null. For a take that
   * starts from a held pose it is the take its block names (`startsFrom`); when the block
   * names none (the first performed set's carry takes), the ONE take of the set that starts
   * riding and ends in the pose this one starts in, with the same limb. `first` is that
   * take's first frame in the set (the fit's neutral), `pelvis` its pelvis' own track, and
   * `take` its name when the set kept it (the trunk's turn is then counted from it).
   */
  const zeroOf: ({
    take: string | null;
    first: number | undefined;
    pelvis: readonly number[] | null | undefined;
  } | null)[] = moves.map((source) => {
    if (source.startsIn === RIDING) return null;
    if (typeof source.startsFrom === 'string') {
      const kept = data.takes.find((each) => each.name === source.startsFrom);
      return {
        take: kept?.name ?? null,
        first: kept?.first,
        pelvis: moves.find((each) => each.take === source.startsFrom)?.pelvis,
      };
    }
    if (typeof source.startsIn !== 'string' || source.acts === false) return null;
    let root = -1;
    for (let h = 0; h < moves.length; h += 1) {
      const each = moves[h];
      if (
        each.startsIn !== RIDING ||
        each.endsIn !== source.startsIn ||
        each.limb !== source.limb ||
        each.acts === false
      )
        continue;
      // (two takes lead into the pose: which one is his neutral is not said)
      if (root >= 0) return null;
      root = h;
    }
    return root < 0
      ? null
      : { take: moves[root].take, first: firstOf[root], pelvis: moves[root].pelvis };
  });

  // ---- the pelvis on the seat. A take that keeps the performer's pelvis' own turn is
  // stored against a still pelvis, that turn carried into the first joint of the spine and
  // the two thighs. The rider's pelvis takes a share of it, and the set is played from a
  // copy in which that share is taken back out of those three joints.
  const pelvisShare = clamp01(options.pelvisShare ?? 1);
  /** `frames x 4`: the pelvis' turn on the seat per frame of the set (identity where a take keeps none), or null. */
  let pelvisTurns: Float32Array | null = null;
  /** Per move kept: whether its pelvis turns. */
  const pelvisOf: boolean[] = moves.map(() => false);
  if (pelvisShare > 0 && moves.some((each) => each.pelvis)) {
    const J = data.joints.length;
    const rotations = new Float32Array(data.rotations);
    const turns = new Float32Array(data.frames * 4);
    for (let f = 0; f < data.frames; f += 1) turns[f * 4 + 3] = 1;
    const carried = [names.spine[0], names.legs[0].upper, names.legs[1].upper]
      .map((name) => data.joints.indexOf(name))
      .filter((j) => j >= 0 && j !== table.hipsJoint);
    const zero = new Quaternion();
    const own = new Quaternion();
    const now = new Quaternion();
    const whole = new Quaternion();
    const part = new Quaternion();
    const still = new Quaternion();
    const one = new Quaternion();
    for (const [k, source] of moves.entries()) {
      const track = source.pelvis;
      const first = firstOf[k];
      const count = Math.round(lengthOf[k] * data.fps) + 1;
      if (!track || track.length !== count * 4) continue;
      // His neutral pelvis: the take's own first frame, or the first frame of the take
      // whose last pose it starts in (the pelvis is then already turned when it begins).
      const neutral = zeroOf[k]?.pelvis ?? track;
      zero.set(neutral[0], neutral[1], neutral[2], neutral[3]).normalize().invert();
      own.set(track[0], track[1], track[2], track[3]).normalize();
      // (the poses are stored against the take's own first pelvis: seen from his neutral one)
      still.copy(zero).multiply(own);
      for (let f = 0; f < count; f += 1) {
        now.set(track[f * 4], track[f * 4 + 1], track[f * 4 + 2], track[f * 4 + 3]).normalize();
        whole.copy(zero).multiply(now);
        part.copy(one).slerp(whole, pelvisShare);
        const at = (first + f) * 4;
        turns[at] = part.x;
        turns[at + 1] = part.y;
        turns[at + 2] = part.z;
        turns[at + 3] = part.w;
        part.invert().multiply(still);
        for (const j of carried) {
          const o = ((first + f) * J + j) * 4;
          whole.set(rotations[o], rotations[o + 1], rotations[o + 2], rotations[o + 3]);
          whole.premultiply(part);
          rotations[o] = whole.x;
          rotations[o + 1] = whole.y;
          rotations[o + 2] = whole.z;
          rotations[o + 3] = whole.w;
        }
      }
      pelvisOf[k] = true;
    }
    if (pelvisOf.includes(true)) {
      pelvisTurns = turns;
      table.data = { ...data, rotations };
    }
  }
  /** The set as it is played. */
  const played = table.data;
  // The pelvis' turn is held in a take of the layer's own and shown by a play of its own on
  // a joint of its own, so a start, a stop and another move carry it like the trunk's.
  const pelvisRoot = new Object3D();
  const pelvisJoint = new Object3D();
  pelvisJoint.name = PELVIS;
  pelvisRoot.add(pelvisJoint);
  const pelvisLive =
    pelvisTurns !== null
      ? parseMotionSet(
          {
            format: 'soma-motion',
            version: 1,
            name: 'seated-pelvis',
            takes: [
              {
                name: LIVE,
                module: SEATED_MOVES_MODULE,
                fps: LIVE_FPS,
                frames: 4,
                bones: { [PELVIS]: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
                root: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
              },
            ],
          },
          { modules: [SEATED_MOVES_MODULE] },
        )
      : null;
  const pelvisLayer =
    pelvisLive !== null
      ? createUpperBodyLayer({
          root: pelvisRoot,
          table: { data: pelvisLive, hipsJoint: -1 },
          masks: { [PELVIS]: [PELVIS] },
          blendSeconds,
        })
      : null;
  if (pelvisLayer !== null) pelvisLayer.on = true;
  const pelvisR = pelvisLive?.rotations ?? null;
  const pelvisNow = ((pelvisLive?.takes[0].first ?? 0) + 3) * 4;
  const pelvisWas = ((pelvisLive?.takes[0].first ?? 0) + 2) * 4;
  /** The pelvis turns in the move playing; its take of the layer's own has not been filled for this play yet. */
  let pelvisOn = false;
  let pelvisFresh = false;

  /**
   * The pelvis' turn on a frame of the set, into the layer's own take.
   *
   * @param frame The set's frame (a float).
   * @param offset Where it is written.
   */
  const pelvisAt = (frame: number, offset: number): void => {
    if (pelvisTurns === null || pelvisR === null) return;
    const f0 = Math.min(played.frames - 1, Math.max(0, Math.floor(frame)));
    const f1 = Math.min(played.frames - 1, f0 + 1);
    q.set(
      pelvisTurns[f0 * 4],
      pelvisTurns[f0 * 4 + 1],
      pelvisTurns[f0 * 4 + 2],
      pelvisTurns[f0 * 4 + 3],
    );
    q2.set(
      pelvisTurns[f1 * 4],
      pelvisTurns[f1 * 4 + 1],
      pelvisTurns[f1 * 4 + 2],
      pelvisTurns[f1 * 4 + 3],
    );
    q.slerp(q2, clamp01(frame - f0));
    pelvisR[offset] = q.x;
    pelvisR[offset + 1] = q.y;
    pelvisR[offset + 2] = q.z;
    pelvisR[offset + 3] = q.w;
  };

  // ---- the two plays of a move: the trunk and head (the take's turn, by a share, laid on
  // the seated pose) and the acting limb (the take's own pose)
  const trunkLayer = createUpperBodyLayer({
    root,
    table,
    masks: { [TRUNK_MASK]: SOMA_TRUNK },
    blendSeconds,
  });
  const limbLayer = createUpperBodyLayer({
    root,
    table,
    masks,
    blendSeconds,
    ...(options.poseAdjust !== undefined ? { poseAdjust: options.poseAdjust } : {}),
  });
  trunkLayer.on = true;
  limbLayer.on = true;

  // ---- a performed take's limb, laid on the rider as a change from the performer's own
  // riding pose: its pose is worked out each frame and held in a take of the layer's own,
  // which a play of its own shows (so a start, a stop and another move carry it like any other)
  const hipsBone = root.getObjectByName(names.hips);
  const legs = [chains[2]?.upper, chains[3]?.upper];
  const performedOnes = moves.some(
    (each) => each.acts !== false && typeof each.startsIn === 'string',
  );
  const liveNames = performedOnes
    ? [...new Set(Object.values(masks).flat())].filter(
        (name) => root.getObjectByName(name) !== undefined,
      )
    : [];
  const live =
    liveNames.length > 0
      ? parseMotionSet(
          {
            format: 'soma-motion',
            version: 1,
            name: 'seated-live',
            takes: [
              {
                name: LIVE,
                module: SEATED_MOVES_MODULE,
                fps: LIVE_FPS,
                frames: 4,
                bones: Object.fromEntries(
                  liveNames.map((name) => [name, [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]]),
                ),
                root: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
              },
            ],
          },
          { modules: [SEATED_MOVES_MODULE] },
        )
      : null;
  const fit =
    live !== null && hipsBone !== undefined && legs[0] !== undefined && legs[1] !== undefined
      ? createSeatedFit({
          root,
          hips: hipsBone,
          hipJoints: [legs[0], legs[1]],
          data: played,
          hipsJoint: table.hipsJoint,
          pelvisTurns,
          limbs: chains.map((chain, at) =>
            chain === null
              ? null
              : {
                  upper: chain.upper,
                  lower: chain.lower,
                  end: chain.end,
                  mask: masks[SEATED_MOVE_LIMBS[at]],
                },
          ),
          columns: live.joints,
        })
      : null;
  /** The layer's own masks: each limb, and each limb with a hand that goes with the body in its move. */
  const liveMasks: Record<string, readonly string[]> = { ...masks };
  for (const acting of SEATED_MOVE_LIMBS)
    for (const arm of ['left-arm', 'right-arm'] as const)
      if (acting !== arm) liveMasks[`${acting}+${arm}`] = [...masks[acting], ...masks[arm]];
  const liveLayer =
    live !== null && fit !== null
      ? createUpperBodyLayer({
          root,
          table: { data: live, hipsJoint: -1 },
          masks: liveMasks,
          blendSeconds,
        })
      : null;
  if (liveLayer !== null) liveLayer.on = true;
  /** The layer's own take: the pose now (its last frame) and a frame ago (the one before). */
  const liveR = live?.rotations ?? null;
  const liveWidth = (live?.joints.length ?? 0) * 4;
  const liveNow = ((live?.takes[0].first ?? 0) + 3) * liveWidth;
  const liveWas = ((live?.takes[0].first ?? 0) + 2) * liveWidth;
  /** Per move kept: its fit (a performed take with an acting limb the fit can read), or null. */
  const fitOf: (SeatedFitTake | null)[] = moves.map((source, k) => {
    if (fit === null || source.acts === false || typeof source.startsIn !== 'string') return null;
    // The performer's neutral: the take's own first frame, or the first frame of the take
    // whose last pose it starts in.
    return fit.measure(
      SEATED_MOVE_LIMBS.indexOf(source.limb),
      firstOf[k],
      firstOf[k] + Math.round(lengthOf[k] * data.fps),
      zeroOf[k]?.first ?? firstOf[k],
      (source.endsIn ?? RIDING) === RIDING,
      source.performedFrom === RIDING,
      source.strike !== null ? firstOf[k] + Math.round(source.strike * data.fps) : -1,
      false,
      source.stretch === 'performed' ? (source.fold ?? SEATED_FIT.foldShare) : -1,
    );
  });
  /**
   * Per move kept: the hand that goes with the body in a performed kick (0 the left, 1 the
   * right; -1 for none), and its fit. The performer holds no real bar: in a kick his hand
   * on the far side from his lean goes across with his body, and a hand held to a fixed
   * grip would hold the lean back. It is the hand whose shoulder his lean carries away
   * from its own side (the left hand in a lean to the right).
   */
  const followFit: (SeatedFitTake | null)[] = moves.map(() => null);
  const followOf: number[] = moves.map((source, k) => {
    const main = fitOf[k];
    if (fit === null || main === null) return -1;
    // The take itself says which hand goes: the hand the performer's own left the bar with.
    if (source.handThatGoes === 'left' || source.handThatGoes === 'right') {
      const hand = source.handThatGoes === 'left' ? 0 : 1;
      if (hand === SEATED_MOVE_LIMBS.indexOf(source.limb)) return -1;
      const measure = fit.measure(
        hand,
        firstOf[k],
        main.last,
        main.neutral,
        true,
        main.change,
        -1,
        FOLLOW_FROM_CHEST,
      );
      if (measure === null) return -1;
      followFit[k] = measure;
      return hand;
    }
    if (!source.limb.endsWith('leg')) return -1;
    root.updateWorldMatrix(true, false);
    const size = new Vector3().setFromMatrixColumn(root.matrixWorld, 0).length() || 1;
    let best = -1;
    let most: number = SEATED_FIT.follow;
    for (let hand = 0; hand < 2; hand += 1) {
      const measure = fit.measure(
        hand,
        firstOf[k],
        main.last,
        main.neutral,
        true,
        main.change,
        -1,
        FOLLOW_FROM_CHEST,
      );
      if (measure === null) continue;
      // (the left shoulder is at +x: carried away from its side is toward -x; the right the other way)
      const across = (hand === 0 ? -measure.carried.x : measure.carried.x) * size;
      if (across > most) {
        most = across;
        best = hand;
        followFit[k] = measure;
      }
    }
    return best;
  });

  // ---- the take known ahead ({@link SeatedOverlay.ahead}): what the trunk's play lays on at
  // any frame of the take, said without moving a play on (the seat plans with it)
  const trunkBones: Object3D[] = [];
  const trunkJoints: number[] = [];
  for (const name of SOMA_TRUNK) {
    const bone = root.getObjectByName(name);
    const j = played.joints.indexOf(name);
    if (bone === undefined || j < 0 || j === table.hipsJoint) continue;
    trunkBones.push(bone);
    trunkJoints.push(j);
  }
  /** A number for each take asked; where the take playing is on the frame being written, in its own frames; the set's frame its trunk's turn is counted from. */
  let aheadSerial = 0;
  let aheadAt = Infinity;
  let aheadZero = 0;
  const turn3 = new Float32Array(3);
  const under4 = new Float32Array(4);
  const laid4 = new Float32Array(4);

  // ---- the state
  /** The move playing (its place in `moves`), or -1. */
  let current = -1;
  let moveName = '';
  let limb = -1;
  let rate = 1;
  /** The take's own time, seconds. */
  let clock = 0;
  /** How many times quicker the take playing is played up to its strike (its block's `windUp`); 1: its own rate throughout. */
  let windUp = 1;
  /**
   * A drawn frame's time as the take playing takes it, from where its clock stands: its
   * wind-up's rate times it up to the strike, eased back to the frame's own time over
   * `WIND_EASE_S` of the take after it; and the frame that would pass the strike lands on
   * it, so the hit is drawn on the strike's own pose at any rate. One time a drawn frame for
   * the limb, the trunk's play, the pelvis and the bend to a target, so they keep one clock.
   *
   * @param step The frame's seconds, 0 or more.
   * @returns The seconds the take is moved on by, before its rate; `step` itself for a take that states no wind-up.
   */
  const wound = (step: number): number => {
    if (windUp === 1 || current < 0) return step;
    const strike = moves[current].strike;
    if (strike === null) return step;
    const past = clock - strike;
    if (past >= WIND_EASE_S) return step;
    if (past > 0) return step * (windUp + (1 - windUp) * smooth(past / WIND_EASE_S));
    const quick = step * windUp;
    return past < -MOMENT_S && past + quick * rate > 0 ? -past / rate : quick;
  };
  /** Of what the holding hands take back of the trunk's turn, the share the neck and the head keep (the take playing's `headKeeps`); 0: none. */
  let headKeeps = 0;
  /** The rock the take playing asks for at its hit, degrees (its block's `recoil`); 0: none. Whether its hit has been met. */
  let recoil = 0;
  let rockMet = false;
  /** A rock going on: real seconds since its hit (-1: none), its size in radians, the level line it tips about (world). */
  let rockT = -1;
  let rockBy = 0;
  const rockAxis = new Vector3();
  const rockUp = new Vector3();
  const rockWay = new Vector3();
  const rockParent = new Quaternion();
  const rockTurn = new Quaternion();
  const rockSpine = trunkBones.filter((bone) => RECOIL_SPINE.includes(bone.name));
  const rockNeck = trunkBones.filter((bone) => RECOIL_NECK.includes(bone.name));
  /**
   * How far off a rock is, as a share of its most: 0 on the hit, 1 after `RECOIL_FULL_S`
   * (it starts at its quickest: a hit is not eased into), then back through 0 with one small
   * swing past, still at `RECOIL_END_S`.
   *
   * @param t Real seconds since the hit.
   * @returns The share, about -0.2 to 1.
   */
  const rockAt = (t: number): number => {
    if (t <= 0 || t >= RECOIL_END_S) return 0;
    if (t < RECOIL_FULL_S) return Math.sin((Math.PI / 2) * (t / RECOIL_FULL_S));
    const u = (t - RECOIL_FULL_S) / (RECOIL_END_S - RECOIL_FULL_S);
    const left = 1 - smooth(u);
    return left * left * Math.cos(1.5 * Math.PI * u);
  };
  /**
   * Turn a bone about a line in the world, on what stands on it.
   *
   * @param bone The bone.
   * @param angle Radians about `rockAxis`.
   */
  const rockBone = (bone: Object3D, angle: number): void => {
    if (bone.parent !== null) bone.parent.getWorldQuaternion(rockParent);
    else rockParent.identity();
    rockTurn.setFromAxisAngle(rockAxis, angle);
    bone.quaternion.premultiply(rockParent).premultiply(rockTurn).premultiply(rockParent.invert());
  };
  /**
   * The made rock at the hit (`recoil`), laid after the take's own turn of the trunk: it
   * starts on the drawn frame that reaches the strike (nothing of it on that frame: the hit
   * is drawn on the strike's own pose), tips the spine away from the way the acting wrist or
   * ankle came in over the drawn frame before, and has the neck turn the other way by what
   * the head is behind the chest. A rock once begun runs to its end.
   *
   * @param step The frame's real seconds, 0 or more.
   * @param taken The frame's seconds as the take takes them, before its rate.
   */
  const rock = (step: number, taken: number): void => {
    if (rockT >= 0) rockT += step;
    if (recoil > 0 && !rockMet && current >= 0) {
      const strike = moves[current].strike;
      if (
        strike !== null &&
        Math.min(lengthOf[current], clock + taken * rate) >= strike - MOMENT_S
      ) {
        rockMet = true;
        rockUp.set(0, 1, 0).applyQuaternion(seatQ);
        rockWay.subVectors(endWas, endAt);
        rockWay.addScaledVector(rockUp, -rockWay.dot(rockUp));
        if (haveWas && rockWay.lengthSq() > 1e-12) {
          rockAxis.crossVectors(rockUp, rockWay.normalize()).normalize();
          rockBy = (recoil * Math.PI) / 180;
          rockT = 0;
        }
      }
    }
    if (rockT < 0) return;
    if (rockT >= RECOIL_END_S + RECOIL_HEAD_S) {
      rockT = -1;
      return;
    }
    const spine = rockBy * rockAt(rockT);
    const behind = rockBy * rockAt(rockT - RECOIL_HEAD_S) - spine;
    if (spine !== 0)
      for (const bone of rockSpine) rockBone(bone, spine / Math.max(1, rockSpine.length));
    if (behind !== 0)
      for (const bone of rockNeck) rockBone(bone, behind / Math.max(1, rockNeck.length));
  };
  let saidContact = false;
  let saidRelease = false;
  /** The limb layer reached the take's end this frame; the trunk's play did (a take in which no limb acts ends by it). */
  let ended = false;
  let trunkEnded = false;
  /** The take playing does not end riding and its last pose is to be kept; it has reached its last frame and is kept. */
  let keeps = false;
  let holding = false;
  /** The top of the chest: where a moment of a take in which no limb acts is said to be. */
  const chestBone = root.getObjectByName(names.spine[names.spine.length - 1] ?? names.hips) ?? null;
  /**
   * The joint a moment's place is read at: the acting wrist or ankle, else the top of the chest.
   *
   * @returns The joint, or null when the rig lacks it.
   */
  const pointOf = (): Object3D | null => (limb >= 0 ? (chains[limb]?.end ?? null) : chestBone);
  /** Seconds the limb last acting still settles for (the trunk is not held back for it meanwhile). */
  let settling = 0;
  let settlingLimb = -1;
  /** Where the acting wrist or ankle was last frame, world. */
  const endAt = new Vector3();
  const endWas = new Vector3();
  let haveWas = false;
  let lastDt = 1 / 60;

  const newBend = (): Bend => ({
    limb: -1,
    strike: 0,
    frame: 0,
    reach: 0,
    rate: 1,
    target: null,
    updatedTarget: { x: 0, y: 0, z: 0 },
    clock: 0,
    u: 0,
    letting: false,
    fitted: null,
    decided: false,
    inRange: false,
    wrote: false,
    wasUpper: new Quaternion(),
    wasLower: new Quaternion(),
    setUpper: new Quaternion(),
    setLower: new Quaternion(),
  });
  /** The bend of the move playing, and the one a replaced or stopped move still lets go of. */
  let bend = newBend();
  let tail = newBend();
  /** The fit of the move playing (a performed take), or null. */
  let fitted: SeatedFitTake | null = null;
  /** The layer's own take has not been filled for this play yet. */
  let fresh = false;
  /** This play's limb is read anew as the seat's solver holds it (not for a take that goes on from a held pose). */
  let restart = true;
  /** Where the fit puts the acting wrist or ankle this frame, and where the pose as written alone has it. */
  const wanted = new Vector3();
  let placing = false;
  /**
   * The acting limb brought to its place (the pose alone leaves the wrist or ankle a little
   * off it): what is written over, by how far it is moved, and the one a replaced or stopped
   * move still lets go of.
   */
  let place = newBend();
  let placeTail = newBend();
  const placeBy = new Vector3();
  const tailBy = new Vector3();
  /** The way the elbow or knee pointed when the place was let go of: it goes out with it. */
  const tailBend = new Vector3();
  let tailU = 0;
  const seatQ = new Quaternion();
  /** What the fit said of the acting limb's pose this frame: where the pose alone has its end, the way it bends, how far it may be stretched. */
  const mainWritten = new Vector3();
  const mainBend = new Vector3();
  let mainExtent = 1;
  let mainShare = 1;
  /**
   * A hand that goes with the body in a kick (a second performed limb): its number or -1,
   * its fit, its place, and the same of the one a replaced or stopped move still lets go of.
   */
  let also = -1;
  let alsoFitted: SeatedFitTake | null = null;
  const alsoWanted = new Vector3();
  const alsoWritten = new Vector3();
  const alsoBend = new Vector3();
  let alsoExtent = 1;
  let alsoShare = 1;
  let alsoPlace = newBend();
  let alsoTail = newBend();
  const alsoBy = new Vector3();
  const alsoTailBy = new Vector3();
  const alsoTailBend = new Vector3();
  let alsoTailU = 0;
  /**
   * A take that goes on from a held pose: the limb's place and the way its elbow or knee
   * points are carried over from the pose as it was held. What the new take's first frame
   * differs from the held pose by (a performer never holds dead still: a centimetre at the
   * fist, a degree or two) goes out over {@link PLACE_OUT_S} from standing still, so the
   * limb does not jump onto the new take's place.
   */
  interface Join {
    /** How much of the difference is left, 0 to 1; the difference is taken on the take's first frame. */
    u: number;
    due: boolean;
    /** What the limb was moved by and the way its middle joint pointed while held, and how the new take's first frame differs from them. */
    readonly wasBy: Vector3;
    readonly wasWay: Vector3;
    readonly by: Vector3;
    readonly way: Vector3;
  }
  const newJoin = (): Join => ({
    u: 0,
    due: false,
    wasBy: new Vector3(),
    wasWay: new Vector3(),
    by: new Vector3(),
    way: new Vector3(),
  });
  const join = newJoin();
  const alsoJoin = newJoin();
  const joinWay = new Vector3();
  const backWay = new Vector3();
  const NO_GIVE = new Vector3();
  /** Why the last play was refused. */
  let refusal: SeatedMoves['refusal'] = '';
  /** The hand that went with the body in the move before, while it settles back (the trunk is not held back for it meanwhile). */
  let alsoSettling = 0;
  let alsoSettlingHand = -1;
  /**
   * What the seat's plan gives for each limb the take drives (0: the acting limb, 1: the hand
   * that goes with the body): how far its wrist or ankle gives way on each sample of the take,
   * metres in the seat's own frame, three numbers a sample; how many samples were told, and
   * for which take.
   */
  let longest = 2;
  for (const length of lengthOf) longest = Math.max(longest, Math.round(length * data.fps) + 1);
  const gives = [new Float32Array(longest * 3), new Float32Array(longest * 3)];
  const giveCount = [0, 0];
  const giveSerial = [0, 0];
  const giveNow = [new Vector3(), new Vector3()];
  /** What the seat's net has moved each driven limb's end by on the drawn frames, metres in the seat's own frame: it goes out again over `NET_OUT_S`. */
  const netGive = [new Vector3(), new Vector3()];
  /**
   * A limb the layer has let go of and still brings back (it is in no plan): what the
   * seat's net has moved its end by on the drawn frames, metres in the seat's own frame
   * (it goes out again over `NET_OUT_S`), the same for its elbow or knee (the hand or foot
   * staying), and what that wrote over. One for each limb.
   */
  const letGive = [0, 1, 2, 3].map(() => new Vector3());
  const letMiddle = [0, 1, 2, 3].map(() => new Vector3());
  const letBend = [0, 1, 2, 3].map(() => newBend());
  /** While the seat plans: the limb each slot has laid on the bones, what stood on its bones before, and what its solve wrote over. */
  const planLimb = [-1, -1];
  const planSaved = [0, 1].map(() => Array.from({ length: 24 }, () => new Quaternion()));
  const planBend = [newBend(), newBend()];
  const planWanted = new Vector3();
  const planBy = new Vector3();
  /** Per limb: where each of its bones is in the layer's own take (-1: not in it). */
  const liveColumns = chains.map((chain) =>
    chain === null || live === null
      ? []
      : chain.bones.map((bone) => live.joints.indexOf(bone.name)),
  );

  /**
   * How far the seat's plan has a driven limb's wrist or ankle give way on the frame being
   * written.
   *
   * @param slot 0: the acting limb; 1: the hand that goes with the body.
   * @returns The way, world, or null when it gives nothing.
   */
  function giveOf(slot: number): Vector3 | null {
    const out = giveNow[slot].copy(netGive[slot]);
    const count = giveCount[slot];
    if (count >= 2 && giveSerial[slot] === aheadSerial && current >= 0) {
      const f = Math.min(count - 1, Math.max(0, clock * data.fps));
      const i = Math.min(count - 2, Math.floor(f));
      const t = f - i;
      const g = gives[slot];
      const o = i * 3;
      out.x += g[o] + (g[o + 3] - g[o]) * t;
      out.y += g[o + 1] + (g[o + 4] - g[o + 1]) * t;
      out.z += g[o + 2] + (g[o + 5] - g[o + 2]) * t;
    }
    if (out.lengthSq() < 1e-14) return null;
    return out.applyQuaternion(seatQ);
  }

  // ---- scratch
  const event: SeatedMoveEvent = {
    name: 'started',
    move: '',
    limb: -1,
    reason: '',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    amount: 0,
  };
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const want = new Vector3();
  const along = new Vector3();
  const pole = new Vector3();
  const mid = new Vector3();
  const tip = new Vector3();
  const v = new Vector3();
  const v2 = new Vector3();
  const struck = new Vector3();
  const world = new Matrix4();
  const local = new Matrix4();
  const q = new Quaternion();
  const q2 = new Quaternion();
  const arc = new Quaternion();
  const arc2 = new Quaternion();
  const upperQ = new Quaternion();
  const lowerQ = new Quaternion();
  const parentQ = new Quaternion();

  /**
   * Tell a moment.
   *
   * @param name What happened.
   * @param reason Why, or how.
   * @param amount The moment's number.
   * @param still Whether the point's speed is left out (nothing was measured this frame).
   */
  function say(name: SeatedMoveEvent['name'], reason: string, amount = 0, still = false): void {
    const told = layer.onEvent;
    if (told === null) return;
    event.name = name;
    event.move = moveName;
    event.limb = limb;
    event.reason = reason;
    event.amount = amount;
    event.x = endAt.x;
    event.y = endAt.y;
    event.z = endAt.z;
    const moving = !still && haveWas && lastDt > 1e-5;
    event.vx = moving ? (endAt.x - endWas.x) / lastDt : 0;
    event.vy = moving ? (endAt.y - endWas.y) / lastDt : 0;
    event.vz = moving ? (endAt.z - endWas.z) / lastDt : 0;
    told(event);
  }

  /**
   * Where the take itself puts a limb's end at a frame, with the body above the limb as it
   * stands now: the limb's bones turned as the take turns them, from the bone above.
   *
   * @param chain The limb.
   * @param frame The set's frame (a float).
   * @param out Written, world.
   * @returns `out`.
   */
  function takenAt(chain: Chain, frame: number, out: Vector3): Vector3 {
    const top = chain.bones[0].parent;
    if (top !== null) {
      top.updateWorldMatrix(true, false);
      world.copy(top.matrixWorld);
    } else world.identity();
    const f0 = Math.min(data.frames - 1, Math.max(0, Math.floor(frame)));
    const f1 = Math.min(data.frames - 1, f0 + 1);
    const t = clamp01(frame - f0);
    const J = data.joints.length;
    const R = played.rotations;
    for (let k = 0; k < chain.bones.length; k += 1) {
      const bone = chain.bones[k];
      const j = chain.joints[k];
      if (j < 0) q.copy(bone.quaternion);
      else {
        const o0 = (f0 * J + j) * 4;
        const o1 = (f1 * J + j) * 4;
        q.set(R[o0], R[o0 + 1], R[o0 + 2], R[o0 + 3]);
        q2.set(R[o1], R[o1 + 1], R[o1 + 2], R[o1 + 3]);
        if (q.dot(q2) < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w);
        q.set(
          q.x + (q2.x - q.x) * t,
          q.y + (q2.y - q.y) * t,
          q.z + (q2.z - q.z) * t,
          q.w + (q2.w - q.w) * t,
        ).normalize();
      }
      world.multiply(local.compose(bone.position, q, bone.scale));
    }
    return out.setFromMatrixPosition(world);
  }

  /**
   * Bend a limb so its end is at a point: the two joints solved in the plane the limb
   * already bends in, the end carried by them.
   *
   * @param chain The limb.
   * @param to Where its wrist or ankle goes, world.
   * @param state The bend, which keeps what is written over.
   * @param toward The way the elbow or knee is to point off the limb's line, world; left
   *   out or of no length, the side it bends to now.
   * @param by How much of `toward` is taken, 0 to 1 (the rest is the side it bends to now).
   */
  function solve(chain: Chain, to: Vector3, state: Bend, toward?: Vector3, by = 1): void {
    chain.upper.getWorldPosition(a);
    chain.lower.getWorldPosition(b);
    chain.end.getWorldPosition(c);
    const l1 = a.distanceTo(b);
    const l2 = b.distanceTo(c);
    if (l1 < 1e-6 || l2 < 1e-6) return;
    along.subVectors(to, a);
    let d = along.length();
    if (d < 1e-6) return;
    along.divideScalar(d);
    d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, d));
    const cos = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const sin = Math.sqrt(1 - cos * cos);
    // The elbow or knee stays on the side it bends to now, or points the way asked (by a share).
    pole.subVectors(b, a);
    pole.addScaledVector(along, -pole.dot(along));
    if (toward !== undefined && by > 0 && toward.lengthSq() > 1e-10) {
      v.copy(toward).addScaledVector(along, -toward.dot(along));
      if (v.lengthSq() > 1e-10) {
        v.normalize();
        if (pole.lengthSq() > 1e-10)
          pole
            .normalize()
            .multiplyScalar(1 - by)
            .addScaledVector(v, by);
        else pole.copy(v);
      }
    }
    if (pole.lengthSq() < 1e-10) {
      pole.subVectors(c, b);
      pole.addScaledVector(along, -pole.dot(along));
    }
    if (pole.lengthSq() < 1e-10) pole.set(along.y, -along.x, 0);
    if (pole.lengthSq() < 1e-10) pole.set(0, along.z, -along.y);
    pole.normalize();
    mid
      .copy(a)
      .addScaledVector(along, l1 * cos)
      .addScaledVector(pole, l1 * sin);
    tip.copy(a).addScaledVector(along, d);
    // The first bone: the least turn that points it at the middle joint.
    chain.upper.getWorldQuaternion(upperQ);
    chain.lower.getWorldQuaternion(lowerQ);
    v.subVectors(b, a).divideScalar(l1);
    v2.subVectors(mid, a).normalize();
    arc.setFromUnitVectors(v, v2);
    // The second: carried by the first, then the least turn that points it at the end.
    v.subVectors(c, b).divideScalar(l2).applyQuaternion(arc);
    v2.subVectors(tip, mid).normalize();
    arc2.setFromUnitVectors(v, v2);
    if (!state.wrote) {
      state.wasUpper.copy(chain.upper.quaternion);
      state.wasLower.copy(chain.lower.quaternion);
      state.wrote = true;
    }
    // (the bone above the second joint is the first, or hangs from it: it turns with it)
    const lowerParent = chain.lower.parent ?? chain.upper;
    lowerParent.getWorldQuaternion(q).premultiply(arc);
    if (chain.upper.parent !== null) chain.upper.parent.getWorldQuaternion(parentQ);
    else parentQ.identity();
    upperQ.premultiply(arc);
    chain.upper.quaternion.copy(parentQ.invert()).multiply(upperQ);
    lowerQ.premultiply(arc).premultiply(arc2);
    chain.lower.quaternion.copy(q.invert()).multiply(lowerQ);
    state.setUpper.copy(chain.upper.quaternion);
    state.setLower.copy(chain.lower.quaternion);
  }

  /**
   * One frame of a bend: its weight moves on, and the limb's end is brought toward the
   * target by it.
   *
   * @param state The bend.
   * @param dt Seconds since the last frame.
   * @param onStrike Whether this is the frame the strike is said on (the bend is then whole).
   */
  function stepBend(state: Bend, dt: number, onStrike: boolean): void {
    if (state.limb < 0) return;
    state.clock += dt * state.rate;
    const before = Math.min(BEND_IN_S, Math.max(1e-3, state.strike));
    if (state.letting) state.u = Math.max(0, state.u - (dt * state.rate) / BEND_OUT_S);
    else if (onStrike) state.u = 1;
    else if (state.clock <= state.strike)
      state.u = clamp01((state.clock - (state.strike - before)) / before);
    else state.u = clamp01(1 - (state.clock - state.strike) / BEND_OUT_S);
    if (state.u <= 0) {
      // (spent once it has gone out again)
      if (state.letting || state.clock > state.strike) state.limb = -1;
      return;
    }
    const chain = chains[state.limb];
    const target = state.target;
    if (chain === null || target === null || state.reach <= 0) return;
    // Where the take itself strikes, with the body as it stands now: is the target within reach of it?
    if (state.fitted !== null && fit !== null)
      fit.place(state.limb, state.fitted, state.frame, seatQ, struck);
    else takenAt(chain, state.frame, struck);
    want.set(target.x, target.y, target.z);
    if (!state.decided) {
      state.decided = true;
      state.inRange = want.distanceTo(struck) <= state.reach;
    }
    if (!state.inRange) return;
    // Far from the strike the take's path is moved over by what the strike misses the
    // target by; on the strike the end is on the target itself.
    const w = smooth(state.u);
    chain.end.getWorldPosition(c);
    struck.lerp(c, w);
    v.subVectors(want, struck);
    const far = v.length();
    if (far > state.reach) v.multiplyScalar(state.reach / far);
    if (far * w < 1e-6) return;
    want.copy(c).addScaledVector(v, w);
    solve(chain, want, state);
  }

  /**
   * Take a bend's writing off its two bones (what the limb's own play wrote stands again).
   *
   * @param state The bend.
   */
  function unbend(state: Bend): void {
    if (!state.wrote) return;
    state.wrote = false;
    const chain = chains[state.limb];
    if (chain === null) return;
    if (chain.upper.quaternion.equals(state.setUpper)) chain.upper.quaternion.copy(state.wasUpper);
    if (chain.lower.quaternion.equals(state.setLower)) chain.lower.quaternion.copy(state.wasLower);
  }

  /** The move playing lets go of its bend: it goes out from where it is, as the tail. */
  function passBend(): void {
    if (bend.limb < 0 || bend.target === null || bend.u <= 0) {
      unbend(bend);
      bend.limb = -1;
      return;
    }
    bend.letting = true;
    // (a tail still going out, from a move replaced a moment ago, is dropped: its writing off)
    unbend(tail);
    const spent = tail;
    tail = bend;
    bend = spent;
    bend.limb = -1;
  }

  /** The move playing lets go of its limb's place: it goes out from where it is. */
  function passPlace(): void {
    if (place.limb < 0) return;
    unbend(placeTail);
    const spent = placeTail;
    placeTail = place;
    place = spent;
    place.limb = -1;
    tailBy.copy(placeBy);
    tailBend.copy(mainBend);
    tailU = 1;
  }

  /** The same for the hand that goes with the body. */
  function passAlso(): void {
    if (alsoPlace.limb < 0) return;
    unbend(alsoTail);
    const spent = alsoTail;
    alsoTail = alsoPlace;
    alsoPlace = spent;
    alsoPlace.limb = -1;
    alsoTailBy.copy(alsoBy);
    alsoTailBend.copy(alsoBend);
    alsoTailU = 1;
  }

  /**
   * Bring a performed limb's wrist or ankle to its place: by what the pose as written alone
   * is off it (a pose carried from another, or back to the rider's own, keeps its own way
   * there).
   *
   * @param at The limb's number.
   * @param to Where the fit puts its wrist or ankle, world.
   * @param written Where the pose as written alone has it, world.
   * @param extent How far the limb is stretched, as a share of its two lengths.
   * @param share The share of her own spot in the place (1 at the spot itself).
   * @param way The way its elbow or knee points off its line, world.
   * @param by Written: what the limb is moved by, as drawn.
   * @param state What is written over.
   * @param joined What is carried over from a pose that was held, while it goes out.
   * @param give How far the seat's plan has the wrist or ankle give way this frame to keep the limb out of the machine, world; or null.
   */
  function bring(
    at: number,
    to: Vector3,
    written: Vector3,
    extent: number,
    share: number,
    way: Vector3,
    by: Vector3,
    state: Bend,
    joined: Join,
    give: Vector3 | null = null,
  ): void {
    const chain = chains[at];
    if (chain === null) return;
    by.subVectors(to, written);
    const joining = joined.due || joined.u > 0;
    if (by.lengthSq() <= 1e-12 && !joining && give === null) return;
    chain.end.getWorldPosition(c);
    want.copy(c).add(by);
    // Her shoulder or hip is not where his was: the wrist or ankle goes TOWARD its place, as
    // far out as her elbow or knee, moved as his has moved, puts it; at her own spot, to the
    // place itself. (The limb is never folded double by a hand he draws back beside his
    // chest, never thrown open faster than he threw his, and never locks out straight.)
    chain.upper.getWorldPosition(a);
    chain.lower.getWorldPosition(b);
    const whole = a.distanceTo(b) + b.distanceTo(c);
    const far = a.distanceTo(want);
    if (far > 1e-6) {
      const asked = extent * whole;
      const out = Math.min(SEATED_FIT.reachMost * whole, asked + (far - asked) * share);
      want
        .sub(a)
        .multiplyScalar(out / far)
        .add(a);
      // (what the limb is moved by, as drawn: a let-go goes out from this)
      by.subVectors(want, c);
    }
    if (give !== null) {
      // (what it gives turns the limb aside or folds it; it never stretches it past the take's
      // own reach on this frame: an arm out straight is turned at the shoulder, its elbow is
      // not thrown open)
      const reach = a.distanceTo(want);
      want.add(give);
      const now = a.distanceTo(want);
      if (now > reach && now > 1e-6)
        want
          .sub(a)
          .multiplyScalar(reach / now)
          .add(a);
      by.subVectors(want, c);
    }
    let toward = way;
    if (joining) {
      // A take that goes on from a held pose: on its first frame the limb is moved by what
      // it was moved by while held, its middle joint pointing as it did; what the new take
      // asks instead comes in from standing still.
      if (joined.due) {
        joined.due = false;
        joined.u = 1;
        joined.by.subVectors(joined.wasBy, by);
        // (no way kept: the limb came from its own spot, where its middle joint points as the take's does)
        if (joined.wasWay.lengthSq() > 0) joined.way.subVectors(joined.wasWay, way);
        else joined.way.set(0, 0, 0);
      }
      const left = smooth(joined.u);
      by.addScaledVector(joined.by, left);
      want.copy(c).add(by);
      toward = joinWay.copy(way).addScaledVector(joined.way, left);
    }
    state.limb = at;
    solve(chain, want, state, toward);
  }

  /**
   * One frame of a place that was let go of: it goes out from where it was.
   *
   * @param state What is written over.
   * @param by What the limb was moved by when it was let go of.
   * @param way The way its elbow or knee pointed then.
   * @param u How much of it is left, 0 to 1.
   */
  function goOut(state: Bend, by: Vector3, way: Vector3, u: number): void {
    const chain = chains[state.limb];
    if (u <= 0 || chain === null) {
      state.limb = -1;
      return;
    }
    chain.end.getWorldPosition(c);
    want.copy(c).addScaledVector(by, smooth(u));
    solve(chain, want, state, way, smooth(u));
  }

  /**
   * Bend a limb on its way back from where it stands now: its wrist or ankle moved by
   * `end`, its elbow or knee swung toward where `middle` would put it (the wrist or ankle
   * not moved by that).
   *
   * @param chain The limb.
   * @param at Its number.
   * @param end How far its end is moved, metres in the seat's own frame.
   * @param middle How far its middle joint is moved, metres in the seat's own frame.
   */
  function layBack(
    chain: Chain,
    at: number,
    end: Readonly<Vector3>,
    middle: Readonly<Vector3>,
  ): void {
    chain.end.getWorldPosition(c);
    want.copy(c).add(v2.copy(end).applyQuaternion(seatQ));
    letBend[at].limb = at;
    if (middle.lengthSq() <= 0) {
      solve(chain, want, letBend[at]);
      return;
    }
    chain.upper.getWorldPosition(a);
    chain.lower.getWorldPosition(b);
    backWay.copy(middle).applyQuaternion(seatQ).add(b).sub(a);
    solve(chain, want, letBend[at], backWay);
  }

  /** No move plays any more (its limb settles for a while yet). */
  function over(): void {
    // (a take in which no limb acted leaves a limb that still settles from the move before it alone)
    if (limb >= 0) {
      settlingLimb = limb;
      settling = blendSeconds * 8;
    }
    fitted = null;
    if (also >= 0) {
      alsoSettlingHand = also;
      alsoSettling = blendSeconds * 4;
    }
    also = -1;
    alsoFitted = null;
    current = -1;
    moveName = '';
    limb = -1;
    keeps = false;
    holding = false;
    join.due = false;
    join.u = 0;
    alsoJoin.due = false;
    alsoJoin.u = 0;
  }

  limbLayer.onDone = () => {
    ended = true;
  };
  trunkLayer.onDone = () => {
    trunkEnded = true;
  };

  const ahead: SeatedAhead = {
    get serial() {
      return aheadSerial;
    },
    get samples() {
      return current >= 0 ? Math.round(lengthOf[current] * played.fps) + 1 : 0;
    },
    get step() {
      return 1 / played.fps;
    },
    get at() {
      return aheadAt;
    },
    stand(sample, _spots, pelvis) {
      pelvis.identity();
      if (current < 0) return false;
      const count = Math.round(lengthOf[current] * played.fps) + 1;
      const f = firstOf[current] + Math.min(count - 1, Math.max(0, Math.round(sample)));
      const J = played.joints.length;
      const R = played.rotations;
      // (as the trunk's play lays it: the take's turn since the frame it is counted from, by
      // the share the rider takes of it, on what stands on the bone)
      const share = moves[current].trunk;
      for (let k = 0; k < trunkBones.length; k += 1) {
        const j = trunkJoints[k];
        qdiff(R, (f * J + j) * 4, R, (aheadZero * J + j) * 4, turn3, 0);
        turn3[0] *= share;
        turn3[1] *= share;
        turn3[2] *= share;
        const bone = trunkBones[k].quaternion;
        under4[0] = bone.x;
        under4[1] = bone.y;
        under4[2] = bone.z;
        under4[3] = bone.w;
        qturn(turn3, 0, under4, 0, laid4, 0);
        bone.set(laid4[0], laid4[1], laid4[2], laid4[3]);
      }
      if (!pelvisOn || pelvisTurns === null) return false;
      pelvis.set(
        pelvisTurns[f * 4],
        pelvisTurns[f * 4 + 1],
        pelvisTurns[f * 4 + 2],
        pelvisTurns[f * 4 + 3],
      );
      return Math.abs(pelvis.w) < 1 - 1e-12;
    },
    limb(sample, spots, slot, give) {
      // (what the last call wrote is put back first)
      const had = planLimb[slot];
      const hadChain = had >= 0 ? chains[had] : null;
      if (hadChain !== null)
        for (let k = 0; k < hadChain.bones.length && k < planSaved[slot].length; k += 1)
          hadChain.bones[k].quaternion.copy(planSaved[slot][k]);
      planLimb[slot] = -1;
      planBend[slot].wrote = false;
      if (sample < 0 || current < 0 || fit === null || liveR === null) return -1;
      const which = slot === 0 ? limb : also;
      const measure = slot === 0 ? fitted : alsoFitted;
      const chain = which >= 0 ? chains[which] : null;
      if (chain === null || measure === null) return -1;
      seatQ.copy(spots.seat.quaternion).normalize();
      for (let k = 0; k < chain.bones.length && k < planSaved[slot].length; k += 1)
        planSaved[slot][k].copy(chain.bones[k].quaternion);
      planLimb[slot] = which;
      // (her elbow or knee opens from where the take finds it: on its own spot, the pose alone)
      if (sample === 0 && fresh && restart) fit.start(which);
      const count = Math.round(lengthOf[current] * data.fps) + 1;
      const frame = firstOf[current] + Math.min(count - 1, Math.max(0, sample));
      // The take's pose of the limb at that sample, as a drawn frame lays it (into the two
      // frames of the layer's own take that no play shows), put on the bones ...
      const scratch = liveNow - 3 * liveWidth;
      const share = fit.pose(which, measure, frame, seatQ, liveR, scratch, planWanted);
      const columns = liveColumns[which];
      for (let k = 0; k < chain.bones.length; k += 1) {
        if (columns[k] < 0) continue;
        const o = scratch + columns[k] * 4;
        chain.bones[k].quaternion.set(liveR[o], liveR[o + 1], liveR[o + 2], liveR[o + 3]);
      }
      // ... and its wrist or ankle brought to its place as `bring` brings it, moved by what it gives.
      planBy.subVectors(planWanted, fit.written);
      const given = give.lengthSq() > 1e-14;
      if (planBy.lengthSq() <= 1e-12 && !given) return which;
      chain.end.getWorldPosition(c);
      want.copy(c).add(planBy);
      chain.upper.getWorldPosition(a);
      chain.lower.getWorldPosition(b);
      const whole = a.distanceTo(b) + b.distanceTo(c);
      const far = a.distanceTo(want);
      if (far > 1e-6) {
        const asked = fit.extent * whole;
        const out = Math.min(SEATED_FIT.reachMost * whole, asked + (far - asked) * share);
        want
          .sub(a)
          .multiplyScalar(out / far)
          .add(a);
      }
      if (given) {
        // (as `bring` lays it: never stretched past the take's own reach on this sample)
        const reach = a.distanceTo(want);
        want.add(v2.copy(give).applyQuaternion(seatQ));
        const now = a.distanceTo(want);
        if (now > reach && now > 1e-6)
          want
            .sub(a)
            .multiplyScalar(reach / now)
            .add(a);
      }
      planBend[slot].limb = which;
      solve(chain, want, planBend[slot], fit.bend);
      return which;
    },
    give(slot, sample, x, y, z) {
      if (sample < 0) {
        giveCount[slot] = 0;
        return;
      }
      const g = gives[slot];
      if ((sample + 1) * 3 > g.length) return;
      g[sample * 3] = x;
      g[sample * 3 + 1] = y;
      g[sample * 3 + 2] = z;
      if (sample + 1 > giveCount[slot]) giveCount[slot] = sample + 1;
      giveSerial[slot] = aheadSerial;
    },
    nudge(slot, more) {
      const which = slot === 0 ? limb : also;
      const chain = which >= 0 ? chains[which] : null;
      if (chain === null || !placing || current < 0) return false;
      const state = slot === 0 ? place : alsoPlace;
      netGive[slot].add(more);
      // (from where the limb stands now, its end moved by that much more)
      v2.copy(more).applyQuaternion(seatQ);
      chain.end.getWorldPosition(c);
      want.copy(c).add(v2);
      (slot === 0 ? placeBy : alsoBy).add(v2);
      state.limb = which;
      solve(chain, want, state, slot === 0 ? mainBend : alsoBend);
      return true;
    },
    settles(which) {
      if (which < 0 || which === limb || which === also) return false;
      return (
        (settling > 0 && settlingLimb === which) ||
        (alsoSettling > 0 && alsoSettlingHand === which) ||
        placeTail.limb === which ||
        alsoTail.limb === which
      );
    },
    nudgeBack(which, more, middle) {
      const chain = which >= 0 && which < chains.length ? chains[which] : null;
      if (chain === null) return false;
      (middle === true ? letMiddle : letGive)[which].add(more);
      // (from where the limb stands now, its end or its middle joint moved by that much more)
      if (middle === true) layBack(chain, which, NO_GIVE, more);
      else layBack(chain, which, more, NO_GIVE);
      return true;
    },
  };

  const layer: SeatedMoves = {
    moves,
    refused,
    ahead,
    onEvent: options.onEvent ?? null,
    get acting() {
      return limb >= 0 ? limb : settling > 0 ? settlingLimb : -1;
    },
    get also() {
      return also >= 0 ? also : alsoSettling > 0 ? alsoSettlingHand : -1;
    },
    get headKeeps() {
      return headKeeps;
    },
    get playing() {
      return current >= 0 && !holding;
    },
    get held() {
      return holding && current >= 0 ? (moves[current].endsIn ?? '') : '';
    },
    get refusal() {
      return refusal;
    },
    get move() {
      return holding ? '' : moveName;
    },
    get seconds() {
      return current >= 0 && !holding ? clock : 0;
    },
    get bend() {
      const state = bend.limb >= 0 && bend.target !== null ? bend : tail.limb >= 0 ? tail : null;
      return state !== null && state.target !== null && state.inRange ? smooth(state.u) : 0;
    },

    play(request) {
      const at = find(request.move, request.side, request.hands ?? 'hold');
      if (at < 0) {
        refusal = 'unknown-move';
        return null;
      }
      const source = moves[at];
      // A take that starts from a held pose is played only while that pose is held, with its limb.
      const goesOn = (source.startsIn ?? RIDING) !== RIDING;
      if (goesOn) {
        const from = holding && current >= 0 ? moves[current] : null;
        if (
          from === null ||
          from.endsIn !== source.startsIn ||
          (source.acts !== false && from.acts !== false && from.limb !== source.limb)
        ) {
          refusal = 'not-in-pose';
          return null;
        }
      }
      refusal = '';
      /** The take whose first frame the trunk's turn is counted from, when it is not this take's own. */
      const zero = goesOn ? (zeroOf[at]?.take ?? null) : null;
      const asked = request.rate ?? 1;
      const speed = asked > 0 && Number.isFinite(asked) ? asked : 1;
      // The take ends on the drawn frame that reaches its last frame. (Played to its very
      // end, a frame whose time falls a rounding short of it is followed by one more that
      // only repeats the last pose: the limb stops dead for a frame, and its speed is lost
      // to the easing.)
      const to = Math.max(0, lengthOf[at] - MOMENT_S);
      // Its still lead-in may be skipped: it then starts on the frame the performer first
      // moves on (what its turns are counted from stays its first frame).
      const start = request.skipLead === true ? Math.min(to, Math.max(0, source.lead ?? 0)) : 0;
      /** The take whose first frame the trunk's turn is counted from, when that is not where this play starts. */
      const counted = zero ?? (start > 0 ? source.take : null);
      const acts = source.acts !== false;
      // A take that does not end riding keeps its last pose, unless asked to let go.
      const kept = request.hold !== false && (source.endsIn ?? RIDING) !== RIDING;
      const was = limb;
      // A performed take's limb is laid on the rider by the fit, and shown by the layer's own
      // take; any other is played as stored.
      const measured = acts && liveLayer !== null ? fitOf[at] : null;
      // In a performed kick the hand on the far side from the lean may go with the body.
      const follow =
        measured !== null && (request.hands ?? source.hands ?? 'hold') === 'follow'
          ? followOf[at]
          : -1;
      const wasAlso = also;
      if (
        (acts &&
          !(measured !== null && liveLayer !== null
            ? liveLayer.play({
                take: LIVE,
                mask: follow >= 0 ? `${source.limb}+${SEATED_MOVE_LIMBS[follow]}` : source.limb,
                from: 2 / LIVE_FPS,
                to: 3 / LIVE_FPS,
                hold: true,
              })
            : limbLayer.play({
                take: source.take,
                mask: source.limb,
                rate: speed,
                to,
                ...(kept ? { hold: true } : {}),
                ...(start > 0 ? { from: start } : {}),
              }))) ||
        !trunkLayer.play({
          take: source.take,
          mask: TRUNK_MASK,
          to,
          rate: speed,
          relative: true,
          swing: 1 - source.trunk,
          spineShare: 1,
          ...(kept ? { hold: true } : {}),
          ...(start > 0 ? { from: start } : {}),
          ...(counted !== null ? { relativeTo: { take: counted } } : {}),
        })
      ) {
        limbLayer.stop();
        liveLayer?.stop();
        trunkLayer.stop();
        refusal = 'unknown-move';
        return null;
      }
      // (the limb of the move before, when the other of the two plays shows it, is let go)
      if (measured !== null) limbLayer.stop();
      else liveLayer?.stop();
      // The move that was playing is replaced: said. Its bend to a target (or the one a
      // move just ended still lets go of) goes out from where it is.
      // (a pose that was held is only let go of: its take was said done)
      if (current >= 0 && !holding) say('failed', 'replaced', 0, true);
      // A performed take asked while a pose is HELD, on the limb that holds it (the take
      // that goes on from the pose, or one that starts riding: a throw after the carry),
      // keeps the limb's place and the way its elbow or knee points: what the new take asks
      // instead comes in from standing still. Any other lets go of the place as before.
      const joins = holding && measured !== null;
      keeps = kept;
      holding = false;
      passBend();
      const next = acts ? SEATED_MOVE_LIMBS.indexOf(source.limb) : -1;
      // (a take that goes on from the pose opens her elbow or knee from where the first take found it)
      restart = !(goesOn && joins && limb === next);
      if (joins && place.limb === next) {
        join.due = true;
        join.wasBy.copy(placeBy);
        join.wasWay.copy(mainBend);
      } else {
        passPlace();
        // (a take that starts past its first frame, its lead-in skipped, may have the limb
        // a little off its spot already: its place comes in from the spot itself)
        join.due = start > 0 && measured !== null;
        join.u = 0;
        join.wasBy.set(0, 0, 0);
        join.wasWay.set(0, 0, 0);
      }
      if (joins && follow >= 0 && alsoPlace.limb === follow) {
        alsoJoin.due = true;
        alsoJoin.wasBy.copy(alsoBy);
        alsoJoin.wasWay.copy(alsoBend);
      } else {
        passAlso();
        alsoJoin.due = start > 0 && measured !== null && follow >= 0;
        alsoJoin.u = 0;
        alsoJoin.wasBy.set(0, 0, 0);
        alsoJoin.wasWay.set(0, 0, 0);
      }
      fitted = measured;
      fresh = measured !== null;
      // (a hand that went with the body in the move before, and does not in this one, settles back)
      if (wasAlso >= 0 && wasAlso !== follow) {
        alsoSettlingHand = wasAlso;
        alsoSettling = blendSeconds * 4;
      }
      // (the arm of a move replaced, or of a pose let go of, when another limb acts in this
      // move: it still goes back to its grip, and is not a holding arm until it is back.
      // Counted as one, the trunk's turn would be taken back for it at once while it is
      // still far from its grip)
      if (acts && was >= 0 && was < 2 && was !== next && follow < 0 && wasAlso < 0) {
        alsoSettlingHand = was;
        alsoSettling = blendSeconds * 8;
      }
      also = follow;
      alsoFitted = follow >= 0 ? followFit[at] : null;
      // (its pelvis on the seat: turned by a play of its own, or let go of)
      pelvisOn =
        pelvisOf[at] &&
        pelvisLayer !== null &&
        pelvisLayer.play({
          take: LIVE,
          mask: PELVIS,
          from: 2 / LIVE_FPS,
          to: 3 / LIVE_FPS,
          hold: true,
        });
      pelvisFresh = pelvisOn;
      if (!pelvisOn) pelvisLayer?.stop();
      current = at;
      // (another take: the seat plans it ahead; its trunk's turn is counted from this frame of the set)
      aheadSerial += 1;
      netGive[0].set(0, 0, 0);
      netGive[1].set(0, 0, 0);
      aheadZero = firstOf[at];
      if (counted !== null)
        for (const each of data.takes) if (each.name === counted) aheadZero = each.first;
      moveName = source.move;
      limb = acts ? SEATED_MOVE_LIMBS.indexOf(source.limb) : -1;
      rate = speed;
      // (a wind-up played quicker: only a take the fit lays, so the limb and the trunk's play keep one clock)
      windUp = measured !== null ? (source.windUp ?? 1) : 1;
      // (what the neck and head keep of a held-back trunk, and the made rock at the hit: only a take that states them)
      headKeeps = source.headKeeps ?? 0;
      recoil = source.recoil ?? 0;
      rockMet = false;
      clock = start;
      saidContact = source.strike === null;
      saidRelease = source.release === null;
      ended = false;
      trunkEnded = false;
      if (acts) settling = 0;
      else if (was >= 0) {
        // No limb acts in this take: the limb of the move it replaces is let go and eased
        // back onto its spot (the trunk is not held back for it while it settles).
        limbLayer.stop();
        settlingLimb = was;
        settling = blendSeconds * 8;
      }
      haveWas = false;
      const target = request.target ?? null;
      if (acts && source.strike !== null) {
        bend.limb = limb;
        bend.strike = source.strike;
        bend.frame = firstOf[at] + source.strike * data.fps;
        bend.reach = source.reach;
        bend.rate = speed;
        bend.target = target;
        bend.clock = start;
        bend.u = 0;
        bend.letting = false;
        bend.fitted = measured;
        bend.decided = false;
        bend.inRange = false;
        bend.wrote = false;
      } else bend.limb = -1;
      const point = pointOf();
      if (point !== null) point.getWorldPosition(endAt);
      say('started', '', 0, true);
      return source;
    },

    setTarget(target) {
      if (current < 0 || bend.limb < 0) return;
      if (target === null) {
        bend.target = null;
        bend.decided = false;
        return;
      }
      bend.updatedTarget.x = target.x;
      bend.updatedTarget.y = target.y;
      bend.updatedTarget.z = target.z;
      bend.target = bend.updatedTarget;
    },

    stop() {
      if (current < 0) return false;
      limbLayer.stop();
      liveLayer?.stop();
      trunkLayer.stop();
      pelvisLayer?.stop();
      pelvisOn = false;
      if (!holding) say('failed', 'cancelled', 0, true);
      passBend();
      passPlace();
      passAlso();
      over();
      return true;
    },

    restore() {
      // (the last written comes off first)
      unbend(bend);
      unbend(tail);
      unbend(alsoPlace);
      unbend(place);
      for (const each of letBend) unbend(each);
      unbend(alsoTail);
      unbend(placeTail);
      liveLayer?.restore();
      limbLayer.restore();
      trunkLayer.restore();
    },

    reset() {
      unbend(bend);
      unbend(tail);
      unbend(alsoPlace);
      unbend(place);
      for (let k = 0; k < letBend.length; k += 1) {
        unbend(letBend[k]);
        letBend[k].limb = -1;
        letGive[k].set(0, 0, 0);
        letMiddle[k].set(0, 0, 0);
      }
      unbend(alsoTail);
      unbend(placeTail);
      liveLayer?.reset();
      limbLayer.reset();
      trunkLayer.reset();
      pelvisLayer?.reset();
      pelvisOn = false;
      headKeeps = 0;
      recoil = 0;
      rockT = -1;
      bend.limb = -1;
      tail.limb = -1;
      place.limb = -1;
      placeTail.limb = -1;
      alsoPlace.limb = -1;
      alsoTail.limb = -1;
      also = -1;
      alsoFitted = null;
      alsoSettling = 0;
      alsoSettlingHand = -1;
      fitted = null;
      placing = false;
      current = -1;
      moveName = '';
      limb = -1;
      settling = 0;
      settlingLimb = -1;
      haveWas = false;
      ended = false;
      trunkEnded = false;
      keeps = false;
      holding = false;
      join.due = false;
      join.u = 0;
      alsoJoin.due = false;
      alsoJoin.u = 0;
      restart = true;
      refusal = '';
    },

    pelvis(dt, _spots, out) {
      if (pelvisLayer === null || pelvisR === null) return false;
      const step = dt > 0 ? dt : 0;
      // (what lies under the play: no turn)
      pelvisJoint.quaternion.identity();
      if (pelvisOn && current >= 0) {
        const first = firstOf[current];
        if (pelvisFresh) {
          pelvisAt(first + clock * played.fps, pelvisWas);
          pelvisFresh = false;
        } else pelvisR.copyWithin(pelvisWas, pelvisNow, pelvisNow + 4);
        pelvisAt(
          first + Math.min(lengthOf[current], clock + wound(step) * rate) * played.fps,
          pelvisNow,
        );
      }
      pelvisLayer.update(dt);
      out.copy(pelvisJoint.quaternion);
      return Math.abs(out.w) < 1 - 1e-12;
    },

    trunk(dt, spots) {
      if (spots) seatQ.copy(spots.seat.quaternion).normalize();
      // (a wind-up played quicker: the trunk's play is given that much more time, so its own
      // cursor keeps the limb's clock; its carry from the pose before runs as much quicker)
      const taken = wound(dt > 0 ? dt : 0);
      // (where the take is on the frame being written, for the seat's plan)
      aheadAt =
        current >= 0 ? Math.min(lengthOf[current], clock + taken * rate) * played.fps : Infinity;
      trunkLayer.update(dt > 0 ? taken : dt);
      // (a made rock at the hit, for a take that states one; one going on runs to its end)
      if (recoil > 0 || rockT >= 0) rock(dt > 0 ? dt : 0, taken);
    },

    limbs(dt, spots) {
      const step = dt > 0 ? dt : 0;
      // (a wind-up played quicker: the frame's time as the take takes it, read before the clock moves on)
      const taken = wound(step);
      if (spots) seatQ.copy(spots.seat.quaternion).normalize();
      else root.getWorldQuaternion(seatQ);
      // A performed take's limb: its pose on the rider as she sits now, read off the limb
      // as the seat's solver left it (before anything else writes it), into the layer's own take.
      placing = false;
      if (fitted !== null && fit !== null && liveR !== null && current >= 0 && limb >= 0) {
        const first = firstOf[current];
        const follows = also >= 0 && alsoFitted !== null;
        if (fresh) {
          if (restart) {
            fit.start(limb);
            if (follows) fit.start(also);
          }
          fit.pose(limb, fitted, first + clock * data.fps, seatQ, liveR, liveWas, wanted);
          if (follows && alsoFitted !== null)
            fit.pose(also, alsoFitted, first + clock * data.fps, seatQ, liveR, liveWas, alsoWanted);
          fresh = false;
        } else liveR.copyWithin(liveWas, liveNow, liveNow + liveWidth);
        const next = Math.min(lengthOf[current], clock + taken * rate);
        if (follows && alsoFitted !== null) {
          alsoShare = fit.pose(
            also,
            alsoFitted,
            first + next * data.fps,
            seatQ,
            liveR,
            liveNow,
            alsoWanted,
          );
          alsoWritten.copy(fit.written);
          alsoBend.copy(fit.bend);
          alsoExtent = fit.extent;
        }
        mainShare = fit.pose(limb, fitted, first + next * data.fps, seatQ, liveR, liveNow, wanted);
        mainWritten.copy(fit.written);
        mainBend.copy(fit.bend);
        mainExtent = fit.extent;
        placing = true;
      }
      limbLayer.update(dt);
      liveLayer?.update(dt);
      if (settling > 0) settling = Math.max(0, settling - step);
      if (alsoSettling > 0) alsoSettling = Math.max(0, alsoSettling - step);
      let contact = false;
      let release = false;
      const source = current >= 0 ? moves[current] : null;
      if (source !== null) {
        clock = Math.min(lengthOf[current], clock + taken * rate);
        // (a moment is said on the drawn frame that reaches its frame of the take: the last
        // bits of a page's frame times must not put it one frame later)
        if (!saidContact && source.strike !== null && clock >= source.strike - MOMENT_S)
          contact = true;
        if (!saidRelease && source.release !== null && clock >= source.release - MOMENT_S)
          release = true;
      }
      // Each performed limb brought to its place; one let go of goes out first.
      if (placeTail.limb >= 0) {
        tailU = Math.max(0, tailU - step / PLACE_OUT_S);
        goOut(placeTail, tailBy, tailBend, tailU);
      }
      if (alsoTail.limb >= 0) {
        alsoTailU = Math.max(0, alsoTailU - step / PLACE_OUT_S);
        goOut(alsoTail, alsoTailBy, alsoTailBend, alsoTailU);
      }
      for (let k = 0; k < letGive.length; k += 1) {
        // (a limb on its way back that the seat's net has moved out of the machine: still moved by what is left of it)
        const net = letGive[k];
        const middle = letMiddle[k];
        if (net.lengthSq() <= 0 && middle.lengthSq() <= 0) continue;
        const left = Math.exp(-step / NET_OUT_S);
        net.multiplyScalar(left);
        middle.multiplyScalar(left);
        if (net.lengthSq() < 1e-10) net.set(0, 0, 0);
        if (middle.lengthSq() < 1e-10) middle.set(0, 0, 0);
        const chain = chains[k];
        if (chain === null || (net.lengthSq() <= 0 && middle.lengthSq() <= 0)) continue;
        layBack(chain, k, net, middle);
      }
      if (netGive[0].lengthSq() > 0 || netGive[1].lengthSq() > 0) {
        const left = Math.exp(-step / NET_OUT_S);
        for (const net of netGive) {
          net.multiplyScalar(left);
          if (net.lengthSq() < 1e-10) net.set(0, 0, 0);
        }
      }
      if (placing && fit !== null) {
        // (what a take that goes on from a held pose differs from the pose by goes out)
        if (!join.due && join.u > 0) join.u = Math.max(0, join.u - step / PLACE_OUT_S);
        if (!alsoJoin.due && alsoJoin.u > 0)
          alsoJoin.u = Math.max(0, alsoJoin.u - step / PLACE_OUT_S);
        bring(
          limb,
          wanted,
          mainWritten,
          mainExtent,
          mainShare,
          mainBend,
          placeBy,
          place,
          join,
          giveOf(0),
        );
        if (also >= 0 && alsoFitted !== null)
          bring(
            also,
            alsoWanted,
            alsoWritten,
            alsoExtent,
            alsoShare,
            alsoBend,
            alsoBy,
            alsoPlace,
            alsoJoin,
            giveOf(1),
          );
        // (a performed take ends on the drawn frame that reaches its last frame)
        if (clock >= lengthOf[current] - MOMENT_S) ended = true;
      }
      stepBend(tail, step, false);
      stepBend(bend, taken, contact);
      if (source === null) return;
      const point = pointOf();
      if (point !== null) {
        if (haveWas) endWas.copy(endAt);
        point.getWorldPosition(endAt);
        if (!haveWas) endWas.copy(endAt);
      }
      if (step > 1e-5) lastDt = step;
      if (contact) {
        saidContact = true;
        const aimed = limb >= 0 && bend.limb === limb && bend.target !== null;
        const target = aimed ? bend.target : null;
        say(
          'contact',
          aimed && !bend.inRange ? 'out-of-range' : '',
          target !== null
            ? Math.hypot(target.x - endAt.x, target.y - endAt.y, target.z - endAt.z)
            : 0,
        );
      }
      if (release) {
        saidRelease = true;
        say('release', '');
      }
      haveWas = true;
      if (keeps) {
        // A take that does not end riding: on the drawn frame that reaches its last frame it
        // is said done, and its last pose is kept from then on (every play of it holds).
        ended = false;
        trunkEnded = false;
        if (!holding && clock >= lengthOf[current] - MOMENT_S) {
          holding = true;
          say('done', '');
        }
        return;
      }
      if (ended || (limb < 0 && trunkEnded)) {
        ended = false;
        trunkEnded = false;
        // (the trunk's play ends on the same frame; stopped here in case it has not)
        trunkLayer.stop();
        pelvisLayer?.stop();
        pelvisOn = false;
        if (fitted !== null) {
          // A performed take that ends riding ends on the rider's own spot: nothing is left
          // to go out. One that ends elsewhere is let go of from where it is.
          liveLayer?.stop();
          if ((source.endsIn ?? RIDING) === RIDING) {
            // (nothing was written on this frame: the limb is on its own spot)
            unbend(place);
            unbend(alsoPlace);
            place.limb = -1;
            alsoPlace.limb = -1;
          } else {
            passPlace();
            passAlso();
          }
        }
        say('done', '');
        over();
      }
    },
  };
  return layer;
}
