/**
 * lifeModel — the life layer as plain numbers: what a standing character does between the
 * lines, stepped once a frame.
 *
 * Ported from the Gameable studio (its life, breath, attention and glance rules), with the
 * studio's numbers. Nothing here knows a bone: the output
 * is degrees and millimetres, and `lifeLayer.ts` lays them on a rig. Seeded, so a test and
 * a measurement replay exactly.
 *
 * What it produces, every frame:
 *
 * - the breath: the chest, the collar bones and the head, 0.27 Hz (16 a minute), an inhale
 *   quicker than the exhale, about a centimetre of chest rise;
 * - standing on two legs: a shift of weight every so often (the pelvis 7 to 20 mm to one
 *   side, the unloaded hip dropping, the pelvis sinking 3 mm and turning a little toward
 *   the standing leg) and the slow wander of standing (millimetre partials, no period the
 *   eye can catch);
 * - the idle's variation: somewhere slightly new every 5 to 12 s (a head roll, a hip roll,
 *   a chest lean of a degree or two), calmer while listening or speaking;
 * - the postures of a conversation: listening tilts the head slightly and nods now and
 *   then, thinking tilts it the other way, and while speaking the head dips on the stressed
 *   syllables (the voice's loudness against its own running average);
 * - where the character looks: on the person, with a glance away and back (0.5 to 1.3 s,
 *   every 4 to 9 s idle, 5 to 10 s speaking, none while listening, a small look up and away
 *   while thinking, ahead while walking with a glance back at the person every 3 to 6 s),
 *   shared by the Life setting: the head at its share (0.55 by default) carrying what the
 *   eyes cannot reach, the body slowly at its share (0.1), the eyes taking what is left.
 *
 * Every amount scales with the setting's liveliness (Calm 0.6, Natural 1, Lively 1.4; 0 =
 * off), and a clip that has the body takes the weight shift and the sway away with it
 * (the head keeps a little of its own life under a clip).
 */
import type { LookShares } from './lifeSetting';

/** The conversation's state, as the host says it. */
export type LifeState = 'idle' | 'listening' | 'thinking' | 'speaking';

/** A direction from the character's own face: + yaw toward its own left, + pitch up, degrees. */
export interface Dir {
  yaw: number;
  pitch: number;
}

/** What the model needs each frame. */
export interface LifeIn {
  /** Seconds since the last step. */
  dt: number;
  state: LifeState;
  /** The voice's loudness right now, 0..1 (0 when nobody speaks). */
  voice: number;
  /** 0..1: how much a clip (a walk, a wave) has the body. */
  clip: number;
  /** Where the person (or whatever is looked at) is from the face, or null for nothing. */
  look: Dir | null;
  /** Pitch in degrees needed to level the face at rest. */
  restPitch?: number;
  /** The character is walking: it looks where it is going, with a glance back at the person. */
  walking: boolean;
  /** The shares and the liveliness from the Life setting. */
  shares: LookShares;
  /**
   * While speaking: the head's and the upper body's share of the stress nod and lean, from the
   * character's Liveliness and the reply's energy of the moment (the talking gestures' `head`,
   * `TalkGestures`); absent = 1, as the studio has it at Variation 0.
   */
  head?: number;
}

/** Degrees and millimetres, laid over the pose by the rig side. */
export interface LifeOut {
  /** The breath's wave this frame, -1..1 (the inhale quicker than the exhale). */
  breath: number;
  /** The breath's turns, degrees of pitch (+ up, the chest opening back) on each of the spine's two joints, of roll on the left collar bone (the right takes the opposite), of pitch on the head. */
  chestBreath: number;
  clavBreath: number;
  headBreath: number;
  /** The slow sway at the base of the spine, degrees of roll. */
  spineSway: number;
  /** The pelvis' travel (mm: + the character's own left, + forward, + up) and turn (degrees). */
  pelvis: { side: number; fwd: number; up: number; roll: number; yaw: number; pitch: number };
  /** The hip joint's roll (degrees) and the chest's lean (+ forward) and roll from the postures. */
  hipRoll: number;
  chestPitch: number;
  /** The head's own turns from the postures and the nods, degrees: + up, + roll to its left. */
  headPitch: number;
  headRoll: number;
  /** The look: where the face points (the head's turn, to be shared down the neck), the body's turn, the eyes'. */
  head: Dir;
  chestYaw: number;
  eyes: Dir;
  /** What the look is on: the person, a glance away, ahead, or nothing. */
  target: 'person' | 'away' | 'ahead' | 'none';
}

