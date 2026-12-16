/**
 * The order a world's loose things come in: the ones a game names first (its own player's
 * vehicle, say) before the world is playable, every other one after it.
 */
import type { WorldRecord } from './format.js';

/** Which things load before the world is playable, and which after, by their place in the record. */
export interface ThingOrder {
  /** The things the world waits for before it is playable. */
  readonly now: readonly number[];
  /** The things that come after it is playable, in the record's order. */
  readonly later: readonly number[];
}

/**
 * Split a world's loose things (those that are drawn) into the ones loaded before it is playable
 * and the ones loaded after.
 *
 * @param record The world's record.
 * @param first The ids of the things wanted first; empty (or none of them in the record) keeps
 *   every thing before playable, as a world always loaded.
 * @returns The two lists, by place in the record.
 */
export function thingOrder(record: Pick<WorldRecord, 'things'>, first: readonly string[] = []): ThingOrder {
  const drawn = record.things
    .map((made, index) => (made.state === 'loose' && made.use !== null ? index : -1))
    .filter((index) => index >= 0);
  const wanted = new Set(first);
  const now = drawn.filter((index) => wanted.has(record.things[index]?.id ?? ''));
  if (wanted.size === 0 || now.length === 0) return { now: drawn, later: [] };
  return { now, later: drawn.filter((index) => !wanted.has(record.things[index]?.id ?? '')) };
}
