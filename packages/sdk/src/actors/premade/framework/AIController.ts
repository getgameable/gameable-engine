import './aiDrivingStep';
import { stopDriving } from './aiDriving';
import type { GameContext } from '../../../defineGame';
import type { Vec3 } from '../../../types';
import { scene } from '../../components';
import { NO_SEAT, setSeat } from '../../framework/possession';
import { defineActor, markPremadeActor } from '../../registry';
import type { ActorClass, ActorHandle } from '../../types';
import { completeMove, stepAI } from './aiMovement';
import { preparePath } from './aiPath';
import { stepBehaviorTree, stopBehaviorTree } from './navigation';
import {
  aiState,
  writeTarget,
  type AIControllerProps,
  type AIControllerSpec,
  type AIState,
} from './aiState';

/**
 * Traversal notification. Coordinates are pooled: copy them to retain the event.
 *
 * @example const hook: NavigationLinkReached = (self, event) => console.log(event.to.x);
 */
export type NavigationLinkReached = (
  self: ActorHandle,
  event: { from: Vec3; to: Vec3 },
  ctx: GameContext,
) => void;

/**
 * Define an AI whose component retains movement when lifecycle hooks are overridden.
 *
 * @param name
 * @param spec
 * @example const Guard = defineAIController('Guard', { components: { root: scene() }, onMoveCompleted(self, result, ctx) {} });
 */
export function defineAIController<P extends object>(
  name: string,
  spec: AIControllerSpec<P> & { onNavigationLinkReached?: NavigationLinkReached },
): ActorClass<AIControllerProps & P> {
  return defineActor(name, {
    ...spec,
    onUnPossess(self, entity, ctx) {
      stopDriving(ctx, self);
      spec.onUnPossess?.(self, entity, ctx);
    },
    restoreState(self) {
      stopBehaviorTree(self);
      preparePath(self, true);
      spec.restoreState?.(self);
    },
    props: {
      moveSpeed: 4,
      acceptanceRadius: 0.5,
      turnRate: 360,
      possessOnSpawn: '',
      ...spec.props,
    } as AIControllerProps & P,
    components: {
      // A derived controller that declares no components gets the base's plain root.
      ...(spec.components ?? { root: scene() }),
      aiMovement: {
        kind: 'scene',
        create(self) {
          setSeat(self, NO_SEAT);
          self.state.aiMovement = {
            drive: null,
            started: false,
            moving: false,
            focused: false,
            radius: 0.5,
            target: { entity: 0, x: 0, y: 0, z: 0 },
            focus: { entity: 0, x: 0, y: 0, z: 0 },
            path: new Array<number>(768).fill(0),
            pathCount: 0,
            pathIndex: 0,
            pathTime: 0,
            pathEndX: 0,
            pathEndZ: 0,
          } satisfies AIState;
          preparePath(self);
        },
        step(self, ctx) {
          stepAI(self, ctx);
          stepBehaviorTree(self, ctx);
        },
        destroy(self, ctx) {
          stopDriving(ctx, self);
          stopBehaviorTree(self);
        },
      },
    },
  });
}

/**
 * Begin a navigation move (straight-line when no bounds exist), aborting an existing request first.
 *
 * @param ctx
 * @param ai
 * @param target
 * @param opts
 * @param opts.acceptanceRadius
 * @example moveTo(ctx, ai, { x: 5, y: 0, z: 2 });
 */
export function moveTo(
  ctx: GameContext,
  ai: ActorHandle,
  target: Vec3 | ActorHandle,
  opts?: { acceptanceRadius?: number },
): void {
  stopDriving(ctx, ai);
  completeMove(ctx, ai, 'aborted');
  const state = aiState(ai);
  writeTarget(state.target, target);
  state.radius = Math.max(
    0,
    opts?.acceptanceRadius ?? (ai.props as AIControllerProps).acceptanceRadius,
  );
  state.pathCount = 0;
  state.pathTime = 0;
  state.moving = true;
}

/**
 * Abort the current request exactly once.
 *
 * @param ctx
 * @param ai
 * @example stopMovement(ctx, ai);
 */
export function stopMovement(ctx: GameContext, ai: ActorHandle): void {
  stopDriving(ctx, ai);
  completeMove(ctx, ai, 'aborted');
}

/**
 * Read the controller's current movement status.
 *
 * @param ai
 * @example const moving = moveStatus(ai) === 'moving';
 */
export function moveStatus(ai: ActorHandle): 'idle' | 'moving' {
  return aiState(ai).moving ? 'moving' : 'idle';
}

/**
 * Turn toward a point or living actor; null clears the focus.
 *
 * @param _ctx
 * @param ai
 * @param target
 * @example setFocus(ctx, ai, target);
 */
export function setFocus(
  _ctx: GameContext,
  ai: ActorHandle,
  target: Vec3 | ActorHandle | null,
): void {
  const state = aiState(ai);
  state.focused = target !== null;
  if (target) writeTarget(state.focus, target);
}

/**
 * A controller with no player seat and a replaceable move-completion hook.
 *
 * @example const ai = spawnActor(ctx, AIController, { position: { x: 0, y: 0, z: 0 } });
 */
export const AIController = defineAIController('AIController', {
  description: `AI possession, walking navigation, vehicle driving, racing lines and pursuit.

After possess(ctx, ai, car), use driveTowards(ctx, ai, point, {speed:12}) or
followRacingLine(ctx, ai, {actor:'track',component:'line'}, {speed:16,loop:true}).
An explicitly ordered array of TargetPoint names can replace the spline reference.
chaseVehicle(ctx, ai, suspect, {leadTime:0.6,maxLead:12,ramDistance:5,ramCooldown:4})
uses prediction, speed matching and physical contact. stopDriving(ctx, ai) parks once.
Requests require vehicleMovement; intent and tuning are saved in aiMovement.drive.
The tuning option accepts lookAheadMin (5m), lookAheadTime (0.45s), steerGain (9),
speedGain (0.5), brakeGain (0.3), maxSpeed (30m/s), stuckSeconds (3s), reverseSeconds (1.5s).
Recovery aborts after three retries. Destroyed targets/lines or unpossess abort once.
Controls run before pawn steps; setFocus never rotates cars. Walking moveTo is unchanged.
See the vehicles reference for arrival, preview braking and rival offsets.`,
  category: 'Framework',

  components: { root: scene() },
  propsMeta: {
    moveSpeed: {
      description: 'Desired movement speed.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    acceptanceRadius: {
      description: 'Distance at which a move succeeds.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    turnRate: {
      description: 'Maximum pedestrian focus yaw rate; ignored for vehicle pawns.',
      type: 'number',
      min: 0,
      unit: 'degrees/second',
    },
    possessOnSpawn: {
      description: 'Actor instance name to possess on the first step; empty disables.',
      type: 'string',
    },
  },
  events: [
    {
      name: 'onNavigationLinkReached',
      description: 'Called with pooled {from,to} after teleporting through a navigation link.',
    },
    {
      name: 'onMoveCompleted',
      description:
        'Called once when walking or driving succeeds or is aborted, including lost targets and exhausted recovery.',
    },
  ],
});
markPremadeActor(AIController);
