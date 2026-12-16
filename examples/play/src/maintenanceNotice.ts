/** One play site's maintenance feed: the environment its updates name, and where to poll. */
export interface MaintenanceEndpoint {
  environment: string;
  url: string;
}

/**
 * Read the build's play sites from `VITE_GAMEABLE_MAINTENANCE`: a JSON object from a page origin to its
 * feed, e.g. `{"https://play.example":{"environment":"production","url":"https://status.example/v1/current"}}`.
 * Unset, malformed or invalid entries give no notice anywhere.
 *
 * @param raw The setting's value.
 * @returns The feeds by page origin.
 * @example
 * maintenanceEndpoints('{}').size; // 0
 */
export function maintenanceEndpoints(raw: string | undefined): Map<string, MaintenanceEndpoint> {
  const endpoints = new Map<string, MaintenanceEndpoint>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? '{}');
  } catch {
    return endpoints;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return endpoints;
  for (const [origin, value] of Object.entries(parsed as Record<string, unknown>)) {
    const entry = value as { environment?: unknown; url?: unknown } | null;
    if (typeof entry?.environment !== 'string' || typeof entry.url !== 'string') continue;
    try {
      if (new URL(entry.url).protocol !== 'https:' || new URL(origin).origin !== origin) continue;
    } catch {
      continue;
    }
    endpoints.set(origin, { environment: entry.environment, url: entry.url });
  }
  return endpoints;
}

const buildEndpoints = maintenanceEndpoints(
  (import.meta as ImportMeta & { env?: { VITE_GAMEABLE_MAINTENANCE?: string } }).env
    ?.VITE_GAMEABLE_MAINTENANCE,
);
const pollMs = 20_000;

let tabId: string | undefined;

interface Notice {
  id: string;
  phase: 'scheduled' | 'starting';
  startsAt: number;
  impact: string;
  action: string;
}

interface Issue {
  id: string;
  state: 'active' | 'recovering';
  since: number;
  impact: string;
  action: string;
}

function readUtcTime(value: unknown): number | undefined {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(value)
  )
    return;
  const time = Date.parse(value);
  if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19))
    return time;
}

function isNoticeSurfaces(surfaces: unknown): surfaces is ('studio' | 'player')[] {
  return (
    Array.isArray(surfaces) &&
    surfaces.every((surface: unknown) => surface === 'studio' || surface === 'player')
  );
}

function readNotice(notice: unknown): Notice | null | undefined {
  if (notice === null) return null;
  if (!notice || typeof notice !== 'object') return;
  const { id, phase, startsAt, impact, action, surfaces } = notice as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    (phase !== 'scheduled' && phase !== 'starting') ||
    typeof impact !== 'string' ||
    !impact.trim() ||
    typeof action !== 'string' ||
    !action.trim() ||
    !isNoticeSurfaces(surfaces)
  )
    return;

  const start = readUtcTime(startsAt);
  if (start === undefined) return;
  if (!surfaces.includes('player')) return null;
  return { id: id.trim(), phase, startsAt: start, impact: impact.trim(), action: action.trim() };
}

function isPublicText(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= 500 && !!value.trim() && !/\p{Cc}/u.test(value)
  );
}

function readIssue(issue: unknown): Issue | null {
  if (!issue || typeof issue !== 'object') return null;
  const { id, kind, state, since, impact, action, surfaces } = issue as Record<string, unknown>;
  const time = readUtcTime(since);
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    (kind !== 'service' && kind !== 'builds' && kind !== 'talk' && kind !== 'slow') ||
    (state !== 'active' && state !== 'recovering') ||
    time === undefined ||
    !isPublicText(impact) ||
    !isPublicText(action) ||
    !isNoticeSurfaces(surfaces) ||
    !surfaces.includes('player')
  )
    return null;
  return { id, state, since: time, impact, action };
}

/** Show public maintenance and service issue updates below the standalone game viewport, when the
 * build names a feed for this page's origin (`VITE_GAMEABLE_MAINTENANCE`).
 * @example
 * const dispose = mountMaintenanceNotice(document.querySelector('main')!, location.origin);
 * // Call dispose() if the standalone shell is removed.
 */
