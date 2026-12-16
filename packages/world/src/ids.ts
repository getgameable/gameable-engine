/**
 * The world module's body ids, shared by the page's module and the server's loader (no three here).
 */

/**
 * The first physics body id the world module uses: the place's collision is
 * this id, and thing `i` of the list is this id plus one plus `i`. Game code
 * mints its own bodies from 1 up, so the two never meet.
 *
 * @example
 * ```ts
 * import { WORLD_BODY_BASE } from 'gameable/world';
 *
 * const trunkBody = WORLD_BODY_BASE + 1 + trunk.index;
 * ```
 */
export const WORLD_BODY_BASE = 1_100_000;
/** The first body id of a package's grounds' tiles and placed models (`grounds`, `placements`). */
export const DROP_BODY_BASE = WORLD_BODY_BASE + 800_000;
