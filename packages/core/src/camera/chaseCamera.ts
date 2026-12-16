/**
 * The chase view on a machine (the racing kit, from Roadkill). Three views, changed
 * by the player (a key, the pad's view button, or a button on the screen):
 *  - standard: behind the machine, the eye a little over the rider's head, low and close;
 *  - close: low over the rider's right shoulder;
 *  - wide: further back and higher, more of the place in the picture.
 * How it moves: it turns after the machine on a spring (an eased start, a lag through the turn,
 * an eased return behind it with no swing past, the last few degrees slowly), sits at the rear
 * corner on the outside of the turn and comes round softly to the other, rises and falls after
 * the machine on a second spring, draws back a little with speed, and drifts very slightly all
 * the time, as a held camera does, so it never sits dead still. Walls pull it in at once and let
 * it out again gently; it never looks straight down. Thrown, it widens to keep the rider and the
 * machine both in the picture, then follows the rider low; on foot it sits behind the rider
 * looking toward the machine.
 *
 * What it needs of the game is two seams: the machine ({@link ChaseSubject}: where it is, its
 * motion, the way it faces) and a probe of the place ({@link ChaseProbe}: a ray against what
 * stands, and whether a point is inside something), so this file reads no physics and names no
 * collision layer; the game builds the probe on its own world and masks.
 */
import type { PerspectiveCamera } from 'three/webgpu';
import { Vector3 } from 'three/webgpu';

import type { Vector3Like } from './firstPerson.js';

const _target = new Vector3();
const _want = new Vector3();
const _look = new Vector3();
const _rel = new Vector3();
const _dir = new Vector3();
const _from = new Vector3();

/** The machine the view follows, read each frame. */
export interface ChaseSubject {
  /** Its middle, world. */
  readonly pos: Vector3Like;
  /** Its velocity, metres a second. */
  readonly vel: Vector3Like;
  /** The way it faces on the ground, unit. */
  readonly forward: Vector3Like;
  /** Its turn rate, radians a second (`y` about up). */
  readonly angVel: Vector3Like;
  /** Its speed along its way, metres a second. */
  readonly speed: number;
  /** The ground under it, metres (0 when unknown). */
  readonly groundY: number;
  /** Its physics body, so the view is never pulled out of the machine itself. */
  readonly body: number;
}

/** A probe of the place, built by the game on its physics and its own collision layers. */
export interface ChaseProbe {
  /** The first thing a ray meets within `length`, as a point, or null: what stands (walls, hedges, columns, the ground). */
  ray(from: Vector3Like, direction: Vector3Like, length: number): Vector3Like | null;
  /** Whether a sphere at `point` is inside anything but the machine's own body (what stands, and loose things). */
  blocked(point: Vector3Like, radius: number, ownBody: number): boolean;
}

export interface ChaseOptions {
  back: number;
  up: number;
  /** Look this far ahead of the rider, metres. */
  ahead: number;
  fov: number;
  /** Extra field of view at top speed, degrees. */
  fovGain: number;
  /** Reduced motion: no shake, no drift, steadier follow. */
  calm: boolean;
}

export type ViewName = 'chase' | 'close' | 'wide';
/** The order the view button goes through them. */
export const VIEW_ORDER: readonly ViewName[] = ['chase', 'close', 'wide'];
/** What the screen calls each view. */
export const VIEW_NAMES: Record<ViewName, string> = {
  chase: 'Standard view',
  close: 'Close view',
  wide: 'Wide view',
};

