/**
 * seatedFit — a performed move from the seat laid on a rider as a CHANGE from the
 * performer's own riding pose (retargeting, seated).
 *
 * A seated take is a performer's pose, joint by joint. Its limb played as stored, from the
 * rider's own chest or hips, gives the rider the PERFORMER's seat: a rider who leans 23
 * degrees further forward than he did throws a punch that he threw at shoulder height at
 * the height of the bar, and her hand or foot comes back to HIS grip or rest, 11 to 27 cm
 * from her own. Different riders sit differently on different machines, so the acting limb
 * is laid as the standing takes' fit lays a walk (`motionFit`): against the performer's
 * NEUTRAL, which for a seated take is the performer sitting still on the take's first frame
 * (for a take that starts from a held pose, the first frame of the take the pose came from).
 *
 * The body's frame is the seat's (the way the body faces taken out, as the fit's). In it:
 *
 * - **where the acting hand or foot goes.** Near its rest it is her own spot (the grip or
 *   the rest the seat's solver holds it to, wherever that has gone) plus what the performer
 *   has moved his hand or foot from HIS rest; far from it, where the performer has it from
 *   his hips, on her own proportions (the take's joints turned on her own bones). The two
 *   are mixed by how far the performer's hand or foot is from his rest ({@link
 *   SEATED_FIT}): on her own spot at the neutral, exactly; where he threw it at the end of
 *   a strike.
 * - **what the performer ends off his rest by** (he seldom comes back to the millimetre: 1
 *   to 5 cm in the first performed set) is taken out over the limb's way back, so a take
 *   that ends riding ends ON her spot and nothing slides after it.
 * - **how the limb's joints are turned.** Far from the rest as the performer's are, in the
 *   body's frame (the elbow or knee where he has it, the hand as he holds it); at the rest
 *   as the seat's solver holds them; mixed by the same share. The two joints are then bent
 *   so the wrist or ankle is at its place.
 *
 * **A take performed FROM THE RIDING POSTURE** (its block says `performedFrom: 'riding'`: the
 * clip it was read from starts on a picture of the rider herself on her machine) has the
 * rider's own pose as its first frame. Whatever the read's first frame differs from her own
 * rest by is then the READER's error, and it is steady through the take (49 cm at the foot in
 * the first such kick): sending her foot to where he has his from the hips sends it that far
 * wrong. Such a take is laid as a CHANGE at every distance ({@link SeatedFitTake.change}):
 *
 * - **the hand or foot** goes toward her own spot plus what he has moved his from his first
 *   frame (counted from his hips as they stand on that frame, in the way he faces on it;
 *   laid in the seat's frame; his limb is read on her own bones, so his limb is as long as
 *   hers on any rider), near and far;
 * - **the limb's two own joints** (shoulder and elbow, hip and knee) are bent so the wrist or
 *   ankle is at that place, from her own pose as the seat's solver holds it, by the least
 *   turns: the pose the fit writes has its end on the place by itself;
 * - **the elbow or knee** points where her own points, carried with the limb's line, and
 *   swung about that line by what he has swung his about his since his first frame (where
 *   his limb is nearly out straight it says nothing: the swing is carried across);
 * - **every other joint of the limb** (the collar bone, the hand or foot, the fingers or
 *   toes) is turned against its parent, from where the seat's solver holds it, by what he
 *   has turned his against its parent since his first frame (her grip stays her grip: the
 *   fingers no longer sweep to his, and his trunk's turn is not laid on her arm twice);
 * - **how far the limb is stretched at the strike** is in the RIDER's measure: the share of
 *   his own limb's length his is stretched to there (a straight leg is a straight leg, and a
 *   punch thrown past her arm's length by his centimetres is thrown to her arm's length).
 *   His share on his first frame is not believed (he sits as she does: a read that has his
 *   knee straight there is the reader's error); what the strike's share differs by from the
 *   stretch his change alone gives comes in with the timing of his change. **Which way** is
 *   the take's own, toward her own spot plus his change. Near its length the limb slows
 *   into it ({@link SEATED_FIT}, `reachLand`): it never locks out;
 * - what he ends off his first frame by, in place and in every turn, is taken out over the
 *   way back, so the take ends on her own spot and in her own pose.
 *
 * Nothing of the take's timing changes: only where in space it is laid. Nothing here
 * allocates after it is made (a take's measure is made once, when the layer is).
 */
import { Matrix4, Quaternion, Vector3, type Object3D } from 'three/webgpu';

import type { MotionData } from '../motionData';

/** The seated fit's numbers. */
export const SEATED_FIT = Object.freeze({
  /**
   * How far the performer's hand or foot is from his rest, metres, when the rider's is
   * wholly where he has it from the hips (nothing of her own spot left in it): at least
   * this, and at least `radiusOfGap` times how far her spot is from his rest.
   */
  radius: 0.3,
  /** (so that the mix never moves the hand or foot back toward the rest while he moves it away) */
  radiusOfGap: 2,
  /** The most of a limb's length its reach is ever drawn at: the two joints never lock out straight. */
  reachMost: 0.999,
  /**
   * In a kick, how far across the body the performer's hand on the far side from his lean
   * goes with his body, metres, for the rider's hand to go with hers (a second limb): he
   * holds no real bar, and a hand held to a fixed grip would hold the lean back.
   */
  follow: 0.15,
  /**
   * How far the performer's elbow or knee stands off the line from his shoulder to his
   * wrist (hip to ankle), as a share of the limb's length, for the way it points to count
   * in full: a limb nearly out straight has no way it bends, and the rider's own is kept.
   */
  bendClear: 0.08,
  /**
   * In a take laid as a change ({@link SeatedFitTake.change}): the share of the limb's
   * length from which it slows into `reachMost` (a limb stretched to his share of its
   * length at the strike never locks out straight).
   */
  reachLand: 0.98,
  /**
   * In a take laid as a change that ends riding: the frames of the set before its last over
   * which what is left of his change goes out (he is seldom still on his last frame: her
   * limb comes onto her own spot and into her own pose without a speed, so nothing drifts on
   * after the take).
   */
  settleFrames: 6,
  /**
   * In a take whose stretch follows the performer's own bend ({@link SeatedFitTake.ranged}):
   * the share of his fold (what he bends his limb from his rest to its most bent before the
   * strike) that the rider's limb takes from her own riding bend, when the take's block
   * states none; and the most her limb is ever folded that way, radians.
   */
  foldShare: 0.5,
  foldMost: (40 * Math.PI) / 180,
});

/** One limb, as the fit reads a take on it. */
export interface SeatedFitLimb {
  /** Every bone from the one under the hips down to the wrist or ankle, top first. */
  readonly path: readonly Object3D[];
  /** Where each is in the set (-1: the set does not move it). */
  readonly joints: readonly number[];
  /** Per bone of `path`: its column in the pose written ({@link SeatedFitOptions.columns}), or -1 for a bone that is not the limb's own. */
  readonly columns: readonly number[];
  /** Where in `path` the shoulder or hip joint and the elbow or knee are. */
  readonly upperAt: number;
  readonly lowerAt: number;
  /** Where in `path` the limb's first own bone is (an arm's collar bone): the bone above it is what the limb hangs from (the chest). -1: none. */
  readonly baseAt: number;
  /** The limb's joints under the wrist or ankle that the set moves (fingers, toes), parents first; each one's place in the set and its column. */
  readonly ends: readonly Object3D[];
  readonly endJoints: readonly number[];
  readonly endColumns: readonly number[];
}