/** The studio's numbers, in one place. */
export const LIFE = Object.freeze({
  /** The breath: rigPose FEEL.breath. */
  breath: Object.freeze({
    hz: 0.27,
    chestDeg: 1.1,
    clavDeg: 0.6,
    headDeg: 0.3,
    swayHz: 0.12,
    swayDeg: 0.2,
  }),
  /** Listening: a slight tilt, and now and then a slow small nod. */
  listenSoftRoll: 1.2,
  listenNodDeg: [1.2, 2.2] as readonly [number, number],
  listenNodS: [0.9, 1.4] as readonly [number, number],
  listenNodEvery: [3.5, 8] as readonly [number, number],
  listenNodFirst: [1.2, 3] as readonly [number, number],
  thinkSoftRoll: -1.5,
  /** Emphasis: degrees of dip at full stress. */
  nod: 3,
  /** The idle's variation: how often, how far. */
  varyEvery: [5, 12] as readonly [number, number],
  varyHeadRoll: 2,
  varyHipRoll: 1.2,
  varyChest: 0.8,
  tauHead: 0.28,
  tauBody: 0.9,
  tauVary: 1.4,
  /**
   * A shift of weight: how far the pelvis goes to one side, mm; its half-life. The studio's
   * range is 7 to 20; the top is 16 here so that a shift with the wander of standing on it
   * (up to 2.7 mm sideways, 5 mm forward) keeps the hips' whole travel under 2 cm, the
   * limit set for the idle.
   */
  shiftMm: [7, 16] as readonly [number, number],
  shiftHalfLifeS: 0.42,
  shiftRoll: 1.8,
  shiftDropMm: 3,
  shiftYaw: 1.2,
  /** The sway of standing: [Hz, mm] partials, forward-back and side to side. */
  swayFwd: [
    [0.061, 2.4],
    [0.157, 1.5],
    [0.293, 0.8],
    [0.431, 0.45],
  ] as readonly (readonly [number, number])[],
  swaySide: [
    [0.047, 1.4],
    [0.127, 0.85],
    [0.269, 0.45],
  ] as readonly (readonly [number, number])[],
  swayLeanDegPerMm: 0.064,
  /** The look: attention.ts ATTENTION. */
  headTauS: 0.32,
  chestTauS: 0.6,
  bodyYawMax: 15,
  eyeYawMax: 30,
  eyePitchUp: 22,
  eyePitchDown: 25,
  headYawMax: 55,
  headPitchMax: 25,
  /** A glance away: how long it holds, how far off the person it goes. */
  glanceHoldS: [0.5, 1.3] as readonly [number, number],
  glanceYaw: [12, 24] as readonly [number, number],
  glancePitch: [-6, 9] as readonly [number, number],
  /** How often the character glances away from the person, by state (seconds between two). */
  glanceEvery: Object.freeze({
    idle: [4, 9] as readonly [number, number],
    listening: [99, 99] as readonly [number, number],
    speaking: [5, 10] as readonly [number, number],
    thinking: [99, 99] as readonly [number, number],
  }),
  /** Thinking: a small look up and away. */
  thinkYaw: [7, 10] as readonly [number, number],
  thinkPitch: [4, 7] as readonly [number, number],
  /** Walking: ahead (a little down), with a glance back at the person. */
  ahead: Object.freeze({ yaw: 0, pitch: -4 }),
  walkGlanceHoldS: [0.6, 1.1] as readonly [number, number],
  walkGlanceEvery: [3, 6] as readonly [number, number],
  /** A glance waits this long on the person before it may go. */
  restBeforeGlanceS: 0.4,
});

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const ease = (cur: number, to: number, dt: number, tau: number): number =>
  cur + (to - cur) * (1 - Math.exp(-dt / tau));

