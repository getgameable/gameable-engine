import { controlsModel, type CharacterLoad } from './controlsModel.js';
import type { MatchModel } from './models.js';
import type { UISettings } from './settings.js';

/** What the controls' drawing is told: whether the button shows, its words, the status, the round's progress. */
export type ControlsView = ReturnType<typeof controlsModel>;

/**
 * A game's own drawing of the readiness controls (the slot): its own button calls `press`; the kit keeps the ready
 * key, the guard against a modal, and the model.
 */
export type ControlsDrawing = (hooks: { readonly doc: Document; readonly press: () => void }) => {
  readonly element?: HTMLElement;
  readonly button?: HTMLButtonElement;
  render(view: ControlsView): void;
  dispose(): void;
};

/**
 * Build persistent controls; updates never detach a pressed button.
 *
 * @param doc Drawing document.
 * @param settings Authored labels and key binding.
 * @param toggle Send the readiness action.
 * @param loadingSeconds Round barrier duration.
 * @param drawing The game's own drawing; without it, the button, the status line and the round's bar.
 * @returns Replaceable controls drawing and disposal.
 */
export function createControls(
  doc: Document,
  settings: NonNullable<UISettings['controls']>,
  toggle: () => void,
  loadingSeconds: number,
  drawing?: ControlsDrawing,
) {
  let enabled = false;
  let disposed = false;
  const click = () => {
    if (enabled && !disposed && !doc.querySelector('[aria-modal="true"]')) toggle();
  };
  const key = (event: KeyboardEvent) => {
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]'))
      return;
    if (event.code === settings.readyKey && !event.repeat) click();
  };
  doc.addEventListener('keydown', key);
  const view = (drawing ?? buttonWithBar(loadingSeconds))({ doc, press: click });
  return {
    element: view.element ?? null,
    button: view.button ?? null,
    render(model: MatchModel | null, character: CharacterLoad) {
      if (disposed) return;
      const state = controlsModel(model, character, settings);
      enabled = state.shown;
      view.render(state);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      doc.removeEventListener('keydown', key);
      view.dispose();
    },
  };
}

/**
 * The default drawing: the status line, the button, its key's hint and the round's bar.
 *
 * @param loadingSeconds Round barrier duration.
 * @returns The drawing.
 */
function buttonWithBar(loadingSeconds: number): ControlsDrawing {
  return ({ doc, press }) => {
    const element = doc.createElement('div');
    const status = doc.createElement('div');
    status.setAttribute('role', 'status');
    const button = doc.createElement('button');
    button.className = 'gm-cta';
    button.hidden = true;
    const hint = doc.createElement('p');
    hint.textContent = 'or press R';
    const progress = doc.createElement('progress');
    progress.max = loadingSeconds;
    progress.setAttribute('aria-label', 'Waiting for players to load');
    button.addEventListener('click', press);
    const actions = doc.createElement('div');
    actions.className = 'gm-control-actions';
    actions.append(button);
    element.append(status, actions, hint, progress);
    return {
      element,
      button,
      render(view) {
        button.hidden = hint.hidden = !view.shown;
        button.textContent = view.label;
        status.textContent = view.status;
        status.hidden = !view.status;
        progress.hidden = view.progress === null;
        progress.value = view.progress ?? 0;
      },
      dispose() {
        button.removeEventListener('click', press);
        element.remove();
      },
    };
  };
}
