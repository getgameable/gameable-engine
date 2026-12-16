import { connectionModel, errorView } from './connectionModel.js';
import type { UISettings } from './settings.js';
/**
 * Render network closure with a single refusal deadline and removable timer/listener.
 *
 * @param options Validated configuration and caller-owned host callbacks.
 * @param options.mount Caller-owned screen container.
 * @param options.settings Validated presentation settings.
 * @param options.net Observable connection state.
 * @param options.net.state Current transport state.
 * @param options.net.closeReason Final closure or refusal reason.
 * @param options.net.onChange Subscribe to transport state changes.
 * @param options.rejoin Restart with the same session intent after cleanup.
 * @param options.menu Return to the menu after cleanup.
 * @param options.allowRejoin Whether the session allows rejoining.
 * @param options.closeLobby Hide lobby actions when the connection closes.
 * @returns The mounted screen and its timer/subscription cleanup.
 */
export function createConnectionScreen(options: {
  mount: HTMLElement;
  settings: NonNullable<UISettings['connection']>;
  net: {
    readonly state: string;
    readonly closeReason: string;
    onChange(fn: () => void): () => void;
  };
  rejoin(): void;
  menu(): void;
  allowRejoin: boolean;
  closeLobby(): void;
}) {
  const doc = options.mount.ownerDocument;
  const element = doc.createElement('section');
  element.className = 'gm-card';
  const message = doc.createElement('p');
  message.setAttribute('role', 'alert');
  const retry = doc.createElement('button');
  const menu = doc.createElement('button');
  menu.textContent = 'Back to menu';
  let disposed = false;
  retry.onclick = () => {
    if (!disposed && !retry.disabled) {
      if (wasRefused) options.menu();
      else options.rejoin();
    }
  };
  menu.onclick = () => {
    if (!disposed) options.menu();
  };
  element.append(message, retry, menu);
  options.mount.append(element);
  let until = 0;
  let wasRefused = false;
  /**
   * Redraw the current transport state.
   */
  function render() {
    const refused =
      options.net.state === 'closed' &&
      options.settings.refusalReasons.some((r) => r === options.net.closeReason);
    if (refused && !wasRefused) until = Date.now() + options.settings.retrySeconds * 1000;
    wasRefused = refused;
    const view = connectionModel(
      options.net.state,
      options.net.closeReason,
      until,
      Date.now(),
      options.settings,
    );
    if (view.visible && element.hidden) {
      if ('exitPointerLock' in doc) doc.exitPointerLock();
      options.closeLobby();
    }
    element.hidden = !view.visible;
    message.textContent = view.message;
    menu.hidden = view.refused;
    retry.hidden = !view.refused && !(view.rejoin && options.allowRejoin);
    retry.disabled = view.refused && !view.retry;
    retry.textContent = view.refused
      ? view.seconds
        ? `Try again (${String(view.seconds)}s)`
        : 'Try again'
      : 'Rejoin';
  }
  element.hidden = true;
  const off = options.net.onChange(render);
  const timer = setInterval(render, 250);
  render();
  return {
    element,
    dispose() {
      if (disposed) return;
      disposed = true;
      off();
      clearInterval(timer);
      element.remove();
    },
  };
}

/**
 * Separate fatal and warning channels; drawing can be replaced without changing the projection.
 *
 * @param options Validated configuration and caller-owned host callbacks.
 * @param options.mount Caller-owned screen container.
 * @param options.settings Validated presentation settings.
 * @param options.menu Return to the menu after cleanup.
 * @returns Independent fatal and warning drawing channels and their cleanup.
 */
export function createErrorScreen(options: {
  mount: HTMLElement;
  settings: NonNullable<UISettings['errors']>;
  menu?: () => void;
}) {
  const doc = options.mount.ownerDocument;
  const element = doc.createElement('section');
  element.className = 'gm-card gm-error';
  element.hidden = true;
  const fatal = doc.createElement('p');
  fatal.setAttribute('role', 'alert');
  const warning = doc.createElement('p');
  warning.setAttribute('role', 'status');
  const back = doc.createElement('button');
  back.textContent = 'Back to menu';
  back.hidden = true;
  let disposed = false;
  back.onclick = () => {
    if (!disposed) options.menu?.();
  };
  element.append(fatal, warning, back);
  options.mount.append(element);
  return {
    element,
    show(error: unknown, severity: 'fatal' | 'warning') {
      if (disposed) return;
      const view = errorView(error, severity, options.settings);
      const target = severity === 'fatal' ? fatal : warning;
      target.textContent = view.visible ? view.message : '';
      back.hidden = !options.menu || !fatal.textContent;
      element.hidden = !fatal.textContent && !warning.textContent;
    },
    dispose() {
      disposed = true;
      element.remove();
    },
  };
}
