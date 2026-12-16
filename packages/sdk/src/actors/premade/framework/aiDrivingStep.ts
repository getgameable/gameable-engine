import type { GameContext } from '../../../defineGame';
import { Transform as T, Velocity } from '../../../ecs';
import { pawnOf } from '../../framework/possession';
import { actors } from '../../query';
import { actorState } from '../../state';
import { beforeActorSteps } from '../../stepHooks';
import type { ActorHandle } from '../../types';
import { setVehicleInput, vehicleMovementOf, vehicleStateOf } from '../components/vehicleMovement';
import { finishDriving } from './aiDriving';
import { aiState, type AIState } from './aiState';
import type { DriveRequest } from './aiDriveState';
import { computeDrive } from './drivingPolicy';
import { racingTarget } from './aiRacingLine';

const target = { x: 0, y: 0, z: 0 };
const tangent = { x: 0, y: 0, z: 1 };
const state = { position: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 0 };
const output = { throttle: 0, steer: 0, brake: 0, handbrake: 0 };

/**
 * Update prediction and ram timers using borrowed scratch.
 *
 * @param request Saved pursuit request.
 * @param other Target vehicle.
 * @param dt Fixed seconds.
 * @returns Desired pursuit speed.
 */
function chase(
  request: Extract<DriveRequest, { kind: 'chase' }>,
  other: ActorHandle,
  dt: number,
): number {
  const e = other.entity;
  const vx = Velocity.x[e],
    vz = Velocity.z[e];
  const velocity = Math.hypot(vx, vz);
  const lead = velocity > 0 ? Math.min(request.leadTime, request.maxLead / velocity) : 0;
  target.x += vx * lead;
  target.z += vz * lead;
  const distance = Math.hypot(
    other.position.x - state.position.x,
    other.position.z - state.position.z,
  );
  request.cooldown = Math.max(0, request.cooldown - dt);
  request.ram = Math.max(0, request.ram - dt);
  if (distance <= request.ramDistance && request.cooldown === 0 && request.ram === 0) {
    request.ram = 0.5;
    request.cooldown = request.ramCooldown;
  }
  return request.ram > 0
    ? request.settings.maxSpeed
    : Math.min(
        request.settings.speed,
        velocity + Math.max(0, distance - request.ramDistance) * 0.6,
      );
}
/**
 * Resolve intent, apply recovery and submit the shared vehicle input buffer.
 *
 * @param ai Controller.
 * @param ctx Frame context.
 */
function step(ai: ActorHandle, ctx: GameContext): void {
  const saved = aiState(ai),
    request = saved.drive;
  if (!request) return;
  const pawn = actors.of(pawnOf(ai));
  if (!pawn || pawn.entity !== request.pawn || !vehicleMovementOf(pawn)) {
    finishDriving(ctx, ai, 'aborted');
    return;
  }
  if (ai.state.frozen === true || pawn.state.frozen === true) return;
  const p = pawn.position,
    e = pawn.entity;
  state.position.x = p.x;
  state.position.y = p.y;
  state.position.z = p.z;
  state.yaw = Math.atan2(
    2 * (T.qw[e] * T.qy[e] + T.qx[e] * T.qz[e]),
    1 - 2 * (T.qy[e] ** 2 + T.qx[e] ** 2),
  );
  state.speed = vehicleStateOf(pawn)?.speed ?? 0;
  const settings = request.settings;
  const cruise = settings.speed;
  if (request.kind === 'line') {
    if ((request.source && !actors.of(request.source)) || request.names.some(missing)) {
      finishDriving(ctx, ai, 'aborted');
      return;
    }
    const curvature = racingTarget(
      request,
      state.position,
      Math.max(1, settings.lookAheadMin + Math.abs(state.speed) * settings.lookAheadTime),
      target,
      tangent,
    );
    settings.speed = Math.min(
      cruise,
      Math.max(request.cornerSpeed, Math.sqrt(4 / Math.max(0.001, curvature))),
    );
    // An open line arrives only at its final endpoint, never at a moving lookahead target.
    settings.stopAtTarget = !request.loop && request.segment >= request.points.length / 3 - 3;
  } else {
    const other = request.target.entity ? actors.of(request.target.entity) : null;
    if (request.target.entity && !other) {
      finishDriving(ctx, ai, 'aborted');
      return;
    }
    const point = other ? other.position : request.target;
    target.x = point.x;
    target.y = point.y;
    target.z = point.z;
    if (request.kind === 'chase' && other) settings.speed = chase(request, other, ctx.dt);
  }
  const distance = Math.hypot(target.x - p.x, target.z - p.z);
  if (
    settings.stopAtTarget &&
    distance <= settings.acceptanceRadius &&
    Math.abs(state.speed) < 0.5
  ) {
    settings.speed = cruise;
    finishDriving(ctx, ai, 'success');
    return;
  }
  computeDrive(state, target, request.kind === 'line' ? tangent : null, settings, output);
  settings.speed = cruise;
  if (request.reverse > 0) {
    request.reverse = Math.max(0, request.reverse - ctx.dt);
    output.throttle = -0.7;
    output.brake = 0;
    output.steer *= -1;
  } else {
    request.stuck =
      Math.abs(state.speed) < 0.5 && output.throttle > 0.2 ? request.stuck + ctx.dt : 0;
    if (request.stuck >= settings.stuckSeconds && output.throttle > 0.2) {
      request.stuck = 0;
      if (++request.attempts > 3) {
        finishDriving(ctx, ai, 'aborted');
        return;
      }
      request.reverse = settings.reverseSeconds;
    }
  }
  setVehicleInput(pawn, output);
}
/**
 * Test a saved target identity without allocating a callback in the control phase.
 *
 * @param entity Target actor.
 * @returns Whether the actor was destroyed.
 */
function missing(entity: number): boolean {
  return !actors.of(entity);
}
/**
 * Collect AI input in the same phase as player bindings, before any pawn step.
 *
 * @param ctx Frame context.
 */
function collect(ctx: GameContext): void {
  const actors = actorState(false);
  if (!actors) return;
  for (let i = 0; i < actors.limit; i++) {
    const ai = actors.list[i];
    if (!ai.alive || ai.pending) continue;
    const state = ai.state.aiMovement as AIState | undefined;
    if (state?.drive) step(ai, ctx);
  }
}
beforeActorSteps.push(collect);
