/**
 * Where a page's playtest controller is published: `window.__gameable.playtest`.
 *
 * The sandbox's shell, a test, or the browser console reaches the running
 * game's playtest there, without importing anything from the game.
 */
import type { PlaytestController } from './playtest';

/** The page-wide object the engine publishes things on. */
interface GameableGlobal {
  playtest?: PlaytestController;
}

/**
 * @returns The page-wide object, made when missing; null outside a page.
 */
function globalOf(): GameableGlobal | null {
  if (typeof globalThis === 'undefined') return null;
  const holder = globalThis as { __gameable?: GameableGlobal };
  holder.__gameable ??= {};
  return holder.__gameable;
}

/**
 * Publish a controller as the page's playtest. The host loop does this.
 *
 * @param controller The controller.
 * @example
 * ```ts
 * import { createPlaytest, publishPlaytest } from 'gameable/host';
 *
 * publishPlaytest(createPlaytest());
 * ```
 */
export function publishPlaytest(controller: PlaytestController): void {
  const global = globalOf();
  if (global !== null) global.playtest = controller;
}

/**
 * The page's playtest, when a game is running.
 *
 * @returns The controller, or null.
 * @example
 * ```ts
 * import { playtestOf } from 'gameable/host';
 *
 * playtestOf()?.record();
 * ```
 */
export function playtestOf(): PlaytestController | null {
  return globalOf()?.playtest ?? null;
}
