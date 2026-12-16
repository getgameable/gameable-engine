/**
 * A monowheel: a body that is already in the world gets ONE wheel under its middle, an
 * engine, and a balance of its own.
 *
 * A thing on one wheel has nothing to steer with and nothing to stop it tipping forward or
 * back, so three things are done for it each step, as the machine itself and its rider do
 * them in life:
 *
 * - it stays level front to back: the frame hangs in the ring with its weight low, so it
 *   swings a little back under power and forward under braking and settles again;
 * - it leans to steer: asked to turn, it turns about its own up at a rate its speed allows,
 *   and leans into the turn by exactly what that turn needs (the lean whose pull to the
 *   inside is the turn's own), so the ground's push stays through its middle; the lean
 *   comes on along a smooth path, its tyre kept on the ground;
 * - it stays up at rest: with no turn asked the lean it holds is none.
 *
 * The wheel is not a body. Jolt casts its cylinder down from the body every step, holds the
 * body up on a short stiff spring (the tyre's own give) and turns the wheel by the ground it
 * covers. What a game draws is read back per step: how far the ring has turned.
 */
import type { JoltInstance, JoltModule } from './jolt.js';
import { MOTORCYCLE_WHEEL_STRIDE, type Motorcycle } from './vehicle.js';

/** The one wheel of a {@link MonowheelSpec}. Metres, in the body's own frame. */
export interface MonowheelWheel {
  /** Where the ring's middle is with the thing at rest, from the body's origin. */
  readonly axle: readonly [number, number, number];
  /** The tyre's radius. */
  readonly radius: number;
  /** The tyre's width. */
  readonly width: number;
  /** How far the tyre gives upward from rest. */
  readonly up: number;
  /** How far it lets the body rise from rest before the wheel leaves the ground. */
  readonly down: number;
  /** The most the brake holds, newton metres. */
  readonly brake: number;
  /** How quick the tyre's give is, hertz. Default 4. */
  readonly frequency?: number;
  /** How fast it settles: 0 never, 1 at once without overshoot. Default 0.7. */
  readonly damping?: number;
}

/** What {@link PhysicsWorld.createMonowheel} is asked. */
export interface MonowheelSpec {
  /** The body the thing is: dynamic, already in the world, its shape clear of the ground. */
  readonly body: number;
  /** Its one wheel. */
  readonly wheel: MonowheelWheel;
  /** What the wheel rolls on: the collision mask of the cast. */
  readonly mask: number;
  /** The layer the wheel's cast is made as. */
  readonly layer: number;
  /** The engine's most torque, newton metres. Default 220. */
  readonly torque?: number;
  /** How far it leans into a turn at most, radians. Default `MONOWHEEL.lean`, 47 degrees. */
  readonly lean?: number;
  /** How fast it turns about its own up at most, radians a second. Default 1.5. */
  readonly turn?: number;
  /** The speed it is held at under throttle, metres a second. Default 14. */
  readonly topSpeed?: number;
}

/**
 * A monowheel in the world. It is driven and read as a {@link Motorcycle} is (one wheel's
 * numbers instead of two), so whatever drives a motorbike drives it.
 */
export interface Monowheel extends Motorcycle {
  /** How far it leans now, radians: to its right is positive. */
  readonly lean: number;
  /** How far its frame is swung now, radians: nose down is positive. */
  readonly pitch: number;
}

/** What the world hands a monowheel to build itself with. */
export interface MonowheelWorld {
  readonly jolt: JoltModule;
  readonly system: JoltInstance<'PhysicsSystem'>;
  readonly bodies: JoltInstance<'BodyInterface'>;
  readonly body: JoltInstance<'Body'>;
  readonly bodyId: JoltInstance<'BodyID'>;
  /** The object layer for the wheel's `(layer, mask)`. */
  readonly slot: number;
  /** Gravity's pull, metres a second squared (a positive number). */
  readonly gravity: number;
  /** The monowheel is gone: take it off the world's list. */
  readonly release: (wheel: JoltMonowheel) => void;
}

