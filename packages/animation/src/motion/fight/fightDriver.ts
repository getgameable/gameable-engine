// The fight driver: one fighter's whole pose pipeline on the host, fed one request a step by the game (the fight
// kit's script door). The game keeps its rules (its states, its inputs, its damage, its strings) and
// says, each step, what the body is doing: the base take under it, whether it stands or crouches, guards, looks,
// the strike under way by the pack's id and its frame, where it aims. The driver plays the base (FightMotion), lays
// the strike's take re-timed to its impact frame, the posture, the lean, the crouch, the planted feet, the guard
// (FightPoser), the blows' push (FightImpactLayer) and the stagger, the hit reaction take, the rag-doll once thrown
// and the get-up take chosen by how the body lies, and gives back the pose and every joint in the world. It is the
// orchestration of Fight Lab's fighter, moved into the engine with the fighter's own decisions taken out.
import { Quaternion, Vector3 } from 'three/webgpu';
import type { Body } from './fightBody';
import { sharedClip } from './fightClips';
import { fightCap, setFightCap, type FightCap } from './fightContact';
import { ImpactLayer } from './fightImpact';
import { clipFrame, clipInfo, Reaction, sampleMove, type MoveClipLike } from './fightMoveClips';
import { Motion, riseWindow, type BasePlay } from './fightMotion';
import { strikeOf, type FightPack, type FightStrike } from './fightPack';
import {
  addTurn,
  copyParams,
  fk,
  makeParams,
  mirrorParams,
  Pose,
  type Aim,
  type Params,
  type PartialParams,
} from './fightPose';
import { Poser } from './fightPoser';
import { R, Ragdoll, type Bounds } from './fightRagdoll';
import { Stagger, type Blow } from './fightStagger';
import { CROUCH, GUARD, GUARD_LOW, JUMP_TUCK, STANCE } from './fightStances';
import { evalTrack, type Track } from './fightTrack';

const DT = 1 / 60;
/** frames to get up off the floor when the take is stretched over a window (the key-pose get-ups) */
const GETUP_FRAMES = 40;
/** a get-up's guard: the gloves come up into it over the last half of the rise */
const ease = (x: number) => x * x * (3 - 2 * x);

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** the strike under way: the pack's strike, its frame (0 the first), the fighter's speed stretch, the aim */
export interface FightStrikeRequest {
  id: string;
  frame: number;
  /** stretches the startup and the recovery (1 as written; more is slower) */
  speed: number;
  /** frames added to the recovery (a string's last hit blocked) */
  extra: number;
  /**
   * where the striking part is aimed (world); or none: at the frame's `target` body as the pack's strike says (the
   * face, the chin, the ribs, the nearer thigh, the raised gloves), the pull growing through the wind-up, held while
   * it can hit and let go in the recovery, as Fight Lab aims; with no target either, the take as captured
   */
  aim: Vec3Like | null;
  /** how hard it is pulled to the aim, 0 to 1 */
  aimWeight: number;
}

/** the other body a strike is aimed at and met against: its joints in the world, its body, whether it guards, where it stands */
export interface FightTargetLike {
  readonly world: readonly Vector3[];
  readonly body: Body;
  readonly guardUp: boolean;
  readonly x: number;
  readonly depth: number;
}

/** what the body is doing this step, as the game says */
export interface FightFrame {
  /** the take under the state (the pack's name and how it plays), or null for the key-pose stance */
  base: BasePlay | null;
  /** the key-pose stance when there is no base: standing or crouched */
  stance: 'stand' | 'crouch';
  /** blocking: the guard laid on the stance, the gloves up, the chin down */
  guardUp: boolean;
  /** the take whose hands make the fists in a guard (the fighter's idle); '' for the base's own hands */
  fists: string;
  /** facing the other way: the pose is the mirror image */
  mirrored: boolean;
  /** +1 or -1 along its line */
  facing: number;
  /** where it stands: along its line, up off the floor (a jump), across the line; the line's turn (rad) */
  x: number;
  y: number;
  depth: number;
  turn: number;
  /** a standing state: the feet plant, the crouch applies */
  grounded: boolean;
  /** the crouch wanted */
  crouch: boolean;
  /** the fists brought up to the face, 0 none to 1 */
  guard: number;
  /** the spine and neck kept near how the character is built */
  posture: boolean;
  /** the face turned to a point (world), and how far (0 none to 1) */
  look: Vec3Like | null;
  lookWeight: number;
  strike: FightStrikeRequest | null;
  /** turning round on the spot: how much of the half turn is still to show, 0 none to 1 */
  turning: number;
  /** the impact freeze after this step: the takes, the stagger and the blend stand still */
  frozen: boolean;
  /** the impact freeze held at the start of this step: the blows' springs, the legs' give, the rag-doll, the reaction and the rise stand still */
  held: boolean;
  /** the idle's bounce on the key-pose stance, 0 none to 1 */
  bounce: number;
  /** the other fighter: its strike is aimed at that body and met against it (`hurt`, `strike`); none to fight alone */
  target: FightTargetLike | null;
  /** the fighter's real reach, metres (the glove lands that much further than the figure's own arm); 0 for the figure's */
  reach: number;
  /** how thick the body is to a blow (the hurt areas' radius, squared), 1 as built */
  bulk: number;
  /** frames to blend from the pose as it was, said on the step the state changes (0 none; -1 the driver's own four on a change of what plays) */
  blend: number;
  /** a jump with no strike in it: where in its arc (0 leaving the floor, 1 landing; below 0 no jump), its way (+1 in, -1 back, 0 up), a somersault */
  arc: number;
  jumpDir: number;
  flip: boolean;
  /** nudges on the springs this step: the legs' give (a landing, a dash, a special's wind-up), the spine's pitch (an armored hit) */
  squash: number;
  pitch: number;
  /** the legs' give cleared (a jump leaving the floor) */
  squashReset: boolean;
  /** the striker's own recoil this step, by the blow's strength (0 none) */
  recoil: number;
  /** the base take's root: 0 as the take moves, 1 started where the fighter stands (a celebration), 2 held in place (a dance) */
  anchor: number;
  /** a turn about the vertical laid on the pose, radians (a winner turning to the camera) */
  turnTo: number;
  /** a round starts again: the blows' push, the stagger, the springs and the rag-doll cleared; the takes cross-fade on */
  reset: boolean;
}

