/**
 * The code a character's page needs, asked as soon as the page knows it shows a character, so a published
 * character is ready to talk as soon as it can be.
 *
 * The engine's host reaches this code one step after another: the game's module once the engine is up, the game's
 * WebAssembly once its module is in, the character's loader once the game has spawned the character. Each step waited out
 * its own trip. Asked here together, they are there when the host reaches them, and nothing is fetched twice: a module asked
 * for ahead is the same module when the host imports it, and a preloaded file is handed to the fetch that asks for it.
 *
 * @module
 */

/**
 * The file names of the game's WebAssembly parts, as the game's own module names them.
 *
 * @param source The module's text.
 * @returns The names, each once.
 */
export function coreNames(source: string): string[] {
  return [...new Set(source.match(/[\w-]+\.core\d*\.wasm/g) ?? [])];
}

/**
 * Ask for the game's module and, once it is in, its WebAssembly parts.
 *
 * @param guest The compiled game's module, as the build names it (`import.meta.env.GAMEABLE_GUEST_URL`).
 * @param base The page's address, which it is read against.
 * @param preload Asks for one file ahead (a test's stand-in; the page's is a `preload` link).
 * @param read The module's text, the module asked for as a module first (a test's stand-in).
 * @returns Once the parts are asked for (or the module could not be had: the host's own ask says so).
 */
export async function askGuest(
  guest: string,
  base: string,
  preload: (href: string) => void = preloadFetch,
  read: (href: string) => Promise<string> = readModule,
): Promise<void> {
  const module = new URL(guest, base);
  try {
    for (const name of coreNames(await read(module.href))) preload(new URL(name, module).href);
  } catch {
    // (the host imports it itself, and says what is wrong)
  }
}

/**
 * Ask for a module as a module (a `modulepreload` link: the host's own import then has it) and read its text, the
 * browser's own copy. A browser without that link's kind asks for nothing here.
 *
 * @param href The module's address.
 * @returns Its text.
 */
async function readModule(href: string): Promise<string> {
  const link = document.createElement('link');
  if (!link.relList.supports('modulepreload')) return '';
  link.rel = 'modulepreload';
  link.href = href;
  await new Promise<void>((resolve, reject) => {
    link.onload = () => {
      resolve();
    };
    link.onerror = () => {
      reject(new Error('the module did not come'));
    };
    document.head.append(link);
  });
  const response = await fetch(href);
  return response.ok ? response.text() : '';
}

/**
 * Ask for a file the page will fetch: the browser hands it to the fetch that asks for the same address.
 *
 * @param href The file's address.
 */
function preloadFetch(href: string): void {
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'fetch';
  link.crossOrigin = 'anonymous';
  link.href = href;
  document.head.append(link);
}

/**
 * Ask for all of it, for a page that shows a character.
 *
 * @param base The page's address.
 */
export function askCode(base: string): void {
  if (import.meta.env.GAMEABLE_MODE === 'wasm')
    void askGuest(import.meta.env.GAMEABLE_GUEST_URL, base);
  // The character's loader and the splats' (the bridge imports them once the game has spawned the character).
  void import('gameable/character').catch(() => undefined);
  void import('gameable/splat').catch(() => undefined);
}
