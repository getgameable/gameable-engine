/**
 * The loading screen, always (the kit's standard): the game's title and its heroes' names
 * over the game's own picture (`public/loading/cover.jpg` when the game has one; a dark
 * gradient when not), a bar of real bytes from the core's loading order, and a line that
 * says what is being loaded. It is short when there is little to load: it leaves the moment
 * the hero in focus stands, and the other heroes load behind the selector.
 *
 * The estimate: before the packages' sizes are known (the core reports them once each
 * `character.json` is read), the screen says how many heroes are coming; from then on the
 * bar and its percent are the share of the files that has come. No byte count is shown: the
 * package's size counts files a page never asks for (the head's rig file whole, the shared
 * clips), so its megabytes were never what came down.
 */
import type { LoadProgress } from 'gameable/host';

export interface LoadingScreen {
  /** The core's progress, every step. */
  progress(p: LoadProgress): void;
  /** A line of words under the bar. */
  say(text: string): void;
  /** Fade out and remove. */
  done(): void;
  /** Show an error instead. */
  fail(text: string): void;
  readonly element: HTMLElement;
}

/**
 * Put the loading screen on the page.
 *
 * @param title The game's title.
 * @param subtitle A line under it (the room's name).
 * @param heroes The heroes' names, in the order they load.
 * @param cover A picture's address, or null for the gradient.
 * @returns The screen.
 */
export function createLoadingScreen(
  title: string,
  subtitle: string,
  heroes: readonly string[],
  cover: string | null,
): LoadingScreen {
  const element = document.createElement('div');
  element.className = 'loading';
  if (cover) element.style.backgroundImage = `url("${cover}")`;
  element.innerHTML = `
    <div class="loading-veil"></div>
    <div class="loading-card">
      <div class="loading-title"></div>
      <div class="loading-subtitle"></div>
      <div class="loading-heroes"></div>
      <div class="loading-bar"><div class="loading-fill"></div></div>
      <div class="loading-words"></div>
    </div>`;
  const q = (s: string): HTMLElement => element.querySelector(s) as HTMLElement;
  q('.loading-title').textContent = title;
  q('.loading-subtitle').textContent = subtitle;
  q('.loading-heroes').textContent = heroes.join('  ·  ');
  const fill = q('.loading-fill');
  const words = q('.loading-words');
  words.textContent =
    heroes.length > 0 ? `Loading ${String(heroes.length)} heroes, the first one first` : 'Loading';
  document.body.append(element);
  let gone = false;
  return {
    element,
    progress(p) {
      if (gone) return;
      const share = p.total > 0 ? Math.min(0.99, p.loaded / p.total) : 0;
      fill.style.width = `${(share * 100).toFixed(1)}%`;
      const loading = p.characters.find((c) => c.state === 'loading');
      if (p.total > 0)
        words.textContent = `${String(Math.floor(share * 100))}%${loading ? `  ·  ${loading.id.replace('char.hero.', '')}` : ''}`;
    },
    say(text) {
      if (!gone) words.textContent = text;
    },
    done() {
      if (gone) return;
      gone = true;
      fill.style.width = '100%';
      element.classList.add('loading-out');
      setTimeout(() => element.remove(), 700);
    },
    fail(text) {
      words.textContent = text;
      element.classList.add('loading-failed');
    },
  };
}