/** a blow on this fighter: what the impact layer, the stagger and the reaction take make of it */
export interface FightHit {
  /** where: 0 the head, 1 the body, 2 the legs */
  zone: number;
  /** how hard, 0 to 1 (after the fighter's weight) */
  k: number;
  /** from which side: +1 the fighter's left, -1 its right, 0 straight on */
  side: number;
  /** an uppercut: it lifts the chin */
  rising: boolean;
  /** +1 the left leg was struck, -1 the right */
  leg: number;
  /** the way the blow came along the floor (+1 / -1: the striker's facing) and the striker's line's turn */
  dir: number;
  turn: number;
  /** the reaction take laid on top (the pack's), its amount and its frames; none for the legs */
  reaction: { clip: string; amount: number; frames: number } | null;
  /** the stagger: from which side, and up; none to keep standing still */
  stagger: { side: number; up: number } | null;
  /** taken on the guard: the impact layer's block and the legs' give by `k`, nothing else */
  blocked: boolean;
  /** the blow throws the body (a fall follows): the push on the joints only, as Fight Lab has it */
  throws: boolean;
}

export interface FightDriverOptions {
  /** the random numbers (a seeded sequence replays the same fight); Math.random without */
  random?: () => number;
  /** the walls and the ropes a thrown body meets; none for an open floor */
  bounds?: Bounds;
  /** the recoil springs (Fight Lab's 380 and 20) */
  reactStiffness?: number;
  reactDamping?: number;
  /** the rag-doll's gravity and the share of speed it keeps a frame (18, 0.992) */
  gravity?: number;
  damping?: number;
}

/** what the get-up decided: the facing the body rises with, the take and its frames */
export interface FightRise {
  facing: number;
  clip: string;
  frames: number;
}

/**
 * The stagger's blows for a hit, as Fight Lab throws them: the part struck flies the way the blow went, the chest and
 * the hands with it; `dir` the way the blow came along the floor (the striker's facing), `side` from which side it came
 * round (0 straight), `up` 1 for a rising blow, `turn` the striker's line's angle on the floor.
 */
export function staggerBlows(
  zone: number,
  k: number,
  dir: number,
  side: number,
  up: number,
  turn: number,
  random: () => number,
): Blow[] {
  const r = () => 0.6 + 0.8 * random();
  const kk = k * 1.5;
  const v = (a: number, y: number, c: number) =>
    new Vector3(a * Math.cos(turn) + c * Math.sin(turn), y, -a * Math.sin(turn) + c * Math.cos(turn));
  return zone === 0
    ? [
        { at: R.head, v: v(dir * 4.2 * kk, (0.4 + 2.6 * up) * kk, side * 2.4 * kk) },
        { at: R.neck, v: v(dir * 2.2 * kk, 1.2 * up * kk, side * kk) },
        { at: R.chest, v: v(dir * kk, 0, side * 0.4 * kk) },
        { at: R.lHa, v: v(dir * 1.6 * kk * r(), 1.4 * kk * r(), 0) },
        { at: R.rHa, v: v(dir * 1.6 * kk * r(), 1.4 * kk * r(), 0) },
      ]
    : [
        { at: R.chest, v: v(dir * 2.8 * kk, -0.4 * kk, side * kk) },
        { at: R.spine, v: v(dir * 3.2 * kk, -0.2 * kk, side * 0.8 * kk) },
        { at: R.pelvis, v: v(dir * 1.6 * kk, 0, 0) },
        { at: R.lHa, v: v(-dir * 0.8 * kk * r(), -0.6 * kk, 0) },
        { at: R.rHa, v: v(-dir * 0.8 * kk * r(), -0.6 * kk, 0) },
      ];
}

/** the reaction take Fight Lab plays for a hit: by the zone, how hard, the limb and the side it came from */
export function reactionTake(zone: number, s: number, limb: string, fromLeft: boolean): string | null {
  if (zone === 0) {
    if (s < 0.35) return 'hit_head_light';
    if (limb[1] === 'f') return 'hit_head_big';
    return fromLeft ? 'hit_head_left' : 'hit_head_right';
  }
  if (zone === 1) return s >= 0.5 ? 'hit_body' : 'hit_body_punch';
  return null;
}

/** the stretch on a move's startup and recovery for a fighter of this speed: a power strike half of it, a special none */
export function speedStretch(m: FightStrike, speed: number): number {
  return m.special ? 1 : m.power ? 1 + (speed - 1) / 2 : speed;
}

/** the move's frames for this fighter: the startup and the recovery stretched by its speed (a special never) */
export function strikeTiming(
  m: FightStrike,
  speed: number,
  extra = 0,
): { startup: number; activeEnd: number; total: number } {
  const sp = speedStretch(m, speed);
  const startup = Math.round(m.startup * sp);
  const activeEnd = startup + m.active;
  return { startup, activeEnd, total: activeEnd + Math.round(m.recovery * sp) + extra };
}

/** the strikes that come round from the side: off the line they reach round toward the other's */
const SWINGS = new Set(['hook', 'shorthook', 'bodyhook', 'powerhook', 'powerbodyhook', 'haymaker', 'sweep']);

const X_AXIS = new Vector3(1, 0, 0);
// the jump through its arc (0 leaving the floor, 100 landing): stretched off the floor, the knees drawn up at the
// top, the legs reaching down for the landing (Fight Lab's key poses)
const JUMP_STRETCH: PartialParams = { hy: 0.03, hpitch: 0, spitch: 4, npitch: -6, ...GUARD, lfy: -0.02, lfz: 0.06, rfy: 0.02, rfz: -0.14, lfp: 45, rfp: 50, lkz: 1, rkz: 1 };
const JUMP_REACH: PartialParams = { hy: -0.02, hpitch: 6, spitch: 12, ...GUARD, lfy: 0.1, lfz: 0.24, rfy: 0.16, rfz: -0.14, lfp: 15, rfp: 25, lkz: 1, rkz: 1 };
const JUMP_ARC: Track = [
  { f: 0, p: JUMP_STRETCH },
  { f: 42, e: 'smooth', p: { ...JUMP_TUCK, ...GUARD } },
  { f: 60, p: { ...JUMP_TUCK, ...GUARD } },
  { f: 96, e: 'smooth', p: JUMP_REACH },
];
// the somersault: balled up, the hands round the shins (the turn itself is laid on the hips)
const FLIP_TUCK: PartialParams = {
  hy: 0.05, hyaw: -10, hpitch: 0, syaw: 0, spitch: 42, nyaw: 10, npitch: 22,
  lfy: 0.8, lfz: 0.22, rfy: 0.76, rfz: 0.16, lfp: 35, rfp: 35, lkx: 0, lky: 0.6, lkz: 1, rkx: 0, rky: 0.6, rkz: 1,
  lhx: -0.1, lhy: -0.25, lhz: 0.55, rhx: 0.1, rhy: -0.25, rhz: 0.55, lex: 1, ley: 0, lez: 0, rex: -1, rey: 0, rez: 0,
};
const FLIP_ARC: Track = [
  { f: 0, p: JUMP_STRETCH },
  { f: 20, e: 'smooth', p: FLIP_TUCK },
  { f: 72, p: FLIP_TUCK },
  { f: 96, e: 'smooth', p: JUMP_REACH },
];

