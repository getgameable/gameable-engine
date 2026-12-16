import type { JoltInstance, JoltModule } from './jolt.js';
import type { JointArgs, JointKind, JointSpring, MotorMode } from './world.js';

type Constraint = JoltInstance<'TwoBodyConstraint'>;
const DEFAULT_MOTOR_FORCE = 100;

/** An owned constraint. The world owns the registry and removes it from Jolt first. */
export class JoltJoint {
  readonly constraint: Constraint;
  readonly kind: JointKind;
  readonly bodyA: number;
  readonly bodyB: number | null;
  readonly #v: JoltInstance<'Vec3'>;
  readonly #q: JoltInstance<'Quat'>;
  readonly #targets = new Float64Array(6);
  readonly #frames = new Float64Array(24);
  readonly #coordinates = new Float64Array(6);

  constructor(
    readonly jolt: JoltModule,
    args: JointArgs,
    a: JoltInstance<'Body'>,
    b: JoltInstance<'Body'>,
  ) {
    // Jolt measures body 2 relative to body 1: A moves relative to B (or the world).
    this.kind = args.kind;
    this.bodyA = args.bodyA;
    this.bodyB = args.bodyB;
    this.#v = new jolt.Vec3(0, 0, 0);
    this.#q = new jolt.Quat(0, 0, 0, 1);
    const point = new jolt.RVec3(...args.anchor);
    const pointB = new jolt.RVec3(...(args.anchorB ?? args.anchor));
    const axis = args.axis ?? (args.kind === 'slider' ? [1, 0, 0] : [0, 1, 0]);
    const length = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    const x = axis[0] / length,
      y = axis[1] / length,
      z = axis[2] / length;
    const direction = new jolt.Vec3(x, y, z);
    // A stable perpendicular, including when the requested axis points along X.
    const normalLength = Math.abs(x) < 0.9 ? Math.hypot(z, y) : Math.hypot(z, x);
    const normal =
      Math.abs(x) < 0.9
        ? new jolt.Vec3(0, z / normalLength, -y / normalLength)
        : new jolt.Vec3(-z / normalLength, 0, x / normalLength);
    const limited = args.min !== undefined && args.max !== undefined && args.min <= args.max;
    let settings: JoltInstance<'TwoBodyConstraintSettings'> | undefined;
    let constraint: Constraint;
    try {
      switch (args.kind) {
        case 'fixed': {
          const s = new jolt.FixedConstraintSettings();
          settings = s;
          s.mSpace = jolt.EConstraintSpace_WorldSpace;
          s.mAutoDetectPoint = false;
          s.mPoint1 = point;
          s.mPoint2 = point;
          constraint = jolt.castObject(s.Create(b, a), jolt.TwoBodyConstraint);
          break;
        }
        case 'point': {
          const s = new jolt.PointConstraintSettings();
          settings = s;
          s.mSpace = jolt.EConstraintSpace_WorldSpace;
          s.mPoint1 = point;
          s.mPoint2 = point;
          constraint = jolt.castObject(s.Create(b, a), jolt.PointConstraint);
          break;
        }
        case 'hinge': {
          const s = new jolt.HingeConstraintSettings();
          settings = s;
          s.mSpace = jolt.EConstraintSpace_WorldSpace;
          s.mPoint1 = point;
          s.mPoint2 = point;
          s.mHingeAxis1 = direction;
          s.mHingeAxis2 = direction;
          s.mNormalAxis1 = normal;
          s.mNormalAxis2 = normal;
          if (limited) {
            s.mLimitsMin = args.min ?? 0;
            s.mLimitsMax = args.max ?? 0;
          }
          s.mMaxFrictionTorque = args.maxFriction ?? 0;
          this.#spring(s.mLimitsSpringSettings, args.spring);
          this.#motor(s.mMotorSettings, 0);
          constraint = jolt.castObject(s.Create(b, a), jolt.HingeConstraint);
          break;
        }
        case 'slider': {
          const s = new jolt.SliderConstraintSettings();
          settings = s;
          s.mSpace = jolt.EConstraintSpace_WorldSpace;
          s.mAutoDetectPoint = false;
          s.mPoint1 = point;
          s.mPoint2 = point;
          s.mSliderAxis1 = direction;
          s.mSliderAxis2 = direction;
          s.mNormalAxis1 = normal;
          s.mNormalAxis2 = normal;
          if (limited) {
            s.mLimitsMin = args.min ?? 0;
            s.mLimitsMax = args.max ?? 0;
          }
          s.mMaxFrictionForce = args.maxFriction ?? 0;
          this.#spring(s.mLimitsSpringSettings, args.spring);
          this.#motor(s.mMotorSettings, 0);
          constraint = jolt.castObject(s.Create(b, a), jolt.SliderConstraint);
          break;
        }
        case 'distance': {
          const s = new jolt.DistanceConstraintSettings();
          settings = s;
          s.mSpace = jolt.EConstraintSpace_WorldSpace;
          s.mPoint1 = pointB;
          s.mPoint2 = point;
          // Negative defaults make a rigid rod at the initial anchor distance.
          s.mMinDistance = limited ? (args.min ?? 0) : -1;
          s.mMaxDistance = limited ? (args.max ?? 0) : -1;
          this.#spring(s.mLimitsSpringSettings, args.spring);
          constraint = jolt.castObject(s.Create(b, a), jolt.DistanceConstraint);
          break;
        }
        case 'six-dof': {
          const s = new jolt.SixDOFConstraintSettings();
          settings = s;
          s.mSpace = jolt.EConstraintSpace_WorldSpace;
          s.mPosition1 = point;
          s.mPosition2 = point;
          for (let i = 0; i < 6; i += 1) {
            const axis = args.axes?.[i];
            if (axis?.mode === 'free') s.MakeFreeAxis(i);
            else if (axis?.mode === 'limited') s.SetLimitedAxis(i, axis.min, axis.max);
            else s.MakeFixedAxis(i);
            this.#motor(s.get_mMotorSettings(i), 0);
          }
          constraint = jolt.castObject(s.Create(b, a), jolt.SixDOFConstraint);
          break;
        }
      }
      this.constraint = constraint;
      constraint.AddRef();
    } finally {
      // All settings and construction scratch are owned here, including on Create failure.
      if (settings !== undefined) jolt.destroy(settings);
      jolt.destroy(normal);
      jolt.destroy(direction);
      jolt.destroy(pointB);
      jolt.destroy(point);
    }
    // Copy local constraint frames once. Queries use scalar arithmetic and borrowed body poses.
    this.#copyFrame(this.constraint.GetConstraintToBody1Matrix(), 0);
    this.#copyFrame(this.constraint.GetConstraintToBody2Matrix(), 12);
  }

