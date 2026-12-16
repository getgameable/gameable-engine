import type { GameContext } from '../../../defineGame';
import type { Vec3 } from '../../../types';
import { pawnOf } from '../../framework/possession';
import { actors } from '../../query';
import type { ActorHandle } from '../../types';
import { setVehicleInput, vehicleMovementOf } from '../components/vehicleMovement';
import { completeMove } from './aiMovement';
import { aiState, writeTarget } from './aiState';
import type { DriveOptions, RacingLineOptions, ChaseOptions, DriveRequest } from './aiDriveState';
import { defaultDriveTuning } from './drivingPolicy';
import { sampleLine } from './aiRacingLine';

/**
 * Validate the pawn and options before replacing an active request.
 *
 * @param ctx Frame context.
 * @param ai Controller.
 * @param opts Desired driving settings.
 * @returns Saved common request state.
 */
function begin(ctx: GameContext, ai: ActorHandle, opts: DriveOptions) {
  const pawn = actors.of(pawnOf(ai));
  if (!pawn || !vehicleMovementOf(pawn))
    throw new Error('AI driving requires a possessed vehicleMovement pawn');
  const settings = {
    ...defaultDriveTuning,
    ...opts.tuning,
    speed: opts.speed ?? 15,
    acceptanceRadius: opts.acceptanceRadius ?? 1,
    stopAtTarget: opts.stopAtTarget ?? true,
  };
  for (const key in settings) {
    const value = settings[key as keyof typeof settings];
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
      throw new Error(`Invalid AI driving setting: ${key}`);
  }
  stopDriving(ctx, ai);
  completeMove(ctx, ai, 'aborted');
  aiState(ai).moving = true;
  return { pawn: pawn.entity, settings, stuck: 0, reverse: 0, attempts: 0 };
}
/**
 * Capture JSON-safe target identity and initial coordinates.
 *
 * @param target Point or living actor.
 * @returns Saved target.
 */
function targetOf(target: Vec3 | ActorHandle) {
  if ('entity' in target && !target.alive) throw new Error('Missing AI driving target');
  const saved = { entity: 0, x: 0, y: 0, z: 0 };
  writeTarget(saved, target);
  if (!Number.isFinite(saved.x + saved.y + saved.z)) throw new Error('Invalid AI driving target');
  return saved;
}
/**
 * Validate a nonnegative option before replacing intent.
 *
 * @param value Option value.
 * @param name Diagnostic label.
 * @returns Validated option.
 */
function finite(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid AI driving ${name}`);
  return value;
}
/**
 * Drive a possessed car toward a point or living actor. Completion fires once through onMoveCompleted.
 *
 * @param ctx Frame context.
 * @param ai AI controller.
 * @param target World point or actor.
 * @param opts Speed and arrival controls.
 * @example driveTowards(ctx, ai, { x: 0, y: 0, z: 40 }, { speed: 12 });
 */
export function driveTowards(
  ctx: GameContext,
  ai: ActorHandle,
  target: Vec3 | ActorHandle,
  opts: DriveOptions = {},
): void {
  const saved = targetOf(target);
  aiState(ai).drive = { ...begin(ctx, ai, opts), kind: 'target', target: saved };
}
/**
 * Follow a sampled spline or explicitly ordered TargetPoints; positions are captured at request time.
 *
 * @param ctx Frame context.
 * @param ai AI controller.
 * @param line Named spline component or ordered TargetPoint names.
 * @param opts Line speed, lookahead and rival offset.
 * @example followRacingLine(ctx, ai, { actor: 'track', component: 'line' }, { speed: 18, loop: true });
 */
export function followRacingLine(
  ctx: GameContext,
  ai: ActorHandle,
  line: { actor: string; component: string } | readonly string[],
  opts: RacingLineOptions = {},
): void {
  const loop = opts.loop ?? true;
  const sampled = sampleLine(line, loop);
  const cornerSpeed = finite(opts.cornerSpeed ?? (opts.speed ?? 15) * 0.5, 'cornerSpeed');
  const lookAhead = finite(
    opts.lookAhead ?? opts.tuning?.lookAheadMin ?? defaultDriveTuning.lookAheadMin,
    'lookAhead',
  );
  if (!Number.isFinite(opts.lateralOffset ?? 0))
    throw new Error('Invalid AI driving lateralOffset');
  const request: DriveRequest = {
    ...begin(ctx, ai, opts),
    ...sampled,
    kind: 'line',
    loop,
    cornerSpeed,
    lateralOffset: opts.lateralOffset ?? 0,
    segment: -1,
    distance: 0,
  };
  request.settings.lookAheadMin = lookAhead;
  request.settings.stopAtTarget = !loop;
  aiState(ai).drive = request;
}
/**
 * Pursue a vehicle with bounded velocity prediction and physical contact rams.
 *
 * @param ctx Frame context.
 * @param ai AI controller.
 * @param target Vehicle actor.
 * @param opts Prediction horizon and ram policy.
 * @example chaseVehicle(ctx, police, suspect, { leadTime: 0.6, ramDistance: 5, ramCooldown: 4 });
 */
export function chaseVehicle(
  ctx: GameContext,
  ai: ActorHandle,
  target: ActorHandle,
  opts: ChaseOptions = {},
): void {
  if (!target.alive || !vehicleMovementOf(target))
    throw new Error('Chase target must be a living vehicle');
  const saved = targetOf(target);
  const leadTime = finite(opts.leadTime ?? 0.6, 'leadTime');
  const maxLead = finite(opts.maxLead ?? 12, 'maxLead');
  const ramDistance = finite(opts.ramDistance ?? 5, 'ramDistance');
  const ramCooldown = finite(opts.ramCooldown ?? 4, 'ramCooldown');
  const request: DriveRequest = {
    ...begin(ctx, ai, opts),
    kind: 'chase',
    target: saved,
    leadTime,
    maxLead,
    ramDistance,
    ramCooldown,
    cooldown: 0,
    ram: 0,
  };
  request.settings.stopAtTarget = false;
  aiState(ai).drive = request;
}
/**
 * Abort a drive once and submit neutral controls to its previous pawn.
 *
 * @param ctx Frame context.
 * @param ai AI controller.
 * @example stopDriving(ctx, ai);
 */
export function stopDriving(ctx: GameContext, ai: ActorHandle): void {
  finishDriving(ctx, ai, 'aborted');
}
/**
 * Internal completion clears intent before invoking callbacks.
 *
 * @param ctx Frame context.
 * @param ai AI controller.
 * @param result Completion outcome.
 * @example finishDriving(ctx, ai, 'success');
 */
export function finishDriving(
  ctx: GameContext,
  ai: ActorHandle,
  result: 'success' | 'aborted',
): void {
  const state = aiState(ai),
    request = state.drive;
  if (!request) return;
  state.drive = null;
  neutralDrivingPawn(request.pawn);
  completeMove(ctx, ai, result, false);
}
const neutral = Object.freeze({ throttle: 0, steer: 0, brake: 1, handbrake: 1 });
/**
 * Internal one-shot neutral submission, also used before possession hooks.
 *
 * @param entity Previous pawn.
 * @example neutralDrivingPawn(pawn.entity);
 */
export function neutralDrivingPawn(entity: number): void {
  const pawn = actors.of(entity);
  if (pawn) setVehicleInput(pawn, neutral);
}
