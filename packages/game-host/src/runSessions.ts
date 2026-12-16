import { resetGameFailure, showGameFailure } from '@gameable/core';
import { GameInstance } from './GameInstance';
import { runHost } from './runHost';
import type { RunHostOptions } from './types';

/**
 * Menu and session choices for a page with repeatable engine sessions.
 *
 * @example
 * import type { RunSessionsOptions } from 'gameable/game-host';
 * const page: RunSessionsOptions = { async menu() { return false; } };
 */
export interface RunSessionsOptions {
  /**
   * Show the menu and return the next host configuration, or false to end.
   * The previous instance has finished disposal; it can retain rejoin choices.
   */
  menu(previous: GameInstance | undefined): Promise<RunHostOptions | false>;
}

/**
 * Run menu -> host -> menu in one document using runHost's single boot path.
 * Call instance.leave() to return. Each session releases its engine, listeners
 * and hook-owned resources before the next menu. A failed session retains the
 * engine failure card with a Back to menu action. Canvas attributes survive,
 * but its disposed rendering context is replaced between sessions.
 *
 * @param options The page's menu, returning game-owned host choices.
 * @returns Completion when the menu returns false. Menu/cleanup failures show the engine card.
 * @example
 * import { runSessions } from 'gameable/game-host';
 * void runSessions({ async menu() {
 *   return confirm('Play?') ? { game: () => import('./game') } : false;
 * } });
 * // A game-owned Leave control calls its GameInstance.leave().
 */
export async function runSessions(options: RunSessionsOptions): Promise<void> {
  let previous: GameInstance | undefined;
  try {
    for (;;) {
      const next = await options.menu(previous);
      if (next === false) return;
      const canvas = next.canvas ?? document.getElementById('canvas');
      let current: GameInstance | undefined;
      const recover = (): void => {
        const card = document.querySelector('#error.gm-game-failure');
        if (!card || card.querySelector('[data-gameable-menu]')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gm-btn secondary';
        button.dataset.gameableMenu = '';
        button.textContent = 'Back to menu';
        button.onclick = () => current?.leave();
        card.append(button);
      };
      const observer = new MutationObserver(recover);
      observer.observe(document.body, { childList: true, subtree: true });
      try {
        current = await runHost(next);
        recover();
        await current.left;
      } finally {
        observer.disconnect();
        await current?.dispose();
      }
      previous = current;
      if (canvas?.isConnected) canvas.replaceWith(canvas.cloneNode(false));
      const warning = document.getElementById('warn');
      warning?.classList.remove('visible');
      warning?.replaceChildren();
      // The engine runtime clears its own card and failure state; its handlers stay installed.
      resetGameFailure();
      delete (window as Window & { __AOS_READY__?: unknown }).__AOS_READY__;
    }
  } catch (error) {
    showGameFailure(error);
  }
}