/** The shape of one view: where the eye sits and looks, and how its springs move. */
export interface ViewShape {
  /** Metres behind the machine standing (behind the rider's head, `fromHead`), and more at top speed. */
  back: number;
  fromHead: boolean;
  speedBack: number;
  /** The eye's height over the rider's head, metres. */
  over: number;
  /** Metres to the right of the machine's line. */
  side: number;
  /** Look this far ahead, metres, at this height over the machine's middle (and this share of the rider's head's height). */
  ahead: number;
  lookOver: number;
  lookHead: number;
  fov: number;
  fovGain: number;
  /**
   * The turn's spring: how quick (radians a second) and how damped (1: no swing past); within
   * `settleWithin` degrees of behind the machine the damping rises to `settleDamping`, so the last
   * few degrees ease in slowly rather than snapping (the slow settle).
   */
  turnSpeed: number;
  turnDamping: number;
  settleDamping: number;
  settleWithin: number;
  /** A machine whose wheel hides the rider from straight behind (`high`): the eye this much higher, further back and to the side. */
  highUp: number;
  highBack: number;
  highSide: number;
  /** The held camera's drift, a share of the standard view's. */
  drift: number;
  /** Degrees off dead behind the eye sits, at the rear corner on the outside of the way the machine turns (CORNER). */
  corner: number;
}

/**
 * The rear corner the view sits at: not dead behind the rider but angled off one corner, leaning the way the
 * machine goes and coming round slowly to the other corner when it turns the other way. The view looks past
 * the machine the way it turns, its eye `corner` degrees (the view's own) off dead behind on the outside of
 * the turn. The way it turns is the machine's turn rate eased over `read` seconds; it changes corner only
 * once that is past `swap` degrees a second the other way (a wobble of the bars does not move it), and comes
 * round to the other corner on a soft spring of `round` seconds, never a snap. Riding straight on, it stays
 * at the corner it has. A view that swings too far to the side gets in the way of driving, so the corners
 * were halved (24 to 12 degrees, the wide view 20 to 10) and the turn's spring quickened (6 to 8, 5 to 7) so
 * the lag through a turn is two thirds; measured over a self-ridden lap the eye's angle off dead behind went
 * from 18 degrees on average (26 at the 90th percentile) to 8.6 (14).
 */
export const CORNER = { read: 0.8, swap: 6, round: 1.1 };

export const VIEWS: Record<ViewName, ViewShape> = {
  chase: {
    fromHead: false,
    back: 4.3,
    speedBack: 1.6,
    over: 0.38,
    side: 0,
    ahead: 8,
    lookOver: 0.75,
    lookHead: 0,
    fov: 62,
    fovGain: 9,
    turnSpeed: 8,
    turnDamping: 0.85,
    settleDamping: 2.2,
    settleWithin: 6,
    highUp: 1.0,
    highBack: 0.8,
    highSide: 0,
    drift: 1,
    corner: 12,
  },
  close: {
    fromHead: true,
    back: 0.95,
    speedBack: 0.3,
    over: -0.05,
    side: 0.7,
    ahead: 14,
    lookOver: -0.2,
    lookHead: 1,
    fov: 68,
    fovGain: 8,
    turnSpeed: 8,
    turnDamping: 0.9,
    settleDamping: 2.0,
    settleWithin: 5,
    highUp: 0.55,
    highBack: 0.6,
    highSide: 0,
    drift: 0.8,
    corner: 0,
  },
  wide: {
    fromHead: false,
    back: 6.8,
    speedBack: 1.6,
    over: 2.6,
    side: 0,
    ahead: 5,
    lookOver: 0.3,
    lookHead: 0,
    fov: 66,
    fovGain: 6,
    turnSpeed: 7,
    turnDamping: 0.85,
    settleDamping: 2.2,
    settleWithin: 6,
    highUp: 0.8,
    highBack: 0.6,
    highSide: 0,
    drift: 1.2,
    corner: 10,
  },
};

/** The steepest the view ever looks down on the machine, from level (never straight down). */
const STEEPEST = Math.tan((34 * Math.PI) / 180);
/** On foot, the view turns toward the machine no faster than this, radians a second (1.8 degrees: under 10 in a run back of 5 s). */
const FOOT_TURN = (1.8 * Math.PI) / 180;
/**
 * As the rider gets up, the view comes round from the side it was on to behind the rider (toward
 * the machine) at this, radians a second, at the rider's distance and looking at the rider the
 * whole way, so the rider stays framed (without it the view went straight through to the far
 * side, looking at the grass with the rider at the picture's edge for about 2 s).
 */
