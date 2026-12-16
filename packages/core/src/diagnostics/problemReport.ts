import type { DiagnosticsTarget } from './store.js';
import type { GameableDiagnosticEntry } from './types.js';

const outboxKey = 'gameable:problem-report';

/**
 * Remove URL credentials, query strings and fragments from report text.
 *
 * @param text Error text or a page URL.
 * @returns Sanitized report text.
 */
function clean(text: string): string {
  return text
    .replace(/https?:\/\/[^\s<>"')]+/gi, (value) => {
      try {
        const url = new URL(value);
        return `${url.origin}${url.pathname}`;
      } catch {
        return '[url]';
      }
    })
    .replace(/([^\s<>"')]*\/[^\s<>"'?)]*)[?#][^\s<>"')]*/g, '$1');
}

/**
 * Post without cookies or referrer; failures must never escape an error handler.
 *
 * @param target Browser transport facilities.
 * @param endpoint Configured report endpoint.
 * @param body Serialized report.
 * @returns Whether the endpoint accepted the report.
 */
async function post(target: DiagnosticsTarget, endpoint: string, body: string): Promise<boolean> {
  try {
    const response = await target.fetch?.(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(8000),
    });
    return response?.ok === true;
  } catch {
    return false;
  }
}

/**
 * Retry a saved report once on installation, consuming it even if the retry fails.
 *
 * @param target Browser storage and transport facilities.
 * @example await retryProblemReport(window);
 */
export async function retryProblemReport(target: DiagnosticsTarget): Promise<void> {
  try {
    const endpoint = target.__gameableReportUrl;
    if (!endpoint) return;
    const saved = target.sessionStorage?.getItem(outboxKey);
    if (!saved) return;
    target.sessionStorage?.removeItem(outboxKey);
    const item = JSON.parse(saved) as { endpoint?: unknown; body?: unknown };
    if (item.endpoint === endpoint && typeof item.body === 'string')
      await post(target, endpoint, item.body);
  } catch {
    /* Storage can be disabled or full. */
  }
}

/**
 * Send the explicitly requested report, retaining one failed report for the next load.
 *
 * @param target Browser facilities and public build identity.
 * @param entry Fatal diagnostic selected by the player.
 * @param description Optional player description, limited to one line and 500 characters.
 * @returns Whether the report was sent, saved for retry, or could not be retained.
 * @example
 * await reportProblem(window, { code: 'GAMEABLE_STOPPED', severity: 'fatal', source: 'game', message: 'Stopped', count: 1, firstAt: 0, lastAt: 0 }, 'Jumped');
 */
export async function reportProblem(
  target: DiagnosticsTarget,
  entry: GameableDiagnosticEntry,
  description: string,
): Promise<'sent' | 'saved' | 'failed'> {
  try {
    const endpoint = target.__gameableReportUrl;
    if (!endpoint) return 'failed';
    const build = target.__gameableReportBuild;
    const recent = (target.__gameableDiagnostics?.() ?? []).slice(-50);
    let stack = entry.stack;
    // Guest log diagnostics carry their stack in message; prefer the latest mapped log.
    if (!stack) {
      for (let i = recent.length - 1; i >= 0; i--) {
        const item = recent[i];
        if (
          item.phase === entry.phase &&
          /^(?:wasm|direct) sandbox is dead:/.test(item.message) &&
          /(?:^|\n)\s+at /.test(item.stack ?? item.message)
        ) {
          stack = item.stack ?? item.message;
          break;
        }
      }
    }
    const body = JSON.stringify({
      build: {
        gameId: build?.gameId,
        version: build?.version,
        engineVersion: build?.engineVersion,
        composition: build?.composition,
      },
      phase: entry.phase,
      code: entry.code,
      message: clean(entry.message),
      stack: clean(stack?.split('\n').slice(0, 8).join('\n') ?? ''),
      recent: recent.map((item) => ({
        ...item,
        assetId: item.assetId ? clean(item.assetId) : undefined,
        actor: item.actor ? clean(item.actor) : undefined,
        code: item.code,
        phase: item.phase,
        severity: item.severity,
        message: clean(item.message),
        source: clean(item.source),
        url: item.url ? clean(item.url.split(/[?#]/, 1)[0]) : undefined,
        stack: item.stack ? clean(item.stack.split('\n').slice(0, 8).join('\n')) : undefined,
        count: item.count,
        firstAt: item.firstAt,
        lastAt: item.lastAt,
      })),
      userAgent: target.navigator?.userAgent ?? '',
      url: clean((target.location?.href ?? '').split(/[?#]/, 1)[0]),
      description: clean(
        description
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, 500),
      ),
    });
    if (await post(target, endpoint, body)) return 'sent';
    try {
      if (target.sessionStorage) {
        target.sessionStorage.setItem(outboxKey, JSON.stringify({ endpoint, body }));
        return 'saved';
      }
    } catch {
      /* Best effort outbox. */
    }
  } catch {
    /* Reporting must survive malformed browser facilities. */
  }
  return 'failed';
}
