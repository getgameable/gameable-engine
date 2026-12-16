import { viewFilter, type ViewFilterOptions } from './sceneCapture/viewFilter';
import { entityExists } from './ecs';
import { LiveActor } from './actors/handle';
import type { ActorHandle } from './actors/types';
import { TRANSFORM_FLAGS } from './packing';
import { requireRuntime } from './state';

/**
 * Hide and show renderables without changing collision, simulation or ticking.
 * Actor-wide hiding and individual component hiding are independent. Visibility
 * is guest state saved by snapshots; camera self hiding does not change it.
 *
 * @example
 * ```ts
 * import { visibility } from 'gameable';
 * visibility.setHidden(actor, true);
 * visibility.setHidden(actor.component('mesh'), true);
 * actor.setHidden(false); // the mesh stays hidden
 * const hidden = visibility.isHidden(actor.component('mesh'));
 * ```
 */
export const visibility = {
  /** Replace the main-view primitive filter of a seated controller.
   *
   * @example visibility.viewFilter(controller, { hiddenActors: [pawn] });
   */
  viewFilter(controller: ActorHandle, options: ViewFilterOptions | null): void {
    viewFilter(controller, options);
  },
  /**
   * Set actor-wide hiding, or hide one entity (including an actor component).
   * Stale actor handles and missing entities are ignored.
   *
   * @param target Entity id or live actor handle.
   * @param hidden Whether to hide the target.
   * @returns Nothing.
   * @example visibility.setHidden(actor, true);
   */
  setHidden(target: number | ActorHandle, hidden: boolean): void {
    const rt = requireRuntime();
    if (typeof target !== 'number') {
      if (!(target instanceof LiveActor) || !target.usable('setHidden')) return;
      for (let i = 0; i < target.class.order.length; i++) {
        const entity = target.components[target.class.order[i]];
        const bits = rt.packer.hidden[entity];
        const next = hidden ? bits | 2 : bits & ~2;
        if (bits === next) continue;
        rt.packer.hidden[entity] = next;
        rt.packer.mark(entity, TRANSFORM_FLAGS.VISIBLE);
      }
      return;
    }
    if (
      !Number.isInteger(target) ||
      target <= 0 ||
      target >= rt.packer.hidden.length ||
      !entityExists(rt.world, target)
    )
      return;
    const bits = rt.packer.hidden[target];
    const next = hidden ? bits | 1 : bits & ~1;
    if (bits === next) return;
    rt.packer.hidden[target] = next;
    rt.packer.mark(target, TRANSFORM_FLAGS.VISIBLE);
  },
  /**
   * Read actor-wide hiding, or an entity's effective game hiding (including its
   * actor-wide flag). Missing entities and stale handles return false.
   *
   * @param target Entity id or actor handle.
   * @returns Game hidden state, excluding camera self hiding.
   * @example if (visibility.isHidden(actor)) actor.setHidden(false);
   */
  isHidden(target: number | ActorHandle): boolean {
    if (typeof target !== 'number') return target instanceof LiveActor && target.hidden;
    const rt = requireRuntime();
    return (
      Number.isInteger(target) &&
      target > 0 &&
      target < rt.packer.hidden.length &&
      entityExists(rt.world, target) &&
      rt.packer.hidden[target] !== 0
    );
  },
};