/** What a take is, to the fit: measured once per take and limb. */
export interface SeatedFitTake {
  /** The set's frame of the performer's neutral for this take. */
  neutral: number;
  /** Where the performer's hand or foot rests (on the neutral frame), from the hips, in the body's frame, the rig's own units. */
  readonly rest: Vector3;
  /** What the performer ends off that rest by, or zero for a take that does not end riding. */
  readonly drift: Vector3;
  /** The frame (of the set) his hand or foot is furthest from its rest: the drift is taken out from there to the take's end. */
  far: number;
  /** Where his hand or foot is on that frame, from its rest, in the body's frame (+x his left, +y up, +z ahead), the rig's own units. */
  readonly reach: Vector3;
  /**
   * How far his shoulder or hip joint (the limb's first joint) is carried from where it is
   * on the neutral frame, on the frame it is carried furthest, in the body's frame, the
   * rig's own units: which way and how far his body leans in the take.
   */
  readonly carried: Vector3;
  /** How far his limb is stretched on the neutral frame: shoulder to wrist (hip to ankle) over the limb's two lengths. */
  restExtent: number;
  /** The take's last frame (of the set). */
  last: number;
  /** The way the performer faces on the neutral frame, in the set's own frame. */
  readonly facing: Quaternion;
  /**
   * The take was performed FROM THE RIDING POSTURE (`performedFrom: 'riding'` in its block):
   * its hand or foot is laid as his CHANGE from the neutral frame onto the rider's own spot
   * at every distance, and its joints as his change onto her own. False: the mix by distance.
   */
  change: boolean;
  /** The take's first frame (of the set). */
  first: number;
  /**
   * For a take laid as a change. His turn of each bone of the limb's `path` against its
   * parent on the neutral frame, and what each has turned by on the take's last frame since
   * then (nothing, for a take that does not end riding); the same of the limb's `ends`.
   */
  readonly restTurns: readonly Quaternion[];
  readonly driftTurns: readonly Quaternion[];
  readonly restEnds: readonly Quaternion[];
  readonly driftEnds: readonly Quaternion[];
  /**
   * For a take laid as a change: per frame of the take (first to last), how far his elbow or
   * knee has swung about his limb's line since the neutral frame, radians (frames on which
   * his limb is nearly out straight take it from the frames around them). Null when his limb
   * is nearly out straight on the neutral frame itself, or the fit cannot read it: the
   * rider's own way of bending is then carried alone.
   */
  swivel: Float32Array | null;
  /** What that swing is on the take's last frame, taken out over the way back; 0 for a take that does not end riding. */
  swivelDrift: number;
  /** Whether the take ends riding (its hand or foot back on its rest). */
  endsRiding: boolean;
  /** How far his limb is stretched on the take's last frame, for a take that ends riding (else as on the neutral frame). */
  endExtent: number;
  /**
   * The frame (of the set) of the take's strike, or the frame his hand or foot is furthest
   * from its rest when the take states none; where his hand or foot is on it, from its rest
   * (as `reach`, what he ends off his rest by taken out); how far his limb is stretched on it.
   */
  peak: number;
  readonly peakReach: Vector3;
  peakExtent: number;
  /** Whether the take states its strike: only then is the limb stretched to his share of its length on it. */
  shared: boolean;
  /**
   * For a take laid as a change that states its strike and asks for it (`stretch: 'performed'`
   * in its block): how far the limb is stretched follows HIS limb's own bend frame by frame,
   * as a share of his own range on the take (his rest, his fold, his strike) laid onto the
   * rider's (her own riding limb, her fold, the strike's stretch): she folds when he folds
   * and opens when he opens, though he rides with his limb nearly straight and she with hers
   * folded. The number is the share of his fold (what he bends his limb from his rest to his
   * fold) that hers takes, 0 to 1; -1: off, the limb is stretched as for any other take.
   */
  ranged: number;
  /** With `ranged`: the frame (of the set) his limb is most bent on, from the take's first frame to its strike, and how far it is stretched on it. */
  foldAt: number;
  foldExtent: number;
  /**
   * A hand that goes with the body: its change is counted in the frame of what his arm
   * hangs from (his chest, as it stands on each frame) and laid in the rider's own chest's
   * frame, not in the hips' and the seat's: a hand that goes out to his side, away from his
   * body, goes out to her side, away from hers, however much further forward she lies.
   * `restRel`: where his hand is on the neutral frame, from the top of his chest, in his
   * chest's frame; `driftRel`: what it ends off that by.
   */
  fromBase: boolean;
  readonly restRel: Vector3;
  readonly driftRel: Vector3;
}

/** Options for {@link createSeatedFit}. */
export interface SeatedFitOptions {
  /** The rig root. */
  root: Object3D;
  /** The pelvis, and the two hip joints (left, right): their line says which way a performer faces. */
  hips: Object3D;
  hipJoints: readonly [Object3D, Object3D];
  /** The set, and which of its joints is the pelvis. */
  data: MotionData;
  hipsJoint: number;
  /**
   * Per limb (left arm, right arm, left leg, right leg): its shoulder or hip joint, its
   * elbow or knee, its wrist or ankle, and the names of its own joints.
   */
  limbs: readonly ({
    upper: Object3D;
    lower: Object3D;
    end: Object3D;
    mask: readonly string[];
  } | null)[];
  /** The names of the pose's columns: the joint each four numbers of a written pose are for. */
  columns: readonly string[];
  /**
   * `frames x 4`, per frame of the set: how far the performer's pelvis has turned on the
   * seat since his neutral, in the pelvis' own frame, as far as the rider's pelvis takes it
   * (the set's poses are then stated against a pelvis that turns so). Absent or null: the
   * pelvis is still, as a seated take is stored.
   */
  pelvisTurns?: Float32Array | null;
}

