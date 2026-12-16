/**
 * The driving layer on a machine of a made world: the world module's motorbike (or monowheel)
 * does the wheels, the springs, the brakes and the lean; this adds the arcade layer a racing game
 * asks for on top of the physics, per machine: a speed governor and launch thrust (each machine's
 * own top speed and 0 to 20 m/s), the kinematic bicycle's steering (a steer angle that shrinks
 * with speed, the turn rate the speed over the wheelbase times its tangent, held to the grip's
 * sideways limit), a person's turn that grows the longer it is held, sideways grip by surface
 * (and oil, and a controlled slide on brake plus steer), the carve, a hand back upright at low
 * speed, the bars following the turn, a machine levelled in the air, a riderless machine
 * scraping to a stop, and two ridden machines kept apart. All of it is velocity the physics then
 * integrates; nothing is placed by hand.
 *
 * Moved from Roadkill Unhinged's `bikes.ts` as it plays (tuned so a fast machine still turns, and the
 * longer the turn is held the sharper it gets); its measurement
 * switches (the turn as before each change) and the extreme turn, off since the bicycle came, are
 * not carried.
 */
import { BODY_STRIDE, type PhysicsWorld } from '@gameable/physics-jolt';
import { Quaternion, Vector3 } from '@gameable/physics-jolt/ragdoll-math';
import type { WorldThing } from '@gameable/sdk';

/** What the layer asks of the world's vehicle: `engine.get('world')` is one. */
export interface DriveWorld {
  /** The rider's wish to the vehicle's own controller. */
  drive(thing: WorldThing, throttle: number, right: number, brake?: number): boolean;
  /** Hold the machine upright (a rider on it) or let it fall. */
  balance(thing: WorldThing, on: boolean): boolean;
  /** The vehicle's own speed, metres a second. */
  speedOf(thing: WorldThing): number;
}

/** A machine's handling: the numbers that make one machine ride unlike another. */
export interface MachineHandling {
  /** Unboosted top speed, metres a second. */
  topSpeed: number;
  /** Seconds from rest to 20 m/s on flat ground (a target the launch meets). */
  zeroTo20: number;
  /** Yaw rate at full steer at low speed, radians a second: each machine's own quickness against 1.7. */
  turnLow: number;
  /** Yaw rate at full steer at top speed, radians a second. */
  turnHigh: number;
  /** How quickly sideways slip is taken out, per second (grip). */
  grip: number;
  /** Grip kept while braking hard and steering (a controlled slide), share. */
  slideGrip: number;
}

/** The collision layers the layer reads. */
export interface DriveLayers {
  /** What the ground probe hits: the level's still shapes. */
  readonly ground: number;
}

/** What the layer asks of the physics: a page's whole physics world, or the authority's (`gameable/world/server`). */
export type DrivePhysics = Pick<
  PhysicsWorld,
  'readBodyPose' | 'readBodies' | 'raycast' | 'setVelocity' | 'setTransform'
>;

const UP = new Vector3(0, 1, 0);
const _q = new Quaternion();
const _v = new Vector3();
const _w = new Vector3();
const pose = new Float32Array(7);

/**
 * The turning: the sideways slip is taken out `grip` times as hard as each machine's own figure
 * so the line follows the nose, and turned toward the nose rather than scrubbed away (all but
 * `scrub` of it). The physics step takes back part of an asked turn (0.66 rad/s of 1.5 at 22 m/s),
 * so what it takes back is made up (`makeUp`, an integral). `response` is how quickly the turn
 * asked is answered. Each machine takes its own share (its low-speed turn rate against 1.7);
 * `strength` scales the whole of it. `low` and `lateral` are the turn's figures a game's bots take
 * their corners by (`low` radians a second at full steer until the sideways pull reaches `lateral`
 * metres a second each second).
 */
export const TURNING = {
  strength: 1,
  low: 2.6,
  lateral: 33,
  grip: 1.8,
  response: 20,
  makeUp: 8,
  scrub: 0.25,
  carve: { throttle: 0.04, coasting: 0.1, impact: 0.6 },
};

/**
 * The steering every racing game uses: the kinematic bicycle. The stick (or a key's ramp) asks a
 * steer angle; the most it allows shrinks with speed (`angle`: degrees at each speed, m/s,
 * between them a straight line); the angle eases in and back over `ease` seconds; the turn rate
 * is the speed over the wheelbase times the angle's tangent, held to the grip's sideways limit
 * (`lateral` m/s/s, times the machine's own share): so at a crawl full stick is a tight slow
 * circle, never a snap, and at speed the machine still turns, in a wide arc. Each machine's
 * wheelbase is `wheelbase` metres scaled by its own quickness.
 */
export const STEERING = {
  wheelbase: 1.45,
  angle: [
    [0, 35],
    [10, 25],
    [20, 12],
    [30, 7],
    [45, 5],
  ] as [number, number][],
  ease: 0.06,
  lateral: 18,
  /** At a standstill (under 0.8 m/s) it is walked round at the turn rate of this speed, m/s. */
  crawl: 0.8,
};

