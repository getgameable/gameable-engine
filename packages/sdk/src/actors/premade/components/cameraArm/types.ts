import type { ActorComponent, ComponentOptions } from '../../../components';
import type { CollisionLayers, Quat, Vec3 } from '../../../../types';

/** Camera boom configuration; distances are metres and speeds are inverse seconds.
 *
 * @example const options: CameraArmOptions = { socketOffset: [1, 0, 0], rotationLag: true };
 */
export interface CameraArmOptions extends ComponentOptions {
  /** Retract against blocking geometry; defaults to true. */
  collide?: boolean;
  /** Alias for collide; takes precedence when supplied. */
  doCollisionTest?: boolean;
  /** Extra clearance before contact; defaults to 0.2. */
  probeMargin?: number;
  /** Sphere radius; zero preserves the legacy ray probe. */
  probeSize?: number;
  /** Physics layers to probe; omitted means every layer. */
  probeMask?: CollisionLayers;
  /** World-space offset at the boom origin. */
  targetOffset?: readonly [number, number, number];
  /** Boom-local offset at the endpoint, included in collision probing. */
  socketOffset?: readonly [number, number, number];
  /** Use the possessing player's look; defaults to true. */
  usePawnControlRotation?: boolean;
  /** Inherit pitch, or retain the component's local pitch; defaults to true. */
  inheritPitch?: boolean;
  /** Inherit yaw, or retain the component's local yaw; defaults to true. */
  inheritYaw?: boolean;
  /** Inherit roll, or retain the component's local roll; defaults to true. */
  inheritRoll?: boolean;
  /** Position damping speed; zero snaps. Lag acts on the origin before collision. */
  lagSpeed?: number;
  /** Enable quaternion damping; defaults to false. */
  rotationLag?: boolean;
  /** Rotation damping speed; defaults to 10, zero snaps. */
  rotationLagSpeed?: number;
  /** Interpolate moving targets in damping substeps; defaults to false. */
  lagSubstepping?: boolean;
  /** Maximum damping substep duration; defaults to 1/60 second. */
  lagMaxTimeStep?: number;
  /** Maximum positional lag displacement; zero is unlimited. */
  lagMaxDistance?: number;
  /** Cap damping dt to the guest's configured fixed physics step. */
  clampToPhysicsStep?: boolean;
}

/** A declaration with readers for its living arm entities. Readers return false before stepping.
 *
 * @example const arm = cameraArm(4); arm.unfixedPosition(pawn.component('arm'), point);
 */
export interface CameraArmComponent extends ActorComponent {
  /** Read the world rotation before control rotation and inheritance constraints. */
  desiredRotation(entity: number, out: Quat): boolean;
  /** Read the inherited/control rotation before rotation lag. */
  targetRotation(entity: number, out: Quat): boolean;
  /** Read the lagged endpoint before collision retraction. */
  unfixedPosition(entity: number, out: Vec3): boolean;
  /** Whether probing moved the endpoint on the last step. */
  collisionFixApplied(entity: number): boolean;
  /** Read the configured, unshortened arm length, or null for another declaration. */
  targetArmLength(entity: number): number | null;
}
