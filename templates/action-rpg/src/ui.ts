/**
 * The page's words and controls: the selector's panel (the hero's name and line, the
 * arrows, Choose), the play HUD (the objective, the health bar, the enemies left), the
 * message card (fell / won, with Retry), the moment's card (a cutscene slot until the core's
 * player lands), the hint line. Plain words, never a vendor or pipeline name.
 */
import { createRpgUi } from './rpg-ui';
import type { ActionHud } from './hud';

export interface HeroWords {
  name: string;
  line: string;
}

export interface Ui {
  /** Draw the game's HUD model. */
  render(model: ActionHud | null): void;
  /** The hint under the stage (controls), by phase and screen. */
  hint(touch: boolean): void;
  /** Show an error. */
  fail(text: string): void;
  dispose(): void;
}

/**
 * Put the page's words on it.
 *
 * @param heroes The cast's names and lines, in the selector's order.
 * @param onLine Where a control's line goes (the game's status line).
 * @param moments What a moment's card says, by its name (the cutscene slot).
 * @returns The page's UI.
 */
export function createUi(
  heroes: readonly HeroWords[],
  onLine: (line: string) => void,
  moments: Readonly<Record<string, string>>,
): Ui {
  const root = document.createElement('div');
  root.className = 'ui';
  root.innerHTML = `
    <div class="select hidden">
      <button class="arrow prev" aria-label="Previous hero">&#9664;</button>
      <div class="who"><div class="name"></div><div class="line"></div></div>
      <button class="arrow next" aria-label="Next hero">&#9654;</button>
      <button class="choose">Choose</button>
    </div>
    <div class="play hidden">
      <div class="objective"></div>
      <div class="bar"><div class="fill"></div></div>
      <div class="enemies"></div>
    </div>
    <div class="card hidden"><div class="card-text"></div><button class="retry">Again</button></div>
    <div class="moment hidden"><div class="moment-text"></div></div>
    <div class="hint"></div>
    <div class="error hidden"></div>`;
  document.body.append(root);
  const renderRpg = createRpgUi(root, onLine);
  const q = (s: string): HTMLElement => root.querySelector(s) as HTMLElement;
  const select = q('.select');
  const play = q('.play');
  const card = q('.card');
  const moment = q('.moment');
  const hint = q('.hint');
  q('.prev').addEventListener('click', () => onLine('prev'));
  q('.next').addEventListener('click', () => onLine('next'));
  q('.choose').addEventListener('click', () => onLine('choose'));
  q('.retry').addEventListener('click', () => onLine('retry'));
  let momentTimer = 0;
  let phase = '';
  let touch = false;

  const hintFor = (): string => {
    if (phase === 'select')
      return touch
        ? 'swipe to look, tap the hero to choose'
        : 'arrows to look  ·  Enter or click to choose';
    if (phase === 'play')
      return touch
        ? 'left thumb walks  ·  tap attacks  ·  double tap jumps'
        : 'W A S D walk  ·  Shift run  ·  click or J attack  ·  Space jump';
    return '';
  };

  return {
    render(model) {
      if (!model) return;
      renderRpg(model);
      phase = model.phase;
      select.classList.toggle('hidden', model.phase !== 'select');
      play.classList.toggle('hidden', model.phase !== 'play');
      card.classList.toggle('hidden', model.message === '');
      if (model.phase === 'select') {
        const hero = heroes[model.focus];
        q('.name').textContent = hero?.name ?? '';
        q('.line').textContent = hero?.line ?? '';
      }
      q('.objective').textContent = model.objective;
      q('.fill').style.width =
        `${model.max > 0 ? ((100 * model.health) / model.max).toFixed(0) : 0}%`;
      q('.enemies').textContent =
        model.enemies > 0 || model.fallen > 0
          ? `${String(model.enemies)} standing${model.fallen > 0 ? `  ·  ${String(model.fallen)} fallen` : ''}`
          : '';
      q('.card-text').textContent = model.message;
      if (model.moment !== '') {
        // The cutscene slot: the moment's card until the core's cutscene player plays the clip.
        q('.moment-text').textContent = moments[model.moment] ?? model.moment;
        moment.classList.remove('hidden');
        clearTimeout(momentTimer);
        momentTimer = window.setTimeout(() => moment.classList.add('hidden'), 2600);
      }
      hint.textContent = hintFor();
    },
    hint(isTouch) {
      touch = isTouch;
      hint.textContent = hintFor();
    },
    fail(text) {
      const error = q('.error');
      error.textContent = text;
      error.classList.remove('hidden');
    },
    dispose() {
      root.remove();
    },
  };
}
