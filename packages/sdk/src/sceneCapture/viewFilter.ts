import { afterAttachmentSteps } from '../actors/stepHooks';
import { actorState } from '../actors/state';
import type { ActorHandle } from '../actors/types';
import { seatOf } from '../actors/framework/possession';
import { requireRuntime } from '../state';
import { captureParam, captureState } from './state';

/** Per-controller primitive visibility, applied only to that seat's main view.
 *
 * @example const filter: ViewFilterOptions = { hiddenActors: [localPawn] };
 */
export interface ViewFilterOptions {
  hiddenActors?: readonly ActorHandle[];
  hiddenComponents?: readonly number[];
  showOnlyActors?: readonly ActorHandle[];
  showOnlyComponents?: readonly number[];
}
export interface SavedViewFilter {
  entity: number;
  seat: number;
  hidden: number[];
  shown?: number[];
}

/** Publish a view filter using existing entity material-state replication. */
export function publishViewFilter(filter: SavedViewFilter, remove = false): void {
  captureParam(filter.entity, 'view.destroy', remove);
  if (remove) return;
  captureParam(filter.entity, 'view.seat', filter.seat);
  captureParam(filter.entity, 'view.showOnly', filter.shown !== undefined);
  for (const entity of filter.hidden)
    captureParam(filter.entity, `view.hidden.${String(entity)}`, true);
  if (filter.shown)
    for (const entity of filter.shown)
      captureParam(filter.entity, `view.shown.${String(entity)}`, true);
}
/** Clear persisted memberships as well as the current host's transaction. */
export function removeViewFilter(filter: SavedViewFilter): void {
  for (const entity of filter.hidden)
    captureParam(filter.entity, `view.hidden.${String(entity)}`, false);
  if (filter.shown)
    for (const entity of filter.shown)
      captureParam(filter.entity, `view.shown.${String(entity)}`, false);
  publishViewFilter(filter, true);
}
/** Replace the filter for a seated controller; null restores an unrestricted main view.
 *
 * @param controller Seated controller actor.
 * @param options Hidden and optional explicit show-only lists, or null to clear.
 * @example visibility.viewFilter(controller, { hiddenActors: [pawn] });
 */
export function viewFilter(controller: ActorHandle, options: ViewFilterOptions | null): void {
  if (requireRuntime().net.role === 'client' || !controller.alive) return;
  const seat = seatOf(controller);
  if (seat < 0) throw new Error('visibility.viewFilter: controller has no seat');
  const filters = captureState().viewFilters;
  const index = filters.findIndex((filter) => filter.entity === controller.entity);
  if (index >= 0) {
    removeViewFilter(filters[index]);
    filters.splice(index, 1);
  }
  if (options === null) return;
  const expand = (
    actors: readonly ActorHandle[] | undefined,
    components: readonly number[] | undefined,
  ): number[] => {
    const entities = [...(components ?? [])];
    if (actors)
      for (const actor of actors)
        if (actor.alive) for (const name of actor.class.order) entities.push(actor.component(name));
    return [...new Set(entities)];
  };
  const saved: SavedViewFilter = {
    entity: controller.entity,
    seat,
    hidden: expand(options.hiddenActors, options.hiddenComponents),
  };
  if (options.showOnlyActors !== undefined || options.showOnlyComponents !== undefined)
    saved.shown = expand(options.showOnlyActors, options.showOnlyComponents);
  filters.push(saved);
  publishViewFilter(saved);
}

/** Remove deleted identities before ECS recycling can give them a different meaning. */
export function forgetViewFilterEntity(entity: number): void {
  const filters = captureState().viewFilters;
  for (let i = filters.length - 1; i >= 0; i--) {
    const filter = filters[i];
    if (filter.entity === entity) {
      removeViewFilter(filter);
      filters.splice(i, 1);
      continue;
    }
    const hidden = filter.hidden.indexOf(entity);
    if (hidden >= 0) {
      filter.hidden.splice(hidden, 1);
      captureParam(filter.entity, `view.hidden.${String(entity)}`, false);
    }
    const shown = filter.shown?.indexOf(entity) ?? -1;
    if (shown >= 0) {
      filter.shown?.splice(shown, 1);
      captureParam(filter.entity, `view.shown.${String(entity)}`, false);
    }
  }
}

afterAttachmentSteps.push(() => {
  const filters = captureState().viewFilters;
  const actors = actorState(false);
  for (let i = 0; i < filters.length; i++) {
    const filter = filters[i];
    const controller = actors?.byEntity.get(filter.entity);
    if (!controller?.alive) continue;
    const seat = seatOf(controller);
    if (filter.seat === seat) continue;
    filter.seat = seat;
    captureParam(filter.entity, 'view.seat', seat);
  }
});
