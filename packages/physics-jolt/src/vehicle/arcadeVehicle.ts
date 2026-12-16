import type { JoltInstance } from '../jolt';
import type { PhysicsWorld, Quat, Vec3 } from '../world';
import { ArcadeContact, chassisAxes } from './arcadeContacts';
import {
  createVehicleStepOutput,
  type VehicleInput,
  type VehicleSettings,
  type VehicleState,
} from './handlingTypes';
import { resolveVehicleSettings, sanitizeVehicleInput } from './handlingSettings';
import { stepVehicleHandling } from './handlingStep';
import { applyVehicleForces } from './arcadeForces';

/**
 * World-owned attachment; stale handles remain invalid after body id recycling.
 *
 * @example
 * const vehicle = world.createArcadeVehicle(body, settings);
 * world.setVehicleInput(vehicle, { throttle: 1, steer: 0, brake: 0, handbrake: 0 });
 * world.step(1 / 60);
 */
export class ArcadeVehicle {
  readonly output = createVehicleStepOutput();
  readonly contacts = Array.from({ length: 4 }, () => new ArcadeContact());
  readonly input: VehicleInput = { throttle: 0, steer: 0, brake: 1, handbrake: 0 };
  readonly pose = new Float32Array(7);
  readonly right: [number, number, number] = [1, 0, 0];
  readonly up: [number, number, number] = [0, 1, 0];
  readonly forward: [number, number, number] = [0, 0, 1];
  readonly down: [number, number, number] = [0, -1, 0];
  readonly impulse: [number, number, number] = [0, 0, 0];
  readonly velocity: [number, number, number] = [0, 0, 0];
  readonly settings: Readonly<VehicleSettings>;
  readonly filter;
  live = true;
  /** Incremented by reset/teleport so readers can discard interpolation history. */
  teleport = 0;
  gripScale = 1;

  constructor(
    readonly world: PhysicsWorld,
    readonly body: number,
    readonly chassis: JoltInstance<'Body'>,
    readonly bodyOf: (id: number) => JoltInstance<'Body'> | null,
    readonly enabled: () => boolean,
    readonly mask: number,
    layer: number,
    settings: Readonly<VehicleSettings>,
    initial?: Readonly<VehicleState>,
  ) {
    this.settings = resolveVehicleSettings('arcade', settings);
    this.filter = { ignoreBody: body, ignoreSensors: true, layer };
    if (initial) {
      Object.assign(this.output.state, initial, { wheels: this.output.state.wheels });
      for (let i = 0; i < 4; i++) Object.assign(this.output.state.wheels[i], initial.wheels[i]);
    }
  }

  /**
   * Submit one fixed step's intent, rejecting nonfinite controls/modifiers.
   *
   * @param input - Finite normalized control intent.
   * @param gripScale - Tire grip multiplier clamped to [0,1].
   */
  setInput(input: Readonly<VehicleInput>, gripScale = 1): void {
    this.assertLive();
    if (!Number.isFinite(gripScale)) throw new RangeError('Nonfinite vehicle grip');
    sanitizeVehicleInput(input, this.input);
    this.gripScale = Math.max(0, Math.min(1, gripScale));
  }

  /**
   * Borrowed telemetry, updated after Jolt advances.
   *
   * @returns The attachment-owned state.
   */
  state(): Readonly<VehicleState> {
    this.assertLive();
    return this.output.state;
  }

  /** Clear integrator, contacts, transient input and modifier history. */
  clear(): void {
    const s = this.output.state;
    s.speed = s.supportBits = s.steer = 0;
    s.reversing = s.braking = false;
    for (let i = 0; i < 4; i++) {
      const w = s.wheels[i];
      w.compression = w.spin = w.slip = 0;
      w.grip = 1;
      this.contacts[i].supported = false;
      const force = this.output.wheels[i];
      force.normal = force.forward = force.lateral = 0;
    }
    this.neutral();
    this.teleport++;
  }

  /**
   * Teleport to a pose and arrive at rest.
   *
   * @param pose - World-space pose.
   * @param pose.position - World-space position in metres.
   * @param pose.rotation - Orientation in xyzw order.
   */
  reset(pose: { position: Vec3; rotation: Quat }): void {
    this.assertLive();
    this.world.setTransform(this.body, pose.position, pose.rotation, true);
  }

  /**
   * Run before the world advances; all JS/native scratch is attachment-owned.
   *
   * @param dt - Fixed step duration in seconds.
   */
  before(dt: number): void {
    if (!this.enabled()) {
      this.neutral();
      return;
    }
    this.world.readBodyPose(this.body, this.pose, 0);
    chassisAxes(this.pose, this.right, this.up, this.forward);
    const v = this.chassis.GetLinearVelocity();
    const speed =
      v.GetX() * this.forward[0] + v.GetY() * this.forward[1] + v.GetZ() * this.forward[2];
    const tilt = Math.acos(Math.max(-1, Math.min(1, this.up[1])));
    for (let i = 0; i < 4; i++) this.sampleContact(i);
    stepVehicleHandling(
      this.settings,
      this.input,
      this.contacts,
      speed,
      tilt,
      dt,
      this.output.state,
      this.output,
    );
    applyVehicleForces(this, dt);
    this.neutral();
  }

  /** Refresh derived post-step telemetry while preserving integration state. */
  after(): void {
    if (!this.enabled()) return;
    this.world.readBodyPose(this.body, this.pose, 0);
    chassisAxes(this.pose, this.right, this.up, this.forward);
    const v = this.chassis.GetLinearVelocity();
    this.output.state.speed =
      v.GetX() * this.forward[0] + v.GetY() * this.forward[1] + v.GetZ() * this.forward[2];
    let bits = 0;
    for (let i = 0; i < 4; i++) {
      const c = this.sampleContact(i);
      if (c.supported) bits |= 1 << i;
      this.output.state.wheels[i].compression = c.supported ? c.compression : 0;
      this.output.state.wheels[i].slip =
        Math.hypot(c.lateralSpeed, c.forwardSlip) / Math.max(1, Math.abs(c.forwardSpeed));
    }
    this.output.state.supportBits = bits;
  }

  /** Detach handling without destroying the chassis; safe to repeat. */
  dispose(): void {
    this.world.removeVehicle(this);
  }

  private sampleContact(i: number): ArcadeContact {
    const c = this.contacts[i];
    c.sample(
      this.world,
      this.settings.wheels[i],
      this.pose,
      this.right,
      this.up,
      this.forward,
      this.output.state.steer,
      this.mask,
      this.filter,
      this.chassis,
      this.bodyOf,
      this.velocity,
      this.down,
    );
    return c;
  }

  private neutral(): void {
    this.input.throttle = this.input.steer = this.input.handbrake = 0;
    this.input.brake = 1;
    this.gripScale = 1;
  }
  private assertLive(): void {
    if (!this.live) throw new Error('Removed arcade vehicle');
  }
}
