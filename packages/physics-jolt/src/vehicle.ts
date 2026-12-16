/**
 * A motorbike on Jolt's own vehicle support: a body that is already in the world gets two
 * wheels, an engine and Jolt's motorcycle controller, which leans it into a turn and holds
 * it upright at rest.
 *
 * The wheels are not bodies. Jolt casts each wheel's cylinder down its suspension from the
 * body every step, pushes the body up by the spring, and turns the wheel by the ground it
 * covers. What a game draws is read back per step: how far each wheel has risen on its
 * springing, how far it is steered, and how far it has turned.
 */
import type { JoltInstance, JoltModule } from './jolt.js';

/** One wheel of a {@link MotorcycleSpec}. Metres and radians, in the body's own frame. */
export interface MotorcycleWheel {
  /** Where the axle's middle is with the bike at rest, from the body's origin. */
  readonly axle: readonly [number, number, number];
  /** The tyre's radius. */
  readonly radius: number;
  /** The tyre's width. */
  readonly width: number;
  /** How far the axle may rise from rest (the springing closes). */
  readonly up: number;
  /** How far the axle may sink from rest (the springing opens). */
  readonly down: number;
  /** How far the wheel steers each way, radians; 0 for a wheel that does not steer. */
  readonly steer: number;
  /** True for the wheel the engine drives. */
  readonly driven: boolean;
  /** The most the brake holds, newton metres. */
  readonly brake: number;
  /** How quick the springing is, hertz. Default 2. */
  readonly frequency?: number;
  /** How fast the springing settles: 0 never, 1 at once without overshoot. Default 0.6. */
  readonly damping?: number;
}

/** What {@link PhysicsWorld.createMotorcycle} is asked. */
export interface MotorcycleSpec {
  /** The body the bike is: dynamic, already in the world, its shape clear of the ground. */
  readonly body: number;
  /** The front wheel, then the rear. */
  readonly wheels: readonly [MotorcycleWheel, MotorcycleWheel];
  /** What the wheels roll on: the collision mask of the casts. */
  readonly mask: number;
  /** The layer the wheels' casts are made as. */
  readonly layer: number;
  /** The engine's most torque, newton metres. Default 150. */
  readonly torque?: number;
  /** How far the bike leans into a turn at most, radians. Default 45 degrees. */
  readonly lean?: number;
  /** The speed the bike is held at under throttle, metres a second. Default 14. */
  readonly topSpeed?: number;
}

/** How many numbers {@link Motorcycle.read} writes per wheel. */
export const MOTORCYCLE_WHEEL_STRIDE = 4;

/** A motorbike in the world. */
export interface Motorcycle {
  /**
   * What the rider asks: `forward` from -1 (back) to 1, `right` from -1 (left) to 1,
   * `brake` from 0 to 1. Held until the next call.
   *
   * @param forward Throttle; negative backs up once the bike has stopped.
   * @param right Steering to the right.
   * @param brake Both brakes.
   */
  drive(forward: number, right: number, brake: number): void;
  /**
   * The wheels after the last step, front then rear, four numbers each: how far the axle
   * has risen from rest (metres, up positive), how far the wheel is steered (radians,
   * right-handed about up: to the left positive), how far it has turned (radians, rolling
   * forward positive), and 1 when it is on the ground.
   *
   * @param out At least `2 * MOTORCYCLE_WHEEL_STRIDE` long.
   */
  read(out: Float32Array): void;
  /** Metres a second along the bike's own forward. */
  readonly speed: number;
  /** False while the body sleeps: nothing about the wheels changes until something wakes it. */
  readonly awake: boolean;
  /** The speed the bike is held at under throttle, metres a second (half of it backing up). */
  topSpeed: number;
  /**
   * Held upright by its rider (true, the default): it leans into a turn and stands at rest.
   * False: nobody aboard, nothing holds it, and it falls over and slides as a machine does.
   */
  balanced: boolean;
  /** Take the wheels and the engine off the body; the body stays. */
  dispose(): void;
}

/** What the world hands a motorbike to build itself with. */
export interface MotorcycleWorld {
  readonly jolt: JoltModule;
  readonly system: JoltInstance<'PhysicsSystem'>;
  readonly bodies: JoltInstance<'BodyInterface'>;
  /** The body, locked for nothing: the world is single-threaded. */
  readonly body: JoltInstance<'Body'>;
  readonly bodyId: JoltInstance<'BodyID'>;
  /** The object layer for the wheels' `(layer, mask)`. */
  readonly slot: number;
  /** The motorbike is gone: take it off the world's list. */
  readonly release: (bike: JoltMotorcycle) => void;
}

