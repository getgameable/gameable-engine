import { isNetworkLoadError } from '@gameable/assets';
import { installGameFailure, renderGameFailure, showGameFailure } from './gameFailure.js';
import { runtimeFailures } from './runtimeFailureState.js';
import { DIAGNOSTIC_EVENT, type GameableDiagnostic } from './types.js';

const installed = new WeakMap<Window, () => void>();
const resets = new WeakMap<Window, () => void>();

/**
 * Whether a failure message describes a lost connection (a network error, not a game bug).
 * Shared by the page runtime and the game host, so both classify old text failures the same way.
 *
 * @param text A failure message or accumulated error text.
 * @returns True for a network failure.
 * @example
 * import { isNetworkFailureText } from 'gameable/core';
 * console.log(isNetworkFailureText('TypeError: Failed to fetch')); // true
 */
export function isNetworkFailureText(text: string): boolean {
  return isNetworkLoadError(text);
}

/**
 * Install engine failure handling, including compatibility with older game shells.
 * Repeated calls share one installation and cleanup callback.
 *
 * @param target The game page window.
 * @returns Remove listeners and restore the legacy error property.
 * @example
 * import { installGameRuntime } from 'gameable/core';
 * const dispose = installGameRuntime();
 * window.addEventListener('pagehide', dispose, { once: true });
 */
export function installGameRuntime(target: Window = window): () => void {
  const existing = installed.get(target);
  if (existing) return existing;
  const page = target as Window & { __AOS_ERROR__?: string };
  let raw = page.__AOS_ERROR__;
  let renderedRaw: string | undefined;
  let queued = false;
  let disposed = false;
  const retryDispose = installGameFailure(target);
  const state = {
    writing: false,
    network: false,
    rendered(network: boolean, message: string): void {
      renderedRaw = message;
      if (target.parent === target) return;
      try {
        target.parent.postMessage(
          { type: 'gameable:failure', kind: network ? 'network' : 'crash', message },
          '*',
        );
      } catch {
        /* A disconnected parent must not break recovery. */
      }
    },
  };
  runtimeFailures.set(target, state);
  const schedule = (): void => {
    if (queued || disposed) return;
    queued = true;
    target.queueMicrotask(() => {
      queued = false;
      if (disposed) return;
      const box = target.document.getElementById('error');
      const legacy =
        box && !box.classList.contains('gm-game-failure') ? box.textContent.trim() : '';
      if (legacy && !raw?.includes(legacy)) raw = `${raw ?? ''}${legacy}\n`;
      const text = raw ?? '';
      if (text !== renderedRaw || !box?.querySelector('h2')) {
        renderGameFailure(text, isNetworkFailureText(text), target);
      }
    });
  };
  Object.defineProperty(page, '__AOS_ERROR__', {
    configurable: true,
    enumerable: true,
    get: () => raw,
    set(value: string | undefined) {
      if (value === raw) return;
      raw = value;
      if (!state.writing) schedule();
    },
  });
  const diagnostic = (event: Event): void => {
    const detail = (event as CustomEvent<GameableDiagnostic | undefined>).detail;
    if (detail?.code !== 'GAMEABLE_ASSET_NETWORK') return;
    showGameFailure(
      Object.assign(
        new Error([detail.message, detail.assetId, detail.url].filter(Boolean).join('\n')),
        {
          code: 'GAMEABLE_ASSET_NETWORK',
        },
      ),
      target,
    );
  };
  const rejection = (event: PromiseRejectionEvent): void => {
    if (isNetworkLoadError(event.reason)) showGameFailure(event.reason, target);
  };
  const error = (event: ErrorEvent): void => {
    if (isNetworkLoadError(event.error)) showGameFailure(event.error, target);
  };
  const adopt = (): void => {
    const box = target.document.getElementById('error');
    if (
      box &&
      !box.classList.contains('gm-game-failure') &&
      (box.textContent.trim() ||
        box.classList.contains('visible') ||
        (box.style.display !== '' && box.style.display !== 'none'))
    )
      schedule();
  };
  // Observe the document because the injected module can run before #error exists.
  const observer = new (target as Window & typeof globalThis).MutationObserver(adopt);
  observer.observe(target.document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  target.addEventListener(DIAGNOSTIC_EVENT, diagnostic);
  target.addEventListener('unhandledrejection', rejection);
  target.addEventListener('error', error);
  adopt();
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    target.removeEventListener(DIAGNOSTIC_EVENT, diagnostic);
    target.removeEventListener('unhandledrejection', rejection);
    target.removeEventListener('error', error);
    retryDispose();
    Object.defineProperty(page, '__AOS_ERROR__', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: raw,
    });
    runtimeFailures.delete(target);
    resets.delete(target);
    installed.delete(target);
  };
  resets.set(target, () => {
    raw = undefined;
    renderedRaw = undefined;
    state.network = false;
    clearFailureCard(target.document);
  });
  installed.set(target, dispose);
  return dispose;
}

/** Empty the failure card and show the status line again. */
function clearFailureCard(doc: Document): void {
  const box = doc.getElementById('error');
  if (box) {
    box.classList.remove('gm-card', 'gm-game-failure', 'visible');
    box.removeAttribute('role');
    box.replaceChildren();
    box.style.display = '';
  }
  const status = doc.getElementById('status');
  if (status) status.style.display = '';
}

/**
 * Clear a shown failure so the page can run again (a new session after "Back to menu"), keeping the runtime
 * installed: its handlers and its adoption of old games' error writes stay in place.
 *
 * @param target The page window.
 * @example
 * import { resetGameFailure } from 'gameable/core';
 * resetGameFailure();
 */
export function resetGameFailure(target: Window = window): void {
  const reset = resets.get(target);
  if (reset) {
    reset();
    return;
  }
  delete (target as Window & { __AOS_ERROR__?: string }).__AOS_ERROR__;
  clearFailureCard(target.document);
}