const FOOT_ROUND = (160 * Math.PI) / 180;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class ChaseCamera {
  readonly camera: PerspectiveCamera;
  readonly options: ChaseOptions = {
    back: 5.4,
    up: 2.15,
    ahead: 9,
    fov: 62,
    fovGain: 9,
    calm: false,
  };
  /** Which view: changed by the player. */
  view: ViewName = 'chase';
  #yaw = 0;
  #yawVel = 0;
  /** The corner the view sits at (CORNER): -1 to 1 (+1: looking past the machine to its right, the eye behind its left), its spring's speed, the corner it is going to, and the machine's turn rate eased. */
  #corner = 1;
  #cornerVel = 0;
  #cornerWant = 1;
  #turnRead = 0;
  #y = 0;
  #yVel = 0;
  #headOver = 1.15;
  /** The rider's head along the machine from its middle, metres (forward +), eased. */
  #headAlong = 0;
  #back = 4.3;
  #reach = Infinity;
  #set = false;
  #wasThrown = false;
  #lastView: ViewName = 'chase';
  /** Seconds left of a softer follow after a change (thrown, back on, another view). */
  #easing = 0;
  /**
   * On foot (getting up and running back to the machine): the way the view looks, radians, set
   * behind the rider toward the machine as the rider stands and then turned no faster than
   * `FOOT_TURN` a second toward where the machine is; null while riding or tumbling.
   */
  #footYaw: number | null = null;
  /** On foot, the view has come round behind the rider (from then on it turns only at `FOOT_TURN`). */
  #footRound = false;
  #t = 0;
  readonly #phase = Array.from({ length: 15 }, () => Math.random() * Math.PI * 2);
  readonly #pos = new Vector3();
  readonly #at = new Vector3();
  readonly #rel = new Vector3();
  readonly #atRel = new Vector3();
  /** Through a hit: the machine's motion smoothed (a jolt taken over a tenth of a second), and the eye and the look that follow it with a cap on their own moves a frame. */
  readonly #anchor = new Vector3();
  readonly #anchorVel = new Vector3();
  readonly #prevAnchor = new Vector3();
  readonly #eye = new Vector3();
  /** Where the view looks from for the wall guard: the point it holds (the machine's middle, or the rider), this frame. */
  readonly #guardFrom = new Vector3();
  /** Frames the wall guard moved the drawn eye in (a measurement's count). */
  guarded = 0;
  readonly #lookAt = new Vector3();
  #steady = false;
  readonly #eyeVel = new Vector3();
  /** A hit's shake: seconds since it, and how big (metres). */
  #shakeT = 9;
  #shakeAmp = 0;
  /** Set by the game on a hit (how hard, 0 to 1): a small shake of the view, dying away in under half a second. */
  shake = 0;
  /**
   * The other machines this frame (their middles and a radius): they pull the view in as a wall
   * does, eased the same way, so the view never sits inside one (set by the game each frame).
   */
  readonly others: { pos: Vector3Like; radius: number }[] = [];
  /** What the view did this frame (a measurement): the machine's heading, the view's, radians; the drift now, degrees. */
  readonly reading = {
    heading: 0,
    yaw: 0,
    eye: 0,
    back: 0,
    drift: 0,
    at: [0, 0, 0],
    look: [0, 0, 0],
  };

  constructor(camera: PerspectiveCamera) {
    this.camera = camera;
  }

  reset(): void {
    this.#set = false;
    this.#steady = false;
  }

  /**
   * The next view (the view button and a key).
   *
   * @returns The view now.
   */
  cycle(): ViewName {
    this.view = VIEW_ORDER[(VIEW_ORDER.indexOf(this.view) + 1) % VIEW_ORDER.length];
    return this.view;
  }

  /**
   * Follow a machine (its rider on it) or a rider on the ground with the machine in view.
   *
   * @param machine The machine.
   * @param rider Where the rider's body is when not on the machine; null when mounted.
   * @param probe The place: for the walls and what the eye may not sit inside.
   * @param dt Seconds.
   * @param high The machine hides the view from straight behind (a great wheel): sit higher.
   * @param head Where the rider's head is (world), when known.
   * @param onFoot The rider is standing up ('rising') or running back to the machine ('running'),
   *   not tumbling: the view sits behind the rider, looking at the rider while rising and toward
   *   the machine while running.
   */
  follow(
    machine: ChaseSubject,
    rider: Vector3Like | null,
    probe: ChaseProbe,
    dt: number,
    high = false,
    head: Vector3Like | null = null,
    onFoot: false | 'rising' | 'running' = false,
  ): void {
    const o = this.options;
    const s = VIEWS[this.view];
    const heading = Math.atan2(machine.forward.x, machine.forward.z);
    const speed = Math.max(0, machine.speed);
    const thrown = rider !== null;
    const known = head !== null && Number.isFinite(head.y);
    const headOver = known ? Math.max(0.5, Math.min(2.6, head.y - machine.pos.y)) : 1.15;
    const headAlong = known
      ? Math.max(
          -1.5,
          Math.min(
            1.5,
            (head.x - machine.pos.x) * machine.forward.x +
              (head.z - machine.pos.z) * machine.forward.z,
          ),
        )
      : 0;
    const wantBack = s.back + s.speedBack * Math.min(1, speed / 34) + (high ? s.highBack : 0);
    if (!this.#set) {
      this.#yaw = heading - ((s.corner * Math.PI) / 180) * this.#corner;
      this.#yawVel = 0;
      this.#y = machine.pos.y;
      this.#yVel = 0;
      this.#headOver = headOver;
      this.#headAlong = headAlong;
      this.#back = wantBack;
      this.#reach = Infinity;
      this.#wasThrown = thrown;
      this.#lastView = this.view;
      this.#easing = 0;
    }
    if (thrown !== this.#wasThrown || this.view !== this.#lastView) this.#easing = 0.6;
    if (!onFoot || !thrown) this.#footYaw = null;
    this.#wasThrown = thrown;
    this.#lastView = this.view;
    this.#easing = Math.max(0, this.#easing - dt);
    // (the head bobs as the rider rides: its height eased)
    this.#headOver += (headOver - this.#headOver) * Math.min(1, dt * 3);
    this.#headAlong += (headAlong - this.#headAlong) * Math.min(1, dt * 3);
    this.#back += (wantBack - this.#back) * Math.min(1, dt * 1.5);
    // The corner (CORNER): the machine's turn rate eased; past `swap` the other way, the other corner.
    if (!thrown) {
      this.#turnRead += (machine.angVel.y - this.#turnRead) * Math.min(1, dt / CORNER.read);
      const swap = (CORNER.swap * Math.PI) / 180;
      if (this.#turnRead < -swap) this.#cornerWant = 1;
      else if (this.#turnRead > swap) this.#cornerWant = -1;
    }
    {
      // (a critically damped spring of `round` seconds: comes round softly, no swing past)
      const k = 2 / CORNER.round;
      let left = Math.min(dt, 0.1);
      while (left > 1e-6) {
        const h = Math.min(left, 1 / 120);
        left -= h;
        this.#cornerVel +=
          (k * k * (this.#cornerWant - this.#corner) - 2 * k * this.#cornerVel) * h;
        this.#corner += this.#cornerVel * h;
      }
    }
    // (the way the view looks: the machine's, turned toward the corner's side; +1 looks past it to its right)
    const cornerHeading = heading - ((s.corner * Math.PI) / 180) * this.#corner;
    // The springs, in steps of at most 1/120 s: the turn (the view's heading after the machine's)
    // and the height (after the machine's, critically damped, quick).
    const w = o.calm ? Math.min(s.turnSpeed, 4.5) : s.turnSpeed;
    const z = o.calm ? 1 : s.turnDamping;
    const knee = (s.settleWithin * Math.PI) / 180;
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120);
      left -= h;
      const e = wrap((thrown ? heading : cornerHeading) - this.#yaw);
      const ze = s.settleDamping + (z - s.settleDamping) * Math.min(1, Math.abs(e) / knee);
      this.#yawVel += (w * w * e - 2 * ze * w * this.#yawVel) * h;
      this.#yaw += this.#yawVel * h;
      this.#yVel += (64 * (machine.pos.y - this.#y) - 16 * this.#yVel) * h;
      this.#y += this.#yVel * h;
    }
    this.#yaw = wrap(this.#yaw);
    // (never more than a metre from the machine's height: a drop off a ledge does not leave the view behind)
    this.#y = Math.max(machine.pos.y - 1, Math.min(machine.pos.y + 1, this.#y));
    const fx = Math.sin(this.#yaw);
    const fz = Math.cos(this.#yaw);
    // (the view's right: forward x up)
    const rx = -fz;
    const rz = fx;
    if (!thrown) {
      _target.set(machine.pos.x, this.#y + 0.6, machine.pos.z);
      const side = s.side + (high ? s.highSide : 0);
      // (measured back from the machine's middle, or from the rider's head for the close view)
      const along = s.fromHead ? this.#headAlong : 0;
      const ox = machine.pos.x + fx * along;
      const oz = machine.pos.z + fz * along;
      _want.set(
        ox - fx * this.#back + rx * side,
        this.#y + this.#headOver + s.over + (high ? s.highUp : 0),
        oz - fz * this.#back + rz * side,
      );
      // Look ahead into the corner: along the view's heading, leading with the machine's way.
      _look.set(
        machine.pos.x + fx * s.ahead + machine.vel.x * 0.15 + rx * side,
        this.#y + this.#headOver * s.lookHead + s.lookOver,
        machine.pos.z + fz * s.ahead + machine.vel.z * 0.15 + rz * side,
      );
    } else if (onFoot) {
      // On foot (the view must not loop round the rider and reverse the controls as they run): from the
      // moment the rider stands the view sits behind the rider and looks toward the machine, and stays there:
      // its way is set once as the rider stands and then turns no faster than FOOT_TURN toward the machine
      // (no orbit, no swing past it).
      const toMachine = Math.atan2(machine.pos.x - rider.x, machine.pos.z - rider.z);
      if (this.#footYaw === null) {
        // (from where the eye is now: the way from it to the rider; it then comes round, FOOT_ROUND)
        this.#footRound = false;
        this.#footYaw = Math.atan2(rider.x - this.#eye.x, rider.z - this.#eye.z);
      } else {
        const e = wrap(toMachine - this.#footYaw);
        if (!this.#footRound && Math.abs(e) < (2 * Math.PI) / 180) this.#footRound = true;
        const most = (this.#footRound ? FOOT_TURN : FOOT_ROUND) * dt;
        this.#footYaw = wrap(this.#footYaw + Math.max(-most, Math.min(most, e)));
      }
      const gx = Math.sin(this.#footYaw);
      const gz = Math.cos(this.#footYaw);
      const wide = this.view === 'wide' ? 1.35 : 1;
      // (held at the rider's chest, a metre over the feet: a wall behind pulls the view in at that
      // height, never down to the feet)
      _target.copy(rider);
      _target.y += 1.0;
      _want.set(rider.x - gx * 3.8 * wide, rider.y + 1.8 * wide, rider.z - gz * 3.8 * wide);
      // (as the rider rises the view comes round behind looking at the rider, so it never sweeps
      // across what the rider fell against; running, it looks on toward the machine; and until it
      // has come round behind, it keeps looking at the rider, not ahead)
      if (onFoot === 'rising' || !this.#footRound) _look.copy(_target);
      // (running, it looks 3 m on at the chest's height: 5 m on at the knees put the rider in the
      // bottom tenth of the picture as the view closed in near the machine)
      else _look.set(rider.x + gx * 3, rider.y + 1.0, rider.z + gz * 3);
    } else {
      // Thrown: hold both the rider and the machine, low, from the machine's side of the rider.
      const span = Math.hypot(
        rider.x - machine.pos.x,
        rider.y - machine.pos.y,
        rider.z - machine.pos.z,
      );
      const dx = rider.x - machine.pos.x;
      const dz = rider.z - machine.pos.z;
      const n = Math.hypot(dx, dz);
      const ax = n > 0.5 ? dx / n : -fx;
      const az = n > 0.5 ? dz / n : -fz;
      const wide = this.view === 'wide' ? 1.35 : 1;
      if (span < 10) {
        _target.copy(rider).lerp(machine.pos, 0.35);
        const back = (4.2 + span * 0.35) * wide;
        const up = (1.9 + span * 0.1) * wide;
        _want.set(
          _target.x - ax * back - az * 1.5,
          _target.y + up,
          _target.z - az * back + ax * 1.5,
        );
        _look.copy(_target);
        _look.y += 0.3;
      } else {
        // Further: over the rider's shoulder, looking the way to the machine (the arrow points at it).
        _target.copy(rider);
        _want.set(rider.x + ax * 3.8 * wide, rider.y + 1.8 * wide, rider.z + az * 3.8 * wide);
        _look.set(rider.x - ax * 5, rider.y + 0.7, rider.z - az * 5);
      }
    }
    // Walls and doors pull the view in at once instead of letting it through; it goes out again gently.
    _from.set(_target.x, _target.y + 0.4, _target.z);
    this.#guardFrom.copy(_from);
    _dir.copy(_want).sub(_from);
    const len = _dir.length();
    _dir.normalize();
    const hit = len > 0.01 ? probe.ray(_from, _dir, len) : null;
    let allowed =
      hit === null
        ? len
        : Math.max(1.0, Math.hypot(hit.x - _from.x, hit.y - _from.y, hit.z - _from.z) - 0.35);
    // Another machine on the way from the rider to the eye pulls it in too (without it the
    // thrown view came to sit inside a rival's machine).
    if (len > 0.01) {
      for (const other of this.others) {
        const cx = other.pos.x - _from.x;
        const cy = other.pos.y - _from.y;
        const cz = other.pos.z - _from.z;
        const along = cx * _dir.x + cy * _dir.y + cz * _dir.z;
        const d2 = cx * cx + cy * cy + cz * cz - along * along;
        if (d2 >= other.radius * other.radius) continue;
        const enter = along - Math.sqrt(other.radius * other.radius - d2);
        if (enter > 0 && enter < len) allowed = Math.min(allowed, Math.max(1.0, enter - 0.35));
      }
    }
    // (in at 15 m/s, never in one frame; out again at 4 m/s)
    this.#reach =
      allowed < this.#reach
        ? Math.max(allowed, this.#reach - dt * 15)
        : Math.min(allowed, this.#reach + dt * 4);
    if (this.#reach < len) {
      _want.copy(_from).addScaledVector(_dir, this.#reach);
      _want.y = Math.max(_want.y, _target.y + 0.5);
    }
    // Never inside a wall, a hedge or a column: step in toward the rider until the eye is clear
    // (nor inside a loose thing: a pot, a chair, a crate).
    for (let k = 0; k < 8; k += 1) {
      if (!probe.blocked(_want, 0.35, machine.body)) break;
      _want.lerp(_target, 0.22);
      _want.y = Math.max(_want.y, _target.y + 0.45);
    }
    // Never looking straight down: pulled in close, the eye comes down with it.
    const across = Math.hypot(_want.x - _target.x, _want.z - _target.z);
    const most = Math.max(0.35, across * STEEPEST);
    if (_want.y - _target.y > most) _want.y = _target.y + most;
    // ...and never under the ground or a floor.
    _from.set(_want.x, _target.y + 0.6, _want.z);
    _dir.set(0, -1, 0);
    const under = probe.ray(_from, _dir, 4);
    if (under !== null && _want.y < under.y + 0.45) _want.y = under.y + 0.45;
    // Where the eye goes: on the machine (no lag of its own on top of the springs' while riding;
    // softer for a moment after a change), on its own way when thrown.
    _rel.copy(_want).sub(machine.pos);
    if (!this.#set) {
      this.#pos.copy(_want);
      this.#rel.copy(_rel);
      this.#at.copy(_look);
      this.#atRel.copy(_look).sub(machine.pos);
      this.#set = true;
    }
    if (thrown) {
      // (the view through hits eases the eye on its own spring below: no second lag here)
      this.#pos.copy(_want);
      this.#rel.copy(this.#pos).sub(machine.pos);
      this.#at.lerp(_look, Math.min(1, dt * 8));
      this.#atRel.copy(this.#at).sub(machine.pos);
    } else {
      this.#rel.lerp(_rel, Math.min(1, dt * (this.#easing > 0 ? 5 : 24)));
      this.#pos.copy(machine.pos).add(this.#rel);
      this.#atRel.lerp(_look.sub(machine.pos), Math.min(1, dt * (this.#easing > 0 ? 5 : 12)));
      this.#at.copy(machine.pos).add(this.#atRel);
    }
    // Through a hit the view stays readable: the eye and the look go with the machine's motion smoothed, so a jolt
    // is taken over a tenth of a second, and their own moves are capped each frame (12 cm for the
    // eye and 30 cm for the look riding, 25 and 45 cm thrown), so nothing, a knock-off or a wall's
    // pull-in, moves the view in one frame: a knock-off eases from the machine to the rider over
    // about half a second, and back again on remounting.
    if (!this.#steady) {
      this.#anchor.copy(machine.pos);
      this.#anchorVel.copy(machine.vel);
      this.#prevAnchor.copy(machine.pos);
      this.#eye.copy(this.#pos);
      this.#lookAt.copy(this.#at);
      this.#eyeVel.copy(machine.vel);
      this.#steady = true;
    }
    this.#anchorVel.lerp(machine.vel, Math.min(1, dt * 6));
    this.#anchor.addScaledVector(this.#anchorVel, dt);
    this.#anchor.lerp(machine.pos, Math.min(1, dt * 3));
    _dir.copy(this.#anchor).sub(this.#prevAnchor);
    this.#prevAnchor.copy(this.#anchor);
    const frames = Math.max(0.25, dt * 60);
    _from.copy(this.#lookAt).sub(this.#eye);
    if (!thrown) {
      // Riding: with the machine's motion smoothed, its own move capped (12 cm a frame).
      _rel.copy(this.#pos).sub(this.#eye).sub(_dir);
      const n = _rel.length();
      const cap = 0.12 * frames;
      if (n > cap) _rel.multiplyScalar(cap / n);
      _rel.add(_dir);
      this.#eye.add(_rel);
      this.#eyeVel.copy(_rel).divideScalar(Math.max(1e-3, dt));
    } else {
      // Thrown: the machine tumbles, so the eye lets go of it and goes on its own, on a spring
      // (no step in its speed, never faster than 15 m/s), from the speed it had.
      const w = 8;
      const steps = Math.max(1, Math.ceil(dt * 120));
      const h = dt / steps;
      for (let k = 0; k < steps; k += 1) {
        _rel
          .copy(this.#pos)
          .sub(this.#eye)
          .multiplyScalar(w * w)
          .addScaledVector(this.#eyeVel, -2 * w);
        this.#eyeVel.addScaledVector(_rel, h);
        if (this.#eyeVel.length() > 15) this.#eyeVel.setLength(15);
        this.#eye.addScaledVector(this.#eyeVel, h);
      }
    }
    // The look turns no faster than 3 degrees a frame (180 a second): toward where it should
    // look from the eye now, at that distance.
    _target.copy(this.#at).sub(this.#eye);
    const far = Math.max(0.5, _target.length());
    _target.normalize();
    if (_from.lengthSq() < 1e-8) _from.copy(_target);
    _from.normalize();
    const angle = Math.acos(Math.max(-1, Math.min(1, _from.dot(_target))));
    const turn = ((3 * Math.PI) / 180) * frames;
    if (angle > turn) {
      // (a turn of `turn` from where it looked toward where it should: in the plane of the two)
      const k = Math.sin(turn) / Math.max(1e-6, Math.sin(angle));
      const k0 = Math.cos(turn) - Math.cos(angle) * k;
      _target.multiplyScalar(k).addScaledVector(_from, k0).normalize();
    }
    this.#lookAt.copy(this.#eye).addScaledVector(_target, far);
    // The held camera's drift: a few slow waves, felt more than seen (none in reduced motion).
    this.#t += dt;
    const amp = o.calm ? 0 : s.drift * (1 + 0.5 * Math.min(1, speed / 30));
    const t = this.#t;
    const P = this.#phase;
    const wave = (a: number, b: number, c: number, p: number): number =>
      0.55 * Math.sin(6.2832 * a * t + P[p]) +
      0.3 * Math.sin(6.2832 * b * t + P[p + 1]) +
      0.15 * Math.sin(6.2832 * c * t + P[p + 2]);
    const across2 = 0.035 * amp * wave(0.21, 0.47, 0.83, 0);
    const lift = 0.025 * amp * wave(0.17, 0.39, 0.71, 3);
    const turnOff = ((0.45 * Math.PI) / 180) * amp * wave(0.07, 0.19, 0.43, 6);
    const tipOff = ((0.25 * Math.PI) / 180) * amp * wave(0.11, 0.29, 0.61, 9);
    const roll = ((0.3 * Math.PI) / 180) * amp * wave(0.09, 0.23, 0.53, 12);
    const cam = this.camera;
    cam.position.copy(this.#eye);
    cam.position.x += rx * across2;
    cam.position.z += rz * across2;
    cam.position.y += lift;
    // A hit's shake: small (7 cm at most), a smooth wave dying away in under half a second.
    if (this.shake > 0) {
      this.#shakeAmp = o.calm ? 0 : Math.min(0.07, this.shake * 0.15);
      this.#shakeT = 0;
      this.shake = 0;
    }
    const dist = Math.max(1, this.#lookAt.distanceTo(cam.position));
    _look.copy(this.#lookAt);
    // (the hit's shake moves the eye and where it looks together: the view shakes, it never swings)
    if (this.#shakeT < 0.45 && this.#shakeAmp > 0) {
      const k = this.#shakeAmp * Math.exp(-this.#shakeT / 0.1);
      const up = k * Math.sin(6.2832 * 8 * this.#shakeT);
      const side = k * 0.5 * Math.sin(6.2832 * 6 * this.#shakeT + 1.3);
      cam.position.x += rx * side;
      cam.position.z += rz * side;
      cam.position.y += up;
      _look.x += rx * side;
      _look.z += rz * side;
      _look.y += up;
      this.#shakeT += dt;
    }
    _look.x += rx * Math.tan(turnOff) * dist;
    _look.z += rz * Math.tan(turnOff) * dist;
    _look.y += Math.tan(tipOff) * dist;
    // The eye as drawn is never behind what stands between it and the point it holds (without it
    // the view went inside a house's walls as the machine turned through a door; the eye's own
    // smoothing, 12 cm a frame, and the pull-in's 15 m/s let it lag through a wall): a ray from
    // that point to the eye; blocked, the eye goes 0.3 m short of the wall at once.
    _dir.copy(cam.position).sub(this.#guardFrom);
    const guardLen = _dir.length();
    if (guardLen > 0.3) {
      _dir.divideScalar(guardLen);
      const wall = probe.ray(this.#guardFrom, _dir, guardLen);
      if (wall !== null) {
        const d = Math.hypot(
          wall.x - this.#guardFrom.x,
          wall.y - this.#guardFrom.y,
          wall.z - this.#guardFrom.z,
        );
        if (d < guardLen - 0.05) {
          this.guarded += 1;
          cam.position.copy(this.#guardFrom).addScaledVector(_dir, Math.max(0.4, d - 0.3));
        }
      }
    }
    cam.lookAt(_look);
    if (roll !== 0) cam.rotateZ(roll);
    const fov = s.fov + s.fovGain * Math.min(1, speed / 34);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld(true);
    const r = this.reading;
    r.heading = heading;
    r.yaw = this.#yaw;
    r.eye = this.#pos.y - (machine.groundY || machine.pos.y);
    r.back = Math.hypot(this.#pos.x - machine.pos.x, this.#pos.z - machine.pos.z);
    r.drift = (turnOff * 180) / Math.PI;
    r.at[0] = cam.position.x;
    r.at[1] = cam.position.y;
    r.at[2] = cam.position.z;
    r.look[0] = _look.x;
    r.look[1] = _look.y;
    r.look[2] = _look.z;
  }
}