/** the key-pose reactions by zone (the head snaps back, the body folds, the legs give) */
const REACT: PartialParams[] = [
  { npitch: -34, spitch: -12, hpitch: -4, hz: -0.05, nyaw: 10, lhz: 0.22, lhy: 0.42, rhz: 0.2, rhy: 0.46, lfz: 0.14, rfp: 20 },
  { spitch: 30, hpitch: 10, npitch: 22, hz: -0.1, hy: -0.07, lhx: -0.2, lhy: -0.05, lhz: 0.3, rhx: 0.25, rhy: 0.0, rhz: 0.3 },
  { hy: -0.12, spitch: 18, hpitch: 8, npitch: 6, lfy: 0.06, lfp: 25, sroll: 6 },
];

export class Driver {
  readonly poser: Poser;
  readonly motion: Motion;
  readonly impact: ImpactLayer;
  readonly stagger: Stagger;
  readonly rag: Ragdoll;
  /** the pose this step, and every joint in the world */
  readonly pose: Pose;
  readonly world: Vector3[];
  /** the hurt areas off the posed joints (the head, the trunk and arms, the legs), rebuilt every step */
  readonly hurt: FightCap[] = [];
  /** the strike's areas while it can hit: the striking part, and the path its tip swept since the last step */
  readonly strike: FightCap[] = [];
  private readonly hurtPool: FightCap[] = [];
  private readonly strikePool: FightCap[] = [];
  private readonly tip = new Vector3();
  private readonly prevTip = new Vector3();
  private tipValid = false;
  /** the pedalling leg out now */
  private pedalJoint: 'Left' | 'Right' = 'Right';
  /** the line's turn, as the last step had it */
  private turnNow = 0;
  private readonly shinAt = new Vector3();
  private readonly flipQ = new Quaternion();
  private readonly rootAt = { x: 0, z: 0 };
  /** where it stands, as the driver knows it: the game's while it stands, the rag-doll's while it lies */
  x = 0;
  depth = 0;
  private readonly target: Pose;
  private readonly blendFrom: Pose;
  private readonly params: Params = makeParams();
  private readonly reaction: Reaction;
  private readonly animWorld: Vector3[];
  private readonly aimBuf: Aim = { limb: 'lh', point: new Vector3(), weight: 1 };
  private readonly pv = new Vector3();
  private readonly random: () => number;
  private readonly stiffness: number;
  private readonly damping: number;
  /** the ring's half width (a get-up never travels through a wall) */
  private readonly half: number;
  private readonly gravity: number;
  private readonly keep: number;
  /** the body's own: standing (posed by the game's request), thrown (the rag-doll), lying (at rest) */
  private mode: 'posed' | 'ragdoll' | 'down' = 'posed';
  private t = 0;
  private blendLeft = 0;
  private blendLen = 0;
  private lastBase = '';
  /** the hit reaction take under way */
  private react: { clip: string; amount: number; frames: number; sf: number; base: PartialParams; zone: number } | null = null;
  /** the get-up under way: its take, its frames, the frames gone, the travel carried so far */
  private rise: { play: BasePlay; frames: number; sf: number; z: number; facing: number } | null = null;
  /** the rag-doll came to rest this step (the bridge raises the event) */
  private justDown = false;
  private justRisen = false;
  private facingNow = 1;

  constructor(
    readonly body: Body,
    readonly pack: FightPack,
    options: FightDriverOptions = {},
  ) {
    this.random = options.random ?? Math.random;
    this.stiffness = options.reactStiffness ?? 380;
    this.damping = options.reactDamping ?? 20;
    this.gravity = options.gravity ?? 18;
    this.keep = options.damping ?? 0.992;
    this.half = options.bounds?.half ?? Infinity;
    const ragOptions = { random: this.random, ...(options.bounds ? { bounds: options.bounds } : {}) };
    this.poser = new Poser(body);
    this.motion = new Motion(body);
    this.impact = new ImpactLayer(body, this.random);
    this.stagger = new Stagger(body, ragOptions);
    this.rag = new Ragdoll(body, ragOptions);
    this.reaction = new Reaction(body);
    this.pose = new Pose(body.n);
    this.target = new Pose(body.n);
    this.blendFrom = new Pose(body.n);
    this.world = Array.from({ length: body.n }, () => new Vector3());
    this.animWorld = Array.from({ length: body.n }, () => new Vector3());
    this.poser.solver.solve(makeParams(STANCE), this.pose);
    fk(body, this.pose, this.poser.model);
  }

  /** thrown or lying: the rag-doll has the body */
  get ragdolled(): boolean {
    return this.mode !== 'posed';
  }
  /** lying at rest (thrown and come to rest) */
  get down(): boolean {
    return this.mode === 'down';
  }
  /** getting up: the take plays, the game waits for `risen` */
  get rising(): boolean {
    return this.rise !== null;
  }
  /** the rag-doll came to rest this step */
  get fell(): boolean {
    return this.justDown;
  }
  /** the get-up finished this step */
  get risen(): boolean {
    return this.justRisen;
  }
  /** lying on its back (the rag-doll's) */
  get faceUp(): boolean {
    return this.rag.faceUp();
  }
  /** how high it is: a jump, or a thrown body's highest point above standing height (the camera's) */
  lift(y: number): number {
    if (this.mode !== 'ragdoll') return y;
    const p = this.rag.pos;
    return Math.max(0, Math.max(p[R.pelvis].y, p[R.head].y, p[R.lAn].y, p[R.rAn].y) - 1.6);
  }
  /** the way it faces, as the driver has it (the game's while it stands, the get-up's once it rose) */
  get facing(): number {
    return this.facingNow;
  }
  /** the head's height off the floor (world) */
  get headY(): number {
    return this.world[this.body.j.Head].y;
  }

