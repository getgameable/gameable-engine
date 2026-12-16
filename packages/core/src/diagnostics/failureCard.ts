import { reportProblem } from './problemReport.js';
import type { DiagnosticsTarget } from './store.js';
import type { GameableDiagnosticEntry } from './types.js';

const titles = {
  boot: 'The game could not start',
  graphics: 'Graphics were lost',
  asset: 'A game file failed to load',
  guest: 'The game stopped',
  client: 'The game stopped',
  physics: 'The game stopped',
  runtime: 'The game stopped',
};

/**
 * Copy details even on browsers without clipboard permissions.
 *
 * @param text Serialized diagnostic details.
 * @param target Browser facilities for clipboard access.
 * @internal
 * @example
 * await copyDetails('Error: The game stopped', window);
 */
export async function copyDetails(text: string, target: DiagnosticsTarget): Promise<void> {
  try {
    if (target.navigator?.clipboard) {
      await target.navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    /* Insecure origins and denied permissions use the legacy fallback. */
  }
  let area: HTMLTextAreaElement | undefined;
  try {
    const doc = target.document;
    if (!doc?.body) return;
    area = doc.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    doc.body.append(area);
    area.select();
    // Required fallback for browsers without usable navigator.clipboard.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    doc.execCommand('copy');
  } catch {
    /* Copying is best effort. */
  } finally {
    try {
      area?.remove();
    } catch {
      /* Best effort cleanup. */
    }
  }
}

/**
 * Show the page's single fatal card, replacing its contents on later failures.
 *
 * @param entry The fatal diagnostic to display.
 * @param target Browser facilities; defaults to the current global.
 * @example
 * import { installDiagnostics } from 'gameable/core';
 * installDiagnostics().report({ code: 'GAMEABLE_STOPPED', severity: 'fatal', phase: 'runtime', message: 'The game stopped.', source: '@gameable/core' });
 */
export function showFailureCard(
  entry: GameableDiagnosticEntry,
  target: DiagnosticsTarget = globalThis,
): void {
  try {
    (target.console ?? console).error(entry.message);
    const doc = target.document;
    if (!doc?.body) return;
    let box = doc.querySelector<HTMLElement>('[data-aos-error]');
    if (!box) {
      box = doc.createElement('div');
      box.setAttribute('data-aos-error', '');
      box.className = 'gm-card gm-error';
      box.setAttribute('role', 'alert');
      box.style.cssText = [
        'position:fixed',
        'left:28px',
        'right:28px',
        'bottom:28px',
        'max-height:45%',
        'overflow:auto',
        'z-index:1000',
        'padding:14px 16px',
        'background:var(--s1,#1c1d22)',
        'border:1px solid var(--border,#2e2f36)',
        'border-radius:16px',
        'box-shadow:var(--float,0 30px 80px rgba(0,0,0,0.55))',
        'color:var(--pink,#ff7ab8)',
        'white-space:pre-wrap',
        'word-break:break-word',
        "font:500 12px/1.45 var(--font,'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif)",
        'color-scheme:dark',
      ].join(';');
      doc.body.append(box);
    }
    const title = doc.createElement('div');
    title.textContent = titles[entry.phase ?? 'runtime'];
    title.style.fontWeight = '800';
    const message = doc.createElement('p');
    message.textContent = entry.message;
    const reload = doc.createElement('button');
    reload.textContent = 'Reload';
    reload.onclick = () => {
      try {
        target.location?.reload();
      } catch {
        /* Best effort. */
      }
    };
    const copy = doc.createElement('button');
    copy.textContent = 'Copy details';
    copy.onclick = () => {
      try {
        void copyDetails(
          JSON.stringify(
            {
              code: entry.code,
              phase: entry.phase,
              message: entry.message,
              url: target.location?.href,
              at: new Date().toISOString(),
              recent: target.__gameableDiagnostics?.().slice(-20) ?? [],
            },
            null,
            2,
          ),
          target,
        );
      } catch {
        /* Never throw from a button in an error handler. */
      }
    };
    const controls: HTMLElement[] = [reload, copy];
    const buttons = [reload, copy];
    if (target.__gameableReportUrl) {
      const description = doc.createElement('input');
      description.type = 'text';
      description.className = 'gm-input';
      description.maxLength = 500;
      description.placeholder = 'What happened? (optional; omit personal information)';
      description.setAttribute('aria-label', 'Problem description (optional)');
      description.style.cssText =
        "background:rgba(20,21,25,0.6);color:var(--text,#f2f2f4);border:1px solid var(--border,#2e2f36);border-radius:12px;padding:9px 12px;font:600 13px var(--font,'Plus Jakarta Sans',sans-serif)";
      const report = doc.createElement('button');
      report.textContent = 'Report problem';
      report.onclick = () => {
        report.disabled = true;
        void reportProblem(target, entry, description.value).then((result) => {
          report.textContent =
            result === 'sent'
              ? 'Report sent'
              : result === 'saved'
                ? 'Report saved for retry'
                : 'Report failed';
          report.disabled = result !== 'failed';
        });
      };
      controls.push(description, report);
      buttons.push(report);
    }
    for (const button of buttons) {
      button.type = 'button';
      button.className = 'gm-chip';
      button.style.cssText =
        'border:1px solid var(--border,#2e2f36);border-radius:999px;padding:8px 14px;background:var(--s2,#24252b);color:var(--text,#f2f2f4);font:inherit;cursor:pointer;margin-right:8px';
    }
    box.replaceChildren(title, message, ...controls);
  } catch {
    /* A missing or damaged DOM cannot mask the original failure. */
  }
}
