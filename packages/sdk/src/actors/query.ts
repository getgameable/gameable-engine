import { actorState } from './state';
import type { ActorClass, ActorHandle } from './types';

const EMPTY_ACTORS: readonly ActorHandle[] = Object.freeze([]);

/**
 * Actor queries in spawn order. Returned arrays are borrowed runtime views.
 *
 * @example const crates = actors.withTag('breakable');
 */
export const actors = {
  /**
   * All living actors, including pending beginPlay.
   *
   * @returns A borrowed array in spawn order.
   */
  all(): readonly ActorHandle[] {
    const state = actorState();
    const out = state.allQuery;
    out.length = 0;
    for (let i = 0; i < state.list.length; i++) if (state.list[i].usable()) out.push(state.list[i]);
    return out;
  },
  /**
   * Actors whose class is exactly cls.
   *
   * @returns A borrowed array of matching actors.
   * @param cls Registered actor class.
   */
  ofClass<P extends object>(cls: ActorClass<P>): readonly ActorHandle<P>[] {
    const state = actorState(false);
    if (!state) return EMPTY_ACTORS as readonly ActorHandle<P>[];
    const out = state.classQueries.get(cls);
    if (!out) return EMPTY_ACTORS as readonly ActorHandle<P>[];
    // Membership storage is created by spawn/restore, never by a hot-path query.
    let count = 0;
    for (let i = 0; i < out.length; i++) if (out[i].usable()) out[count++] = out[i];
    out.length = count;
    return out as unknown as ActorHandle<P>[];
  },
  /**
   * Actors carrying a tag, with no duplicates.
   *
   * @returns A borrowed array of matching actors.
   * @param tag Instance tag to match.
   */
  withTag(tag: string): readonly ActorHandle[] {
    const state = actorState();
    let out = state.tagQueries.get(tag);
    if (!out) {
      out = [];
      state.tagQueries.set(tag, out);
    }
    out.length = 0;
    for (let i = 0; i < state.list.length; i++) {
      const a = state.list[i];
      if (a.usable() && a.hasTag(tag)) out.push(a);
    }
    return out;
  },
  /**
   * First living actor with this instance name, or null.
   *
   * @returns The first matching actor, or null.
   * @param name Instance name to match.
   */
  named(name: string): ActorHandle | null {
    const list = actorState().list;
    for (let i = 0; i < list.length; i++)
      if (list[i].usable() && list[i].name === name) return list[i];
    return null;
  },
  /**
   * Owning actor for a root or component entity, or null.
   *
   * @returns The owning actor, or null.
   * @param entity Root or component entity id.
   */
  of(entity: number): ActorHandle | null {
    const actor = actorState(false)?.byEntity.get(entity);
    return actor?.usable() ? actor : null;
  },
};
