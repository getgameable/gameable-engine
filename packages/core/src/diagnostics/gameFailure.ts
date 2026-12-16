import { isNetworkLoadError } from '@gameable/assets';
import { runtimeFailures } from './runtimeFailureState.js';
import { copyDetails } from './failureCard.js';
import { DIAGNOSTIC_EVENT, type GameableDiagnostic } from './types.js';

const installed = new WeakMap<Window, { clear: () => void; dispose: () => void }>();

/** Install shared styles once, including on pages without template CSS. */
function stylePage(doc: Document): void {
  if (doc.getElementById('gameable-failure-style')) return;
  const style = doc.createElement('style');
  style.id = 'gameable-failure-style';
  style.textContent = `
    #error.gm-game-failure {
      position:fixed;left:28px;right:28px;bottom:28px;max-width:480px;
      max-height:70%;overflow:auto;z-index:1000;padding:14px 16px;
      background:var(--s1,#1c1d22);border:1px solid var(--border,#2e2f36);
      border-radius:16px;box-shadow:var(--float,0 30px 80px rgba(0,0,0,0.55));
      color:var(--text,#f2f2f4);white-space:normal;word-break:break-word;
      font:500 14px/1.5 var(--font,'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif);
      color-scheme:dark;
    }
    #error.gm-game-failure.visible { display:block; }
    .gm-game-failure h2 { margin:0;font-size:22px;font-weight:800;letter-spacing:-0.035em; }
    .gm-game-failure button {
      border:1px solid var(--border,#2e2f36);border-radius:999px;padding:8px 14px;
      background:var(--s2,#24252b);color:var(--text,#f2f2f4);font:inherit;cursor:pointer;
      margin:0 8px 10px 0;
    }
    .gm-game-failure button.primary { background:var(--mint,#74ecc6);color:var(--onmint,#0e1f1a);font-weight:800;font-size:16px;padding:18px 28px;box-shadow:var(--glow,0 12px 30px rgba(255,122,184,0.45)); }
    .gm-game-failure button:focus-visible,.gm-game-failure summary:focus-visible {
      outline:2px solid var(--pink,#ff7ab8);outline-offset:3px;
    }
    .gm-game-failure summary { cursor:pointer;color:var(--muted,#9a9ba3); }
    .gm-game-failure pre {
      white-space:pre-wrap;word-break:break-word;color:var(--pink,#ff7ab8);
      font:500 12px/1.45 var(--mono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);
    }
    .gm-reconnecting {
      position:fixed;left:28px;bottom:28px;z-index:1000;padding:8px 14px;
      background:var(--s1,#1c1d22);border:1px solid var(--border,#2e2f36);border-radius:16px;
      color:var(--muted,#9a9ba3);color-scheme:dark;
      font:500 12px/1.5 var(--font,'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif);
    }
  `;
  doc.head.append(style);
}

/**
 * Show retry status after 1.5 seconds; install before starting game downloads.
 * Repeated calls share one listener. Disposing cancels timers and removes the line.
 *
 * @param target The page window.
 * @returns A cleanup callback.
 * @example
 * import { installGameFailure } from 'gameable/core';
 * const dispose = installGameFailure();
 * window.addEventListener('pagehide', dispose, { once: true });
 */