/**
 * A person's turn grows the longer it is held. The turn's sideways pull starts at `start` metres
 * a second each second the moment the steer is held one way and grows by `grow` each second it
 * is held, at every speed, until the bars are at their full lock for the speed; let go (under
 * `held` of the steer) or turned the other way, it is back to `start` at once. What ends it is
 * the tyres, not the steer: past `grip` metres a second each second of sideways pull (less on
 * loose ground and oil) they slide, the rider is seen to slip as it runs on (`edge` under
 * `warnAt`), and a slide held for `slide` seconds (less the further past the grip it is) lays the
 * machine down (`edge` 0); out of it the grip comes back over `back` seconds.
 */
export const HOLD_TURN = {
  start: 18,
  grow: 16,
  held: 0.25,
  grip: 46,
  slide: 1.4,
  back: 1.2,
  warnAt: 0.45,
};

/**
 * The bars follow the turn the machine is making: the front wheel, and so the bars and the
 * rider's hands on their grips, are turned to the angle a machine of its length needs for the
 * turn it is making at its speed (at a crawl, the steer angle its turn uses), at most its full
 * lock, eased over `ease` seconds. A machine with no steered wheel (a monowheel) is turned by the
 * steer itself.
 */
export const BARS = { ease: 0.2 };

/**
 * How a person's two-wheeler is held to its turn's lean: it is drawn toward that lean at
 * `turning` (radians a second for each radian off) while steered, `letGo` once the steer is back
 * in the middle, through `firm` (how much of the difference a second).
 */
export const UPRIGHT = { turning: 3, letGo: 9, firm: 12 };

/** Backing up (the brake held from a stop) goes no faster than this, metres a second. */
const REVERSE_MOST = 3;

/** How fast a machine lying on its side slows as it scrapes along, m/s each second (about half a g). */
const RIDERLESS_SCRAPE = 5.4;

/**
 * The stick's full steer angle at a speed, radians (`STEERING.angle`).
 *
 * @param speed Metres a second.
 * @returns Radians.
 *
 * @example
 * ```ts
 * import { steerAngleAt } from 'gameable/world';
 *
 * console.log(((steerAngleAt(0) * 180) / Math.PI).toFixed(0)); // '35'
 * ```
 */
export function steerAngleAt(speed: number): number {
  const a = STEERING.angle;
  const v = Math.abs(speed);
  const first = a[0];
  const last = a[a.length - 1];
  if (v <= first[0]) return (first[1] * Math.PI) / 180;
  for (let i = 1; i < a.length; i += 1) {
    const here = a[i];
    const before = a[i - 1];
    if (v <= here[0]) {
      const f = (v - before[0]) / (here[0] - before[0]);
      return ((before[1] + (here[1] - before[1]) * f) * Math.PI) / 180;
    }
  }
  return (last[1] * Math.PI) / 180;
}

/** Every moving body's row as the physics gives them (`readBodies`), shared by the machines. */
let motionRows = new Float32Array(BODY_STRIDE * 128);
/** The physics' rows for keeping machines apart (`MachineDrive.keepApart`). */
let apartRows = new Float32Array(BODY_STRIDE * 128);

/**
 * The row of a body in `apartRows` (its first float), or -1.
 *
 * @param body The body's id.
 * @param n How many rows were read.
 * @returns The offset, or -1.
 */
function rowOf(body: number, n: number): number {
  for (let i = 0; i < n; i += 1) if (apartRows[i * BODY_STRIDE] === body) return i * BODY_STRIDE;
  return -1;
}

/** What the outline test is given of a machine. */
interface Outline {
  readonly pos: Vector3;
  readonly heading: number;
  readonly size: readonly number[];
}

/**
 * Whether two machines' outlines on the ground (drawn width across, length along their heading)
 * overlap, and if so the least way out: the unit direction from the first toward the second and
 * how far (the separating-axis test on the four sides' directions).
 *
 * @param a The first machine.
 * @param b The second machine.
 * @returns The way apart, or null.
 */
export function outlineOverlap(
  a: Outline,
  b: Outline,
): { nx: number; nz: number; depth: number } | null {
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const axes: [number, number][] = [];
  for (const h of [a.heading, b.heading]) {
    axes.push([Math.sin(h), Math.cos(h)], [Math.cos(h), -Math.sin(h)]);
  }
  const extent = (m: Outline, ax: number, az: number): number => {
    const fx = Math.sin(m.heading);
    const fz = Math.cos(m.heading);
    const halfL = (m.size[2] ?? 2) / 2;
    const halfW = (m.size[0] ?? 1) / 2;
    return Math.abs(fx * ax + fz * az) * halfL + Math.abs(fz * ax - fx * az) * halfW;
  };
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  for (const [ax, az] of axes) {
    const d = dx * ax + dz * az;
    const over = extent(a, ax, az) + extent(b, ax, az) - Math.abs(d);
    if (over <= 0) return null;
    if (over < best) {
      best = over;
      const s = d >= 0 ? 1 : -1;
      bx = ax * s;
      bz = az * s;
    }
  }
  return { nx: bx, nz: bz, depth: best };
}

/** The motion a machine's owner's page reports (online: the host does not step it). */
export interface ExternalMotion {
  vel: Vector3;
  angVel: Vector3;
  jolt: Vector3 | null;
}

