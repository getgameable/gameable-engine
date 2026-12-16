import type { DriveRequest } from './aiDriveState';
import type { ActorHandle, ActorSpec } from '../../types';
import type { GameContext } from '../../../defineGame';
import type { Vec3 } from '../../../types';

/**
 * AI tuning, in metres, seconds and degrees.
 *
 * @example const props: AIControllerProps = { moveSpeed: 4, acceptanceRadius: 0.5, turnRate: 360, possessOnSpawn: '' };
 */
export interface AIControllerProps {
  moveSpeed: number;
  acceptanceRadius: number;
  turnRate: number;
  possessOnSpawn: string;
}

/**
 * Typed extension callback independent of the controller's movement component.
 *
 * @example const spec: AIControllerSpec = { components: { root: scene() }, onMoveCompleted(self, result) {} };
 */
export type AIControllerSpec<P extends object = object> = Omit<
  ActorSpec<AIControllerProps & P>,
  'components'
> & {
  /** Optional: a controller that declares none gets a plain `scene()` root. */
  components?: ActorSpec<AIControllerProps & P>['components'];
  onMoveCompleted?(
    self: ActorHandle<AIControllerProps & P>,
    result: 'success' | 'aborted',
    ctx: GameContext,
  ): void;
};

/**
 * Saved target that resolves actor positions on every step.
 *
 * @example const target: AITarget = { entity: 0, x: 1, y: 0, z: 2 };
 */
export interface AITarget extends Vec3 {
  entity: number;
}

/**
 * JSON-safe controller state; no handles or callbacks are retained.
 *
 * @example const state = aiState(controller);
 */
export interface AIState {
  drive: DriveRequest | null;
  started: boolean;
  moving: boolean;
  focused: boolean;
  radius: number;
  target: AITarget;
  focus: AITarget;
  path: number[];
  pathCount: number;
  pathIndex: number;
  pathTime: number;
  pathEndX: number;
  pathEndZ: number;
}

/**
 * Read state initialized by the controller component.
 *
 * @param ai
 * @example const state = aiState(controller);
 */
export function aiState(ai: ActorHandle): AIState {
  const state = ai.state.aiMovement as AIState | undefined;
  if (!state) throw new Error('Actor has no AI controller component');
  return state;
}

/**
 * Copy a target without retaining a handle or allocating in a step.
 *
 * @param out
 * @param target
 * @example writeTarget(state.target, pawn);
 */
export function writeTarget(out: AITarget, target: Vec3 | ActorHandle): void {
  out.entity = 'entity' in target ? target.entity : 0;
  const p = 'entity' in target ? target.position : target;
  out.x = p.x;
  out.y = p.y;
  out.z = p.z;
}