/** A rider's fit of seated takes: see the module's words. */
export interface SeatedFit {
  /** Per limb: what the fit reads of it, or null for a limb the rig lacks or that does not hang from the pelvis. */
  readonly limbs: readonly (SeatedFitLimb | null)[];
  /**
   * Where the pose `pose` last wrote, by itself, has the wrist or ankle, world: the limb's
   * two joints are then bent by what that is off `wanted`.
   */
  readonly written: Vector3;
  /**
   * How far the limb is stretched on the frame `pose` last read: the distance from the
   * shoulder or hip joint to the wrist or ankle as a share of the limb's two lengths (1: out
   * straight). Her elbow or knee is bent as the seat's solver held it when the take began
   * ({@link SeatedFit.start}), opened and closed by what HIS has opened and closed since his
   * neutral: it moves as fast as his did, no faster. (Her shoulder is not where his was: a
   * fist drawn back beside his chest would fold her arm double and throw it open again,
   * and the last degrees of an elbow add only millimetres of reach.) The moves' layer sends
   * the wrist or ankle toward its place at this stretch, and to the place itself at her
   * own spot.
   */
  readonly extent: number;
  /**
   * The way the elbow or knee points off the line from the shoulder to the wrist (hip to
   * ankle) on the frame `pose` last read, world, of length 1: his in the body's frame, mixed
   * with hers as the seat's solver holds it by the share of her own spot; hers alone where
   * his limb is nearly out straight.
   */
  readonly bend: Vector3;
  /**
   * A take begins on a limb: how far her own limb is stretched now, as the seat's solver
   * holds it, is kept (her elbow or knee opens from there). Call before the take's first `pose`.
   *
   * @param limb The limb's number.
   */
  start(limb: number): void;
  /**
   * Measure a take on a limb, once.
   *
   * @param limb The limb's number.
   * @param first The take's first frame in the set.
   * @param last Its last.
   * @param neutral The set's frame of the performer's neutral for it (its own first frame, or another take's).
   * @param endsRiding Whether it ends riding (its hand or foot back on its rest).
   * @param change Whether it was performed from the riding posture: laid as a change at every distance ({@link SeatedFitTake.change}). Left out: false.
   * @param strike The set's frame of its strike ({@link SeatedFitTake.peak}). Left out, or not a frame of the take: the frame his hand or foot is furthest out.
   * @param fromBase For a take laid as a change: its change is counted in the frame of what the limb hangs from ({@link SeatedFitTake.fromBase}). Left out: false.
   * @param ranged For a take laid as a change that states its strike: the share of his fold her limb takes, 0 to 1, when how far it is stretched is to follow his limb's own bend ({@link SeatedFitTake.ranged}). Left out or under 0: off.
   * @returns The measure, or null for a limb the fit cannot read.
   */
  measure(
    limb: number,
    first: number,
    last: number,
    neutral: number,
    endsRiding: boolean,
    change?: boolean,
    strike?: number,
    fromBase?: boolean,
    ranged?: number,
  ): SeatedFitTake | null;
  /**
   * The limb's pose for a frame of a take, on the rider as she sits NOW (call after the
   * seat's solver has written the limb and before anything else writes it): each of the
   * limb's joints' turn against its parent is written into `pose`, and where the wrist or
   * ankle goes is written into `wanted`.
   *
   * @param limb The limb's number.
   * @param take The take's measure.
   * @param frame The set's frame (a float).
   * @param seat How the seat is turned, world.
   * @param pose `columns x 4` numbers at `offset`: the limb's columns are written.
   * @param offset Where the pose starts in `pose`.
   * @param wanted Written: where the wrist or ankle goes, world.
   * @returns The share of her own spot in it: 1 at the neutral, 0 where the hand or foot is wholly where the performer has it; always 1 for a take laid as a change (her own spot plus his change).
   */
  pose(
    limb: number,
    take: SeatedFitTake,
    frame: number,
    seat: Quaternion,
    pose: Float32Array,
    offset: number,
    wanted: Vector3,
  ): number;
  /**
   * Where the wrist or ankle goes on a frame of a take, with the rider as she sits now and
   * her own spot where `pose` last found it. Nothing is written but `wanted`.
   *
   * @param limb The limb's number.
   * @param take The take's measure.
   * @param frame The set's frame (a float).
   * @param seat How the seat is turned, world.
   * @param wanted Written, world.
   * @returns The share of her own spot in it.
   */
  place(
    limb: number,
    take: SeatedFitTake,
    frame: number,
    seat: Quaternion,
    wanted: Vector3,
  ): number;
}

const smooth = (x: number): number => x * x * (3 - 2 * x);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * How far a limb of two lengths is bent at its middle joint when it is stretched by a share
 * of the two: 0 out straight.
 *
 * @param extent The distance between its two ends over its two lengths, 0 to 1.
 * @param first Its first length.
 * @param second Its second.
 * @returns Radians.
 */
function bendOf(extent: number, first: number, second: number): number {
  const d = Math.min(1, Math.max(0, extent)) * (first + second);
  if (first < 1e-9 || second < 1e-9) return 0;
  const cos = (first * first + second * second - d * d) / (2 * first * second);
  return Math.PI - Math.acos(Math.min(1, Math.max(-1, cos)));
}

/**
 * The other way: how far a limb of two lengths is stretched when its middle joint is bent.
 *
 * @param bend Radians, 0 out straight.
 * @param first Its first length.
 * @param second Its second.
 * @returns The distance between its two ends over its two lengths.
 */
function extentOf(bend: number, first: number, second: number): number {
  if (first + second < 1e-9) return 1;
  const cos = Math.cos(Math.PI - Math.min(Math.PI, Math.max(0, bend)));
  return (
    Math.sqrt(Math.max(0, first * first + second * second - 2 * first * second * cos)) /
    (first + second)
  );
}

/**
 * Make a rider's fit of the seated takes of a set.
 *
 * @param options See {@link SeatedFitOptions}.
 * @returns The fit.
 *
 * @example
 * ```ts
 * import { createSeatedFit, type SeatedFitOptions } from 'gameable/animation';
 *
 * function fitOf(options: SeatedFitOptions): void {
 *   const fit = createSeatedFit(options);
 *   // the right arm (limb 1) in a take that fills the set's frames 0 to 45 and ends riding
 *   const take = fit.measure(1, 0, 45, 0, true);
 *   console.log(take?.rest, take?.far);
 * }
 * ```
 */