export function mountMaintenanceNotice(
  player: HTMLElement,
  origin: string,
  endpoints: ReadonlyMap<string, MaintenanceEndpoint> = buildEndpoints,
): (() => void) | undefined {
  const endpoint = endpoints.get(origin);
  if (!endpoint) return;

  const doc = player.ownerDocument;
  const win = doc.defaultView!;
  tabId ??= win.crypto.randomUUID();
  const pollUrl = new URL(endpoint.url);
  pollUrl.searchParams.set('tab', tabId);
  pollUrl.searchParams.set('surface', 'player');
  const banner = doc.createElement('p');
  banner.className = 'gm-maintenance-notice';
  banner.hidden = true;
  const live = doc.createElement('div');
  live.className = 'gm-maintenance-live';
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  player.after(banner, live);

  const localTime = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  let notice: Notice | null = null;
  let issue: Issue | null = null;
  const acknowledged = new Set<string>();
  let request: AbortController | undefined;
  let poll: number | undefined;
  let deadline: number | undefined;

  const render = () => {
    win.clearTimeout(deadline);
    let message = '';
    let announcement = '';
    const shown = notice?.phase === 'starting' ? notice : (issue ?? notice);
    const previousKind = banner.dataset.kind;
    if (shown && 'state' in shown) {
      banner.dataset.kind = 'issue';
      banner.dataset.state = shown.state;
      const title = shown.state === 'active' ? 'Service issue' : 'Service recovering';
      message = `${title}. Since ${localTime.format(shown.since)}. ${shown.impact} ${shown.action}`;
      announcement = message;
      if (notice?.phase === 'scheduled') {
        message += ` Planned maintenance is also scheduled for ${localTime.format(notice.startsAt)}.`;
      }
    } else if (shown) {
      banner.dataset.kind = 'maintenance';
      delete banner.dataset.state;
      const time = localTime.format(shown.startsAt);
      const remaining = shown.startsAt - Date.now();
      let timing: string;
      if (shown.phase === 'starting') {
        timing = `Maintenance is starting (estimated start ${time}).`;
      } else if (remaining <= 0) {
        timing = `Maintenance was estimated to start ${time}. Verification is continuing.`;
      } else {
        timing = `Maintenance is scheduled for ${time}.`;
        if (remaining <= pollMs) deadline = win.setTimeout(render, remaining);
      }
      message = `${timing} ${shown.impact} ${shown.action}`;
      announcement = message;
    } else {
      delete banner.dataset.kind;
      delete banner.dataset.state;
      if (previousKind) {
        announcement =
          previousKind === 'issue'
            ? 'The service issue notice has been cleared.'
            : 'The maintenance notice has been cleared.';
      }
    }
    banner.classList.toggle('gm-maintenance-starting', notice?.phase === 'starting');
    if (banner.textContent !== message) {
      banner.textContent = message;
      banner.hidden = !message;
    }
    if (announcement && live.textContent !== announcement) live.textContent = announcement;
    return shown;
  };

  const refresh = async () => {
    if (poll === undefined || doc.visibilityState !== 'visible') return;
    render();
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    try {
      const response = await fetch(pollUrl, {
        cache: 'no-store',
        credentials: 'omit',
        signal,
      });
      if (!response.ok || signal.aborted) return;
      const data: unknown = await response.json();
      if (signal.aborted || doc.visibilityState !== 'visible') return;
      if (!data || typeof data !== 'object' || !('environment' in data)) return;
      if (data.environment !== endpoint.environment) return;
      const next = readNotice('notice' in data ? data.notice : undefined);
      if (next !== undefined) notice = next;
      issue = readIssue('issue' in data ? data.issue : undefined);
      const shown = render();
      if (shown) {
        const phase =
          'state' in shown ? (shown.state === 'active' ? 'issue' : shown.state) : shown.phase;
        const key = JSON.stringify([shown.id, phase]);
        if (acknowledged.has(key)) return;
        acknowledged.add(key);
        const ackUrl = new URL(pollUrl);
        ackUrl.searchParams.set('shown', shown.id);
        ackUrl.searchParams.set('phase', phase);
        void fetch(ackUrl, {
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // The Worker is optional. Keep the last valid state through network and JSON errors.
    }
  };

  const pause = () => {
    win.clearInterval(poll);
    win.clearTimeout(deadline);
    poll = undefined;
    request?.abort();
  };
  const resume = () => {
    if (doc.visibilityState !== 'visible') return;
    poll ??= win.setInterval(() => void refresh(), pollMs);
    void refresh();
  };
  const onVisibility = () => {
    if (doc.visibilityState === 'visible') resume();
    else pause();
  };
  const onOnline = () => void refresh();
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('online', onOnline);
  win.addEventListener('pageshow', resume);
  win.addEventListener('pagehide', pause);
  resume();

  return () => {
    pause();
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('online', onOnline);
    win.removeEventListener('pageshow', resume);
    win.removeEventListener('pagehide', pause);
    banner.remove();
    live.remove();
  };
}