  /** one fixed step: the springs, the physics, the pose, the joints in the world */
  step(f: FightFrame): void {
    this.justDown = false;
    this.justRisen = false;
    this.t++;
    if (f.reset) this.reset();
    const sp = this.poser.springs;
    sp.step(this.stiffness, this.damping);
    // the striker's recoil (Fight Lab's contact added it after the last pose), before the physics step integrates it
    if (f.recoil > 0) this.impact.recoil(f.recoil);
    this.impact.step(DT, this.stiffness * 0.55, this.damping * 0.75, f.held);
    if (!f.held) sp.stepBody(f.crouch && f.grounded);
    // the game's nudges on the springs, where Fight Lab's state machine makes them: after the body's own step
    if (f.squashReset) sp.squash.x = sp.squash.v = 0;
    if (f.squash !== 0) sp.squash.v += f.squash;
    if (f.pitch !== 0) sp.p.v += f.pitch;
    this.turnNow = f.turn;
    // standing, the game places the body; thrown, lying or rising, the driver has its place and its facing
    if (this.mode === 'posed' && this.rise === null) {
      this.x = f.x;
      this.depth = f.depth;
      this.facingNow = f.facing;
    }
    if (!f.held) {
      if (this.mode === 'ragdoll' || this.mode === 'down') this.ragStep();
      if (this.react !== null) {
        this.react.sf++;
        if (this.react.sf > this.react.frames) this.react = null;
      }
    }
    this.updatePose(f);
    this.buildHurt(f);
    this.buildStrike(f);
  }

  /** a blow: the push on the joints, the stagger, the reaction take; on the guard, the block's push and the legs' give */
  hit(h: FightHit): void {
    if (h.blocked) {
      this.impact.block(h.k);
      this.poser.springs.squash.v -= 0.6 * h.k;
      return;
    }
    this.impact.hit(h.zone, h.k, h.side, h.rising, h.leg);
    if (h.throws) return;
    if (h.reaction !== null) {
      this.react = {
        clip: h.reaction.clip,
        amount: h.reaction.amount,
        frames: Math.max(1, h.reaction.frames),
        sf: 0,
        base: REACT[Math.min(2, Math.max(0, h.zone))],
        zone: h.zone,
      };
    }
    // a kick to the leg knocks that foot out from under the body; a big blow throws the body loose above the knees
    // for a moment (Fight Lab's order: the leg, then the stagger, then the legs' give)
    if (h.zone === 2) this.legOut(h.leg, h.k, h.dir, h.turn);
    if (h.stagger !== null && this.mode === 'posed') {
      this.stagger.start(this.world, staggerBlows(h.zone, h.k, h.dir, h.stagger.side, h.stagger.up, h.turn, this.random));
    }
    this.poser.springs.squash.v -= (h.zone === 0 ? 0.5 : 1.2) * h.k;
  }

  /** a kick to the leg knocks that foot out from under the body, the way the blow came: the weight drops onto the other */
  private legOut(leg: number, k: number, dir: number, turn: number): void {
    const foot = this.poser.feet[leg > 0 ? 0 : 1];
    const j = this.body.j;
    const w = this.world[foot.side === 'l' ? j.LeftFoot : j.RightFoot];
    if (!foot.locked) {
      foot.w.set(w.x, 0, w.z);
      foot.locked = foot.has = true;
    }
    foot.w.x += dir * 0.3 * k * Math.cos(turn);
    foot.w.z -= dir * 0.3 * k * Math.sin(turn);
    foot.w.z += (this.random() - 0.5) * 0.08;
    foot.stumble = 22;
    this.poser.springs.squash.v -= 1.6 * k;
  }

  /** thrown and still in the air */
  get airborne(): boolean {
    return this.mode === 'ragdoll' && this.rag.airborne();
  }

  /**
   * A round starts again: the blows' push, the stagger, the springs and the rag-doll cleared, the body standing
   * where the game puts it next step; the takes cross-fade on from what played.
   */
  reset(): void {
    this.impact.clear();
    this.stagger.stop();
    this.poser.springs.reset();
    this.mode = 'posed';
    this.rise = null;
    this.react = null;
    this.tipValid = false;
  }

  /** a blow on a body already thrown (a hit in the air): blended into its flight */
  kick(v: Vec3Like, spin: number): void {
    this.rag.kick(this.pv.set(v.x, v.y, v.z), spin, 0.25, DT);
  }

  /**
   * Thrown: the body into the rag-doll from where its joints are, moving at `v` (m/s, world) and turning at `spin`
   * (rad/s about the axis across the blow's line, `turn` the line's angle). It falls, bounces, slides and comes to
   * rest (`fell`, then `down`); the driver's `x` and `depth` follow the pelvis.
   */
  fall(v: Vec3Like, spin: number, turn = 0): void {
    this.rag.start(this.world, this.pv.set(v.x, v.y, v.z), spin, DT, turn);
    this.mode = 'ragdoll';
    this.rise = null;
    this.react = null;
    this.stagger.stop();
    // (a blend under way goes on into the rag-doll's pose, as Fight Lab's does: a strike begun on the frame of the
    // throw still eases in)
  }

  /**
   * Up off the floor: the get-up take chosen by how the body lies (on its back: the spring-up, or the kip-up when
   * `quick`; face down: the stomach get-up), facing the way the head points; the pose starts from the rag-doll's and
   * the take plays over its frames, the gloves coming up into the guard; `risen` says when it is done. Null when the
   * body is not down.
   */
  getUp(quick = false): FightRise | null {
    if (this.mode === 'posed') return null;
    const H = this.rag.pos[R.head];
    const P = this.rag.pos[R.pelvis];
    const up = this.rag.faceUp();
    const dir = Math.sign(H.x - P.x) || 1;
    const facing = up ? -dir : dir;
    let name = up ? (quick ? 'kipup' : 'springup') : 'getup_stomach';
    let c = sharedClip(name);
    if (up && !c) {
      name = 'getup_back';
      c = sharedClip(name);
    }
    const performed = up && c !== null && (name === 'kipup' || name === 'springup');
    const frames = performed && c ? Math.round((c.frames / c.fps) * 60) : GETUP_FRAMES;
    const play: BasePlay = performed || !c
      ? { name, from: 0, to: 1, frames, fade: 10 }
      : (() => {
          const w = riseWindow(c);
          return { name, from: w.from, to: w.to, frames: GETUP_FRAMES, fade: 12 };
        })();
    this.rag.toPose(this.x, facing, false, this.pose, this.depth, 0);
    this.blendFrom.copy(this.pose);
    this.blendLeft = this.blendLen = 12;
    this.mode = 'posed';
    this.facingNow = facing;
    this.rise = { play, frames, sf: 0, z: 0, facing };
    this.lastBase = '';
    return { facing, clip: name, frames };
  }