/** The balance's numbers. */
export const MONOWHEEL = Object.freeze({
  /**
   * How far it leans into a turn at most when nothing says otherwise, radians (47 degrees):
   * 10.5 m/s/s sideways, a tenth over what a motorbike's tyres hold (9.6), and well inside
   * what its own wide tyre holds (`gripPeak`).
   */
  lean: (47 * Math.PI) / 180,
  /** How quick the frame comes back level front to back, radians a second, and how it settles. */
  levelRate: 12,
  levelDamping: 0.8,
  /** The same for the lean. */
  leanRate: 30,
  leanDamping: 0.9,
  /**
   * The lean it is brought to follows the lean wanted without a jolt: hurried no more than
   * `leanSpurt` (radians a second each second), swung no faster than `leanSwing` (radians a
   * second: much faster, and its own swing about its tyre takes its weight off the ground),
   * and as quick as `leanFollow` (radians a second) when it is nearly there. From upright to
   * its most lean takes about a third of a second.
   */
  leanSpurt: 16,
  leanSwing: 2.2,
  leanFollow: 14,
  /**
   * Seconds the turn takes to follow what is asked, and how much of what a step's forces
   * added to the turn is learnt each step (so that it can be taken off).
   */
  turnSeconds: 0.03,
  turnLearn: 0.2,
  /**
   * An asked turn (a spin about up written from outside while it is steered). `askedOver`: how
   * much spin must have been written on it since the last step, radians a second;
   * `askedSteps`: for how many steps running, before it is followed; `askedSteer`: the
   * least steer it must have; `askedIdle`: how many steps running nothing need go on asking
   * before it stops following; `askedEase`: the share of the spin over its own turn it takes off
   * again each step while it follows (unasked, the spin is back at its own turn in a third of
   * a second).
   */
  askedOver: 0.2,
  askedSteps: 3,
  askedIdle: 6,
  askedSteer: 0.1,
  askedEase: 0.12,
  /**
   * In an asked turn: how quick the frame comes back level (radians a second; `levelRate`
   * otherwise), how fast what holds it level against a lasting push is found (a second cubed),
   * and the most of that (radians a second each second).
   */
  askedLevelRate: 24,
  askedLevel: 1500,
  askedLevelMost: 60,
  /**
   * How fast the steering comes over to a key, a second: from straight to the whole steer in a
   * sixth of a second (a motorbike's takes a quarter).
   */
  steerRate: 6,
  /**
   * The turn the whole steer asks for, radians a second. It gets as much of it as its most
   * turn and its most lean allow, so at speed, where the lean is the limit, half the steer
   * already turns it as hard as it can (as a motorbike's does).
   */
  steerTurn: 2,
  /**
   * Its tyre's hold sideways, as a share of the load on it, at 3 degrees of slip and at 20
   * (a motorbike's tyres are Jolt's own: 1.2 and 1). The ground's own friction comes off
   * it (the root of the two multiplied: 1.44 and 1.33 on a floor of 0.8), so its most
   * lean, 1.1 of its weight sideways, is held with a quarter to spare, sliding or not.
   */
  gripPeak: 2.6,
  gripSlide: 2.2,
  /**
   * How hard the ring is to spin up, kilogram metres squared (a ring of about 11 kg). With
   * Jolt's own 0.9, a wheel this size on a drive geared this low spun up and was caught by
   * the ground again step by step, and what the engine gave came through in bursts: in a
   * hard turn its speed swung 4 % each way a second and a half apart.
   */
  ringInertia: 10,
  /** Below this speed (metres a second) a turn is the rider scooting it round: it is eased out to none at rest. */
  crawl: 0.6,
  /** The lean it shows for a turn asked while crawling, radians (6 degrees). */
  crawlLean: 0.105,
  /** How hard it comes back to the way it headed when nothing is asked (a second), and how far off is a new heading (radians). */
  headingRate: 4,
  headingLost: 0.5,
  /**
   * The hold at its top speed. `holdNear`: how close under the speed (a share of it) the hold
   * takes over from the whole throttle. `holdLag`: the seconds its drive takes to answer, by
   * which the throttle the hold starts from is worked out (still gaining fast on the whole
   * throttle, it needs little to keep the speed; hardly gaining, it needs nearly all).
   * `holdEase`: how far under the speed (a share of it) the throttle is whole again.
   * `holdRate`: how fast the throttle that keeps the speed is found (shares of the throttle a
   * second for each share of the speed off).
   */
  holdNear: 0.02,
  holdLag: 5,
  holdEase: 0.15,
  holdRate: 3,
});