/**
 * A seeded uniform source (the studio's `seeded`: mulberry32), so a measurement replays.
 *
 * @param seed Any integer.
 * @returns `[0, 1)` numbers.
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A spring toward a target with a half-life (the studio's `springTo`, critically damped). */
export interface Sprung {
  x: number;
  v: number;
}

/**
 * The half-life that arrives (to within 5 %) when an ease of time constant `tau` would have.
 *
 * @param tau The ease's time constant, seconds.
 * @returns The spring's half-life, seconds.
 */
const halfLifeOfTau = (tau: number): number => tau * 0.877;

/**
 * One step of a critically damped spring toward `to` (the studio's `springTo`, D. Holden's
 * exact step): it leaves rest gently, is fastest part of the way there and arrives without
 * overshoot, where an ease is at its fastest on the very frame its target changes.
 *
 * @param s The spring's state, changed in place.
 * @param to The target.
 * @param dt Seconds.
 * @param halfLife Seconds for what is left to halve once it is under way.
 * @returns The new value.
 */
export function springTo(s: Sprung, to: number, dt: number, halfLife: number): number {
  if (!(dt > 0)) return s.x;
  if (!(halfLife > 1e-6)) {
    s.x = to;
    s.v = 0;
    return to;
  }
  const y = (2 * Math.LN2) / halfLife;
  const j0 = s.x - to;
  const j1 = s.v + j0 * y;
  const e = Math.exp(-y * dt);
  s.x = e * (j0 + j1 * dt) + to;
  s.v = e * (s.v - j1 * y * dt);
  return s.x;
}

/**
 * One step of the same spring let ring: under-damped, so it passes its target a little and
 * comes back to rest (the exact step, as {@link springTo}'s is). What a weight does that is
 * brought up short: a lean coming off a curve, a chest over hips that have stopped. At a
 * damping of 1 or more it is {@link springTo} at the half-life that frequency has.
 *
 * @param s The spring's state, changed in place.
 * @param to The target.
 * @param dt Seconds.
 * @param hertz Its own frequency, cycles a second (undamped).
 * @param damping Its damping ratio: 1 never passes the target; 0.5 passes it by 16 % of the way come, 0.6 by 9 %, 0.7 by 5 %.
 * @returns The new value.
 */
export function springRing(
  s: Sprung,
  to: number,
  dt: number,
  hertz: number,
  damping: number,
): number {
  if (!(dt > 0)) return s.x;
  const w = 2 * Math.PI * hertz;
  if (!(w > 1e-6)) return s.x;
  if (damping >= 1) return springTo(s, to, dt, (2 * Math.LN2) / w);
  const wd = w * Math.sqrt(1 - damping * damping);
  const a = s.x - to;
  const b = (s.v + damping * w * a) / wd;
  const e = Math.exp(-damping * w * dt);
  const c = Math.cos(wd * dt);
  const n = Math.sin(wd * dt);
  s.x = to + e * (a * c + b * n);
  s.v = e * ((b * wd - damping * w * a) * c - (a * wd + damping * w * b) * n);
  return s.x;
}

/** The look's glance bookkeeping. */
interface Glance {
  until: number;
  offset: Dir;
}

