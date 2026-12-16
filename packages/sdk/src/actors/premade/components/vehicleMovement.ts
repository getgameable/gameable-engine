import type { GameContext } from '../../../defineGame';
import { RigidBody, Transform as T, Velocity } from '../../../ecs';
import { setYaw } from '../../../facing';
import { markMoved } from '../../../packing';
import { physics } from '../../../physics';
import { requireRuntime } from '../../../state';
import type { Vec3 } from '../../../types';
import type { VehicleInput, VehicleSettings, VehicleState } from '../../../vehicleTypes';
import type { ActorComponent } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { controllerOf, inputFor, seatOf } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { vehicleSettings, type VehicleOptions } from './vehicleSettings';
import { vehicleOptionsMeta } from './vehicleMetadata';
import {
  prepareVehicleGrip,
  effectiveVehicleGrip,
  clearVehicleGrip,
} from '../gameplay/vehicleEffects';

interface Movement {
  settings: VehicleSettings;
  input: VehicleInput;
  pending: boolean;
  spawnPosition: Vec3;
  spawnYaw: number;
}
const KEY = 'vehicle:movement';
// Intent is transient: a restored actor handle must receive a fresh submission.
const intents = new WeakMap<ActorHandle, Movement>();
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const PARK = Object.freeze({ throttle: 0, steer: 0, brake: 0, handbrake: 1 });

/**
 * Internal saved vehicle settings and transient intent.
 *
 * @param pawn Vehicle pawn.
 * @returns Saved movement record, when present.
 * @example const movement = vehicleMovementOf(pawn);
 */
export function vehicleMovementOf(pawn: ActorHandle): Movement | undefined {
  return pawn.state[KEY] as Movement | undefined;
}
/**
 * Borrow post-step telemetry, or undefined for a non-vehicle.
 *
 * @param pawn Vehicle pawn.
 * @returns Borrowed telemetry, or undefined for a non-vehicle.
 * @example const speed = vehicleStateOf(pawn)?.speed;
 */
export function vehicleStateOf(pawn: ActorHandle): Readonly<VehicleState> | undefined {
  return vehicleMovementOf(pawn) ? physics.vehicle.state(RigidBody.handle[pawn.entity]) : undefined;
}
/**
 * Submit finite intent, consumed once on the next component step.
 *
 * @param pawn Vehicle pawn.
 * @param input Normalized controls.
 * @example setVehicleInput(pawn, { throttle: 1, steer: 0, brake: 0, handbrake: 0 });
 */
export function setVehicleInput(pawn: ActorHandle, input: Readonly<VehicleInput>): void {
  const state = vehicleMovementOf(pawn);
  if (!state || !pawn.alive) return;
  if (
    !Number.isFinite(input.throttle) ||
    !Number.isFinite(input.steer) ||
    !Number.isFinite(input.brake) ||
    !Number.isFinite(input.handbrake)
  )
    throw new Error('Vehicle input must be finite');
  const out = state.input;
  out.throttle = Math.max(-1, Math.min(1, input.throttle));
  out.steer = Math.max(-1, Math.min(1, input.steer));
  out.brake = Math.max(0, Math.min(1, input.brake));
  out.handbrake = Math.max(0, Math.min(1, input.handbrake));
  state.pending = true;
  intents.set(pawn, state);
}
/**
 * Teleport, clear handling/motion/input and snap the chase arm. Yaw is radians.
 *
 * @param ctx Context.
 * @param pawn Vehicle pawn.
 * @param position World position.
 * @param yaw Heading.
 * @example resetVehicle(ctx, pawn, { x: 0, y: 1, z: 0 }, 0);
 */