/**
 * One machine's driving layer. Make one per machine of the world that a rider drives, set what
 * the game knows each step (`throttle`, `steer`, `brake`, `surface`, `ridden`, the deadlines of a
 * boost, of oil, of a power cut), then each physics step: `readMotion` once for all machines,
 * `read`, `probe`, `drive`; after every machine is driven, `keepApart`. What it reads of the
 * machine (`pos`, `vel`, `forward`, `speed`, `jolt` ...) is the game's to read.
 * `H` is the handling record a game keeps on each machine: at least {@link MachineHandling}, and whatever
 * else its own rules read (a width, a measured limit for its bots).
 */
export class MachineDrive<H extends MachineHandling = MachineHandling> {
  readonly thing: WorldThing;
  readonly body: number;
  handling: H;
  /** 'motorbike' or 'monowheel'. */
  readonly kind: string;
  /** Kilograms, the body's (the rider has no body while seated). */
  readonly mass: number;
  /** Size: width, height, length. */
  readonly size: [number, number, number];
  readonly #layers: DriveLayers;

  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly vel = new Vector3();
  /** The body's own velocity (its centre of mass) this step, from the physics; see `readMotion`. */
  readonly bodyVel = new Vector3();
  #bodyVelRead = false;
  readonly angVel = new Vector3();
  /** The velocity one step ago (for the impact a step brings). */
  readonly prevVel = new Vector3();
  /** The turn one step ago. */
  readonly prevAngVel = new Vector3();
  readonly prevPos = new Vector3();
  readonly prevQuat = new Quaternion();
  /** The change of velocity the last step brought that the machine's own driving did not. */
  readonly jolt = new Vector3();
  readonly forward = new Vector3(0, 0, 1);
  readonly left = new Vector3(1, 0, 0);
  readonly up = new Vector3(0, 1, 0);
  /** Metres a second along its own front. */
  speed = 0;
  grounded = true;
  /** The height of the ground under it. */
  groundY = 0;
  #read = false;
  /** What the driver asks. */
  throttle = 0;
  steer = 0;
  brake = 0;
  /** Speed gain from a boost (0.25 = +25 %), and until when (seconds of the game's clock). */
  boost = 0;
  boostUntil = 0;
  /** Oil underneath: grip share, until when. */
  gripScale = 1;
  gripUntil = 0;
  /** No power and no grip help, until when. */
  powerOffUntil = 0;
  /** The grip help is off while nobody rides it. */
  ridden = true;
  /** Held upright by its rider (the world's balance), as last told. */
  balanced = true;
  /** Braking from a stop backs up (off on the grid and while frozen). */
  mayReverse = true;
  /** Steps left in which a jolt is the game's own move (placing, righting), not an impact. */
  settle = 0;
  /**
   * A machine moved by its owner's page (online): its motion is what the owner reports, not
   * what the host's position steps say (a correction of a few centimetres would read as a
   * crash), and its jolts are the ones the owner's own physics felt.
   */
  external: ExternalMotion | null = null;
  /** Surface grip under it now (from the level). */
  surface = 1;
  /** Seconds the machine has lain tipped over. */
  tippedFor = 0;
  /** The thrust the launch put in last step (so the impact sum leaves it out). */
  readonly #pushed = new Vector3();
  /** The vehicle's own acceleration along the front, smoothed, metres a second squared. */
  #engineAccel = 0;
  /** All of it (ours too), smoothed. */
  #totalAccel = 0;
  /** The launch's learnt gain, and whether it pushed last step. */
  #gain = 1.6;
  #pushedLast = false;
  /**
   * What the tyres take back of an asked turn, made up: the turn asked is the target plus
   * this, which grows while the machine turns less than asked and lets go when the steering
   * does.
   */
  #yawMakeUp = 0;
  /** The steer angle now (radians, the stick's sign), eased toward the one asked (`STEERING`). */
  #steerAngle = 0;
  /** The speed over the ground this layer left it at last step (for the carve). */
  #setFlat = 0;
  /** A person's machine: its turn grows the longer the steer is held, its lean is held to its turn. */
  playerDriven = false;
  /** The grip left in a slide (1 to 0: at 0 the machine goes down; `HOLD_TURN`). */
  edge = 1;
  /** How long the steer has been held one way, seconds, and which way (`HOLD_TURN`). */
  #heldFor = 0;
  #heldSide = 0;
  /** The wheels' length apart and the front wheel's full lock, radians (the bars follow the turn: `BARS`); 0: no steered wheel. */
  wheelbase = 0;
  steerLock = 0;
  /** The bars' turn now, -1 to 1 of the full lock. */
  #bars = 0;

  /**
   * @param thing The machine, a thing of the world that drives.
   * @param handling Its handling numbers.
   * @param kind 'motorbike' or 'monowheel' (the package's vehicle kind).
   * @param mass Kilograms (the package's vehicle mass).
   * @param layers The collision layers the ground probe reads.
   */
  constructor(thing: WorldThing, handling: H, kind: string, mass: number, layers: DriveLayers) {
    this.thing = thing;
    this.body = thing.body;
    this.handling = handling;
    this.kind = kind;
    this.mass = mass;
    this.size = [thing.size.x, thing.size.y, thing.size.z];
    this.#layers = layers;
  }

