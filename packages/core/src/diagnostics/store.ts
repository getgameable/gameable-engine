import { retryProblemReport } from './problemReport.js';
import { showFailureCard } from './failureCard.js';
import {
  DIAGNOSTIC_EVENT,
  type GameableDiagnostic,
  type GameableDiagnosticEntry,
} from './types.js';

/** The browser facilities used by diagnostics; also accepts a tiny test target. */
export interface DiagnosticsTarget {
  addEventListener?: (type: string, listener: EventListener) => void;
  performance?: Pick<Performance, 'now'>;
  console?: Pick<Console, 'warn' | 'error'>;
  parent?: { postMessage(message: unknown, targetOrigin: string): void };
  document?: Document;
  location?: Pick<Location, 'href' | 'reload'>;
  navigator?: Pick<Navigator, 'clipboard'> & Partial<Pick<Navigator, 'userAgent'>>;
  fetch?: typeof fetch;
  sessionStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Opt-in POST endpoint configured by the embedding page before installation. */
  __gameableReportUrl?: string;
  /** Public build identity supplied by the embedding page. */
  __gameableReportBuild?: {
    gameId?: string;
    version?: string;
    engineVersion?: string;
    composition?: string;
  };
  __gameableDiagnostics?: () => GameableDiagnosticEntry[];
}

/**
 * The page's bounded diagnostic log. Lists and notifications are snapshots.
 *
 * @example
 * import { installDiagnostics } from 'gameable/core';
 * const store = installDiagnostics();
 * const unsubscribe = store.subscribe(entry => console.log(entry.code));
 * unsubscribe();
 */
export interface DiagnosticsStore {
  subscribe(fn: (entry: GameableDiagnosticEntry) => void): () => void;
  list: () => GameableDiagnosticEntry[];
  report(detail: GameableDiagnostic): void;
  reset(): void;
}

const stores = new WeakMap<DiagnosticsTarget, DiagnosticsStore>();
const severities = new Set(['fatal', 'error', 'warning', 'info']);
const phases = new Set(['boot', 'asset', 'guest', 'client', 'physics', 'graphics', 'runtime']);

/**
 * Validate and copy only the public fields so arbitrary event data cannot escape to a parent.
 *
 * @param value Untrusted event detail.
 * @returns A safe detail, or null for malformed input.
 */
function parse(value: unknown): GameableDiagnostic | null {
  if (value === null || typeof value !== 'object') return null;
  const d = value as Record<string, unknown>;
  if (
    typeof d.code !== 'string' ||
    !/^GAMEABLE_[A-Z0-9_]+$/.test(d.code) ||
    typeof d.message !== 'string' ||
    !d.message ||
    typeof d.severity !== 'string' ||
    !severities.has(d.severity) ||
    typeof d.source !== 'string' ||
    !d.source
  )
    return null;
  const detail: GameableDiagnostic = {
    code: d.code,
    message: d.message,
    severity: d.severity as GameableDiagnostic['severity'],
    source: d.source,
  };
  if (typeof d.phase === 'string' && phases.has(d.phase))
    detail.phase = d.phase as GameableDiagnostic['phase'];
  for (const key of ['assetId', 'url', 'actor', 'stack'] as const) {
    if (typeof d[key] === 'string')
      detail[key] = key === 'stack' ? d[key].split('\n').slice(0, 8).join('\n') : d[key];
  }
  for (const key of ['status', 'entity', 'attempts'] as const) {
    if (typeof d[key] === 'number' && Number.isFinite(d[key])) detail[key] = d[key];
  }
  return detail;
}

/**
 * Install the page listener once per target, including the inspection hook for builders.
 *
 * @param target Window-like event target; defaults to the current global.
 * @returns The existing store, or a newly installed one.
 * @example
 * import { installDiagnostics } from 'gameable/core';
 * const store = installDiagnostics();
 * console.log(store.list());
 */
export function installDiagnostics(target: DiagnosticsTarget = globalThis): DiagnosticsStore {
  const installed = stores.get(target);
  if (installed) return installed;
  const entries: GameableDiagnosticEntry[] = [];
  const subscribers = new Set<(entry: GameableDiagnosticEntry) => void>();
  let warned = false;
  const store: DiagnosticsStore = {
    list: () => entries.map((entry) => ({ ...entry })),
    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
    reset() {
      entries.length = 0;
      warned = false;
    },
    report(value) {
      // No reporting side effect is allowed to escape into the caller's error path.
      try {
        const detail = parse(value);
        if (!detail) {
          if (!warned) {
            warned = true;
            (target.console ?? console).warn('gameable: ignored malformed diagnostic');
          }
          return;
        }
        const index = entries.findIndex(
          (e) =>
            e.code === detail.code &&
            e.assetId === detail.assetId &&
            e.actor === detail.actor &&
            e.message === detail.message,
        );
        const now = (target.performance ?? performance).now();
        const existing = index < 0 ? undefined : entries.splice(index, 1)[0];
        const entry = existing
          ? { ...existing, count: existing.count + 1, lastAt: now }
          : { ...detail, count: 1, firstAt: now, lastAt: now };
        entries.push(entry);
        if (entries.length > 200) entries.shift();
        if (!existing && entry.severity === 'fatal') {
          try {
            showFailureCard(entry, target);
          } catch {
            /* Reporting must survive a broken DOM. */
          }
        }
        for (const fn of subscribers) {
          try {
            fn({ ...entry });
          } catch {
            /* One observer cannot prevent delivery to others. */
          }
        }
        try {
          if (target.parent && target.parent !== target) {
            target.parent.postMessage({ type: 'gameable:diagnostics', entry: { ...entry } }, '*');
          }
        } catch {
          /* A detached frame must not break reporting. */
        }
      } catch {
        /* Even hostile event details must not throw. */
      }
    },
  };
  stores.set(target, store);
  target.__gameableDiagnostics = store.list;
  void retryProblemReport(target);
  target.addEventListener?.(DIAGNOSTIC_EVENT, (event) => {
    store.report((event as CustomEvent<GameableDiagnostic>).detail);
  });
  return store;
}

/** Opt-in reporting hooks supplied by an embedding play page before startup. */
declare global {
  interface Window {
    __gameableReportUrl?: DiagnosticsTarget['__gameableReportUrl'];
    __gameableReportBuild?: DiagnosticsTarget['__gameableReportBuild'];
  }
}