export function resetVehicle(
  ctx: GameContext,
  pawn: ActorHandle,
  position: Vec3,
  yaw: number,
): void {
  if (ctx.net.role === 'client' || !pawn.alive) return;
  if (
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(position.z) ||
    !Number.isFinite(yaw)
  )
    throw new Error('Invalid vehicle reset pose');
  const state = vehicleMovementOf(pawn);
  if (!state) return;
  const e = pawn.entity;
  clearVehicleGrip(ctx, pawn);
  state.pending = false;
  state.input.throttle = state.input.steer = state.input.brake = state.input.handbrake = 0;
  T.x[e] = position.x;
  T.y[e] = position.y;
  T.z[e] = position.z;
  Velocity.x[e] = Velocity.y[e] = Velocity.z[e] = 0;
  setYaw(e, yaw);
  markMoved(e);
  rotation.x = T.qx[e];
  rotation.y = T.qy[e];
  rotation.z = T.qz[e];
  rotation.w = T.qw[e];
  const body = RigidBody.handle[e];
  if (!physics.vehicle.state(body)) physics.vehicle.create(body, state.settings);
  physics.vehicle.reset(body, position, rotation);
  const arms = pawn.state['camera:spring-arms'] as Record<string, number[]> | undefined;
  if (arms)
    for (const name in arms) {
      arms[name][7] = 0;
      arms[name][11] = -1;
    }
}
/**
 * Dynamic box root with host arcade handling. Selector runs once at creation.
 *
 * @param options Preset and explicit overrides, or a pawn selector.
 * @returns Dynamic box root declaration.
 * @example const root = vehicleMovement(pawn => pawn.props);
 */
export function vehicleMovement(
  options: VehicleOptions | ((pawn: ActorHandle) => VehicleOptions) = {},
): ActorComponent {
  const defaults = vehicleSettings(typeof options === 'function' ? {} : options);
  return {
    kind: 'box',
    dims: defaults.halfExtents,
    mass: defaults.mass,
    body: 'dynamic',
    collision: 'Vehicle',
    ccd: true,
    reportHits: true,
    create(self, _ctx, name) {
      if (name !== 'root') throw new Error('vehicleMovement must be the actor root');
      const settings = vehicleSettings(typeof options === 'function' ? options(self) : options);
      // Spawn is still structural: patch the queued chassis before the host sees it.
      const body = RigidBody.handle[self.entity];
      const commands = requireRuntime().commands.list;
      for (let i = commands.length - 1; i >= 0; i--) {
        const c = commands[i];
        if (c.tag !== 'add-body' || c.val.body !== body) continue;
        c.val.mass = Math.fround(settings.mass);
        c.val.shape.halfExtents.x = Math.fround(settings.halfExtents[0]);
        c.val.shape.halfExtents.y = Math.fround(settings.halfExtents[1]);
        c.val.shape.halfExtents.z = Math.fround(settings.halfExtents[2]);
        break;
      }
      self.state[KEY] = {
        settings,
        input: { ...PARK },
        pending: false,
        spawnPosition: { ...self.position },
        spawnYaw: 2 * Math.atan2(self.rotation.y, self.rotation.w),
      } satisfies Movement;
      prepareVehicleGrip(self);
      physics.vehicle.create(body, settings);
    },
    step(self, ctx) {
      const state = vehicleMovementOf(self);
      if (!state) return;
      const body = RigidBody.handle[self.entity];
      if (!physics.vehicle.state(body)) physics.vehicle.create(body, state.settings);
      const controller = controllerOf(self);
      const enabled =
        controller &&
        self.state.frozen !== true &&
        controller.state.frozen !== true &&
        (seatOf(controller) < 0 || inputFor(ctx, self) !== null);
      physics.vehicle.setInput(
        body,
        enabled && state.pending && intents.get(self) === state ? state.input : PARK,
        effectiveVehicleGrip(ctx, self),
      );
      state.pending = false;
    },
    destroy(self) {
      physics.vehicle.remove(RigidBody.handle[self.entity]);
    },
  };
}

describeComponent({
  name: 'vehicleMovement',
  description:
    'Dynamic Vehicle box root, CCD, four host raycast wheels. Arcade handling; authority simulated, no client prediction. Input is transient; frozen/unpossessed cars park.',
  options: vehicleOptionsMeta,
});