  /** The tilt from upright, radians. */
  get tilt(): number {
    return Math.acos(Math.max(-1, Math.min(1, this.up.y)));
  }

  /** Signed lean (positive leaning to its left): its up against the world's, across its own left on the ground. */
  get lean(): number {
    const n = Math.hypot(this.left.x, this.left.z) || 1;
    return Math.asin(
      Math.max(-1, Math.min(1, (this.up.x * this.left.x + this.up.z * this.left.z) / n)),
    );
  }

  /** Heading on the ground, radians (0 = +z). */
  get heading(): number {
    return Math.atan2(this.forward.x, this.forward.z);
  }

  /**
   * Read the physics after a step: where it is, how it moves, and the jolt the step brought.
   *
   * @param physics The physics world.
   * @param dt The step.
   */
  read(physics: DrivePhysics, dt: number): void {
    if (!physics.readBodyPose(this.body, pose, 0)) return;
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.prevVel.copy(this.vel);
    this.prevAngVel.copy(this.angVel);
    this.pos.set(pose[0], pose[1], pose[2]);
    this.quat.set(pose[3], pose[4], pose[5], pose[6]);
    // A move by the game (a placing, a page's correction) is not motion: nothing is read across
    // it (faster than 90 m/s is faster than any machine; while settling, half a metre).
    const jump = this.pos.distanceTo(this.prevPos);
    const teleported =
      this.#read && (jump / Math.max(1e-4, dt) > 90 || (this.settle > 0 && jump > 0.5));
    if (!this.#read || teleported) {
      this.prevPos.copy(this.pos);
      this.prevQuat.copy(this.quat);
      this.#read = true;
    }
    this.vel
      .copy(this.pos)
      .sub(this.prevPos)
      .multiplyScalar(1 / dt);
    _q.copy(this.prevQuat).invert().premultiply(this.quat);
    if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    const s = Math.sqrt(Math.max(0, 1 - _q.w * _q.w));
    const angle = 2 * Math.acos(Math.min(1, _q.w));
    if (s > 1e-6) this.angVel.set(_q.x / s, _q.y / s, _q.z / s).multiplyScalar(angle / dt);
    else this.angVel.set(0, 0, 0);
    this.forward.set(0, 0, 1).applyQuaternion(this.quat);
    this.left.set(1, 0, 0).applyQuaternion(this.quat);
    this.up.set(0, 1, 0).applyQuaternion(this.quat);
    const was = this.speed;
    this.speed = this.vel.dot(this.forward);
    // What the machine's own engine and the road gave along its front last step (our push taken off).
    const ours = this.#pushed.dot(this.forward);
    this.#engineAccel = this.#engineAccel * 0.8 + ((this.speed - was - ours) / dt) * 0.2;
    this.#totalAccel = this.#totalAccel * 0.85 + ((this.speed - was) / dt) * 0.15;
    // The jolt: the change of velocity less gravity and less what the launch pushed.
    this.jolt.copy(this.vel).sub(this.prevVel).sub(this.#pushed);
    this.jolt.y += 9.81 * dt;
    // Moved by its owner's page: its own motion and its own jolts.
    const ext = this.external;
    if (ext !== null) {
      this.vel.copy(ext.vel);
      this.angVel.copy(ext.angVel);
      this.speed = this.vel.dot(this.forward);
      if (ext.jolt !== null) {
        this.jolt.copy(ext.jolt);
        ext.jolt = null;
      } else this.jolt.set(0, 0, 0);
    }
    // Just put somewhere by the game: no jolt from the move itself.
    if (teleported) {
      // The next few steps' change of speed is the move's too (from standing to moving again).
      this.prevVel.copy(this.vel);
      this.jolt.set(0, 0, 0);
      this.settle = Math.max(this.settle, 3);
    }
    if (this.settle > 0) {
      this.settle -= 1;
      this.jolt.set(0, 0, 0);
    }
    this.#pushed.set(0, 0, 0);
  }

  /** Steps in the air now; the last flight's steps; steps since it landed. */
  airSteps = 0;
  lastAirSteps = 0;
  landedSteps = 999;

  /**
   * Two ridden machines never stand inside each other. Each step, after the machines are driven:
   * for every pair whose outlines on the ground (their drawn width and length, which their
   * collision hulls match) overlap, each is moved out along the least overlap, by the other's
   * share of their weight, and their closing speed along it is shared out (they meet and move on
   * together, as the collision would have had them). Pass only machines with their riders on (a
   * riderless machine is not driven, so the physics keeps it apart).
   *
   * @param physics The physics.
   * @param machines The machines.
   * @returns How many pairs were moved apart.
   */
  static keepApart(physics: DrivePhysics, machines: readonly MachineDrive[]): number {
    let moved = 0;
    let n = -1;
    for (let i = 0; i < machines.length; i += 1) {
      for (let j = i + 1; j < machines.length; j += 1) {
        const a = machines[i];
        const b = machines[j];
        // (a machine on its side is left to the physics; a machine leaning into a turn is not)
        if (a.tilt > 1.2 || b.tilt > 1.2) continue;
        if (Math.abs(a.pos.y - b.pos.y) > 1.2) continue;
        const sep = outlineOverlap(a, b);
        if (sep === null) continue;
        // (each moved by the other's share of their weight)
        const total = a.mass + b.mass;
        const da = (sep.depth * b.mass) / total;
        const db = (sep.depth * a.mass) / total;
        a.pos.x -= sep.nx * da;
        a.pos.z -= sep.nz * da;
        b.pos.x += sep.nx * db;
        b.pos.z += sep.nz * db;
        physics.setTransform(
          a.body,
          [a.pos.x, a.pos.y, a.pos.z],
          [a.quat.x, a.quat.y, a.quat.z, a.quat.w],
          false,
        );
        physics.setTransform(
          b.body,
          [b.pos.x, b.pos.y, b.pos.z],
          [b.quat.x, b.quat.y, b.quat.z, b.quat.w],
          false,
        );
        // (their speeds as the drive left them this step, then the closing part shared out)
        if (n < 0) {
          n = physics.readBodies(apartRows);
          if (n * BODY_STRIDE > apartRows.length) {
            apartRows = new Float32Array((n + 128) * BODY_STRIDE);
            n = physics.readBodies(apartRows);
          }
        }
        const ra = rowOf(a.body, n);
        const rb = rowOf(b.body, n);
        if (ra >= 0 && rb >= 0) {
          const va = [apartRows[ra + 8] ?? 0, apartRows[ra + 9] ?? 0, apartRows[ra + 10] ?? 0];
          const vb = [apartRows[rb + 8] ?? 0, apartRows[rb + 9] ?? 0, apartRows[rb + 10] ?? 0];
          const closing =
            ((vb[0] ?? 0) - (va[0] ?? 0)) * sep.nx + ((vb[2] ?? 0) - (va[2] ?? 0)) * sep.nz;
          if (closing < 0) {
            const ka = (closing * b.mass) / total;
            const kb = (closing * a.mass) / total;
            physics.setVelocity(
              a.body,
              [(va[0] ?? 0) + sep.nx * ka, va[1] ?? 0, (va[2] ?? 0) + sep.nz * ka],
              [apartRows[ra + 11] ?? 0, apartRows[ra + 12] ?? 0, apartRows[ra + 13] ?? 0],
            );
            physics.setVelocity(
              b.body,
              [(vb[0] ?? 0) - sep.nx * kb, vb[1] ?? 0, (vb[2] ?? 0) - sep.nz * kb],
              [apartRows[rb + 11] ?? 0, apartRows[rb + 12] ?? 0, apartRows[rb + 13] ?? 0],
            );
          }
        }
        moved += 1;
      }
    }
    return moved;
  }

  /**
   * Each machine's own velocity this step, from one read of every moving body (call before
   * `read`): what the layer writes is a change made on the body's own motion (its centre of
   * mass), not the motion read from its pose, which moves with the body's origin.
   *
   * @param physics The physics.
   * @param machines The machines.
   */
  static readMotion(physics: DrivePhysics, machines: readonly MachineDrive[]): void {
    for (const b of machines) b.#bodyVelRead = false;
    let n = physics.readBodies(motionRows);
    if (n * BODY_STRIDE > motionRows.length) {
      motionRows = new Float32Array((n + 128) * BODY_STRIDE);
      n = physics.readBodies(motionRows);
    }
    for (let i = 0; i < n; i += 1) {
      const o = i * BODY_STRIDE;
      const id = motionRows[o];
      for (const b of machines) {
        if (b.body !== id) continue;
        b.bodyVel.set(motionRows[o + 8] ?? 0, motionRows[o + 9] ?? 0, motionRows[o + 10] ?? 0);
        b.#bodyVelRead = true;
      }
    }
  }

  /**
   * The linear velocity to write for one the game wants: the change from what was read, made on
   * the body's own motion (`readMotion`).
   *
   * @param x Metres a second.
   * @param y Metres a second.
   * @param z Metres a second.
   * @returns What the physics is given.
   */
  #write(x: number, y: number, z: number): [number, number, number] {
    if (!this.#bodyVelRead) return [x, y, z];
    return [
      this.bodyVel.x + x - this.vel.x,
      this.bodyVel.y + y - this.vel.y,
      this.bodyVel.z + z - this.vel.z,
    ];
  }

  /**
   * Is the ground under it, and what height.
   *
   * @param physics The physics.
   */
  probe(physics: DrivePhysics): void {
    const hit = physics.raycast(
      [this.pos.x, this.pos.y + 0.5, this.pos.z],
      [0, -1, 0],
      3,
      this.#layers.ground,
    );
    if (hit === null) this.grounded = false;
    else {
      this.groundY = hit.py;
      this.grounded = this.pos.y - this.size[1] / 2 - hit.py < 0.35;
    }
    if (!this.grounded) {
      this.airSteps += 1;
      this.landedSteps = 999;
    } else if (this.airSteps > 0) {
      this.lastAirSteps = this.airSteps;
      this.airSteps = 0;
      this.landedSteps = 0;
    } else this.landedSteps = Math.min(999, this.landedSteps + 1);
  }

  /**
   * Drive one step: the wishes to the vehicle, the arcade layer as velocity.
   *
   * @param world The world service.
   * @param physics The physics.
   * @param dt The step.
   * @param now Seconds of the game's clock (the deadlines of a boost, of oil, of a power cut).
   */
  drive(world: DriveWorld, physics: DrivePhysics, dt: number, now: number): void {
    const h = this.handling;
    const powered = now >= this.powerOffUntil;
    const boost = now < this.boostUntil ? this.boost : 0;
    const top = h.topSpeed * (1 + boost);
    const speed = this.speed;
    const sliding = this.brake > 0.5 && Math.abs(this.steer) > 0.4 && speed > 8;
    // Reverse: braking from (nearly) stopped backs up slowly.
    let throttle = powered ? this.throttle : 0;
    let brake = this.brake;
    if (
      this.mayReverse &&
      brake > 0.5 &&
      speed < 0.8 &&
      Math.abs(this.steer) < 0.95 &&
      this.throttle <= 0
    ) {
      // (at a walking pace at most)
      throttle = speed > -REVERSE_MOST ? -0.5 : 0;
      brake = speed > -REVERSE_MOST - 0.5 ? 0 : 0.4;
    }
    // The vehicle's own engine drives the wheels (so they turn with the ground); the launch
    // below only makes up what it lacks against this machine's target.
    // (the bars follow the turn it is making, eased: BARS)
    let wheel = this.steer;
    if (this.steerLock > 0 && this.wheelbase > 0) {
      const ground = Math.hypot(this.vel.x, this.vel.z);
      const angle =
        ground > 0.8
          ? -Math.atan((this.angVel.y * this.wheelbase) / ground) * Math.sign(speed || 1)
          : this.#steerAngle;
      const want = Math.max(-1, Math.min(1, angle / this.steerLock));
      this.#bars += (want - this.#bars) * Math.min(1, dt / BARS.ease);
      wheel = this.#bars;
    }
    world.drive(this.thing, speed < top ? throttle : 0, wheel, sliding ? brake * 0.5 : brake);
    if (!this.grounded || !this.ridden) {
      this.#setFlat = 0;
      // In the air with its rider: brought level (the rider's own balance in a jump), so it lands
      // on both wheels.
      if (this.ridden && !this.grounded && this.pos.y - this.groundY > 0.6) {
        _q.setFromUnitVectors(this.up, UP);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
        const s = Math.sqrt(Math.max(1e-9, 1 - _q.w * _q.w));
        const yaw = this.angVel.y;
        const k = Math.min(1, dt * 6);
        const wx = this.angVel.x + ((_q.x / s) * angle * 4 - this.angVel.x) * k;
        const wz = this.angVel.z + ((_q.z / s) * angle * 4 - this.angVel.z) * k;
        physics.setVelocity(this.body, this.#write(this.vel.x, this.vel.y, this.vel.z), [
          wx,
          yaw,
          wz,
        ]);
        this.#pushed.set(0, 0, 0);
        return;
      }
      this.tippedFor = this.tilt > 1.2 ? this.tippedFor + dt : 0;
      // A machine down on its side scrapes along the ground: metal and plastic on grass or
      // stone stop it at about half a g (the body's own contact is tuned for rolling on wheels,
      // so a lying machine would otherwise slide on for tens of metres).
      if (!this.ridden && this.tilt > 1.0 && this.pos.y - this.groundY < 0.9) {
        const hv = Math.hypot(this.vel.x, this.vel.z);
        if (hv > 0.2) {
          const k = Math.max(0, hv - RIDERLESS_SCRAPE * dt) / hv;
          physics.setVelocity(this.body, this.#write(this.vel.x * k, this.vel.y, this.vel.z * k), [
            this.angVel.x * 0.98,
            this.angVel.y * 0.98,
            this.angVel.z * 0.98,
          ]);
        }
      }
      return;
    }
    this.tippedFor = this.tilt > 1.2 ? this.tippedFor + dt : 0;
    const v = _v.copy(this.vel);
    const w = _w.copy(this.angVel);
    // Launch: each machine's 0-20 time, fading to nothing at its top speed; what the engine gave
    // last step (measured) is taken off, so the two together make the target.
    if (throttle > 0 && speed < top) {
      const target =
        (20 / h.zeroTo20) * Math.max(0, 1 - (Math.max(0, speed) / top) ** 2.2) * throttle;
      const engineGave = Math.max(0, this.#engineAccel);
      // The tyres and the vehicle's own controller take some of the push back: a gain learnt
      // while launching makes the total meet the target (held between 1 and 4).
      if (speed > 1 && speed < top * 0.85 && this.#pushedLast) {
        this.#gain = Math.max(1, Math.min(4, this.#gain + (target - this.#totalAccel) * 0.08 * dt));
      }
      const accel = Math.max(0, target - engineGave) * this.#gain;
      this.#pushedLast = accel > 0;
      const fx = this.forward.x;
      const fz = this.forward.z;
      const n = Math.hypot(fx, fz) || 1;
      v.x += (fx / n) * accel * dt;
      v.z += (fz / n) * accel * dt;
    } else if (speed > top + 0.5) {
      // Over the top speed (a boost ending): ease back down.
      const k = Math.min(1, dt * 0.8);
      v.x -= this.forward.x * (speed - top) * k;
      v.z -= this.forward.z * (speed - top) * k;
    }
    // Sideways grip: slip is taken out at the machine's own rate, less on gravel, oil and in a slide.
    const oil = now < this.gripUntil ? this.gripScale : 1;
    const grip =
      h.grip *
      TURNING.grip *
      this.surface *
      oil *
      (sliding ? h.slideGrip : 1) *
      (powered ? 1 : 0.35);
    const lx = this.left.x;
    const lz = this.left.z;
    const ln = Math.hypot(lx, lz) || 1;
    const lat = (v.x * lx + v.z * lz) / ln;
    const keep = Math.exp(-grip * dt);
    // (turned, not scrubbed away: the slip taken out goes round toward the nose, less a share
    // lost to the tyres)
    const flat0 = Math.hypot(v.x, v.z);
    v.x -= (lx / ln) * lat * (1 - keep);
    v.z -= (lz / ln) * lat * (1 - keep);
    const flat1 = Math.hypot(v.x, v.z);
    if (flat1 > 0.5 && flat0 > flat1) {
      const back = (flat1 + (flat0 - flat1) * (1 - TURNING.scrub)) / flat1;
      v.x *= back;
      v.z *= back;
    }
    // The carve: in a turn, what the tyres take off the speed in the physics step is given back
    // down to a small loss a second (a share: TURNING.carve, more coasting), never after an
    // impact (more than `impact` m/s gone in one step).
    if (Math.abs(this.steer) > 0.3 && powered && this.#setFlat > 1) {
      const flatNow = Math.hypot(this.vel.x, this.vel.z);
      const lost = this.#setFlat - flatNow;
      if (lost > 0 && lost < TURNING.carve.impact) {
        const loss = throttle > 0 ? TURNING.carve.throttle : TURNING.carve.coasting;
        const floor = this.#setFlat * (1 - loss * dt);
        const flat = Math.hypot(v.x, v.z);
        if (flat > 0.5 && flat < floor) {
          v.x *= floor / flat;
          v.z *= floor / flat;
        }
      }
    }
    // The turn: the kinematic bicycle (STEERING): the steer angle the stick asks, shrinking with
    // speed and eased in and back; the turn rate the speed over the wheelbase times its tangent,
    // held to the grip's sideways limit; a person's by how long the steer is held (HOLD_TURN).
    const ground = Math.hypot(v.x, v.z);
    const share = (h.turnLow / 1.7) * TURNING.strength;
    if (ground > 0.8) {
      const wheelbase = STEERING.wheelbase / share;
      const asked = this.steer * steerAngleAt(ground);
      // (eased in over `ease`, back toward the middle twice as fast: let go, the turn stops)
      const outward =
        Math.sign(asked) === Math.sign(this.#steerAngle) &&
        Math.abs(asked) > Math.abs(this.#steerAngle);
      this.#steerAngle +=
        (asked - this.#steerAngle) *
        Math.min(1, dt / Math.max(0.01, outward ? STEERING.ease : STEERING.ease / 2));
      let rate = (ground / wheelbase) * Math.tan(Math.abs(this.#steerAngle));
      // (each machine's grip by the square root of its quickness, never above 1)
      const held = (STEERING.lateral * Math.min(1, Math.sqrt(share))) / Math.max(1, ground);
      if (this.playerDriven) {
        // A person's machine turns by how far the steer is over and by how long it has been held:
        // the most it turns at this speed is the bicycle's full lock, held to a sideways pull that
        // grows from `start` the longer the steer is held one way.
        const side = Math.abs(this.steer) >= HOLD_TURN.held ? Math.sign(this.steer) : 0;
        if (side !== 0 && side === this.#heldSide) this.#heldFor += dt;
        else this.#heldFor = 0;
        this.#heldSide = side;
        const pull =
          (HOLD_TURN.start + HOLD_TURN.grow * this.#heldFor) * Math.min(1, Math.sqrt(share));
        const full = Math.min(
          (ground / wheelbase) * Math.tan(steerAngleAt(ground)),
          pull / Math.max(1, ground),
        );
        rate =
          full * Math.min(1, Math.abs(this.#steerAngle) / Math.max(1e-3, steerAngleAt(ground)));
      } else rate = Math.min(rate, held);
      if (sliding) rate *= 1.3;
      const target =
        -Math.sign(this.#steerAngle) * rate * Math.sign(speed || 1) * (oil < 1 ? 0.6 : 1);
      const yawNow = w.dot(UP);
      // (the make-up: what the physics step takes back of an asked turn, integrated while steering)
      if (Math.abs(this.steer) > 0.05) {
        this.#yawMakeUp += (target - yawNow) * TURNING.makeUp * dt;
        const most = Math.abs(target) * 2;
        this.#yawMakeUp = Math.max(-most, Math.min(most, this.#yawMakeUp));
      } else this.#yawMakeUp *= Math.max(0, 1 - dt * 25);
      // (the tyres: past what they grip the machine slides, and a slide held lays it down: HOLD_TURN)
      if (this.playerDriven) {
        const grips = HOLD_TURN.grip * this.surface * oil;
        const over = (ground * Math.abs(yawNow)) / Math.max(1, grips) - 1;
        if (over > 0) this.edge = Math.max(0, this.edge - ((1 + 3 * over) / HOLD_TURN.slide) * dt);
        else this.edge = Math.min(1, this.edge + dt / HOLD_TURN.back);
      }
      // (a person's machine let go stops turning twice as quickly)
      const letGo = this.playerDriven && Math.abs(this.steer) < 0.05;
      const ease = Math.min(1, dt * (powered ? TURNING.response * (letGo ? 2 : 1) : 2));
      w.addScaledVector(UP, (target + this.#yawMakeUp - yawNow) * ease);
    } else if (Math.abs(this.steer) > 0.1) {
      // (at a crawl or stopped it still turns, throttle or not: walked round by its rider, at the
      // turn rate of a slow crawl, not a pivot)
      this.#steerAngle = this.steer * steerAngleAt(0);
      w.y =
        -Math.sign(this.steer) *
        (STEERING.crawl / (STEERING.wheelbase / share)) *
        Math.tan(Math.abs(this.#steerAngle));
    }
    // Upright help while ridden: the lean is the physics', a fall past 60 degrees is helped back.
    if (this.tilt > 1.05 && Math.abs(speed) < 4) {
      _q.setFromUnitVectors(this.up, UP);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(_q.w)));
      const s = Math.sqrt(Math.max(1e-9, 1 - _q.w * _q.w));
      w.x += (_q.x / s) * angle * 3 * dt;
      w.z += (_q.z / s) * angle * 3 * dt;
    }
    // A person's two-wheeler holds the lean its turn needs, and comes up when the steer is let
    // go: its lean is drawn toward the lean of the turn it is making (the sideways pull over the
    // weight), firmly once the steer is back in the middle. The physics' own lean is the rest.
    if (this.playerDriven && this.kind === 'motorbike' && Math.abs(speed) > 3) {
      const free = Math.abs(this.steer) < 0.05;
      // (let go, it comes upright: the turn's lean held while the turn dies away would hold the turn)
      const want = free ? 0 : Math.max(-0.8, Math.min(0.8, Math.atan((ground * w.dot(UP)) / 9.81)));
      const k = free ? UPRIGHT.letGo : UPRIGHT.turning;
      const rollNow = w.dot(this.forward);
      w.addScaledVector(
        this.forward,
        (k * (this.lean - want) - rollNow) * Math.min(1, dt * UPRIGHT.firm),
      );
    }
    physics.setVelocity(this.body, this.#write(v.x, v.y, v.z), [w.x, w.y, w.z]);
    this.#setFlat = Math.hypot(v.x, v.z);
    // What this layer changed is not an impact.
    this.#pushed.copy(v).sub(this.vel);
  }

  /**
   * A hop: the machine's upward speed raised to `up` metres a second (over a low thing).
   *
   * @param physics The physics.
   * @param up Metres a second.
   */
  hop(physics: DrivePhysics, up: number): void {
    if (this.vel.y >= up) return;
    physics.setVelocity(this.body, this.#write(this.vel.x, up, this.vel.z), [
      this.angVel.x,
      this.angVel.y,
      this.angVel.z,
    ]);
    this.vel.y = up;
    this.settle = Math.max(this.settle, 2);
  }

  /**
   * Put the machine somewhere, upright, still (the grid, a recovery pocket).
   *
   * @param physics The physics.
   * @param x Where.
   * @param y The ground's height there.
   * @param z Where.
   * @param heading Radians (0 = +z).
   */
  place(physics: DrivePhysics, x: number, y: number, z: number, heading: number): void {
    _q.setFromAxisAngle(UP, heading);
    const cy = y + this.size[1] / 2 + 0.05;
    physics.setTransform(this.body, [x, cy, z], [_q.x, _q.y, _q.z, _q.w], true);
    physics.setVelocity(this.body, [0, 0, 0], [0, 0, 0]);
    this.pos.set(x, cy, z);
    this.prevPos.copy(this.pos);
    this.quat.copy(_q);
    this.prevQuat.copy(_q);
    this.vel.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    this.prevAngVel.set(0, 0, 0);
    this.jolt.set(0, 0, 0);
    this.settle = 4;
    this.forward.set(0, 0, 1).applyQuaternion(_q);
    this.left.set(1, 0, 0).applyQuaternion(_q);
    this.up.set(0, 1, 0);
    this.tippedFor = 0;
    this.edge = 1;
    this.#setFlat = 0;
  }

  /**
   * A new match: its deadlines (seconds of the game's clock) cleared, since each match's clock
   * starts again.
   */
  newMatch(): void {
    this.boostUntil = 0;
    this.gripUntil = 0;
    this.powerOffUntil = 0;
  }

  /**
   * Stand the machine up where it lies, upright and still.
   *
   * @param physics The physics.
   * @param heading Which way it points, radians (0 = +z); left out: the way it pointed.
   */
  right(physics: DrivePhysics, heading: number | null = null): void {
    this.place(
      physics,
      this.pos.x,
      this.groundY,
      this.pos.z,
      heading ?? Math.atan2(this.forward.x, this.forward.z),
    );
  }
}