export function createSeatedFit(options: SeatedFitOptions): SeatedFit {
  const { root, hips, data, hipsJoint } = options;
  const J = data.joints.length;
  const R = data.rotations;
  const pelvisTurns = options.pelvisTurns ?? null;

  // ---- the limbs: each one's bones from under the pelvis down to its end, and its own joints under the end
  const limbs: (SeatedFitLimb | null)[] = options.limbs.map((limb) => {
    if (limb === null) return null;
    const path: Object3D[] = [];
    let bone: Object3D | null = limb.end;
    for (; bone !== null && bone !== hips && bone !== root; bone = bone.parent) path.unshift(bone);
    if (bone !== hips) return null;
    const ends: Object3D[] = [];
    limb.end.traverse((child) => {
      if (child !== limb.end && limb.mask.includes(child.name) && data.joints.includes(child.name))
        ends.push(child);
    });
    return {
      path,
      joints: path.map((each) => {
        const j = data.joints.indexOf(each.name);
        return j === hipsJoint ? -1 : j;
      }),
      columns: path.map((each) =>
        limb.mask.includes(each.name) ? options.columns.indexOf(each.name) : -1,
      ),
      upperAt: path.indexOf(limb.upper),
      lowerAt: path.indexOf(limb.lower),
      baseAt: path.findIndex((each) => limb.mask.includes(each.name)),
      ends,
      endJoints: ends.map((each) => data.joints.indexOf(each.name)),
      endColumns: ends.map((each) => options.columns.indexOf(each.name)),
    };
  });
  const longest = limbs.reduce((n, limb) => Math.max(n, limb?.path.length ?? 0), 0);

  // ---- the pelvis in the set's own frame: what it hangs from on this rig, and the hip
  // joints' line in the pelvis' own frame (which way a performer faces)
  root.updateWorldMatrix(true, true);
  const above = new Quaternion();
  if (hips.parent !== null)
    above
      .copy(root.getWorldQuaternion(new Quaternion()).invert())
      .multiply(hips.parent.getWorldQuaternion(new Quaternion()));
  const across = hips
    .worldToLocal(options.hipJoints[0].getWorldPosition(new Vector3()))
    .sub(hips.worldToLocal(options.hipJoints[1].getWorldPosition(new Vector3())));

  // ---- scratch
  const q = new Quaternion();
  const q2 = new Quaternion();
  const turn = new Quaternion();
  const parent = new Quaternion();
  const own = new Quaternion();
  const inverse = new Quaternion();
  const basis = new Matrix4();
  const left = new Vector3();
  const forward = new Vector3();
  const UP = new Vector3(0, 1, 0);
  const at = new Vector3();
  const moved = new Vector3();
  const far = new Vector3();
  const near = new Vector3();
  const hipsAt = new Vector3();
  const v = new Vector3();
  /** The performer's turns of the path's bones on the frame last read, in the body's frame. */
  const turns = Array.from({ length: longest }, () => new Quaternion());
  /** Per limb: her own spot for its end, as `pose` last found it, world. */
  const spots = limbs.map(() => new Vector3());
  /** Per limb: how far her own limb was stretched when its take began. */
  const began = limbs.map(() => 1);
  const written = new Vector3();
  const upperAt = new Vector3();
  const lowerAt = new Vector3();
  const along = new Vector3();
  /** The way his elbow or knee points off his limb's line, in the body's frame, and how far off it stands as a share of the limb. */
  const bendHis = new Vector3();
  let bendOff = 0;
  const bend = new Vector3();
  let extent = 1;
  let size = 1;
  /** His limb's line (shoulder to wrist, hip to ankle) on the frame last read, in the body's frame, of length 1 (or none). */
  const alongHis = new Vector3();
  // (a take laid as a change)
  const IDENTITY = new Quaternion();
  const changed = new Quaternion();
  const arc2 = new Quaternion();
  const upperTurn = new Quaternion();
  const lowerTurn = new Quaternion();
  const eased = new Quaternion();
  const arc = new Quaternion();
  const shoulder = new Vector3();
  const elbow = new Vector3();
  const line0 = new Vector3();
  const line1 = new Vector3();
  const way0 = new Vector3();
  const carried0 = new Vector3();
  const topAt = new Vector3();
  /** What his limb hangs from on the frame `performed` last read: its turn, where the limb's first own bone sits, and his hand or foot from there in its own frame. */
  const baseTurn = new Quaternion();
  const basePlace = new Vector3();
  const relHis = new Vector3();
  const baseWorld = new Quaternion();
  /** How far his hand or foot has gone along the way it goes to the strike on the frame `lay` last laid: 0 on his rest, 1 on the strike frame (past it where he goes on past the strike's place, to half as far again). */
  let progress = 0;
  /** How far HIS limb is stretched on the frame `performed` last read (as `extent` then was): kept, since `extent` is written again once her own limb is laid. */
  let hisExtent = 1;

  /**
   * A joint's turn against its parent on a frame of the set (between two frames, mixed).
   *
   * @param j The joint's place in the set.
   * @param frame The set's frame (a float).
   * @param out Written.
   * @returns `out`.
   */
  const stored = (j: number, frame: number, out: Quaternion): Quaternion => {
    const f0 = Math.min(data.frames - 1, Math.max(0, Math.floor(frame)));
    const f1 = Math.min(data.frames - 1, f0 + 1);
    const t = clamp01(frame - f0);
    const o0 = (f0 * J + j) * 4;
    out.set(R[o0], R[o0 + 1], R[o0 + 2], R[o0 + 3]);
    if (t <= 0 || f1 === f0) return out;
    const o1 = (f1 * J + j) * 4;
    q2.set(R[o1], R[o1 + 1], R[o1 + 2], R[o1 + 3]);
    if (out.dot(q2) < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w);
    return out
      .set(
        out.x + (q2.x - out.x) * t,
        out.y + (q2.y - out.y) * t,
        out.z + (q2.z - out.z) * t,
        out.w + (q2.w - out.w) * t,
      )
      .normalize();
  };

  /**
   * The pelvis' turn in the set's own frame on a frame.
   *
   * @param frame The set's frame.
   * @param out Written.
   * @returns `out`.
   */
  const pelvis = (frame: number, out: Quaternion): Quaternion =>
    hipsJoint < 0 ? out.copy(above) : out.copy(above).multiply(stored(hipsJoint, frame, turn));

  /**
   * Where the performer has a limb's end on a frame, from his hips, in the body's frame, on
   * this rig's own bones; the turns of the path's bones are left in `turns`.
   *
   * @param limb The limb.
   * @param take The take's measure (its neutral and the way he faces on it).
   * @param frame The set's frame (a float).
   * @param out Written, the rig's own units.
   * @returns `out`.
   */
  const performed = (
    limb: SeatedFitLimb,
    take: Pick<SeatedFitTake, 'neutral' | 'facing'>,
    frame: number,
    out: Vector3,
  ): Vector3 => {
    // (the pelvis is stated still in a seated take, as on the neutral frame; where the
    // rider's pelvis takes his pelvis' own turn on the seat, it is turned by it here too)
    pelvis(take.neutral, q);
    if (pelvisTurns !== null) {
      const f0 = Math.min(data.frames - 1, Math.max(0, Math.floor(frame)));
      const f1 = Math.min(data.frames - 1, f0 + 1);
      turn.set(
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
      q.multiply(turn.slerp(q2, clamp01(frame - f0)));
    }
    inverse.copy(take.facing).invert();
    out.set(0, 0, 0);
    for (let k = 0; k < limb.path.length; k += 1) {
      const bone = limb.path[k];
      out.add(v.copy(bone.position).applyQuaternion(q));
      if (k === limb.baseAt) {
        // (what the limb hangs from: its turn, and where the limb's first own bone sits on it)
        baseTurn.copy(q);
        basePlace.copy(out);
      }
      if (k === limb.upperAt) upperAt.copy(out);
      else if (k === limb.lowerAt) lowerAt.copy(out);
      const j = limb.joints[k];
      q.multiply(j < 0 ? bone.quaternion : stored(j, frame, turn));
      turns[k].copy(inverse).multiply(q);
    }
    // (his hand or foot from the top of what the limb hangs from, in that bone's own frame)
    relHis.copy(out).sub(basePlace).applyQuaternion(baseTurn.invert());
    // how far his limb is stretched: shoulder to wrist over the two lengths
    const lengths = upperAt.distanceTo(lowerAt) + lowerAt.distanceTo(out);
    extent =
      lengths > 1e-9 && limb.upperAt >= 0 && limb.lowerAt >= 0
        ? upperAt.distanceTo(out) / lengths
        : 1;
    hisExtent = extent;
    // the way his elbow or knee points off the line from shoulder to wrist
    along.subVectors(out, upperAt);
    bendOff = 0;
    bendHis.set(0, 0, 0);
    alongHis.set(0, 0, 0);
    if (lengths > 1e-9 && along.lengthSq() > 1e-12) {
      along.normalize();
      bendHis.subVectors(lowerAt, upperAt);
      bendHis.addScaledVector(along, -bendHis.dot(along));
      bendOff = bendHis.length() / lengths;
      if (bendOff > 1e-6) bendHis.normalize().applyQuaternion(inverse);
      alongHis.copy(along).applyQuaternion(inverse);
    }
    return out.applyQuaternion(inverse);
  };

  /**
   * How far his elbow or knee has swung about his limb's line since the neutral frame, on
   * the frame `performed` last read: the way it pointed then, carried by the least turn that
   * takes the limb's line then to its line now, against the way it points now.
   *
   * @param line His limb's line on the neutral frame, in the body's frame.
   * @param way The way his elbow or knee pointed off it then.
   * @returns Radians, about his limb's line now.
   */
  const swung = (line: Vector3, way: Vector3): number => {
    v.copy(way).applyQuaternion(arc.setFromUnitVectors(line, alongHis));
    return Math.atan2(far.crossVectors(v, bendHis).dot(alongHis), v.dot(bendHis));
  };

  /**
   * A take laid as a change: HOW FAR the limb is stretched is in the RIDER's measure. On
   * the strike frame it is stretched to the share of its length that HIS is stretched to
   * there (a straight leg is a straight leg, on a long limb and on a short one, and a punch
   * thrown past her arm's length by his centimetres is thrown to her arm's length). His
   * share on his first frame is not believed (he sits as she does: the clip starts on her
   * own picture, and a read that has his knee straight there is the reader's error): on
   * her own spot the limb is as she holds it. Between the two, what the strike's share
   * differs by from the stretch his change alone gives there comes in with the timing of
   * his change: by how far his hand or foot has gone along the way it goes to the strike.
   * WHICH WAY the limb is stretched stays the take's own: toward her own spot plus his
   * change. Past `reachLand` of its length the limb slows into it: it never locks out. A take
   * that states no strike (a throw, a hand that goes with the body) is laid as his change.
   *
   * @param which The limb's number.
   * @param take The take's measure.
   * @param seat How the seat is turned, world.
   * @param wanted Her own spot plus his change, world; written: where the wrist or ankle goes.
   * @param top Where the limb's first joint is (as its pose is written), world.
   * @param first The limb's first length (shoulder to elbow, hip to knee).
   * @param second Its second.
   * @param frame The set's frame (a float): the frame `performed` last read.
   */
  const stretch = (
    which: number,
    take: SeatedFitTake,
    seat: Quaternion,
    wanted: Vector3,
    top: Vector3,
    first: number,
    second: number,
    frame: number,
  ): void => {
    const whole = first + second;
    line1.subVectors(wanted, top);
    const asked = line1.length();
    if (take.ranged >= 0 && asked >= 1e-9 && first >= 1e-9 && second >= 1e-9) {
      // ---- the take asks for it: how far her limb is stretched follows HIS limb's own bend,
      // frame by frame, as a SHARE OF HIS OWN RANGE on this take laid onto HER range (never
      // his angle itself: he rides with his knee nearly straight where she rides with hers
      // folded). His range has three marks: his rest (the neutral frame), his FOLD (his limb
      // most bent between the take's first frame and its strike) and his strike. Hers: her
      // own riding limb as the seat's solver holds it now, her fold (her riding bend and a
      // share of what he bends his from his rest to his fold, `ranged`, at most `foldMost`)
      // and the strike's stretch (his share of the limb's length there, as for every take
      // that states its strike: the strike's place is the same either way).
      const riding = bendOf(top.distanceTo(spots[which]) / whole, first, second);
      const rest = bendOf(take.restExtent, first, second);
      const fold = bendOf(take.foldExtent, first, second);
      const peak = bendOf(take.peakExtent, first, second);
      const now = bendOf(hisExtent, first, second);
      const deep = Math.min(
        Math.PI,
        riding + Math.min(SEATED_FIT.foldMost, take.ranged * Math.max(0, fold - rest)),
      );
      let bent: number;
      if (frame <= take.foldAt) {
        // up to his fold: she folds from her riding limb by the share of his way from his rest to his fold
        const down = fold - rest > 1e-6 ? clamp01((now - rest) / (fold - rest)) : 0;
        bent = riding + (deep - riding) * down;
      } else {
        // from his fold on: she opens from her fold to the strike's stretch by the share of
        // his way from his fold to his strike (past it where he goes on past it, to half as far again)
        const up =
          fold - peak > 1e-6 ? Math.min(1.5, Math.max(0, (fold - now) / (fold - peak))) : 1;
        bent = Math.max(0, deep + (peak - deep) * up);
        if (frame > take.peak) {
          // after the strike: what that differs from her own riding limb by goes out as his
          // hand or foot comes back from the strike's place to its rest (while it stays on
          // the thing he struck nothing goes out; back on his rest she is on hers, however
          // straight he rides and however long the take goes on)
          const home = 1 - smooth(clamp01(progress));
          bent += (riding - bent) * home;
        }
      }
      extent = extentOf(bent, first, second);
      const room = SEATED_FIT.reachMost - SEATED_FIT.reachLand;
      if (extent > SEATED_FIT.reachLand)
        extent =
          SEATED_FIT.reachLand + room * (1 - Math.exp(-(extent - SEATED_FIT.reachLand) / room));
      wanted.copy(top).addScaledVector(line1, (extent * whole) / asked);
      return;
    }
    if (asked < 1e-9 || whole < 1e-9 || progress <= 0) {
      extent = whole > 1e-9 ? asked / whole : 1;
      return;
    }
    // how far his change alone would stretch her limb on the strike frame, as she sits now
    const struck =
      v
        .copy(take.peakReach)
        .multiplyScalar(size)
        .applyQuaternion(seat)
        .add(spots[which])
        .distanceTo(top) / whole;
    // (what the strike's share differs by from that comes in by how far along the way to
    // the strike his hand or foot has gone)
    extent = asked / whole;
    if (take.shared) extent += (take.peakExtent - struck) * progress;
    const room = SEATED_FIT.reachMost - SEATED_FIT.reachLand;
    if (extent > SEATED_FIT.reachLand)
      extent =
        SEATED_FIT.reachLand + room * (1 - Math.exp(-(extent - SEATED_FIT.reachLand) / room));
    // (on her own spot nothing of this shows: it comes in over the first twentieth of the way)
    const by = Math.min(1, progress * 20);
    wanted.copy(top).addScaledVector(line1, 1 + ((extent * whole) / asked - 1) * by);
  };

  /**
   * A take laid as a change: the limb's two own joints bent so its wrist or ankle is at its
   * place. Reads her own limb as the seat's solver holds it (`upperAt`, `lowerAt`, her
   * spot), where its first joint is as the pose is written (`topAt`) and how far his limb is
   * stretched on the frame `performed` last read (`extent`). Slows `wanted` into the limb's
   * length, says the way the elbow or knee points (`bend`) and how far the limb is stretched
   * (`extent`), and leaves the two joints' turns in the world in `upperTurn` and `lowerTurn`.
   *
   * @param which The limb's number.
   * @param limb The limb.
   * @param take The take's measure.
   * @param frame The set's frame (a float).
   * @param out How far through taking the drift out the frame is.
   * @param seat How the seat is turned, world.
   * @param wanted Where the wrist or ankle goes, world; written.
   * @returns Whether the two joints were bent (a limb without two lengths is left as it is).
   */
  const reachTo = (
    which: number,
    limb: SeatedFitLimb,
    take: SeatedFitTake,
    frame: number,
    out: number,
    seat: Quaternion,
    wanted: Vector3,
  ): boolean => {
    const first = upperAt.distanceTo(lowerAt);
    const second = lowerAt.distanceTo(spots[which]);
    if (first < 1e-9 || second < 1e-9) return false;
    stretch(which, take, seat, wanted, topAt, first, second, frame);
    line0.subVectors(spots[which], upperAt);
    line1.subVectors(wanted, topAt);
    const reach = line1.length();
    if (line0.lengthSq() < 1e-12 || reach < 1e-9) return false;
    line0.normalize();
    line1.divideScalar(reach);
    // the way the elbow or knee points: her own, carried with the limb's line, and swung
    // about it by what he has swung his
    carried0.subVectors(lowerAt, upperAt);
    carried0.addScaledVector(line0, -carried0.dot(line0));
    if (carried0.lengthSq() > 1e-12) {
      bend.copy(carried0).normalize().applyQuaternion(arc.setFromUnitVectors(line0, line1));
      const swivel = take.swivel;
      if (swivel !== null) {
        const along0 = Math.min(swivel.length - 1, Math.max(0, frame - take.first));
        const at0 = Math.floor(along0);
        const at1 = Math.min(swivel.length - 1, at0 + 1);
        const angle =
          swivel[at0] + (swivel[at1] - swivel[at0]) * (along0 - at0) - take.swivelDrift * out;
        if (angle !== 0) bend.applyAxisAngle(line1, angle);
      }
      bend.addScaledVector(line1, -bend.dot(line1));
    } else bend.set(0, 0, 0);
    // (her limb out straight as she rides points no way: any way across the line)
    if (bend.lengthSq() < 1e-10) bend.set(line1.y, -line1.x, 0);
    if (bend.lengthSq() < 1e-10) bend.set(0, line1.z, -line1.y);
    bend.normalize();
    // the two joints, in the plane of the line and that way
    const d = Math.min(first + second - 1e-4, Math.max(Math.abs(first - second) + 1e-4, reach));
    const cos = Math.min(
      1,
      Math.max(-1, (first * first + d * d - second * second) / (2 * first * d)),
    );
    v.copy(line1)
      .multiplyScalar(first * cos)
      .addScaledVector(bend, first * Math.sqrt(1 - cos * cos));
    // the first: the least turn that points her own at the middle joint's place
    far.subVectors(lowerAt, upperAt).divideScalar(first);
    arc.setFromUnitVectors(far, near.copy(v).divideScalar(first));
    limb.path[limb.upperAt].getWorldQuaternion(upperTurn).premultiply(arc);
    // the second: carried by the first, then the least turn that points it at the place
    far.subVectors(spots[which], lowerAt).divideScalar(second).applyQuaternion(arc);
    arc2.setFromUnitVectors(far, near.copy(line1).multiplyScalar(d).sub(v).normalize());
    limb.path[limb.lowerAt].getWorldQuaternion(lowerTurn).premultiply(arc).premultiply(arc2);
    return true;
  };

  /**
   * How far through taking the drift out a frame is: 0 up to the frame the hand or foot is
   * furthest out, 1 on the take's last frame.
   *
   * @param take The take's measure.
   * @param frame The set's frame.
   * @returns 0 to 1.
   */
  const back = (take: SeatedFitTake, frame: number): number =>
    take.last > take.far ? smooth(clamp01((frame - take.far) / (take.last - take.far))) : 1;

  /**
   * A take laid as a change that ends riding: how much of what is left of his change still
   * shows over the take's last frames (he is seldom still on his last frame: her limb comes
   * onto her own spot and into her own pose without a speed, so nothing drifts on after it).
   *
   * @param take The take's measure.
   * @param frame The set's frame.
   * @returns 1 up to `settleFrames` before the take's last frame, 0 on it.
   */
  const settle = (take: SeatedFitTake, frame: number): number =>
    take.endsRiding ? 1 - smooth(clamp01(1 - (take.last - frame) / SEATED_FIT.settleFrames)) : 1;

  /**
   * Where a limb's end goes on a frame, from where the performer has it (`at`, read by
   * `performed`) and the rider as she sits.
   *
   * @param which The limb's number.
   * @param take The take's measure.
   * @param frame The set's frame.
   * @param seat How the seat is turned, world.
   * @param wanted Written, world.
   * @returns The share of her own spot.
   */
  const lay = (
    which: number,
    take: SeatedFitTake,
    frame: number,
    seat: Quaternion,
    wanted: Vector3,
  ): number => {
    hips.getWorldPosition(hipsAt);
    // what he has moved it from his rest, the drift taken out over its way back
    moved.copy(at).sub(take.rest).addScaledVector(take.drift, -back(take, frame));
    far.copy(at).multiplyScalar(size).applyQuaternion(seat).add(hipsAt);
    near.copy(moved).multiplyScalar(size).applyQuaternion(seat).add(spots[which]);
    if (take.change) {
      // performed from the riding posture: her own spot plus his change, near and far
      // (how far the limb is stretched is set once the limb's pose is known: `stretch`)
      const left = settle(take, frame);
      const hung = take.fromBase ? (limbs[which]?.path[limbs[which].baseAt]?.parent ?? null) : null;
      if (hung !== null) {
        // a hand that goes with the body: his change in his chest's frame, laid in hers
        moved.copy(relHis).sub(take.restRel).addScaledVector(take.driftRel, -back(take, frame));
        wanted
          .copy(moved)
          .multiplyScalar(size * left)
          .applyQuaternion(hung.getWorldQuaternion(baseWorld))
          .add(spots[which]);
        progress = 0;
        return 1;
      }
      wanted.copy(near);
      if (left < 1) wanted.sub(spots[which]).multiplyScalar(left).add(spots[which]);
      // (how far along the way to the strike his hand or foot has gone)
      const way = take.peakReach.lengthSq();
      progress =
        way > 1e-12 ? Math.min(1.5, Math.max(0, moved.dot(take.peakReach) / way)) * left : 0;
      return 1;
    }
    const gap = v
      .copy(take.rest)
      .multiplyScalar(size)
      .applyQuaternion(seat)
      .add(hipsAt)
      .distanceTo(spots[which]);
    const radius = Math.max(SEATED_FIT.radius, SEATED_FIT.radiusOfGap * gap);
    const share = 1 - smooth(clamp01((moved.length() * size) / radius));
    wanted.copy(far).lerp(near, share);
    return share;
  };

  return {
    limbs,
    written,
    get extent() {
      return extent;
    },
    bend,

    start(which) {
      const limb = limbs[which];
      if (limb === null || limb.upperAt < 0 || limb.lowerAt < 0) return;
      limb.path[limb.upperAt].getWorldPosition(upperAt);
      limb.path[limb.lowerAt].getWorldPosition(lowerAt);
      limb.path[limb.path.length - 1].getWorldPosition(v);
      const lengths = upperAt.distanceTo(lowerAt) + lowerAt.distanceTo(v);
      began[which] = lengths > 1e-9 ? upperAt.distanceTo(v) / lengths : 1;
    },

    measure(
      which,
      first,
      last,
      neutral,
      endsRiding,
      change = false,
      strike = -1,
      fromBase = false,
      ranged = -1,
    ) {
      const limb = limbs[which];
      if (limb === null) return null;
      /** Whether how far the limb is stretched follows his limb's own bend: a take laid as a change that states its strike, on a limb of two lengths. */
      const follows =
        ranged >= 0 &&
        change &&
        !fromBase &&
        strike >= first &&
        strike <= last &&
        limb.upperAt >= 0 &&
        limb.lowerAt >= 0;
      const take: SeatedFitTake = {
        neutral,
        rest: new Vector3(),
        drift: new Vector3(),
        far: first,
        reach: new Vector3(),
        carried: new Vector3(),
        restExtent: 1,
        last,
        facing: new Quaternion(),
        change,
        first,
        restTurns: change ? limb.path.map(() => new Quaternion()) : [],
        driftTurns: change ? limb.path.map(() => new Quaternion()) : [],
        restEnds: change ? limb.ends.map(() => new Quaternion()) : [],
        driftEnds: change ? limb.ends.map(() => new Quaternion()) : [],
        swivel: null,
        swivelDrift: 0,
        endsRiding,
        endExtent: 1,
        peak: first,
        peakReach: new Vector3(),
        peakExtent: 1,
        shared: strike >= first && strike <= last,
        ranged: follows ? Math.min(1, ranged) : -1,
        foldAt: first,
        foldExtent: 1,
        fromBase: change && fromBase && limb.baseAt >= 0,
        restRel: new Vector3(),
        driftRel: new Vector3(),
      };
      // The way he faces on the neutral frame: the hip joints' line, levelled.
      pelvis(neutral, q);
      left.copy(across).applyQuaternion(q);
      left.y = 0;
      if (left.lengthSq() > 1e-10) {
        left.normalize();
        forward.crossVectors(left, UP);
        take.facing.setFromRotationMatrix(basis.makeBasis(left, UP, forward));
      }
      performed(limb, take, neutral, take.rest);
      take.restRel.copy(relHis);
      take.restExtent = extent;
      take.endExtent = extent;
      // (his shoulder or hip joint on the neutral frame, in the body's frame)
      near.copy(upperAt).applyQuaternion(inverse);
      // A take laid as a change: his turns on the neutral frame, and whether the way his
      // elbow or knee points then can be read (his limb clearly bent).
      const swings =
        change && limb.upperAt >= 0 && limb.lowerAt >= 0 && bendOff >= SEATED_FIT.bendClear;
      const swivel = swings ? new Float32Array(last - first + 1) : null;
      const read = swings ? new Uint8Array(last - first + 1) : null;
      if (change) {
        for (let k = 0; k < limb.path.length; k += 1)
          if (limb.joints[k] >= 0) stored(limb.joints[k], neutral, take.restTurns[k]);
        for (let k = 0; k < limb.ends.length; k += 1)
          if (limb.endJoints[k] >= 0) stored(limb.endJoints[k], neutral, take.restEnds[k]);
        line0.copy(alongHis);
        way0.copy(bendHis);
      }
      let most = -1;
      let lean = -1;
      let before = 0;
      let least = Infinity;
      for (let f = first; f <= last; f += 1) {
        const d = performed(limb, take, f, at).distanceToSquared(take.rest);
        // (his fold: his limb most bent, from the take's first frame to its strike)
        if (follows && f <= strike && extent < least) {
          least = extent;
          take.foldAt = f;
          take.foldExtent = extent;
        }
        if (d > most) {
          most = d;
          take.far = f;
          take.reach.copy(at).sub(take.rest);
        }
        // (far is scratch of `swung` too: the lean is read first)
        far.copy(upperAt).applyQuaternion(inverse).sub(near);
        if (far.lengthSq() > lean) {
          lean = far.lengthSq();
          take.carried.copy(far);
        }
        if (swivel !== null && read !== null && bendOff >= SEATED_FIT.bendClear) {
          // (the swing nearest the one before it: it never jumps a whole turn)
          let angle = swung(line0, way0);
          angle += 2 * Math.PI * Math.round((before - angle) / (2 * Math.PI));
          swivel[f - first] = angle;
          read[f - first] = 1;
          before = angle;
        }
      }
      if (swivel !== null && read !== null) {
        // The frames his limb is nearly out straight on take the swing from the frames
        // around them: across a gap by a line, before the first and after the last as they are.
        let known = -1;
        for (let k = 0; k < swivel.length; k += 1) {
          if (read[k] === 0) continue;
          if (known < 0) for (let i = 0; i < k; i += 1) swivel[i] = swivel[k];
          else
            for (let i = known + 1; i < k; i += 1)
              swivel[i] = swivel[known] + ((swivel[k] - swivel[known]) * (i - known)) / (k - known);
          known = k;
        }
        if (known >= 0) {
          for (let i = known + 1; i < swivel.length; i += 1) swivel[i] = swivel[known];
          take.swivel = swivel;
          if (endsRiding) take.swivelDrift = swivel[swivel.length - 1];
        }
      }
      if (endsRiding) {
        performed(limb, take, last, take.drift).sub(take.rest);
        take.driftRel.copy(relHis).sub(take.restRel);
        take.endExtent = extent;
      }
      // his hand or foot on the strike frame, and how far his limb is stretched on it
      take.peak = strike >= first && strike <= last ? strike : take.far;
      performed(limb, take, take.peak, take.peakReach)
        .sub(take.rest)
        .addScaledVector(take.drift, -back(take, take.peak));
      take.peakExtent = extent;
      if (endsRiding) {
        if (change) {
          // (what each of his turns ends off its first by: taken out over the way back)
          for (let k = 0; k < limb.path.length; k += 1)
            if (limb.joints[k] >= 0)
              stored(limb.joints[k], last, take.driftTurns[k]).multiply(
                q.copy(take.restTurns[k]).invert(),
              );
          for (let k = 0; k < limb.ends.length; k += 1)
            if (limb.endJoints[k] >= 0)
              stored(limb.endJoints[k], last, take.driftEnds[k]).multiply(
                q.copy(take.restEnds[k]).invert(),
              );
        }
      }
      return take;
    },

    pose(which, take, frame, seat, pose, offset, wanted) {
      const limb = limbs[which];
      if (limb === null) return 1;
      root.updateWorldMatrix(true, false);
      size = v.setFromMatrixColumn(root.matrixWorld, 0).length() || 1;
      // her own spot: where the seat's solver holds the wrist or ankle now
      limb.path[limb.path.length - 1].getWorldPosition(spots[which]);
      performed(limb, take, frame, at);
      const share = lay(which, take, frame, seat, wanted);
      if (take.change) {
        // ---- performed from the riding posture: the limb's two own joints are bent to her
        // own spot plus his change; every other joint of the limb is hers, turned against
        // its parent by what he has turned his since his first frame; what he ends off it by
        // goes out on the way back
        const out = back(take, frame);
        // (over the take's last frames what is left of his change goes out, to nothing without a speed)
        const left = settle(take, frame);
        const two = limb.upperAt >= 0 && limb.lowerAt > limb.upperAt;
        if (two) {
          limb.path[limb.upperAt].getWorldPosition(upperAt);
          limb.path[limb.lowerAt].getWorldPosition(lowerAt);
        }
        bend.set(0, 0, 0);
        let begun = false;
        let bent = false;
        for (let k = 0; k < limb.path.length; k += 1) {
          const column = limb.columns[k];
          const bone = limb.path[k];
          if (begun)
            written.add(v.copy(bone.position).multiplyScalar(size).applyQuaternion(parent));
          if (column < 0) {
            if (begun) parent.multiply(bone.quaternion);
            continue;
          }
          if (!begun) {
            if (bone.parent !== null) bone.parent.getWorldQuaternion(parent);
            else parent.identity();
            bone.getWorldPosition(written);
            begun = true;
          }
          const o = offset + column * 4;
          if (two && k === limb.upperAt) {
            // (where the limb hangs from once the bones above it are written)
            topAt.copy(written);
            bent = reachTo(which, limb, take, frame, out, seat, wanted);
          }
          if (bent && (k === limb.upperAt || k === limb.lowerAt)) {
            q.copy(k === limb.upperAt ? upperTurn : lowerTurn);
            turn.copy(parent).invert().multiply(q);
            pose[o] = turn.x;
            pose[o + 1] = turn.y;
            pose[o + 2] = turn.z;
            pose[o + 3] = turn.w;
            parent.copy(q);
            continue;
          }
          if (limb.joints[k] < 0) {
            pose[o] = bone.quaternion.x;
            pose[o + 1] = bone.quaternion.y;
            pose[o + 2] = bone.quaternion.z;
            pose[o + 3] = bone.quaternion.w;
            parent.multiply(bone.quaternion);
            continue;
          }
          stored(limb.joints[k], frame, changed).multiply(q.copy(take.restTurns[k]).invert());
          eased.copy(IDENTITY).slerp(q.copy(take.driftTurns[k]).invert(), out);
          changed.premultiply(eased);
          if (left < 1) changed.copy(eased.copy(IDENTITY).slerp(changed, left));
          changed.multiply(bone.quaternion);
          pose[o] = changed.x;
          pose[o + 1] = changed.y;
          pose[o + 2] = changed.z;
          pose[o + 3] = changed.w;
          parent.multiply(changed);
        }
        // the fingers or the toes: hers, each turned by what he has turned his against the hand or foot
        for (let k = 0; k < limb.ends.length; k += 1) {
          const column = limb.endColumns[k];
          if (column < 0) continue;
          const bone = limb.ends[k];
          const o = offset + column * 4;
          stored(limb.endJoints[k], frame, changed).multiply(q.copy(take.restEnds[k]).invert());
          eased.copy(IDENTITY).slerp(q.copy(take.driftEnds[k]).invert(), out);
          changed.premultiply(eased);
          if (left < 1) changed.copy(eased.copy(IDENTITY).slerp(changed, left));
          changed.multiply(bone.quaternion);
          pose[o] = changed.x;
          pose[o + 1] = changed.y;
          pose[o + 2] = changed.z;
          pose[o + 3] = changed.w;
        }
        return share;
      }
      // how far the limb is stretched: her elbow or knee moved from where it was as his has moved
      if (limb.upperAt >= 0 && limb.lowerAt >= 0) {
        limb.path[limb.upperAt].getWorldPosition(upperAt);
        limb.path[limb.lowerAt].getWorldPosition(lowerAt);
        const first = upperAt.distanceTo(lowerAt);
        const second = lowerAt.distanceTo(spots[which]);
        // her elbow or knee opens from where it was when the take began by what his has
        // opened since his neutral
        const least = Math.max(
          0,
          bendOf(began[which], first, second) -
            (bendOf(take.restExtent, first, second) - bendOf(extent, first, second)),
        );

        extent = extentOf(least, first, second);
        // the way the elbow or knee points: his where his limb is clearly bent, hers at her own spot
        along.subVectors(spots[which], upperAt).normalize();
        bend.subVectors(lowerAt, upperAt);
        bend.addScaledVector(along, -bend.dot(along));
        if (bend.lengthSq() > 1e-12) bend.normalize();
        const his = (1 - share) * smooth(clamp01(bendOff / SEATED_FIT.bendClear));
        bend.multiplyScalar(1 - his).addScaledVector(v.copy(bendHis).applyQuaternion(seat), his);
        if (bend.lengthSq() > 1e-12) bend.normalize();
      } else bend.set(0, 0, 0);
      // ---- the limb's own joints: as he has them in the body's frame, mixed with hers as
      // the solver holds them, by the share of her own spot; each against its parent as written
      let started = false;
      for (let k = 0; k < limb.path.length; k += 1) {
        const column = limb.columns[k];
        const bone = limb.path[k];
        // (where this bone is, as the ones above it are written: carried by the one above)
        if (started)
          written.add(v.copy(bone.position).multiplyScalar(size).applyQuaternion(parent));
        if (column < 0) {
          // (a bone between two of the limb's joints that is not its own turns with them)
          if (started) parent.multiply(bone.quaternion);
          continue;
        }
        if (!started) {
          if (bone.parent !== null) bone.parent.getWorldQuaternion(parent);
          else parent.identity();
          bone.getWorldPosition(written);
          started = true;
        }
        const o = offset + column * 4;
        if (share >= 1 || limb.joints[k] < 0) {
          // at her own spot, and for a joint the set does not move: her own, to the last bit
          pose[o] = bone.quaternion.x;
          pose[o + 1] = bone.quaternion.y;
          pose[o + 2] = bone.quaternion.z;
          pose[o + 3] = bone.quaternion.w;
          parent.multiply(bone.quaternion);
          continue;
        }
        bone.getWorldQuaternion(own);
        q.copy(seat).multiply(turns[k]).slerp(own, share);
        turn.copy(parent).invert().multiply(q);
        pose[o] = turn.x;
        pose[o + 1] = turn.y;
        pose[o + 2] = turn.z;
        pose[o + 3] = turn.w;
        parent.copy(q);
      }
      // ---- the fingers or the toes: his against the hand or foot, mixed with hers
      for (let k = 0; k < limb.ends.length; k += 1) {
        const column = limb.endColumns[k];
        if (column < 0) continue;
        const bone = limb.ends[k];
        const o = offset + column * 4;
        if (share >= 1) q.copy(bone.quaternion);
        else stored(limb.endJoints[k], frame, q).slerp(bone.quaternion, share);
        pose[o] = q.x;
        pose[o + 1] = q.y;
        pose[o + 2] = q.z;
        pose[o + 3] = q.w;
      }
      // (at her own spot the pose is hers: its wrist or ankle is on the spot, to the last bit)
      if (share >= 1) written.copy(spots[which]);
      return share;
    },

    place(which, take, frame, seat, wanted) {
      const limb = limbs[which];
      if (limb === null) return 1;
      performed(limb, take, frame, at);
      const share = lay(which, take, frame, seat, wanted);
      if (take.change && limb.upperAt >= 0 && limb.lowerAt >= 0) {
        limb.path[limb.upperAt].getWorldPosition(shoulder);
        limb.path[limb.lowerAt].getWorldPosition(elbow);
        stretch(
          which,
          take,
          seat,
          wanted,
          shoulder,
          shoulder.distanceTo(elbow),
          elbow.distanceTo(spots[which]),
          frame,
        );
      }
      return share;
    },
  };
}
