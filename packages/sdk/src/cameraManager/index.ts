import type { ViewTargetTransitionParams, ViewTargetBlendFunction } from './types';
import type { GameContext } from '../defineGame';
import { requireRuntime } from '../state';
import { seatAssignedHooks } from '../actors/stepHooks';
import { actorState } from '../actors/state';
import { seatOf } from '../actors/framework/possession';
import type { ActorHandle } from '../actors/types';
import { CameraManager } from './manager';
import { blendAlpha } from './blend';

const managers = new WeakMap<object, Map<number, CameraManager>>();
/**
 * Bind a seat when possession assigns it. Allocates only on seat creation.
 *
 * @param controller
 * @example initializeCameraManager(controller);
 */
export function initializeCameraManager(controller: ActorHandle): CameraManager | null {
  const seat = seatOf(controller);
  if (!Number.isInteger(seat) || seat < 0) return null;
  const rt = requireRuntime();
  let map = managers.get(rt);
  if (!map) {
    map = new Map();
    managers.set(rt, map);
  }
  let manager = map.get(seat);
  if (!manager) {
    manager = new CameraManager(seat);
    map.set(seat, manager);
  }
  return manager;
}
/**
 * Per-seat camera orchestration. Seat controllers are created by the player framework.
 *
 * @example
 * ```ts
 * import { cameraManager } from 'gameable';
 * cameraManager.forSeat(0)?.setFOV(65);
 * ```
 */
export const cameraManager = {
  /**
   * Find an initialized manager for a living seated controller.
   *
   * @param seat
   * @example const manager = cameraManager.forSeat(0);
   */
  forSeat(seat: number): CameraManager | null {
    const state = actorState(false);
    if (!state) return null;
    for (const controller of state.list)
      if (controller.alive && !controller.pending && seatOf(controller) === seat)
        return initializeCameraManager(controller);
    return null;
  },
  /**
   * Configure a seated manager during init.
   *
   * @param seat
   * @param configure
   * @example cameraManager.configure(0, manager => { manager.defaultFOV = 70; });
   */
  configure(seat: number, configure: (manager: CameraManager) => void): CameraManager | null {
    const manager = this.forSeat(seat);
    if (manager) configure(manager);
    return manager;
  },
  /**
   * Bind or retrieve the manager associated with a controller.
   *
   * @example const manager = cameraManager.initializeFor(controller);
   */
  initializeFor: initializeCameraManager,
  /** Initialize a controller camera manager. */
  initialize: initializeCameraManager,
  /** Transition curve utilities. */
  blend: {
    alpha: blendAlpha,
    function: {
      linear: 'linear',
      cubic: 'cubic',
      easeIn: 'easeIn',
      easeOut: 'easeOut',
      easeInOut: 'easeInOut',
      preBlended: 'preBlended',
    } as const,
    /**
     * Normalize authoring parameters outside frame evaluation.
     *
     * @param options
     */
    params(options: ViewTargetTransitionParams = {}): {
      duration: number;
      function: ViewTargetBlendFunction;
      exponent: number;
      lockOutgoing: boolean;
    } {
      return {
        duration: Math.max(0, options.blendTime ?? 0),
        function: options.blendFunction ?? 'linear',
        exponent: options.blendExp ?? 2,
        lockOutgoing: options.lockOutgoing ?? false,
      };
    },
  },
};
export type {
  CameraPOV,
  CameraModifier,
  CameraShakeOptions,
  ViewTargetBlendFunction,
  ViewTargetTransitionParams,
} from './types';
export { CameraManager } from './manager';
export { CameraModifiers } from './modifiers';
export { blendAlpha } from './blend';

/**
 * Finalize unmanaged pawn rigs after the builtin camera has supplied their eye pose.
 *
 * @param ctx
 * @example stepCameraManagers(ctx);
 */
export function stepCameraManagers(ctx: GameContext): void {
  if (ctx.net.role === 'client') return;
  const state = actorState(false);
  if (!state) return;
  for (let i = 0; i < state.list.length; i++) {
    const controller = state.list[i];
    if (!controller.alive || controller.pending || seatOf(controller) < 0) continue;
    // Legacy pawn cameras retain the preview path without adding saved manager state.
    if (!controller.state['camera:manager']) continue;
    cameraManager.forSeat(seatOf(controller))?.update(ctx, true);
  }
}

seatAssignedHooks.push(initializeCameraManager);