export function installGameFailure(target: Window = window): () => void {
  const existing = installed.get(target);
  if (existing) return existing.dispose;
  const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; visible: boolean }>();
  let line: HTMLElement | undefined;
  const render = (): void => {
    const visible = Array.from(pending.values()).some((entry) => entry.visible);
    if (!visible) {
      line?.remove();
      line = undefined;
      return;
    }
    // A page torn down mid-load has no body (the DOM type says it always does).
    const body = target.document.body as HTMLElement | null;
    if (line || !body) return;
    stylePage(target.document);
    line = target.document.createElement('div');
    line.className = 'gm-reconnecting';
    line.setAttribute('role', 'status');
    line.textContent = 'Reconnecting…';
    body.append(line);
  };
  const clear = (): void => {
    for (const entry of pending.values()) clearTimeout(entry.timer);
    pending.clear();
    render();
  };
  const listener = (event: Event): void => {
    const detail = (event as CustomEvent<GameableDiagnostic | undefined>).detail;
    if (!detail || typeof detail.code !== 'string') return;
    const key = detail.assetId ?? detail.url;
    if (typeof key !== 'string') return;
    if (detail.code === 'GAMEABLE_ASSET_RETRYING') {
      if (pending.has(key)) return;
      const entry = {
        visible: false,
        timer: setTimeout(() => {
          entry.visible = true;
          render();
        }, 1500),
      };
      pending.set(key, entry);
    } else if (
      detail.code === 'GAMEABLE_ASSET_RETRIED' ||
      detail.code === 'GAMEABLE_ASSET_NETWORK' ||
      (detail.phase === 'asset' && detail.severity === 'error')
    ) {
      const entry = pending.get(key);
      if (entry) clearTimeout(entry.timer);
      pending.delete(key);
      render();
    }
  };
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clear();
    target.removeEventListener(DIAGNOSTIC_EVENT, listener);
    installed.delete(target);
  };
  installed.set(target, { clear, dispose });
  target.addEventListener(DIAGNOSTIC_EVENT, listener);
  return dispose;
}

/**
 * Show plain recovery instructions, retaining the original cause chain for diagnosis.
 * Reuses the template's #error element and appends to window.__AOS_ERROR__.
 *
 * @param error What went wrong.
 * @param target The page window, including reload and clipboard facilities.
 * @example
 * import { showGameFailure } from 'gameable/core';
 * showGameFailure(new Error('The saved game could not be loaded.'));
 */
export function showGameFailure(error: unknown, target: Window = window): void {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && current !== null && depth < 5; depth += 1) {
    if (!(current instanceof Error)) {
      parts.push(typeof current === 'string' ? current : 'unknown error');
      break;
    }
    parts.push(
      depth === 0 ? `${current.name}: ${current.message}` : `caused by: ${current.message}`,
    );
    current = current.cause;
  }
  const page = target as Window & { __AOS_ERROR__?: string };
  const state = runtimeFailures.get(target);
  if (state) state.writing = true;
  try {
    page.__AOS_ERROR__ = `${page.__AOS_ERROR__ ?? ''}${parts.join('\n')}\n`;
  } finally {
    if (state) state.writing = false;
  }
  console.error(error);
  renderGameFailure(page.__AOS_ERROR__ ?? '', isNetworkLoadError(error), target);
}

/**
 * Render already accumulated details without writing the legacy error property.
 *
 * @param raw Accumulated diagnostic text.
 * @param network Whether the failure is a network loss.
 * @param target The page window.
 */
export function renderGameFailure(raw: string, network: boolean, target: Window): void {
  const state = runtimeFailures.get(target);
  if (state) {
    state.network ||= network;
    network = state.network;
  }
  installed.get(target)?.clear();
  const doc = target.document;
  if (!(doc.body as HTMLElement | null)) return;
  stylePage(doc);
  let box = doc.getElementById('error');
  if (!box) {
    box = doc.createElement('div');
    box.id = 'error';
    doc.body.append(box);
  }
  box.classList.add('gm-card', 'gm-game-failure', 'visible');
  box.setAttribute('role', 'alert');
  box.style.display = 'block';
  if (state) {
    const status = doc.getElementById('status');
    if (status) status.style.display = 'none';
    state.rendered(network, raw);
  }
  const title = doc.createElement('h2');
  title.textContent = network ? 'Lost the connection' : 'The game hit a problem';
  const message = doc.createElement('p');
  message.textContent = network
    ? "The game couldn't finish downloading. Check your internet, then press Try again."
    : "Press Reload to start it again. If it keeps happening, copy the details and send them to the game's maker.";
  const reload = doc.createElement('button');
  reload.type = 'button';
  reload.className = 'gm-btn primary';
  reload.textContent = network ? 'Try again' : 'Reload';
  reload.onclick = () => {
    target.location.reload();
  };
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.className = 'gm-btn secondary';
  copy.textContent = 'Copy details';
  copy.onclick = () => {
    void copyDetails(raw, target);
  };
  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.textContent = 'Details';
  const pre = doc.createElement('pre');
  pre.textContent = raw;
  details.append(summary, pre);
  box.replaceChildren(title, message, reload, copy, details);
}
