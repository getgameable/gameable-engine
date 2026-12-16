/** The lobby's controls: built once and updated in place, never re-inserted. */
import { TIMES } from './course';
import { lobbyControl, type CharacterLoad } from './lobbyControl';

/** The status line, READY/CANCEL button, key hint and loading bar of the race HUD. */
export interface HudControls {
  /** Container placed after the text rows; it is never cleared. */
  element: HTMLElement;
  /** Stable row for READY/CANCEL and Change character. */
  actions: HTMLElement;
  /** The READY/CANCEL button; the same element for the life of the HUD. */
  button: HTMLButtonElement;
  /**
   * Show the controls for one model update.
   * @param input Phase, local visual load, own readiness and phase seconds.
   */
  update(input: { phase: string; character: CharacterLoad; ready: boolean; seconds: number }): void;
  /** Hide every control. */
  hide(): void;
  /** Remove the control's listener. */
  dispose(): void;
}

/**
 * The HUD model changes ten times a second. Re-inserting the button on every
 * change detached it between mousedown and mouseup, and the browser then fired
 * no click; so these elements stay put and only their text and visibility change.
 * @param onToggle Called when the button is clicked.
 * @returns The controls.
 */
export function createHudControls(onToggle: () => void): HudControls {
  const element = document.createElement('div');
  element.className = 'race-controls';
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  const statusText = document.createElement('span');
  const loadBar = document.createElement('div');
  loadBar.className = 'character-load-bar';
  loadBar.setAttribute('aria-hidden', 'true');
  status.append(statusText, loadBar);
  const button = document.createElement('button');
  button.className = 'gm-cta';
  button.addEventListener('click', onToggle);
  const actions = document.createElement('div');
  actions.className = 'race-actions';
  actions.append(button);
  const hint = document.createElement('p');
  hint.textContent = 'or press R';
  const bar = document.createElement('progress');
  bar.max = TIMES.loading;
  bar.setAttribute('aria-label', 'Waiting for players to load');
  element.append(status, actions, hint, bar);
  function hide(): void {
    status.hidden = true;
    button.hidden = true;
    hint.hidden = true;
    bar.hidden = true;
  }
  hide();
  return {
    element,
    actions,
    button,
    update(input) {
      const control = lobbyControl(input);
      status.hidden = !control.status;
      if (control.status && statusText.textContent !== control.status)
        statusText.textContent = control.status;
      loadBar.hidden = input.character !== 'loading';
      const shown = control.button !== 'none';
      button.hidden = !shown;
      hint.hidden = !shown;
      if (shown && button.textContent !== control.button) button.textContent = control.button;
      bar.hidden = input.phase !== 'loading';
      if (input.phase === 'loading') bar.value = input.seconds;
    },
    hide,
    dispose() {
      button.removeEventListener('click', onToggle);
    },
  };
}