  private ragStep(): void {
    this.rag.step(DT, this.gravity, this.keep);
    // the body goes along the line with its pelvis; across it, its place stays the game's and the pose carries the
    // rag-doll's drift (Fight Lab one on one), so the get-up blends back onto the line instead of jumping to it after
    this.x = this.rag.pos[R.pelvis].x;
    if (this.mode === 'ragdoll') {
      const settled = this.rag.settled() || (this.rag.age > 150 && !this.rag.airborne());
      if (settled) {
        this.mode = 'down';
        this.justDown = true;
      }
    }
  }

  private yaw(f: FightFrame): number {
    return (this.facingNow * Math.PI) / 2 + f.turn;
  }

  /** a world point into the fighter's own frame */
  private ownPoint(P: Vec3Like, y: number, yaw: number, out: Vector3): Vector3 {
    const c = Math.cos(yaw),
      sn = Math.sin(yaw);
    const x = P.x - this.x,
      z = P.z - this.depth;
    return out.set(x * c - z * sn, P.y - y, x * sn + z * c);
  }

  /** a floor point's place along this fighter's line from it (+ the floor's +x, one on one) */
  private along(x: number, z: number): number {
    return (x - this.x) * Math.cos(this.turnNow) - (z - this.depth) * Math.sin(this.turnNow);
  }

  /** and across it (+ toward the camera, one on one) */
  private across(x: number, z: number): number {
    return (x - this.x) * Math.sin(this.turnNow) + (z - this.depth) * Math.cos(this.turnNow);
  }

  /**
   * Where the strike now under way is aimed: the point the game gave (world, pulled by its weight); or on the
   * target's body, as Fight Lab aims: a real point on the other body (the face, the chin, the ribs, the nearer knee
   * or ankle; the raised gloves when they guard), on its surface, the pull growing through the wind-up, held while
   * it can hit, let go in the recovery.
   */
  private aimOf(f: FightFrame, m: FightStrike, mirrored: boolean): Aim | null {
    const s = f.strike;
    if (s === null || s.aimWeight <= 0) return null;
    if (m.limb[1] === 'k') return null;
    const l = m.limb[0] === 'l' ? 1 : -1;
    const side = mirrored ? -l : l;
    this.aimBuf.limb = `${side > 0 ? 'l' : 'r'}${m.limb[1] === 'e' ? 'h' : m.limb[1]}` as Aim['limb'];
    if (m.reachMax !== undefined) this.aimBuf.longest = m.reachMax;
    else delete this.aimBuf.longest;
    if (s.aim !== null) {
      this.ownPoint(s.aim, f.y, this.yaw(f), this.aimBuf.point);
      this.aimBuf.weight = s.aimWeight;
      return this.aimBuf;
    }
    const o = f.target;
    // a knee, and a kick that names no target, land where they were captured
    if (o === null || (m.limb[1] === 'f' && !m.aim)) return null;
    const fr = s.frame;
    const sp = speedStretch(m, s.speed);
    const st = m.air ? m.startup : Math.round(m.startup * sp);
    const aEnd = st + m.active;
    const rec = m.air ? m.recovery : Math.round(m.recovery * sp);
    let w: number;
    if (fr < st * 0.3) w = 0;
    else if (fr < st) {
      const t = (fr - st * 0.3) / (st * 0.7);
      w = t * t * (3 - 2 * t);
    } else if (fr <= aEnd) w = 1;
    else w = Math.max(0, 1 - (fr - aEnd) / (0.5 * rec));
    w *= (m.aimWeight ?? (m.limb[1] === 'h' ? 1 : 0.75)) * s.aimWeight;
    if (w <= 0) return null;
    const W = o.world;
    const j = o.body.j;
    const P = this.aimBuf.point;
    const zone = m.aim ?? (m.level === 'low' ? 'legs' : m.level === 'mid' ? 'body' : 'head');
    const near = (a: number, b: number) =>
      Math.abs(this.along(W[a].x, W[a].z)) <= Math.abs(this.along(W[b].x, W[b].z)) ? a : b;
    let r: number;
    if (o.guardUp && zone !== 'legs' && zone !== 'ankle') {
      P.copy(W[near(j.LeftHand, j.RightHand)]);
      r = 0.05;
    } else if (zone === 'head') {
      P.copy(W[j.Head]).lerp(W[j.HeadEnd], 0.35);
      r = 0.09;
    } else if (zone === 'chin') {
      P.copy(W[j.Head]);
      r = 0.07;
    } else if (zone === 'body') {
      P.copy(W[j.Spine2]).lerp(W[j.Chest], 0.6);
      r = 0.12;
    } else if (zone === 'thigh') {
      // the nearer thigh, a little above the knee
      const hip = near(j.LeftLeg, j.RightLeg);
      P.copy(W[hip]).lerp(W[hip === j.LeftLeg ? j.LeftShin : j.RightShin], 0.6);
      r = 0.08;
    } else if (zone === 'legs') {
      const shin = near(j.LeftShin, j.RightShin);
      P.copy(W[shin]).lerp(W[shin === j.LeftShin ? j.LeftFoot : j.RightFoot], 0.3);
      r = 0.06;
    } else {
      P.copy(W[near(j.LeftFoot, j.RightFoot)]);
      r = 0.05;
    }
    // a high attack aims where a standing head is (so it goes over a crouch); a low one stays low
    if (m.level === 'high') P.y = Math.max(P.y, o.body.restWorldPos[j.Head].y - 0.04);
    if (m.level === 'low' && zone !== 'thigh') P.y = Math.min(P.y, 0.5 * o.body.unit);
    // a leg kick lands with the shin: its foot goes through the thigh, not onto it; the rest, on the surface, on
    // this fighter's side
    const shinKick = zone === 'thigh' && m.limb[1] === 'f';
    if (!shinKick) {
      const back = (Math.sign(-this.along(o.x, o.depth)) || this.facingNow) * r;
      P.x += back * Math.cos(this.turnNow);
      P.z -= back * Math.sin(this.turnNow);
    }
    // into this fighter's own frame
    const th = this.yaw(f);
    const c = Math.cos(th);
    const sn = Math.sin(th);
    // a straight strike goes along its own line (a step off it makes it miss); a swing reaches round
    const reach = SWINGS.has(m.id) || m.limb[1] === 'f' ? 0.5 : 0.15;
    const pa = this.along(P.x, P.z);
    const pc = Math.max(-reach, Math.min(reach, this.across(P.x, P.z)));
    const x = pa * Math.cos(this.turnNow) + pc * Math.sin(this.turnNow);
    const y = P.y - f.y;
    const z = -pa * Math.sin(this.turnNow) + pc * Math.cos(this.turnNow);
    P.set(x * c - z * sn, y, x * sn + z * c);
    if (shinKick) {
      // the leg nearly straight from the hip, its shin against the side of the thigh that faces the kicking leg
      // (in its own frame +x is the body's left), the foot on past it along the same line
      const u = this.body.scale;
      const sd = side > 0 ? 1 : -1;
      const H = this.poser.model.pos[sd > 0 ? this.body.j.LeftLeg : this.body.j.RightLeg];
      const S = this.shinAt.set(sd, 0, -0.35).normalize().multiplyScalar(0.15 * u).add(P);
      P.copy(S).sub(H).normalize().multiplyScalar(this.body.legLen * 0.96 + 0.1 * this.body.unit).add(H);
    }
    this.aimBuf.weight = w;
    return this.aimBuf;
  }