  #spring(s: JoltInstance<'SpringSettings'>, spring: JointSpring | undefined): void {
    s.mFrequency = spring?.frequency ?? 0;
    s.mDamping = spring?.damping ?? 1;
  }

  #motor(s: JoltInstance<'MotorSettings'>, force: number): void {
    s.mSpringSettings.mFrequency = 10;
    s.mSpringSettings.mDamping = 1;
    // Jolt solves motors and limits as separate constraint parts. An unlimited motor
    // can overpower the limit on each velocity iteration, leaving a persistent error.
    // Use a finite default (N or N·m); explicit positive ceilings remain caller-owned.
    const limit = force > 0 ? force : DEFAULT_MOTOR_FORCE;
    s.mMinForceLimit = -limit;
    s.mMaxForceLimit = limit;
    s.mMinTorqueLimit = -limit;
    s.mMaxTorqueLimit = limit;
  }

  setMotor(axis: number, mode: MotorMode, target: number, maxForce: number): boolean {
    if (!Number.isInteger(axis) || axis < 0 || axis >= (this.kind === 'six-dof' ? 6 : 1))
      return false;
    const state =
      mode === 'velocity'
        ? this.jolt.EMotorState_Velocity
        : mode === 'position'
          ? this.jolt.EMotorState_Position
          : this.jolt.EMotorState_Off;
    if (this.kind === 'hinge') {
      const c = this.constraint as JoltInstance<'HingeConstraint'>;
      this.#motor(c.GetMotorSettings(), maxForce);
      c.SetMotorState(state);
      if (mode === 'velocity') c.SetTargetAngularVelocity(target);
      else if (mode === 'position') c.SetTargetAngle(target);
    } else if (this.kind === 'slider') {
      const c = this.constraint as JoltInstance<'SliderConstraint'>;
      this.#motor(c.GetMotorSettings(), maxForce);
      c.SetMotorState(state);
      if (mode === 'velocity') c.SetTargetVelocity(target);
      else if (mode === 'position') c.SetTargetPosition(target);
    } else if (this.kind === 'six-dof') {
      const c = this.constraint as JoltInstance<'SixDOFConstraint'>;
      this.#motor(c.GetMotorSettings(axis), maxForce);
      c.SetMotorState(axis, state);
      if (mode === 'off') return true;
      if (mode === 'velocity') {
        const v = axis < 3 ? c.GetTargetVelocityCS() : c.GetTargetAngularVelocityCS();
        this.#v.Set(
          axis % 3 === 0 ? target : v.GetX(),
          axis % 3 === 1 ? target : v.GetY(),
          axis % 3 === 2 ? target : v.GetZ(),
        );
        if (axis < 3) c.SetTargetVelocityCS(this.#v);
        else c.SetTargetAngularVelocityCS(this.#v);
      } else if (axis < 3) {
        const v = c.GetTargetPositionCS();
        this.#v.Set(
          axis === 0 ? target : v.GetX(),
          axis === 1 ? target : v.GetY(),
          axis === 2 ? target : v.GetZ(),
        );
        c.SetTargetPositionCS(this.#v);
      } else {
        this.#targets[axis] = target;
        const sx = Math.sin(this.#targets[3] / 2),
          cx = Math.cos(this.#targets[3] / 2);
        const sy = Math.sin(this.#targets[4] / 2),
          cy = Math.cos(this.#targets[4] / 2);
        const sz = Math.sin(this.#targets[5] / 2),
          cz = Math.cos(this.#targets[5] / 2);
        this.#q.Set(
          sx * cy * cz - cx * sy * sz,
          cx * sy * cz + sx * cy * sz,
          cx * cy * sz - sx * sy * cz,
          cx * cy * cz + sx * sy * sz,
        );
        c.SetTargetOrientationCS(this.#q);
      }
    } else return false;
    return true;
  }

  value(axis: number): number | null {
    if (!Number.isInteger(axis) || axis < 0 || axis >= (this.kind === 'six-dof' ? 6 : 1))
      return null;
    if (this.kind === 'hinge')
      return (this.constraint as JoltInstance<'HingeConstraint'>).GetCurrentAngle();
    if (this.kind === 'slider')
      return (this.constraint as JoltInstance<'SliderConstraint'>).GetCurrentPosition();
    if (this.kind === 'distance' || this.kind === 'six-dof') {
      this.#worldPoint(this.constraint.GetBody1(), 0, 0);
      this.#worldPoint(this.constraint.GetBody2(), 12, 3);
      const dx = this.#coordinates[3] - this.#coordinates[0],
        dy = this.#coordinates[4] - this.#coordinates[1],
        dz = this.#coordinates[5] - this.#coordinates[2];
      if (this.kind === 'distance') return Math.hypot(dx, dy, dz);
      const c = this.constraint as JoltInstance<'SixDOFConstraint'>;
      if (axis >= 3) {
        const q = c.GetRotationInConstraintSpace();
        const x = q.GetX(),
          y = q.GetY(),
          z = q.GetZ(),
          w = q.GetW();
        if (axis === 3) return Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
        if (axis === 4) return Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x))));
        return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
      }
      const rotation = this.constraint.GetBody1().GetRotation();
      const x = rotation.GetX(),
        y = rotation.GetY(),
        z = rotation.GetZ(),
        w = rotation.GetW();
      // Inverse rotate displacement into body 1, then project on its local constraint axis.
      const tx = 2 * (-y * dz + z * dy),
        ty = 2 * (-z * dx + x * dz),
        tz = 2 * (-x * dy + y * dx);
      const rx = dx + w * tx - y * tz + z * ty;
      const ry = dy + w * ty - z * tx + x * tz;
      const rz = dz + w * tz - x * ty + y * tx;
      const offset = 3 + axis * 3;
      return (
        rx * this.#frames[offset] + ry * this.#frames[offset + 1] + rz * this.#frames[offset + 2]
      );
    }
    return null;
  }

  #copyFrame(matrix: JoltInstance<'Mat44'>, offset: number): void {
    const p = matrix.GetTranslation();
    this.#frames[offset] = p.GetX();
    this.#frames[offset + 1] = p.GetY();
    this.#frames[offset + 2] = p.GetZ();
    for (let i = 0; i < 3; i += 1) {
      const v = matrix.GetColumn3(i);
      this.#frames[offset + 3 + i * 3] = v.GetX();
      this.#frames[offset + 4 + i * 3] = v.GetY();
      this.#frames[offset + 5 + i * 3] = v.GetZ();
    }
  }

  #worldPoint(body: JoltInstance<'Body'>, frame: number, out: number): void {
    const q = body.GetRotation();
    const x = q.GetX(),
      y = q.GetY(),
      z = q.GetZ(),
      w = q.GetW();
    const px = this.#frames[frame],
      py = this.#frames[frame + 1],
      pz = this.#frames[frame + 2];
    const tx = 2 * (y * pz - z * py),
      ty = 2 * (z * px - x * pz),
      tz = 2 * (x * py - y * px);
    const p = body.GetCenterOfMassPosition();
    this.#coordinates[out] = p.GetX() + px + w * tx + y * tz - z * ty;
    this.#coordinates[out + 1] = p.GetY() + py + w * ty + z * tx - x * tz;
    this.#coordinates[out + 2] = p.GetZ() + pz + w * tz + x * ty - y * tx;
  }

  dispose(): void {
    this.constraint.Release();
    this.jolt.destroy(this.#v);
    this.jolt.destroy(this.#q);
  }
}