/** The life as plain numbers. */
export class LifeModel {
  private readonly rnd: () => number;
  private t = 0;
  private was: LifeState = 'idle';
  /** The breath's phase and the sway's phases. */
  private readonly phase: number[] = [];
  /** The idle's variation. */
  private readonly vary = { headRoll: 0, hipRoll: 0, chest: 0 };
  private varyTo = { headRoll: 0, hipRoll: 0, chest: 0 };
  private nextVary = 0;
  /** The shift of weight on its spring. */
  private readonly shift: Sprung = { x: 0, v: 0 };
  private shiftTo = 0;
  /** The stress detector. */
  private fast = 0;
  private slow = 0;
  private thinkSide = 1;
  /** Listening's slow nod. */
  private nodNext = 0;
  private nod: { at: number; seconds: number; deg: number } | null = null;
  /** The postures on springs. */
  private readonly headRollS: Sprung = { x: 0, v: 0 };
  private readonly chestPitchS: Sprung = { x: 0, v: 0 };
  private readonly hipRollS: Sprung = { x: 0, v: 0 };
  private headPitchNow = 0;
  /** The look. */
  private target: LifeOut['target'] = 'person';
  private glance: Glance | null = null;
  private nextGlanceAt = 0;
  private personSince = 0;
  private walkGlanceAt = 0;
  private walkGlanceUntil = -1;
  private readonly headYawS: Sprung = { x: 0, v: 0 };
  private readonly headPitchS: Sprung = { x: 0, v: 0 };
  private readonly chestYawS: Sprung = { x: 0, v: 0 };
  private thinkOffset: Dir = { yaw: 0, pitch: 0 };
  /** How many glances away have begun (a measurement reads it). */
  glances = 0;

  private readonly out: LifeOut = {
    breath: 0,
    chestBreath: 0,
    clavBreath: 0,
    headBreath: 0,
    spineSway: 0,
    pelvis: { side: 0, fwd: 0, up: 0, roll: 0, yaw: 0, pitch: 0 },
    hipRoll: 0,
    chestPitch: 0,
    headPitch: 0,
    headRoll: 0,
    head: { yaw: 0, pitch: 0 },
    chestYaw: 0,
    eyes: { yaw: 0, pitch: 0 },
    target: 'person',
  };

  /**
   * @param seed The seed of every choice made here.
   */
  constructor(seed = 1) {
    this.rnd = seededRandom(seed);
    for (let k = 0; k < 1 + LIFE.swayFwd.length + LIFE.swaySide.length; k++)
      this.phase.push(this.rnd() * Math.PI * 2);
    // The first glance is a little way off, not on the first frame; the first variation at once.
    this.nextGlanceAt = this.pick(LIFE.glanceEvery.idle);
    this.walkGlanceAt = this.pick(LIFE.walkGlanceEvery);
  }

  private pick(r: readonly [number, number]): number {
    return r[0] + this.rnd() * (r[1] - r[0]);
  }

  /**
   * Seconds on the model's own clock.
   *
   * @returns Seconds stepped so far.
   */
  get time(): number {
    return this.t;
  }