  /**
   * The hurt areas off the posed joints, as Fight Lab draws them: the head, the trunk, the upper arms (fists held
   * up in front are the guard, not a target; a raised guard takes the blows on the forearms and fists), the legs.
   */
  private buildHurt(f: FightFrame): void {
    const W = this.world;
    const j = this.body.j;
    const s = this.body.scale;
    const k = Math.sqrt(f.bulk > 0 ? f.bulk : 1);
    const h = this.hurt;
    const pool = this.hurtPool;
    h.length = 0;
    // how far off the line the body is (the rag-doll carries it in its points)
    const z = this.mode !== 'posed' ? this.rag.pos[R.pelvis].z : this.depth;
    const ox = this.x;
    const seg = (a: number, b: number, r: number, zone: number): void => {
      this.capInto(h, pool, W[a].x, W[a].y, W[b].x, W[b].y, r * s, zone, z, W[a].z, W[b].z, ox);
    };
    const hx = W[j.Head].x * 0.55 + W[j.HeadEnd].x * 0.45;
    const hy = W[j.Head].y * 0.55 + W[j.HeadEnd].y * 0.45;
    const hz = W[j.Head].z * 0.55 + W[j.HeadEnd].z * 0.45;
    this.capInto(h, pool, hx, hy, hx, hy, 0.125 * s, 0, z, hz, hz, ox);
    seg(j.Hips, j.Neck1, 0.15 * k, 1);
    seg(j.LeftLeg, j.RightLeg, 0.11 * k, 1);
    for (const side of ['Left', 'Right'] as const) {
      seg(j[`${side}Arm`], j[`${side}ForeArm`], 0.065 * k, 1);
      seg(j[`${side}Leg`], j[`${side}Shin`], 0.095 * k, 2);
      seg(j[`${side}Shin`], j[`${side}Foot`], 0.075 * k, 2);
      if (f.guardUp) seg(j[`${side}ForeArm`], j[`${side}Hand`], 0.07, 1);
      seg(j[`${side}Foot`], j[`${side}ToeEnd`], 0.055, 2);
    }
  }

  /**
   * The strike's areas, as Fight Lab draws them: the striking part (the fist and the glove's reach past it, the foot,
   * the lower leg for a leg kick, the point of the elbow, the knee), while the strike can hit; and the path its tip
   * swept since the last step, so a fast limb never passes through. Off the line a straight strike stays on its own,
   * a swing reaches round toward the other's.
   */
  private buildStrike(f: FightFrame): void {
    this.strike.length = 0;
    const s = f.strike;
    const m = s !== null && this.mode === 'posed' && this.rise === null ? strikeOf(this.pack, s.id) : null;
    if (m === null || s === null) {
      this.tipValid = false;
      return;
    }
    const W = this.world;
    const j = this.body.j;
    const l = m.limb[0] === 'l' ? 1 : -1;
    const limbSide = f.mirrored ? -l : l;
    const side = m.pedal ? this.pedalJoint : limbSide > 0 ? 'Left' : 'Right';
    const sc = this.body.scale;
    // how much farther a punch lands than this figure's arm: half what the real reach has over the figure's span
    const reachMore = f.reach > 0 ? Math.max(0, f.reach / 0.0254 - this.body.spanIn) * 0.5 * 0.0254 : 0;
    let a: Vector3;
    let b: Vector3;
    if (m.limb[1] === 'h') {
      a = W[j[`${side}ForeArm`]];
      b = W[j[`${side}Hand`]];
      this.tip.copy(b).sub(a).normalize().multiplyScalar(0.05 * sc + reachMore).add(b);
      a = b;
      b = this.tip;
    } else if (m.limb[1] === 'f' && m.aim === 'thigh') {
      // a leg kick lands with the shin, or from further off with the top of the foot: the lower leg, knee to toes
      a = W[j[`${side}Shin`]];
      b = W[j[`${side}ToeEnd`]];
      this.tip.copy(W[j[`${side}Shin`]]).lerp(W[j[`${side}Foot`]], 0.6);
    } else if (m.limb[1] === 'f') {
      a = W[j[`${side}Foot`]];
      b = W[j[`${side}ToeEnd`]];
      this.tip.copy(b);
    } else if (m.limb[1] === 'e') {
      // the point of the elbow: just past the joint, away from the hand
      a = W[j[`${side}ForeArm`]];
      this.tip.copy(a).sub(W[j[`${side}Hand`]]).normalize().multiplyScalar(0.04 * sc).add(a);
      b = this.tip;
    } else {
      a = b = W[j[`${side}Shin`]];
      this.tip.copy(a);
    }
    const timing = strikeTiming(m, s.speed, s.extra);
    const st = m.air ? m.startup : timing.startup;
    const active = m.grab === undefined && s.frame >= st && s.frame < st + m.active;
    if (active) {
      const r = m.radius * sc;
      const reach = SWINGS.has(m.id) || m.limb[1] === 'f' ? 0.5 : 0.15;
      const o = f.target;
      const cz = Math.max(-reach, Math.min(reach, o !== null ? this.across(o.x, o.depth) : 0));
      const ox = this.x + cz * Math.sin(this.turnNow);
      const z = this.depth + cz * Math.cos(this.turnNow);
      this.capInto(this.strike, this.strikePool, a.x, a.y, b.x, b.y, r, 1, z, a.z, b.z, ox);
      if (this.tipValid)
        this.capInto(
          this.strike,
          this.strikePool,
          this.prevTip.x,
          this.prevTip.y,
          this.tip.x,
          this.tip.y,
          r * 0.8,
          1,
          z,
          this.prevTip.z,
          this.tip.z,
          ox,
        );
    }
    this.prevTip.copy(this.tip);
    this.tipValid = true;
  }

  private capInto(
    list: FightCap[],
    pool: FightCap[],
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
  ): void {
    const n = list.length;
    let c = pool[n] as FightCap | undefined;
    if (c === undefined) {
      c = fightCap(0, 0, 0, 0, 0);
      pool[n] = c;
    }
    list.push(setFightCap(c, ax, ay, bx, by, r, zone, z, az, bz, ox));
  }

