import { requireRuntime } from '../state';
import { actorState } from '../actors/state';
import type { ActorHandle } from '../actors/types';
import { captureParam, captureRecord } from './state';

type List = 'hiddenActors' | 'hiddenComponents' | 'showOnlyActors' | 'showOnlyComponents';
/** Mutate one explicit entity membership, publishing only actual changes. */
export function membership(capture: number, list: List, entity: number, add: boolean): void {
  if (requireRuntime().net.role === 'client') return;
  const values = captureRecord(capture).config[list];
  const index = values.indexOf(entity);
  if (add === index >= 0) return;
  if (add) values.push(entity);
  else values.splice(index, 1);
  captureParam(capture, `${list}.${String(entity)}`, add);
}
/** Expand actors to their component entities; descendants are opt-in and resolved at call time. */
export function actorMembership(
  capture: number,
  list: List,
  actor: ActorHandle,
  add: boolean,
  children = false,
): void {
  if (!actor.alive) return;
  for (const name of actor.class.order) membership(capture, list, actor.component(name), add);
  if (!children) return;
  const state = actorState(false);
  if (!state) return;
  for (const child of state.list) {
    if (!child.alive || child === actor) continue;
    for (
      let parent = state.links.get(child.entity)?.parent;
      parent;
      parent = state.links.get(parent)?.parent
    ) {
      if (state.byEntity.get(parent) === actor) {
        actorMembership(capture, list, child, add, false);
        break;
      }
    }
  }
}
/** Empty either filter, with empty show-only remaining an explicit empty filter. */
export function clearLists(capture: number, a: List, b: List): void {
  if (requireRuntime().net.role === 'client') return;
  for (const key of [a, b]) {
    const values = captureRecord(capture).config[key];
    while (values.length > 0) membership(capture, key, values[values.length - 1], false);
  }
}
