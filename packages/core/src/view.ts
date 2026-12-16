/**
 * How the page draws the game: everything (`full`), or its stand-ins (`proxy`).
 *
 * The proxy view is for a page that has to run fast with no GPU: a sandbox's headless browser on a software
 * renderer, where one splat character takes seconds a frame. In it the host draws what the game already has as
 * proxies and nothing heavier: characters keep their placeholder capsules (no package is downloaded), splat assets are
 * not loaded, and the physics shapes (every collider, the ground included) are drawn as the physics wireframe. The game
 * itself runs unchanged: the same bodies, the same rules, the same frames.
 *
 * The page chooses before the game loads: `globalThis.__gameableView = 'proxy'`. Anything else is the full view.
 */

/** How the page draws the game. */
export type PageView = 'full' | 'proxy';

/**
 * The view this page asked for.
 *
 * @returns `proxy` when the page set `globalThis.__gameableView = 'proxy'` before the game loaded, else `full`.
 * @example
 * ```ts
 * import { pageView } from 'gameable/core';
 *
 * if (pageView() === 'proxy') console.log('drawing stand-ins: capsules and the physics shapes');
 * ```
 */
export function pageView(): PageView {
  return (globalThis as { __gameableView?: unknown }).__gameableView === 'proxy' ? 'proxy' : 'full';
}