  /**
   * Advance by one frame.
   *
   * @param i This frame's inputs.
   * @returns The outputs, reused in place.
   */
  step(i: LifeIn): LifeOut {
    const dt = clamp(i.dt, 0, 0.1);
    const S = i.shares;
    const g = clamp(S.liveliness, 0, 1.5);
    const o = this.out;
    this.t += dt;
    if (i.state !== this.was) {
      if (i.state === 'thinking') {
        this.thinkSide = this.rnd() < 0.5 ? -1 : 1;
        this.thinkOffset = {
          yaw: this.thinkSide * this.pick(LIFE.thinkYaw),
          pitch: this.pick(LIFE.thinkPitch),
        };
      }
      if (i.state === 'listening') this.nodNext = this.t + this.pick(LIFE.listenNodFirst);
      // A new state: its glances start a fresh wait of its own length.
      this.nextGlanceAt = this.t + this.glanceWait(i.state, S, g);
      this.was = i.state;
    }
    const clipK = clamp(i.clip, 0, 1);
    const headK = g * (1 - 0.65 * clipK);
    const bodyK = g * (1 - clipK);

    // ---- the breath: always, at the level's gain (a walk still breathes)
    const b = LIFE.breath;
    const w = 2 * Math.PI;
    const br = (x: number): number => Math.sin(x) + 0.25 * Math.sin(2 * x);
    const bt = w * b.hz * this.t + this.phase[0];
    o.breath = br(bt) * g;
    // The studio turns the spine's two joints about the character's right axis by
    // -chestDeg/2 each (the chest opens back on the inhale), the head by +headDeg a little
    // behind; here + pitch is up (a turn of -pitch about the right axis), hence the signs.
    o.chestBreath = b.chestDeg * 0.5 * br(bt) * g;
    o.clavBreath = b.clavDeg * br(bt) * g;
    o.headBreath = -b.headDeg * br(bt + 1.2) * g;
    o.spineSway =
      b.swayDeg *
      (Math.sin(w * b.swayHz * this.t) + 0.4 * Math.sin(w * 0.13 * this.t + 0.7)) *
      bodyK;

    // ---- the idle's variation and the shift of weight, every few seconds
    if (this.t >= this.nextVary) {
      const calm = i.state === 'idle' ? 1 : 0.4;
      const r = (): number => (this.rnd() * 2 - 1) * calm;
      this.varyTo = {
        headRoll: r() * LIFE.varyHeadRoll,
        hipRoll: r() * LIFE.varyHipRoll,
        chest: r() * LIFE.varyChest,
      };
      const to = this.rnd() * 2 - 1;
      this.shiftTo =
        Math.sign(to || 1) *
        (LIFE.shiftMm[0] + Math.abs(to) * (LIFE.shiftMm[1] - LIFE.shiftMm[0])) *
        calm;
      this.nextVary = this.t + this.pick(LIFE.varyEvery) / Math.max(0.5, g || 1);
    }
    this.vary.headRoll = ease(this.vary.headRoll, this.varyTo.headRoll, dt, LIFE.tauVary);
    this.vary.hipRoll = ease(this.vary.hipRoll, this.varyTo.hipRoll, dt, LIFE.tauVary);
    this.vary.chest = ease(this.vary.chest, this.varyTo.chest, dt, LIFE.tauVary);

    // ---- the postures of the conversation
    let pitch = 0;
    let roll = 0;
    let lean = 0;
    if (i.state === 'listening') {
      roll += LIFE.listenSoftRoll;
      if (!this.nod && this.t >= this.nodNext) {
        this.nod = {
          at: this.t,
          seconds: this.pick(LIFE.listenNodS),
          deg: this.pick(LIFE.listenNodDeg),
        };
        this.nodNext = this.t + this.nod.seconds + this.pick(LIFE.listenNodEvery);
      }
    } else if (i.state === 'thinking') roll += LIFE.thinkSoftRoll * this.thinkSide;
    if (this.nod) {
      const u = (this.t - this.nod.at) / this.nod.seconds;
      if (u >= 1) this.nod = null;
      else pitch -= this.nod.deg * Math.sin(Math.PI * u) ** 2;
    }
    // Emphasis: the loudness against its own running average dips the head on the stresses.
    const heard = clamp(i.voice, 0, 1);
    this.fast = ease(this.fast, heard, dt, 0.06);
    this.slow = ease(this.slow, heard, dt, 0.6);
    const stress = i.state === 'speaking' ? clamp((this.fast - this.slow) * 5, -0.4, 1) : 0;
    // (as much as the character's Liveliness and the reply's energy of the moment say: the studio's `talkK`)
    const talkK = clamp(i.head ?? 1, 0, 2);
    pitch -= LIFE.nod * stress * talkK;
    lean += 0.5 * Math.max(0, stress) * talkK;

    // ---- standing on two legs: the shift and the sway, as the pelvis' travel and turn
    const P = o.pelvis;
    const sh = springTo(this.shift, this.shiftTo, dt, LIFE.shiftHalfLifeS) * bodyK;
    let fwd = 0;
    let side = 0;
    LIFE.swayFwd.forEach(([hz, mm], k) => {
      fwd += mm * Math.sin(w * hz * this.t + this.phase[1 + k]);
    });
    LIFE.swaySide.forEach(([hz, mm], k) => {
      side += mm * Math.sin(w * hz * this.t + this.phase[1 + LIFE.swayFwd.length + k]);
    });
    fwd *= bodyK;
    side *= bodyK;
    const full = sh / LIFE.shiftMm[1];
    P.side = sh + side;
    P.fwd = fwd;
    P.up = -Math.abs(full) * LIFE.shiftDropMm;
    P.roll = full * LIFE.shiftRoll - side * LIFE.swayLeanDegPerMm;
    P.yaw = full * LIFE.shiftYaw;
    P.pitch = fwd * LIFE.swayLeanDegPerMm;

    this.headPitchNow = ease(this.headPitchNow, pitch * headK, dt, LIFE.tauHead);
    o.headPitch = this.headPitchNow;
    o.headRoll = springTo(
      this.headRollS,
      (roll + this.vary.headRoll) * headK,
      dt,
      halfLifeOfTau(LIFE.tauHead),
    );
    o.chestPitch = springTo(
      this.chestPitchS,
      (lean + this.vary.chest) * bodyK,
      dt,
      halfLifeOfTau(LIFE.tauBody),
    );
    o.hipRoll = springTo(this.hipRollS, this.vary.hipRoll * bodyK, dt, halfLifeOfTau(LIFE.tauBody));

    // ---- where the character looks
    this.look(i, dt, g, clipK);
    return o;
  }

