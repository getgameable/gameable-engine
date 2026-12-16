import type { ActorHandle } from '../../types';
import type { Gate } from './abilitiesTypes';
import { state, writable } from './abilitiesState';
/**
 * Match a dot-delimited ancestor without constructing substrings.
 *
 * @param tag Exact manual tag or hierarchical query.
 * @param query Exact tag or dot-delimited ancestor.
 * @returns Whether the tag equals or descends from the query.
 */
function matches(tag: string, query: string): boolean {
  return tag === query || (tag.startsWith(query) && tag.charCodeAt(query.length) === 46);
}

/**
 * Search a borrowed tag list.
 *
 * @param tags Tag queries to match.
 * @param query Exact tag or dot-delimited ancestor.
 * @returns Whether a matching nonempty tag exists.
 */
function contains(tags: readonly string[] | undefined, query: string): boolean {
  if (tags)
    for (let i = 0; i < tags.length; i++) if (tags[i] && matches(tags[i], query)) return true;
  return false;
}

/**
 * Query tags hierarchically: state.stunned matches state, but state does not match state.stunned.
 *
 * @param actor Owning actor.
 * @param tag Exact tag or ancestor.
 * @returns Whether any manual or granted tag matches.
 * @example if (hasTag(hero, 'state')) hero.state.busy = true;
 */
export function hasTag(actor: ActorHandle, tag: string): boolean {
  const s = state(actor);
  if (contains(s.tags, tag)) return true;
  for (let i = 0; i < s.effects.length; i++)
    if (s.effects[i].active && contains(s.effects[i].definition?.grantTags, tag)) return true;
  for (let i = 0; i < s.abilities.length; i++)
    if (s.abilities[i].active && contains(s.abilities[i].definition?.grantsTagsWhileActive, tag))
      return true;
  return false;
}

/**
 * Test any hierarchical tag.
 *
 * @param actor Owning actor handle.
 * @param tags Tag queries to match.
 * @returns Whether at least one query matches.
 * @example const busy = hasAnyTag(hero, ['state.stunned', 'state.dead']);
 */
export function hasAnyTag(actor: ActorHandle, tags: readonly string[]): boolean {
  for (let i = 0; i < tags.length; i++) if (hasTag(actor, tags[i])) return true;
  return false;
}

/**
 * Test all hierarchical tags; an empty list succeeds.
 *
 * @param actor Owning actor handle.
 * @param tags Tag queries to match.
 * @returns Whether every query matches.
 * @example const ready = hasAllTags(hero, ['weapon', 'state.ready']);
 */
export function hasAllTags(actor: ActorHandle, tags: readonly string[]): boolean {
  for (let i = 0; i < tags.length; i++) if (!hasTag(actor, tags[i])) return false;
  return true;
}

/**
 * Add an idempotent manual tag; returns false at capacity or on clients.
 *
 * @param actor Owning actor handle.
 * @param tag Exact manual tag or hierarchical query.
 * @returns Whether the tag was added or already present.
 * @example addTag(hero, 'state.ready');
 */
export function addTag(actor: ActorHandle, tag: string): boolean {
  if (!writable(actor) || !tag) return false;
  const tags = state(actor).tags;
  if (tags.includes(tag)) return true;
  const index = tags.indexOf('');
  if (index < 0) return false;
  tags[index] = tag;
  return true;
}

/**
 * Remove only the exact manual tag; effects and abilities retain their own grants.
 *
 * @param actor Owning actor handle.
 * @param tag Exact manual tag or hierarchical query.
 * @example removeTag(hero, 'state.ready');
 */
export function removeTag(actor: ActorHandle, tag: string): void {
  if (!writable(actor)) return;
  const tags = state(actor).tags,
    index = tags.indexOf(tag);
  if (index >= 0) tags[index] = '';
}

/**
 * Test required and blocked tags.
 *
 * @param actor Owning actor handle.
 * @param gate Required and blocked tags.
 * @returns Whether required and blocked tag gates allow the operation.
 * @internal
 * @example const ready = allowed(hero, { requiresTags: ['ready'] });
 */
export function allowed(actor: ActorHandle, gate: Gate): boolean {
  return (
    (!gate.requiresTags || hasAllTags(actor, gate.requiresTags)) &&
    (!gate.blockedByTags || !hasAnyTag(actor, gate.blockedByTags))
  );
}
