import { roomCode, type StartIntent } from './startModel.js';
import type { UISettings } from './settings.js';

/** What a start menu's drawing is given: the settings, the name, and the calls back. */
export interface StartMenuHooks<T extends StartIntent = StartIntent> {
  readonly doc: Document;
  /** Caller-owned screen container (the default drawing stands in it; a game's own markup need not). */
  readonly mount: HTMLElement;
  readonly settings: NonNullable<UISettings['menu']>;
  /** Selected character display name. */
  readonly name: string;
  /** Deliver the chosen intent; a join's code is checked against the settings first and a bad one dropped. */
  choose(intent: T): void;
  /** Open the character picker, when the game has one. */
  readonly change?: () => void;
}

/**
 * A game's own drawing of the start menu (the slot): made with the hooks, disposed with the menu. The intent it
 * chooses may carry the game's own fields beside the kit's (`T`).
 */
export type StartMenuDrawing<T extends StartIntent = StartIntent> = (hooks: StartMenuHooks<T>) => {
  readonly element?: HTMLElement;
  dispose(): void;
};

/**
 * Draw mode choices; the caller owns character selection and room transport.
 *
 * @param options Validated configuration and caller-owned host callbacks.
 * @param options.mount Caller-owned screen container.
 * @param options.settings Validated presentation settings.
 * @param options.name Selected character display name.
 * @param options.choose Deliver the selected session intent, or end the loop with undefined.
 * @param options.change Open the character picker.
 * @param options.drawing The game's own drawing; without it, the mode buttons and the room-code form.
 * @returns Mode and room-code controls with explicit disposal.
 */
export function createStartMenu<T extends StartIntent = StartIntent>(options: {
  mount: HTMLElement;
  settings: NonNullable<UISettings['menu']>;
  name: string;
  choose(intent: T): void;
  change?: () => void;
  drawing?: StartMenuDrawing<T>;
}) {
  let disposed = false;
  const change = options.change;
  const hooks: StartMenuHooks<T> = {
    doc: options.mount.ownerDocument,
    mount: options.mount,
    settings: options.settings,
    name: options.name,
    choose(intent) {
      if (disposed) return;
      if (intent.kind === 'join') {
        const code = roomCode(intent.code ?? '', options.settings);
        if (code === undefined) return;
        options.choose({ ...intent, code });
      } else options.choose(intent);
    },
    ...(change
      ? {
          change: () => {
            if (!disposed) change();
          },
        }
      : {}),
  };
  const view = (options.drawing ?? modeButtons)(hooks);
  return {
    element: view.element ?? options.mount,
    dispose() {
      disposed = true;
      view.dispose();
    },
  };
}

/**
 * The default drawing: the title, the name, a Change button, a button a mode, and the room-code form.
 *
 * @param hooks The menu's hooks.
 * @returns The card and its disposal.
 */
function modeButtons<T extends StartIntent>(
  hooks: StartMenuHooks<T>,
): { element: HTMLElement; dispose(): void } {
  const { doc, settings } = hooks;
  const element = doc.createElement('section');
  element.className = 'gm-card gm-menu';
  const title = doc.createElement('h1');
  title.textContent = settings.title;
  const playing = doc.createElement('p');
  playing.textContent = `Playing as ${hooks.name}`;
  element.append(title, playing);
  if (hooks.change) {
    const change = doc.createElement('button');
    change.textContent = 'Change';
    change.onclick = () => {
      hooks.change?.();
    };
    element.append(change);
  }
  for (const mode of settings.modes) {
    if (mode === 'join') continue;
    const button = doc.createElement('button');
    button.textContent = settings.labels[mode];
    button.onclick = () => {
      hooks.choose({ kind: mode } as T);
    };
    element.append(button);
  }
  if (settings.modes.includes('join')) {
    // Hosted Play frames disable form submission.
    const group = doc.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Join by code');
    const input = doc.createElement('input');
    input.setAttribute('aria-label', 'Room code');
    input.className = 'gm-input';
    input.maxLength = settings.code.max;
    const join = doc.createElement('button');
    join.type = 'button';
    join.textContent = 'Join';
    join.disabled = true;
    input.oninput = () => {
      input.value = input.value.toUpperCase();
      join.disabled = roomCode(input.value, settings) === undefined;
    };
    join.onclick = () => {
      hooks.choose({ kind: 'join', code: input.value } as T);
    };
    input.onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      if (!event.repeat) join.click();
    };
    group.append(input, join);
    element.append(group);
  }
  hooks.mount.append(element);
  element.querySelector('button')?.focus();
  return {
    element,
    dispose() {
      element.remove();
    },
  };
}