/**
 * How far a spring sinks under the weight it carries: gravity over the square of the
 * springing's angular rate.
 *
 * @param hertz How quick the springing is.
 * @returns Metres.
 */
const sag = (hertz: number): number => 9.81 / (2 * Math.PI * hertz) ** 2;

/** How far below its top speed a bike's throttle starts to ease, as a share of that speed. */
const EASE = 0.2;
/** How many times the bike's own speed its driven wheel's rim may run and count as no spare spin. */
const RIM_AHEAD = 1.3;
/** How much of the driven wheel's spare spin (metres a second at the rim) counts as speed still to come. */
const CARRY = 0.25;
/** How near its top speed (in shares of `EASE`) the hold starts to look for the throttle that keeps it. */
const HOLD_FROM = 0.5;
/** How fast it finds it: shares of the throttle a second, for each share of the top speed still missing. */
const HOLD_RATE = 6;
/** The most throttle the hold keeps on at the top speed. */
const HOLD_MOST = 0.8;

/**
 * The hold of the lean. `mass`, `tall` and `roll`: the bike Jolt's own hold suits (kilograms,
 * the height of its middle over the ground in metres, and how hard it is to roll about the way
 * it heads, kilogram metres squared); a machine gets the hold in proportion to its weight times
 * that height. `steady`: the most times that bike's hold a body may have for each time it is
 * as hard to roll. `lead`: how fast a heavier machine is started rolling into a turn as its
 * bars come over, radians a second for the whole steer and the whole of its extra weight;
 * `leadFrom`: the speed (metres a second) from which the lead is whole.
 */
export const LEAN = Object.freeze({
  mass: 350,
  tall: 0.31,
  roll: 44.7,
  steady: 1.35,
  lead: 6,
  leadFrom: 6,
});

/** The one implementation of {@link Motorcycle}. */
export class JoltMotorcycle implements Motorcycle {
  readonly #world: MotorcycleWorld;
  readonly #constraint: JoltInstance<'VehicleConstraint'>;
  readonly #listener: JoltInstance<'VehicleConstraintStepListener'>;
  readonly #controller: JoltInstance<'MotorcycleController'>;
  /** The spring's length with each wheel at rest. */
  readonly #rest: [number, number];
  #forward = 0;
  #right = 0;
  #brake = 0;
  /** The steering eased toward what was asked, so a key does not snap the bars. */
  #eased = 0;
  /** The throttle of the step before: backing up starts only once the bike has stopped. */
  #was = 0;
  /** The throttle the hold has found to keep the top speed, 0 away from it. */
  #hold = 0;
  /** Which wheel the engine drives, and its radius. */
  readonly #driven: number;
  readonly #rim: number;
  #disposed = false;
  #balanced = true;
  /** How fast it is started rolling into a turn as the bars come over, radians a second for the whole steer (0 for the bike the hold was found on). */
  readonly #lead: number;
  readonly #scratch: JoltInstance<'Vec3'>;
  topSpeed: number;