  /**
   * How long the next glance away waits, by the state, the setting and the liveliness.
   *
   * @param state The state.
   * @param S The shares.
   * @param g The liveliness.
   * @returns Seconds.
   */
  private glanceWait(state: LifeState, S: LookShares, g: number): number {
    const often = Math.max(0.5, g || 1);
    return (this.pick(LIFE.glanceEvery[state]) * S.lookUp.awayCool) / often;
  }

  /**
   * The look this frame: the target, then the head's, the body's and the eyes' shares of it.
   *
   * @param i The inputs.
   * @param dt Seconds.
   * @param g The liveliness.
   * @param clipK How much a clip has the body.
   */
  private look(i: LifeIn, dt: number, g: number, clipK: number): void {
    const o = this.out;
    const S = i.shares;
    const A = LIFE;
    const person = i.look;
    // The glance under way ends when its hold is over, and the next wait begins.
    if (this.glance && this.t >= this.glance.until) {
      this.glance = null;
      this.nextGlanceAt = this.t + this.glanceWait(i.state, S, g);
    }
    if (this.walkGlanceUntil >= 0 && this.t >= this.walkGlanceUntil) {
      this.walkGlanceUntil = -1;
      this.walkGlanceAt =
        this.t + (this.pick(A.walkGlanceEvery) * S.lookUp.atCool) / Math.max(0.5, g || 1);
    }
    let want: Dir | null;
    let target: LifeOut['target'];
    if (g <= 0 || person === null) {
      // The life is off, or nothing to look at: the gaze rests where the face points.
      this.glance = null;
      want = person;
      target = person ? 'person' : 'none';
    } else if (i.walking) {
      // Walking: ahead, with a glance back at the person every few seconds.
      if (this.walkGlanceUntil < 0 && this.t >= this.walkGlanceAt) {
        this.walkGlanceUntil = this.t + this.pick(A.walkGlanceHoldS) * S.lookUp.atHold;
      }
      if (this.walkGlanceUntil >= 0) {
        want = person;
        target = 'person';
      } else {
        want = A.ahead;
        target = 'ahead';
      }
    } else if (i.state === 'thinking') {
      want = {
        yaw: person.yaw + this.thinkOffset.yaw,
        pitch: person.pitch + this.thinkOffset.pitch,
      };
      target = 'away';
    } else {
      if (
        this.glance === null &&
        this.target === 'person' &&
        this.t - this.personSince >= A.restBeforeGlanceS &&
        this.t >= this.nextGlanceAt
      ) {
        // A glance away: off to one side of the person, held for a moment.
        this.glance = {
          until: this.t + this.pick(A.glanceHoldS) * S.lookUp.awayHold,
          offset: {
            yaw: (this.rnd() < 0.5 ? -1 : 1) * this.pick(A.glanceYaw),
            pitch: this.pick(A.glancePitch),
          },
        };
        this.glances += 1;
      }
      if (this.glance) {
        want = {
          yaw: person.yaw + this.glance.offset.yaw,
          pitch: person.pitch + this.glance.offset.pitch,
        };
        target = 'away';
      } else {
        want = person;
        target = 'person';
      }
    }
    if (target !== this.target) {
      this.target = target;
      if (target === 'person') this.personSince = this.t;
    }
    o.target = target;
    const gazeYaw = want
      ? clamp(want.yaw, -(A.headYawMax + A.eyeYawMax), A.headYawMax + A.eyeYawMax)
      : 0;
    const gazePitch = want
      ? clamp(want.pitch, -(A.headPitchMax + A.eyePitchDown), A.headPitchMax + A.eyePitchUp)
      : 0;
    // The head: its share, plus whatever the eyes could not reach; less while a clip has the body.
    const share = S.head * g * (1 - 0.65 * clipK);
    let hy = gazeYaw * share;
    // The head carries the built-in tilt correction. Share the look relative to level.
    const restPitch = want ? (i.restPitch ?? 0) : 0;
    let hp = restPitch === 0 ? gazePitch * share : restPitch + (gazePitch - restPitch) * share;
    hy += Math.sign(gazeYaw - hy) * Math.max(0, Math.abs(gazeYaw - hy) - A.eyeYawMax);
    const over = gazePitch - hp;
    hp +=
      over > A.eyePitchUp
        ? over - A.eyePitchUp
        : over < -A.eyePitchDown
          ? over + A.eyePitchDown
          : 0;
    // The body: its share of the look's turn to the side, slower than the head, none under a clip.
    const chestTo = clamp(gazeYaw * S.body * g * (1 - clipK), -A.bodyYawMax, A.bodyYawMax);
    const chest = springTo(this.chestYawS, chestTo, dt, halfLifeOfTau(A.chestTauS));
    let headYaw: number;
    let headPitch: number;
    if (S.head <= 0) {
      // The head switched off: it never turns by itself, only where the body takes it.
      headYaw = this.headYawS.x = chest;
      headPitch = this.headPitchS.x = 0;
      this.headYawS.v = this.headPitchS.v = 0;
    } else {
      headYaw = springTo(
        this.headYawS,
        clamp(hy, -A.headYawMax, A.headYawMax),
        dt,
        halfLifeOfTau(A.headTauS),
      );
      headPitch = springTo(
        this.headPitchS,
        clamp(hp, -A.headPitchMax, A.headPitchMax),
        dt,
        halfLifeOfTau(A.headTauS),
      );
    }
    o.chestYaw = chest;
    o.head.yaw = headYaw - chest;
    o.head.pitch = headPitch;
    // The eyes: what is left, from where the head IS; the setting's Eyes take their share of it.
    o.eyes.yaw = clamp((gazeYaw - headYaw) * S.eyes, -A.eyeYawMax, A.eyeYawMax);
    o.eyes.pitch = clamp((gazePitch - headPitch) * S.eyes, -A.eyePitchDown, A.eyePitchUp);
  }
}