  /** where the strike's tip is (world), for the contact's point and the spark */
  tipPoint(out: Vector3): Vector3 {
    return out.copy(this.tip);
  }

  /** +1 if this fighter's left leg is the nearer to the striker, -1 the right */
  nearLeg(att: Driver): number {
    const j = this.body.j;
    const L = this.world[j.LeftShin];
    const Rt = this.world[j.RightShin];
    return Math.abs(att.along(L.x, L.z)) <= Math.abs(att.along(Rt.x, Rt.z)) ? 1 : -1;
  }

  private moveLike(m: FightStrike): MoveClipLike {
    return { id: m.id, limb: m.limb, ...(m.take ? { clip: m.take } : {}) };
  }

  private updatePose(f: FightFrame): void {
    const body = this.body;
    const j = body.j;
    const target = this.target;
    // rising, the driver's own facing says which way the take is mirrored (the game learns it a step later)
    const mirrored = this.rise !== null ? this.facingNow < 0 : f.mirrored;
    const ragdolled = this.mode !== 'posed';
    const strike = f.strike !== null && !ragdolled && this.rise === null ? strikeOf(this.pack, f.strike.id) : null;
    const like = strike ? this.moveLike(strike) : null;
    const info = strike && like ? clipInfo(body, like) : null;
    // a change of state: the game's blend from the pose as it was; or, left to the driver, a short one on a change
    // of what plays
    const baseName = ragdolled ? 'ragdoll' : info && strike ? `strike:${strike.id}` : (this.rise?.play.name ?? f.base?.name ?? `stance:${f.stance}`);
    if (f.blend >= 0) {
      if (f.blend > 0 && !ragdolled) {
        this.blendFrom.copy(this.pose);
        this.blendLeft = this.blendLen = f.blend;
      }
      this.lastBase = baseName;
    } else if (baseName !== this.lastBase) {
      if (this.lastBase !== '' && !ragdolled) {
        this.blendFrom.copy(this.pose);
        this.blendLeft = this.blendLen = 4;
      }
      this.lastBase = baseName;
    }
    const yaw = this.yaw(f);
    // on the floor: the posture and the crouch apply; grounded besides: the feet plant
    const onFloor = f.y < 0.001;
    const grounded = f.grounded && onFloor;
    if (ragdolled) {
      this.rag.toPose(this.x, this.facingNow, false, target, this.depth, f.turn);
    } else if (info && strike && like && f.strike) {
      const s = f.strike;
      const timing = strikeTiming(strike, s.speed, s.extra);
      const cf = clipFrame(info, like, s.frame, timing.startup, timing.activeEnd, timing.total);
      sampleMove(body, info, cf, mirrored, target, like);
      const hand = strike.limb[1] === 'h';
      if (hand || strike.limb[1] === 'e' || strike.posture) this.poser.posture(target, onFloor, hand);
      if (strike.posture && strike.limb[1] === 'f' && !strike.air) this.poser.uprightTrunk(target);
      if (strike.lean && !strike.air)
        this.poser.lean(target, strike.lean, s.frame, timing.startup, timing.activeEnd, timing.total);
      if (strike.wind) {
        const l = strike.limb[0] === 'l' ? 1 : -1;
        this.poser.wind(target, strike.wind, mirrored ? -l : l, s.frame, timing.startup);
      }
      if (onFloor) this.poser.lower(target);
      this.poser.springsOn(target);
      this.impact.apply(target);
      if (strike.tuck) this.poser.tuckLegs(target);
      if (strike.pedal) this.pedalJoint = this.poser.pedal(target, s.frame * strike.pedal.rate);
      if (strike.plant) this.poser.plantSupport(target, f.y);
      const aim = this.aimOf(f, strike, mirrored);
      if (aim) {
        fk(body, target, this.poser.model);
        const elbow = strike.limb[1] === 'e';
        this.poser.leanInto(target, aim, elbow);
        if (elbow) {
          this.poser.turnInto(target, aim);
          this.poser.guardOff(target, aim);
        } else this.poser.solver.reachOnPose(target, this.poser.model, aim);
      }
    } else if (this.basePlay(f) !== null && this.motion.set(this.basePlay(f) as BasePlay)) {
      const rise = this.rise;
      if (rise !== null) this.travelBefore(rise, f);
      this.motion.step(target, mirrored, !f.frozen, rise !== null ? rise.z : 0);
      if (rise !== null) {
        const g = (rise.sf / rise.frames - 0.5) / 0.5;
        if (g > 0) this.poser.guardHands(target, this.idle(f), mirrored, ease(Math.min(1, g)));
      }
      // a celebration starts where the fighter stands, wherever its take began; a dance stays in place; the winner
      // turns to the camera
      if (f.anchor > 0) {
        const r = this.motion.rootStart(this.rootAt);
        target.hips.x -= r.x;
        target.hips.z -= r.z;
        if (f.anchor > 1) target.hips.x = target.hips.z = 0;
      }
      if (f.turnTo !== 0) this.poser.turnAbout(target, f.turnTo);
      if (f.look !== null && f.lookWeight > 0) {
        this.poser.lookAt(target, this.ownPoint(f.look, f.y, yaw, this.pv), f.lookWeight);
      }
      if (f.posture && rise === null) this.poser.posture(target, onFloor);
      if (f.guardUp) {
        addTurn(body, target, j.Spine2, 0, 12, 0);
        addTurn(body, target, j.Chest, 0, 12, 0);
        addTurn(body, target, j.Neck1, 0, 8, 0);
        this.poser.guardHands(target, this.idle(f), mirrored);
      } else if (f.guard > 0 && rise === null) this.poser.guardHands(target, this.idle(f), mirrored, f.guard);
      this.addReaction(target, mirrored);
      if (onFloor) this.poser.lower(target);
      this.poser.springsOn(target);
      this.impact.apply(target);
    } else {
      this.motion.clear();
      const p = this.params;
      copyParams(f.stance === 'crouch' ? CROUCH : STANCE, p);
      // a jump: the key poses through its arc (the plain jump's shape; after a strike in the air the somersault is over)
      if (f.arc >= 0) {
        evalTrack(f.flip ? FLIP_ARC : JUMP_ARC, f.arc * 100, STANCE, p);
        if (!f.flip) p.spitch += f.jumpDir < 0 ? -12 : f.jumpDir > 0 ? 6 : 0;
      }
      if (f.guardUp) Object.assign(p, f.stance === 'crouch' ? GUARD_LOW : GUARD);
      const react = this.react;
      if (react !== null && react.sf <= react.frames) {
        const w = react.amount * (1 - react.sf / react.frames);
        for (const [k, v] of Object.entries(react.base) as [keyof Params, number][]) p[k] += v * w;
      }
      this.bounce(p, f.bounce);
      if (mirrored) mirrorParams(p);
      this.poser.springs.followThrough(p, f.frozen);
      const sp = this.poser.springs;
      p.spitch += sp.p.x;
      p.syaw += sp.y.x;
      p.sroll += sp.r.x;
      p.npitch += sp.h.x;
      p.nyaw += sp.hy.x;
      if (onFloor) p.hy += sp.squash.x;
      this.poser.solver.solve(p, target, null);
      if (f.arc >= 0 && f.flip) this.flipOn(target, f.arc);
      this.impact.apply(target);
    }
    if (ragdolled || info) this.motion.remember(target);
    if (!ragdolled) this.poser.plantFeet(target, grounded && this.rise === null, this.x, this.depth, yaw, this.facingNow);
    this.staggerOn(target, f, yaw);
    if (!ragdolled) this.poser.neckLimit(target);
    if (f.turning > 0 && !ragdolled) this.poser.turnAbout(target, Math.PI * ease(f.turning));
    if (this.blendLeft > 0) {
      this.pose.blend(this.blendFrom, target, 1 - this.blendLeft / (this.blendLen + 1));
      if (!f.frozen) this.blendLeft--;
    } else this.pose.copy(target);
    fk(body, this.pose, this.poser.model);
    this.toWorld(f, yaw);
    const rise = this.rise;
    if (rise !== null && !f.held) {
      rise.sf++;
      if (rise.sf >= rise.frames) {
        this.rise = null;
        this.justRisen = true;
      }
    }
  }