  /**
   * @param world What the physics world hands over.
   * @param spec The wheels and the engine.
   */
  constructor(world: MotorcycleWorld, spec: MotorcycleSpec) {
    this.#world = world;
    this.#scratch = new world.jolt.Vec3(0, 0, 0);
    this.topSpeed = spec.topSpeed ?? 14;
    this.#driven = spec.wheels[0].driven ? 0 : 1;
    this.#rim = spec.wheels[this.#driven].radius;
    const { jolt } = world;
    const settings = new jolt.VehicleConstraintSettings();
    settings.mMaxPitchRollAngle = Math.PI / 3;
    const rest: number[] = [];
    const dir = new jolt.Vec3(0, -1, 0);
    const up = new jolt.Vec3(0, 1, 0);
    const at = new jolt.Vec3(0, 0, 0);
    // How the weight is shared: by where the body's centre of mass lies between the two axles.
    const mass = 1 / world.body.GetMotionProperties().GetInverseMass();
    const centre = world.body.GetShape().GetCenterOfMass().GetZ();
    const [front, rear] = spec.wheels;
    const span = front.axle[2] - rear.axle[2];
    const onFront = Math.min(0.8, Math.max(0.2, span === 0 ? 0.5 : (centre - rear.axle[2]) / span));
    spec.wheels.forEach((wheel, n) => {
      const w = new jolt.WheelSettingsWV();
      const hertz = wheel.frequency ?? 2;
      const rate = 2 * Math.PI * hertz;
      const carried = mass * (n === 0 ? onFront : 1 - onFront);
      // The spring hangs from a point over the axle. It is given as a stiffness (not as a
      // frequency, which Jolt would work out against the body's turning as well) so that the
      // weight it carries holds it exactly at rest: free length less the sag is the rest length.
      const preload = Math.max(0, sag(hertz) - wheel.down);
      const length = 0.3;
      rest.push(length);
      at.Set(wheel.axle[0], wheel.axle[1] + length, wheel.axle[2]);
      w.mPosition = at;
      w.mSuspensionDirection = dir;
      w.mSteeringAxis = up;
      w.mWheelUp = up;
      w.mRadius = wheel.radius;
      w.mWidth = wheel.width;
      w.mSuspensionMinLength = Math.max(0.02, length - wheel.up);
      w.mSuspensionMaxLength = length + wheel.down;
      w.mSuspensionPreloadLength = preload;
      w.mSuspensionSpring.mMode = jolt.ESpringMode_StiffnessAndDamping;
      w.mSuspensionSpring.mStiffness = carried * rate * rate;
      w.mSuspensionSpring.mDamping = 2 * (wheel.damping ?? 0.6) * carried * rate;
      w.mMaxSteerAngle = wheel.steer;
      w.mMaxBrakeTorque = wheel.brake;
      w.mMaxHandBrakeTorque = wheel.driven ? wheel.brake : 0;
      settings.mWheels.push_back(w);
    });
    this.#rest = [rest[0] ?? 0.3, rest[1] ?? 0.3];
    const controller = new jolt.MotorcycleControllerSettings();
    controller.mEngine.mMaxTorque = spec.torque ?? 150;
    controller.mEngine.mMinRPM = 1000;
    controller.mEngine.mMaxRPM = 10000;
    controller.mTransmission.mShiftDownRPM = 2000;
    controller.mTransmission.mShiftUpRPM = 8000;
    controller.mTransmission.mClutchStrength = 2;
    controller.mMaxLeanAngle = spec.lean ?? Math.PI / 4;
    // Jolt's hold of the lean is one strength, right for the bike it was found on. What tips a
    // machine in a turn grows with its weight and with how high its middle is over the ground,
    // so the hold is given in that proportion (never less than once: that bike and anything
    // lighter or lower lean exactly as they did); and never so strong for how hard the body is
    // to roll that one step would carry it past where it is brought.
    const foot = Math.min(front.axle[1] - front.radius, rear.axle[1] - rear.radius);
    const tall = world.body.GetShape().GetCenterOfMass().GetY() - foot;
    const roll = 1 / world.body.GetMotionProperties().GetInverseInertiaDiagonal().GetZ();
    const weigh = Math.max(
      1,
      Math.min((mass * tall) / (LEAN.mass * LEAN.tall), (LEAN.steady * roll) / LEAN.roll),
    );
    controller.mLeanSpringConstant *= weigh;
    controller.mLeanSpringDamping *= weigh;
    // A heavier body rolls more slowly, so where it is brought to is evened out over as much
    // longer: read off the ground's push step by step, a heavy machine on wide tyres rocked from
    // one shoulder of its tyres to the other, two or three times a second, straight or turning.
    controller.mLeanSmoothingFactor = 1 - (1 - controller.mLeanSmoothingFactor) / weigh;
    // ... and the lean is led for as much of the turn's first push as that evening-out waits.
    this.#lead = LEAN.lead * (1 - 1 / weigh);
    controller.mDifferentials.resize(1);
    const differential = controller.mDifferentials.at(0);
    differential.mLeftWheel = -1;
    differential.mRightWheel = spec.wheels[0].driven ? 0 : 1;
    // Primary and final drive together, as a road bike's.
    differential.mDifferentialRatio = (1.93 * 40) / 16;
    settings.mController = controller;
    this.#constraint = new jolt.VehicleConstraint(world.body, settings);
    // The system holds one count of the constraint and this bike another, so it outlives
    // `RemoveConstraint` until `dispose` lets it go.
    this.#constraint.AddRef();
    // A cylinder with a fully round edge: the tyre still meets the ground when the bike leans.
    const tester = new jolt.VehicleCollisionTesterCastCylinder(world.slot, 1);
    this.#constraint.SetVehicleCollisionTester(tester);
    world.system.AddConstraint(this.#constraint);
    this.#listener = new jolt.VehicleConstraintStepListener(this.#constraint);
    world.system.AddStepListener(this.#listener);
    this.#controller = jolt.castObject(this.#constraint.GetController(), jolt.MotorcycleController);
    this.#controller.EnableLeanController(true);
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
   * Hand the rider's wishes to Jolt for the step about to run.
   *
   * @param dt The step, seconds.
   */
  before(dt: number): void {
    if (this.#disposed) return;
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
    // Toward its top speed the throttle eases off and the bike is held AT that speed (backing
    // up, the throttle is let go at half of it).
    if (forward > 0) {
      const top = this.topSpeed;
      // What the hold goes by is the bike's own speed and what is still to come: a heavy bike's
      // engine and driven wheel, spun up far ahead of it, go on pushing after the throttle is
      // let go (a bike of 800 kg ran to 15.7 m/s on 12), so a share of the rim's spare speed
      // counts as speed already. A wheel that grips, or slips a little, has none to spare.
      const rim = this.#constraint.GetWheel(this.#driven).GetAngularVelocity() * this.#rim;
      const spare = Math.max(0, rim - RIM_AHEAD * speed);
      // 1 where the throttle starts to ease, 0 at the top speed.
      const near = (top - speed - CARRY * spare) / (EASE * top);
      if (near >= 1) this.#hold = 0;
      else if (spare === 0 && near < HOLD_FROM && near > -HOLD_FROM) {
        // Close to its top speed, the throttle that keeps it there is found: a bike that needs a
        // third of its throttle to hold the speed settles on the speed, not short of it.
        this.#hold = Math.max(
          0,
          Math.min(HOLD_MOST, this.#hold + HOLD_RATE * ((top - speed) / top) * dt),
        );
      }
      forward *= Math.max(0, Math.min(1, near + this.#hold));
      // Past it the brakes hold the bike back, the more the further past.
      if (speed > top) brake = Math.max(brake, Math.min(0.6, (speed / top - 1) * 8));
    } else this.#hold = 0;
    if (forward < 0 && speed < -this.topSpeed / 2) forward = 0;
    // The bars are eased toward what was asked, so a key does not snap them.
    const rate = 4 * dt;
    const bars = this.#eased;
    this.#eased += Math.max(-rate, Math.min(rate, this.#right - this.#eased));
    this.#controller.SetDriverInput(forward, this.#eased, brake, 0);
    // A sleeping body does not drive off: wake it when anything is asked.
    if (forward !== 0 || this.#eased !== 0) this.#world.bodies.ActivateBody(this.#world.bodyId);
    // The lead: as the bars come over, a heavy machine is started rolling into the turn (and
    // back up as they come straight), by so much a step for each share of the steer. Its hold
    // is evened out (above) and answers the turn's first push late; without the lead that push
    // rolled it out of the turn for a moment. Written on its turning rate, so the same for any
    // weight; none below a walking pace, where a turn needs no lean.
    const coming = this.#eased - bars;
    if (this.#lead > 0 && coming !== 0 && this.#balanced) {
      const { body } = this.#world;
      const q = body.GetRotation();
      const x = q.GetX();
      const y = q.GetY();
      const z = q.GetZ();
      const w = q.GetW();
      const fx = 2 * (x * z + w * y);
      const fy = 2 * (y * z - w * x);
      const fz = 1 - 2 * (x * x + y * y);
      // To the right is a right-handed turn about the way it heads.
      const by = this.#lead * coming * Math.max(-1, Math.min(1, speed / LEAN.leadFrom));
      const turning = body.GetAngularVelocity();
      this.#scratch.Set(
        turning.GetX() + fx * by,
        turning.GetY() + fy * by,
        turning.GetZ() + fz * by,
      );
      body.SetAngularVelocityClamped(this.#scratch);
    }
  }

  /** After the step: a motorbike keeps nothing from it (Jolt's own controller turns it). */
  after(): void {
    // Nothing to keep.
  }

  read(out: Float32Array): void {
    if (this.#disposed) return;
    for (let i = 0; i < 2; i += 1) {
      const wheel = this.#constraint.GetWheel(i);
      const o = i * MOTORCYCLE_WHEEL_STRIDE;
      out[o] = (this.#rest[i] ?? 0.3) - wheel.GetSuspensionLength();
      out[o + 1] = wheel.GetSteerAngle();
      out[o + 2] = wheel.GetRotationAngle();
      out[o + 3] = wheel.HasContact() ? 1 : 0;
    }
  }

  get awake(): boolean {
    return !this.#disposed && this.#world.bodies.IsActive(this.#world.bodyId);
  }

  get balanced(): boolean {
    return this.#balanced;
  }

  set balanced(on: boolean) {
    if (this.#disposed || on === this.#balanced) return;
    this.#balanced = on;
    this.#controller.EnableLeanController(on);
    // Ridden, the constraint holds it within 60 degrees of upright; let go, it may lie down.
    this.#constraint.SetMaxPitchRollAngle(on ? Math.PI / 3 : Math.PI);
    this.#world.bodies.ActivateBody(this.#world.bodyId);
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
