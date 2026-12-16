import { loadingModel, type LoadingModel } from './loadingModel.js';

/** What a loading screen's drawing is told: the model with its progress worked out. */
export type LoadingView = ReturnType<typeof loadingModel>;

/**
 * A game's own drawing of the loading screen (the slot): told each state, disposed with the screen. The kit keeps
 * the model; the game keeps its markup and words.
 */
export interface LoadingDrawing {
  /** The element the drawing stands in, when it has one of its own. */
  readonly element?: HTMLElement;
  render(view: LoadingView): void;
  dispose(): void;
}

/**
 * Replaceable status drawing for any loading source.
 *
 * @param mount Caller-owned screen container.
 * @param drawing The game's own drawing; without it, a card with the stage and its percentage.
 * @returns A replaceable loading renderer and its cleanup.
 */
export function createLoadingScreen(mount: HTMLElement, drawing?: LoadingDrawing) {
  const view = drawing ?? card(mount);
  return {
    element: view.element ?? mount,
    render(model: LoadingModel) {
      view.render(loadingModel(model));
    },
    dispose() {
      view.dispose();
    },
  };
}

/**
 * The default drawing: one card with the stage and its percentage.
 *
 * @param mount Caller-owned screen container.
 * @returns The card's drawing.
 */
function card(mount: HTMLElement): LoadingDrawing & { readonly element: HTMLElement } {
  const element = mount.ownerDocument.createElement('p');
  element.className = 'gm-card';
  element.setAttribute('role', 'status');
  mount.append(element);
  return {
    element,
    render(view) {
      element.hidden = view.ready;
      element.dataset.source = view.source;
      element.classList.toggle('gm-error', view.failed);
      element.textContent = `${view.stage}${view.progress === undefined ? '' : ` ${String(Math.round(view.progress * 100))}%`}`;
    },
    dispose() {
      element.remove();
    },
  };
}
