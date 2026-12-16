import type { ActorHandle } from '../actors/types';
import { actorMembership, clearLists, membership } from './lists';

/** Capture list operations share one authoritative membership implementation. */
export const captureLists = {
  /** Exclude a component entity.
   *
   * @example sceneCapture.hideComponent(capture, meshEntity);
   */
  hideComponent(c: number, entity: number): void {
    membership(c, 'hiddenComponents', entity, true);
  },
  /** Remove a component exclusion.
   *
   * @example sceneCapture.removeHiddenComponent(capture, meshEntity);
   */
  removeHiddenComponent(c: number, entity: number): void {
    membership(c, 'hiddenComponents', entity, false);
  },
  /** Include a component entity in the explicit allow-list.
   *
   * @example sceneCapture.showOnlyComponent(capture, meshEntity);
   */
  showOnlyComponent(c: number, entity: number): void {
    membership(c, 'showOnlyComponents', entity, true);
  },
  /** Remove a component from the explicit allow-list.
   *
   * @example sceneCapture.removeShowOnlyComponent(capture, meshEntity);
   */
  removeShowOnlyComponent(c: number, entity: number): void {
    membership(c, 'showOnlyComponents', entity, false);
  },
  /** Exclude all actor components, optionally including currently attached child actors.
   *
   * @example sceneCapture.hideActor(capture, actor, true);
   */
  hideActor(c: number, actor: ActorHandle, children = false): void {
    actorMembership(c, 'hiddenActors', actor, true, children);
  },
  /** Remove actor exclusions.
   *
   * @example sceneCapture.removeHiddenActor(capture, actor);
   */
  removeHiddenActor(c: number, actor: ActorHandle, children = false): void {
    actorMembership(c, 'hiddenActors', actor, false, children);
  },
  /** Include actor components in the explicit allow-list.
   *
   * @example sceneCapture.showOnlyActor(capture, actor);
   */
  showOnlyActor(c: number, actor: ActorHandle, children = false): void {
    actorMembership(c, 'showOnlyActors', actor, true, children);
  },
  /** Remove actor components from the explicit allow-list.
   *
   * @example sceneCapture.removeShowOnlyActor(capture, actor);
   */
  removeShowOnlyActor(c: number, actor: ActorHandle, children = false): void {
    actorMembership(c, 'showOnlyActors', actor, false, children);
  },
  /** Empty both exclusion lists.
   *
   * @example sceneCapture.clearHidden(capture);
   */
  clearHidden(c: number): void {
    clearLists(c, 'hiddenActors', 'hiddenComponents');
  },
  /** Empty both allow-lists; show-only captures then draw no primitives.
   *
   * @example sceneCapture.clearShowOnly(capture);
   */
  clearShowOnly(c: number): void {
    clearLists(c, 'showOnlyActors', 'showOnlyComponents');
  },
};