/** The one implementation of {@link Monowheel}. */
export class JoltMonowheel implements Monowheel {
  readonly #world: MonowheelWorld;
  readonly #constraint: JoltInstance<'VehicleConstraint'>;
  readonly #listener: JoltInstance<'VehicleConstraintStepListener'>;
  readonly #controller: JoltInstance<'WheeledVehicleController'>;
  readonly #scratch: JoltInstance<'Vec3'>;
  /** The spring's length with the wheel at rest. */
  readonly #rest: number;
  readonly #maxLean: number;
  /** Further than this from the thing's middle, a tyre's place is not this step's (metres). */
  readonly #reach: number;
  readonly #maxTurn: number;
  #forward = 0;
  #right = 0;
  #brake = 0;
  /** The steering eased toward what was asked. */
  #eased = 0;
  /** The throttle of the step before: backing up starts only once it has stopped. */
  #was = 0;
  /** True while the hold at the top speed has the throttle, and the throttle it has found to keep it. */
  #holding = false;
  #found = 0;
  /** Its speed the step before, and how fast it is gaining speed (metres a second each second). */
  #before = 0;
  #gain = 0;
  #lean = 0;
  #pitch = 0;
  /** The turn it is brought to, radians a second about up: what is asked, eased. */
  #turn = 0;
  /** What a step's forces add to its turn, learnt, and taken off what it is set to. */
  #drift = 0;
  /** The spin about up as the last step left it, radians a second. */
  #stepLeft = 0;
  /** How many steps running a spin has been written on it since, the way it is steered; and true while such a spin is followed (an asked turn). */
  #pushed = 0;
  #asked = false;
  /** How many steps running nothing has gone on asking, while a spin is followed. */
  #idle = 0;
  /** What holds the frame level against a lasting push in an asked turn, radians a second each second. */
  #levelHold = 0;
  /** The lean it is brought to and how fast that is changing: the lean wanted, without a jolt. */
  #leanTo = 0;
  #leanRate = 0;
  /** The way it heads while nothing is asked (radians about up), or null while it is steered. */
  #heading: number | null = null;
  #disposed = false;
  #balanced = true;
  topSpeed: number;

