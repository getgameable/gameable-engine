/**
 * Where a page's editor is published: `window.__gameable.editor`, beside the
 * playtest. The sandbox's shell, a test, or the browser console reaches the
 * running game's editor there, without importing anything from the game.
 */
import type { Editor } from './editor';

/** The page-wide object the engine publishes things on. */
interface GameableGlobal {
  editor?: Editor;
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
 * Publish an editor as the page's. The host loop does this.
 *
 * @param editor The editor.
 * @example
 * ```ts
 * import { createEditor, publishEditor } from 'gameable/host';
 *
 * publishEditor(createEditor());
 * ```
 */
export function publishEditor(editor: Editor): void {
  const global = globalOf();
  if (global !== null) global.editor = editor;
}

/**
 * The page's editor, when a game is running.
 *
 * @returns The editor, or null.
 * @example
 * ```ts
 * import { editorOf } from 'gameable/host';
 *
 * await editorOf()?.enter();
 * ```
 */
export function editorOf(): Editor | null {
  return globalOf()?.editor ?? null;
}