  private basePlay(f: FightFrame): BasePlay | null {
    return this.rise !== null ? this.rise.play : f.base;
  }

  /** the forward jump's somersault: a whole turn, balled up, about the hips, through the middle of the arc */
  private flipOn(pose: Pose, arc: number): void {
    const t = Math.max(0, Math.min(1, (arc - 0.1) / 0.72));
    this.flipQ.setFromAxisAngle(X_AXIS, Math.PI * 2 * t * t * (3 - 2 * t));
    pose.local[this.body.j.Hips].premultiply(this.flipQ);
  }

  /** the take the fists come from in a guard: the one the game names, else the base's own */
  private idle(f: FightFrame) {
    const name = f.fists !== '' ? f.fists : (f.base?.upper ?? f.base?.name ?? '');
    return name !== '' ? sharedClip(name) : null;
  }

  /**
   * A get-up's travel along the take carried by the fighter, so it stands where its body is: never through a wall,
   * and no closer to the other than two bodies standing (the spring-up carried one lying 1.1 m from the other
   * straight into it in Fight Lab).
   */
  private travelBefore(rise: { z: number; facing: number }, f: FightFrame): void {
    const z = this.motion.rootZ();
    const dz = z - rise.z;
    if (dz === 0) return;
    rise.z = z;
    let step = rise.facing * dz;
    const o = f.target;
    if (o !== null) {
      const oa = (o.x - this.x) * Math.cos(f.turn) - (o.depth - this.depth) * Math.sin(f.turn);
      if (Math.sign(oa) === Math.sign(step)) {
        const room = Math.abs(oa) - 0.38 * (this.body.scale + o.body.scale);
        step = Math.sign(step) * Math.min(Math.abs(step), Math.max(0, room));
      }
    }
    this.x += step * Math.cos(f.turn);
    this.depth -= step * Math.sin(f.turn);
    const lim = this.half - 0.3 * this.body.scale;
    this.x = Math.max(-lim, Math.min(lim, this.x));
    // what is fading out was drawn from the old place: it stays where it was
    this.motion.shiftFrom(dz);
    this.blendFrom.hips.z -= dz;
  }

  /** the hit reaction take on top, at its own speed, fading as the stun ends */
  private addReaction(target: Pose, mirrored: boolean): void {
    const r = this.react;
    if (r === null) return;
    const rc = sharedClip(r.clip);
    if (!rc) return;
    const n = r.frames;
    const fade = r.sf < n * 0.55 ? 1 : Math.max(0, 1 - (r.sf - n * 0.55) / (n * 0.45));
    this.reaction.addTo(target, rc, Math.min(rc.duration, (r.sf / 60) * 1.25), r.amount * fade * fade * (3 - 2 * fade), mirrored);
  }

  private bounce(p: Params, amt: number): void {
    if (amt <= 0) return;
    const b = amt;
    const ph = (this.t / 60) * Math.PI * 2 * (1.2 + 0.6 * amt);
    p.hy += 0.016 * b * (Math.sin(ph) - 1) - 0.006 * (1 - b) * Math.sin(ph * 0.5);
    p.syaw += 3 * (1 - b) * Math.sin(ph * 0.5);
    p.lhy += 0.02 * b * Math.sin(ph + 0.6);
    p.rhy += 0.02 * b * Math.sin(ph + 0.9);
    p.lfp += 4 * b * Math.max(0, Math.sin(ph));
  }

  /** the partial rag-doll, while it lasts, laid on the pose */
  private staggerOn(target: Pose, f: FightFrame, yaw: number): void {
    if (!this.stagger.active) return;
    if (this.mode !== 'posed' || f.y > 0.001 || this.rise !== null) {
      this.stagger.stop();
      return;
    }
    fk(this.body, target, this.poser.model);
    const c = Math.cos(yaw),
      sn = Math.sin(yaw);
    for (let i = 0; i < this.body.n; i++) {
      const q = this.poser.model.pos[i];
      this.animWorld[i].set(this.x + q.x * c + q.z * sn, f.y + q.y, -q.x * sn + q.z * c);
    }
    const n = this.stagger.age === 0 ? 5 : f.frozen ? 0 : 1;
    for (let i = 0; i < n; i++) this.stagger.step(this.animWorld, this.gravity * 0.6);
    this.stagger.apply(target, this.x, f.y, this.facingNow, this.poser.solver, this.depth, f.turn);
  }

  private toWorld(f: FightFrame, yaw: number): void {
    const ragdolled = this.mode !== 'posed';
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const ry = ragdolled ? 0 : f.y;
    const m = this.poser.model;
    for (let i = 0; i < this.body.n; i++) {
      const q = m.pos[i];
      this.world[i].set(this.x + q.x * c + q.z * s, ry + q.y, -q.x * s + q.z * c + this.depth);
    }
  }
}