  /**
   * @param world What the physics world hands over.
   * @param spec The wheel and the engine.
   */
  constructor(world: MonowheelWorld, spec: MonowheelSpec) {
    this.#world = world;
    this.topSpeed = spec.topSpeed ?? 14;
    this.#maxLean = spec.lean ?? MONOWHEEL.lean;
    this.#reach = 2 * spec.wheel.radius;
    this.#maxTurn = spec.turn ?? 1.5;
    const { jolt } = world;
    const { wheel } = spec;
    const settings = new jolt.VehicleConstraintSettings();
    // The balance below holds it; this is only the furthest a knock may tip it.
    settings.mMaxPitchRollAngle = Math.PI / 3;
    const dir = new jolt.Vec3(0, -1, 0);
    const up = new jolt.Vec3(0, 1, 0);
    const at = new jolt.Vec3(0, 0, 0);
    const mass = 1 / world.body.GetMotionProperties().GetInverseMass();
    const hertz = wheel.frequency ?? 4;
    const rate = 2 * Math.PI * hertz;
    // The spring is given as a stiffness with a preload, so that the whole weight holds it
    // exactly at rest (free length less the sag is the rest length).
    const sag = world.gravity / (rate * rate);
    const length = 0.3;
    this.#rest = length;
    const w = new jolt.WheelSettingsWV();
    at.Set(wheel.axle[0], wheel.axle[1] + length, wheel.axle[2]);
    w.mPosition = at;
    w.mSuspensionDirection = dir;
    w.mSteeringAxis = up;
    w.mWheelUp = up;
    w.mRadius = wheel.radius;
    w.mWidth = wheel.width;
    w.mSuspensionMinLength = Math.max(0.02, length - wheel.up);
    w.mSuspensionMaxLength = length + wheel.down;
    w.mSuspensionPreloadLength = Math.max(0, sag - wheel.down);
    w.mSuspensionSpring.mMode = jolt.ESpringMode_StiffnessAndDamping;
    w.mSuspensionSpring.mStiffness = mass * rate * rate;
    w.mSuspensionSpring.mDamping = 2 * (wheel.damping ?? 0.7) * mass * rate;
    w.mMaxSteerAngle = 0;
    w.mInertia = MONOWHEEL.ringInertia;
    // One wide tyre: it holds more sideways than a motorbike's.
    const grip = w.mLateralFriction;
    grip.Clear();
    grip.AddPoint(0, 0);
    grip.AddPoint(3, MONOWHEEL.gripPeak);
    grip.AddPoint(20, MONOWHEEL.gripSlide);
    w.mMaxBrakeTorque = wheel.brake;
    w.mMaxHandBrakeTorque = wheel.brake;
    settings.mWheels.push_back(w);
    const controller = new jolt.WheeledVehicleControllerSettings();
    controller.mEngine.mMaxTorque = spec.torque ?? 220;
    controller.mEngine.mMinRPM = 1000;
    controller.mEngine.mMaxRPM = 9000;
    controller.mTransmission.mShiftDownRPM = 2000;
    controller.mTransmission.mShiftUpRPM = 7000;
    controller.mTransmission.mClutchStrength = 2;
    controller.mDifferentials.resize(1);
    const differential = controller.mDifferentials.at(0);
    differential.mLeftWheel = -1;
    differential.mRightWheel = 0;
    // A great ring turns slowly for the ground it covers: the drive is geared down to it.
    differential.mDifferentialRatio = 3.42 * Math.max(1, wheel.radius / 0.35);
    settings.mController = controller;
    this.#constraint = new jolt.VehicleConstraint(world.body, settings);
    // The system holds one count of the constraint and this thing another, so it outlives
    // `RemoveConstraint` until `dispose` lets it go.
    this.#constraint.AddRef();
    // A cylinder with a fully round edge: the tyre still meets the ground when it leans.
    const tester = new jolt.VehicleCollisionTesterCastCylinder(world.slot, 1);
    this.#constraint.SetVehicleCollisionTester(tester);
    world.system.AddConstraint(this.#constraint);
    this.#listener = new jolt.VehicleConstraintStepListener(this.#constraint);
    world.system.AddStepListener(this.#listener);
    this.#controller = jolt.castObject(
      this.#constraint.GetController(),
      jolt.WheeledVehicleController,
    );
    this.#scratch = new jolt.Vec3(0, 0, 0);
    jolt.destroy(dir);
    jolt.destroy(up);
    jolt.destroy(at);
  }

  drive(forward: number, right: number, brake: number): void {
    this.#forward = Math.max(-1, Math.min(1, forward));
    this.#right = Math.max(-1, Math.min(1, right));
    this.#brake = Math.max(0, Math.min(1, brake));
  }

  /**
   * Hand the rider's wishes to Jolt for the step about to run, and keep the balance.
   *
   * @param dt The step, seconds.
   */
  before(dt: number): void {
    if (this.#disposed) return;
    const { body, bodies, bodyId } = this.#world;
    let forward = this.#forward;
    let brake = this.#brake;
    const speed = this.speed;
    // Asked to go the other way while still rolling: brake to a stop first, as a rider does.
    if (forward * this.#was < 0 || (forward < 0 && speed > 0.5) || (forward > 0 && speed < -0.5)) {
      if (Math.abs(speed) > 0.3) {
        brake = 1;
        forward = 0;
      }
    }
    if (Math.abs(speed) <= 0.3 || forward * speed >= 0) this.#was = this.#forward;
    // Under throttle it is held at its top speed (backing up, the throttle is let go at half of
    // it), and past it the brake comes on a little: a great ring keeps what speed a slope or a
    // lean gives it. Its drive answers slowly (a soft clutch: at a steady throttle it takes
    // seconds to come to the speed that throttle gives), so it is brought up on the whole
    // throttle, and only just under the speed does the hold take over: from about the throttle
    // that keeps the speed, it finds the one that does, rising while the thing is short of it
    // and falling while it is past. Let go only at the speed, it swung a
    // metre a second about it for good; eased off from well under it, as a motorbike is, it
    // hung short of it for seconds.
    // How fast it is gaining speed, evened over a fifth of a second.
    this.#gain += ((speed - this.#before) / dt - this.#gain) * (1 - Math.exp(-dt / 0.2));
    this.#before = speed;
    if (forward > 0) {
      const top = this.topSpeed;
      // 1 where the throttle is whole again, 0 at the top speed.
      const near = (top - speed) / (MONOWHEEL.holdEase * top);
      if (!this.#holding && speed >= (1 - MONOWHEEL.holdNear) * top) {
        this.#holding = true;
        // The throttle that about keeps this speed: the whole of it would take the thing as
        // much faster as it gains in the time its drive takes to answer.
        const keeps = speed / (speed + MONOWHEEL.holdLag * Math.max(0, this.#gain));
        this.#found = Math.max(0, Math.min(1, keeps - near));
      } else if (this.#holding && near >= 1) this.#holding = false;
      if (this.#holding) {
        this.#found = Math.max(
          0,
          Math.min(1, this.#found + MONOWHEEL.holdRate * ((top - speed) / top) * dt),
        );
        forward *= Math.max(0, Math.min(1, near + this.#found));
      }
    } else this.#holding = false;
    if (forward < 0 && speed < -this.topSpeed / 2) forward = 0;
    const over = speed > 0 ? speed - this.topSpeed : -speed - this.topSpeed / 2;
    if (over > 0) brake = Math.max(brake, Math.min(0.5, over / 4));
    const come = MONOWHEEL.steerRate * dt;
    this.#eased += Math.max(-come, Math.min(come, this.#right - this.#eased));
    this.#controller.SetDriverInput(forward, 0, brake, 0);
    const asked = forward !== 0 || this.#eased !== 0;
    if (asked) bodies.ActivateBody(bodyId);
    if (!bodies.IsActive(bodyId)) return;

    // The body's own axes in the world, from its turn.
    const q = body.GetRotation();
    const x = q.GetX();
    const y = q.GetY();
    const z = q.GetZ();
    const w = q.GetW();
    const fx = 2 * (x * z + w * y);
    const fy = 2 * (y * z - w * x);
    const fz = 1 - 2 * (x * x + y * y);
    const ux = 2 * (x * y - w * z);
    const uy = 1 - 2 * (x * x + z * z);
    const uz = 2 * (y * z + w * x);
    // The way it heads over the ground, and its left across that.
    const flat = Math.hypot(fx, fz);
    if (flat < 1e-3) return; // standing on its nose: nothing sensible to hold
    const hx = fx / flat;
    const hz = fz / flat;
    const sx = hz;
    const sz = -hx;
    // Nose down is positive (a right-handed turn about its left); to its right is positive
    // (a right-handed turn about the way it heads).
    const pitch = -Math.asin(Math.max(-1, Math.min(1, fy)));
    const lean = Math.atan2(-(ux * sx + uz * sz), uy);
    this.#pitch = pitch;
    this.#lean = lean;

    const av = body.GetAngularVelocity();
    let ox = av.GetX();
    let oy = av.GetY();
    let oz = av.GetZ();
    const aboutHeading = ox * hx + oz * hz;
    const aboutLeft = ox * sx + oz * sz;
    if (!this.#balanced) {
      // Nothing holds it: neither its turning nor its middle is touched, and what it would be
      // brought to is where it is, so that held again it starts from there without a jolt.
      this.#turn = oy;
      this.#drift = 0;
      this.#stepLeft = oy;
      this.#pushed = 0;
      this.#asked = false;
      this.#levelHold = 0;
      this.#idle = 0;
      this.#leanTo = lean;
      this.#leanRate = Math.max(-MONOWHEEL.leanSwing, Math.min(MONOWHEEL.leanSwing, aboutHeading));
      this.#heading = null;
      return;
    }

    // The turn: the steer asks a rate, and it gets it up to its most turn and never faster
    // than the most lean can hold at this speed; crawling, the rider scoots it round, and at
    // rest it does not spin on the spot.
    const fast = Math.abs(speed);
    const gravity = this.#world.gravity;
    // Its speed over the ground, whichever way it points: sliding, it is not let turn harder.
    const travel = body.GetLinearVelocity();
    const ground = Math.hypot(travel.GetX(), travel.GetZ());
    const most = Math.min(
      this.#maxTurn,
      (gravity * Math.tan(this.#maxLean)) / Math.max(fast, ground, 0.01),
    );
    const moving = Math.min(1, fast / MONOWHEEL.crawl);
    const going = speed < -0.3 ? -1 : 1;
    // To the right is a turn the other way about up; backing up, the same key swings its
    // tail the same way a wheeled thing's does.
    let turn = -Math.max(-most, Math.min(most, this.#eased * MONOWHEEL.steerTurn)) * moving * going;
    // With nothing asked it holds the way it heads: braking or a bump does not swing it
    // round. A knock that turns it far is taken as its new heading.
    if (Math.abs(this.#eased) < 0.02 && fast > MONOWHEEL.crawl) {
      const heading = Math.atan2(hx, hz);
      if (this.#heading === null) this.#heading = heading;
      let off = this.#heading - heading;
      off -= Math.round(off / (2 * Math.PI)) * 2 * Math.PI;
      if (Math.abs(off) > MONOWHEEL.headingLost) {
        this.#heading = heading;
        off = 0;
      }
      turn += Math.max(-most, Math.min(most, MONOWHEEL.headingRate * off));
    } else this.#heading = null;
    // The turn eases to what is asked, and the body is held to that turn: its tyre's push
    // sideways, a little ahead of or behind its middle, would otherwise turn it on (a tenth
    // more at 12 m/s, a sixth more at 32). What the last step's forces added to the turn it
    // was set to is learnt, a fifth of it a step, and taken off.
    //
    // An asked turn: something outside (a game's own turning) may write its spin about up
    // between steps, to turn it harder than its lean can balance. Held to its own turn it undid
    // that every step, and its learning took the rest for its tyre's push and turned LESS (asked
    // 3.6 rad/s at 16 m/s it turned 0.34, where it turns 0.65 by itself). So: while it is steered,
    // a spin WRITTEN on it since the last step ended (`after` keeps the spin that step left),
    // the way it is steered, step after step, is an asked turn, and it is followed, not undone.
    // A knock is not: a hit, a rub against another machine or a landing turns it inside a step,
    // which is not a writing; and a spin written once (a placing) is not step after step. Those
    // are set right the next step as before. Followed, the spin is still eased a little toward
    // its own turn each step: something that goes on asking makes that up, and a spin nobody is
    // asking any more runs back down to its own turn by itself.
    const way = Math.sign(turn);
    const steered =
      way !== 0 && Math.abs(this.#eased) >= MONOWHEEL.askedSteer && fast > MONOWHEEL.crawl;
    const written = (oy - this.#stepLeft) * way;
    if (!this.#asked) {
      if (steered && written > MONOWHEEL.askedOver) this.#pushed += 1;
      else this.#pushed = 0;
      if (this.#pushed >= MONOWHEEL.askedSteps) this.#asked = true;
    } else {
      // Still asked? What goes on asking makes up what is eased off each step (below); when not
      // even a quarter of that is written any more, for a tenth of a second, nobody is asking.
      const over = (oy - (this.#turn - this.#drift)) * way;
      if (written < 0.25 * MONOWHEEL.askedEase * over) this.#idle += 1;
      else this.#idle = 0;
      if (!steered || over <= MONOWHEEL.askedOver / 2 || this.#idle >= MONOWHEEL.askedIdle) {
        this.#asked = false;
        this.#pushed = 0;
        this.#idle = 0;
      }
    }
    if (!this.#asked) {
      this.#drift += (this.#stepLeft - this.#turn - this.#drift) * MONOWHEEL.turnLearn;
      this.#drift = Math.max(-0.3, Math.min(0.3, this.#drift));
    }
    this.#turn += (turn - this.#turn) * (1 - Math.exp(-dt / MONOWHEEL.turnSeconds));
    const turnPush = this.#asked
      ? -MONOWHEEL.askedEase * (oy - (this.#turn - this.#drift))
      : this.#turn - this.#drift - oy;
    // The lean the turn it is really making needs at this speed (so the ground's push stays
    // through its middle whatever knocked it round), and a little shown while crawling.
    const needed = Math.atan((-(oy + turnPush) * speed) / gravity);
    const shown = this.#eased * Math.min(this.#maxLean, MONOWHEEL.crawlLean) * (1 - moving);
    const wantLean = Math.max(-this.#maxLean, Math.min(this.#maxLean, needed + shown));

    // Each is a spring on the angle with its own damping, written on the body's turning
    // rate (so it holds whatever the body weighs or however its weight is spread).
    const kl = MONOWHEEL.leanRate;
    // The lean it is brought to goes to the lean wanted without a jolt: a lean thrown on in
    // a step is a knock to whatever reads its motion (and to its rider).
    const ks = MONOWHEEL.leanFollow;
    const hurry = Math.max(
      -MONOWHEEL.leanSpurt,
      Math.min(MONOWHEEL.leanSpurt, ks * ks * (wantLean - this.#leanTo) - 2 * ks * this.#leanRate),
    );
    this.#leanRate = Math.max(
      -MONOWHEEL.leanSwing,
      Math.min(MONOWHEEL.leanSwing, this.#leanRate + hurry * dt),
    );
    this.#leanTo += this.#leanRate * dt;
    const leanPush =
      hurry * dt +
      (kl * kl * (this.#leanTo - lean) -
        2 * MONOWHEEL.leanDamping * kl * (aboutHeading - this.#leanRate)) *
        dt;
    // Leaning over on a wide tyre's edge lifts its middle a little and then lets it down by
    // more: its middle is moved up and down as that lean moves it, so the tyre neither digs in
    // nor leaves the ground as the lean comes on (left to the spring, it left the ground for a
    // twelfth of a second and came down with a knock). Sideways it is left to its tyre, and to
    // a game that keeps its sideways speed itself. A tyre's place is only believed while it is
    // under the thing: put somewhere else, it stands where it stood until the next step.
    const tyre = this.#constraint.GetWheel(0);
    if (tyre.HasContact()) {
      const on = tyre.GetContactPosition();
      const middle = body.GetCenterOfMassPosition();
      const rx = middle.GetX() - on.GetX();
      const ry = middle.GetY() - on.GetY();
      const rz = middle.GetZ() - on.GetZ();
      // How far its middle is to the side of where its tyre stands, across the way it heads.
      const aside = rx * hz - rz * hx;
      if (Math.hypot(rx, ry, rz) < this.#reach) {
        const carried = body.GetLinearVelocity();
        this.#scratch.Set(carried.GetX(), carried.GetY() + hurry * dt * aside, carried.GetZ());
        body.SetLinearVelocityClamped(this.#scratch);
      }
    }
    // In an asked turn the tyre's drag pushes on the frame for as long as the turn lasts (a turn
    // four or five times harder than its own): on its own spring the frame swung 5 degrees off
    // level and stayed 3 to 5 off. There the frame is held twice as stiffly, and what it takes
    // to hold it level against the lasting push is found, and let go again after. With no asked
    // turn it is none of this, and the frame swings and settles as it did.
    const kp = this.#asked ? MONOWHEEL.askedLevelRate : MONOWHEEL.levelRate;
    if (this.#asked) {
      this.#levelHold += MONOWHEEL.askedLevel * (0 - pitch) * dt;
      this.#levelHold = Math.max(
        -MONOWHEEL.askedLevelMost,
        Math.min(MONOWHEEL.askedLevelMost, this.#levelHold),
      );
    } else if (this.#levelHold !== 0) {
      this.#levelHold *= Math.exp(-dt / 0.25);
      if (Math.abs(this.#levelHold) < 1e-4) this.#levelHold = 0;
    }
    const levelPush =
      (kp * kp * (0 - pitch) - 2 * MONOWHEEL.levelDamping * kp * aboutLeft + this.#levelHold) * dt;
    ox += leanPush * hx + levelPush * sx;
    oz += leanPush * hz + levelPush * sz;
    oy += turnPush;
    this.#scratch.Set(ox, oy, oz);
    body.SetAngularVelocityClamped(this.#scratch);
  }

  /** After the step: the spin about up it was left with, so that what is written on it next is told apart. */
  after(): void {
    if (this.#disposed) return;
    this.#stepLeft = this.#world.body.GetAngularVelocity().GetY();
  }

  read(out: Float32Array): void {
    if (this.#disposed) return;
    const wheel = this.#constraint.GetWheel(0);
    out[0] = this.#rest - wheel.GetSuspensionLength();
    out[1] = 0;
    out[2] = wheel.GetRotationAngle();
    out[3] = wheel.HasContact() ? 1 : 0;
    // A reader that expects two wheels finds the second as the first.
    if (out.length >= 2 * MOTORCYCLE_WHEEL_STRIDE) {
      for (let i = 0; i < MOTORCYCLE_WHEEL_STRIDE; i += 1)
        out[MOTORCYCLE_WHEEL_STRIDE + i] = out[i] ?? 0;
    }
  }

  /**
   * Held upright by its rider, or left to lie down.
   *
   * @returns True while its rider holds it upright; false when nothing holds it.
   */
  get balanced(): boolean {
    return this.#balanced;
  }

  set balanced(on: boolean) {
    if (this.#disposed || on === this.#balanced) return;
    this.#balanced = on;
    this.#constraint.SetMaxPitchRollAngle(on ? Math.PI / 3 : Math.PI);
    this.#world.bodies.ActivateBody(this.#world.bodyId);
  }

  get awake(): boolean {
    return !this.#disposed && this.#world.bodies.IsActive(this.#world.bodyId);
  }

  get lean(): number {
    return this.#lean;
  }

  get pitch(): number {
    return this.#pitch;
  }

  get speed(): number {
    if (this.#disposed) return 0;
    const { body } = this.#world;
    const v = body.GetLinearVelocity();
    const q = body.GetRotation();
    const x = q.GetX();
    const y = q.GetY();
    const z = q.GetZ();
    const w = q.GetW();
    // The body's own forward (+z) in the world, dotted with its velocity.
    return (
      v.GetX() * (2 * (x * z + w * y)) +
      v.GetY() * (2 * (y * z - w * x)) +
      v.GetZ() * (1 - 2 * (x * x + y * y))
    );
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const { jolt, system } = this.#world;
    system.RemoveStepListener(this.#listener);
    system.RemoveConstraint(this.#constraint);
    jolt.destroy(this.#listener);
    jolt.destroy(this.#scratch);
    this.#constraint.Release();
    this.#world.release(this);
  }
}
