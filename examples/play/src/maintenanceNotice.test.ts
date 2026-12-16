// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { maintenanceEndpoints, mountMaintenanceNotice } from './maintenanceNotice';

const staging = 'https://play-staging.test';
const production = 'https://play.test';
// The shape a build names in VITE_GAMEABLE_MAINTENANCE.
const endpoints = maintenanceEndpoints(
  JSON.stringify({
    [staging]: { environment: 'staging', url: 'https://maintenance-staging.gameable.com/v1/current' },
    [production]: { environment: 'production', url: 'https://maintenance.gameable.com/v1/current' },
  }),
);
const startsAt = '2026-12-03T17:00:00.000Z';
const scheduled = {
  id: 'maintenance-1',
  phase: 'scheduled',
  startsAt,
  impact: 'New multiplayer rounds may fail to start.',
  action: 'Finish your current round before joining another.',
  surfaces: ['studio', 'player'],
};
const activeIssue = {
  id: 'talk-1796316900000',
  kind: 'talk',
  state: 'active',
  since: '2026-12-03T16:55:00.000Z',
  impact: "Talk is currently failing for many conversations. We're investigating.",
  action: 'Try again in a few minutes.',
  surfaces: ['studio', 'player'],
};
const recoveringIssue = {
  ...activeIssue,
  state: 'recovering',
  impact: 'Talk is working again.',
  action: "No action is needed. We're keeping an eye on it.",
};

const reply = (notice: object | null, environment = 'staging', issue?: unknown) =>
  Response.json({ environment, notice, issue });
const localTime = (date: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(date));
const issueMessage = (issue: typeof activeIssue) =>
  `Service ${issue.state === 'active' ? 'issue' : 'recovering'}. Since ${localTime(issue.since)}. ${issue.impact} ${issue.action}`;
const fetched = () => vi.advanceTimersByTimeAsync(0);
const live = () => document.querySelector('[aria-live]')!;
const banner = () => document.querySelector<HTMLElement>('.gm-maintenance-notice')!;
const fetcher = vi.fn<typeof fetch>();
const href = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
const pollRequests = () =>
  fetcher.mock.calls.filter(([url]) => !new URL(href(url)).searchParams.has('shown'));
const ackRequests = () =>
  fetcher.mock.calls.filter(([url]) => new URL(href(url)).searchParams.has('shown'));
const acknowledgements = () =>
  ackRequests().map(([url]) => {
    const params = new URL(href(url)).searchParams;
    return [params.get('shown'), params.get('phase')];
  });
let player: HTMLElement;
let visibility: DocumentVisibilityState;
let dispose: (() => void) | undefined;

function start(origin = staging) {
  dispose = mountMaintenanceNotice(player, origin, endpoints);
}

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

async function refreshWith(response: Response) {
  fetcher.mockResolvedValueOnce(response);
  window.dispatchEvent(new Event('online'));
  await fetched();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T16:59:55Z'));
  fetcher.mockReset().mockImplementation(() => Promise.resolve(reply(null)));
  vi.stubGlobal('fetch', fetcher);
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  document.body.innerHTML = '<header></header><main><button>Play</button></main>';
  player = document.querySelector('main')!;
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  [staging, 'staging', 'https://maintenance-staging.gameable.com/v1/current'],
  [production, 'production', 'https://maintenance.gameable.com/v1/current'],
])('uses the public Worker for %s', async (origin, environment, endpoint) => {
  fetcher.mockResolvedValueOnce(reply(scheduled, environment));
  start(origin);
  await fetched();
  expect(pollRequests()).toHaveLength(1);
  const [pollUrl, options] = pollRequests()[0];
  const url = new URL(href(pollUrl));
  const tab = url.searchParams.get('tab');
  expect(tab).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  expect(`${url.origin}${url.pathname}`).toBe(endpoint);
  expect(Object.fromEntries(url.searchParams)).toEqual({ tab, surface: 'player' });
  expect(options).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  expect(ackRequests()).toHaveLength(1);
  const [ackUrl] = ackRequests()[0];
  const ack = new URL(href(ackUrl));
  expect(`${ack.origin}${ack.pathname}`).toBe(endpoint);
  expect(Object.fromEntries(ack.searchParams)).toEqual({
    tab,
    surface: 'player',
    shown: scheduled.id,
    phase: scheduled.phase,
  });
  expect(banner().hidden).toBe(false);
});

it.each(['http://play-staging.test', `${staging}:8443`, 'https://preview.play-staging.test'])(
  'stays silent on %s',
  (origin) => {
    start(origin);
    expect(fetcher).not.toHaveBeenCalled();
    expect(banner()).toBeNull();
    expect(live()).toBeNull();
  },
);

it('updates one live region for meaningful changes and keeps game focus', async () => {
  fetcher.mockImplementation(() => Promise.resolve(reply(scheduled)));
  const play = player.querySelector('button')!;
  play.focus();
  start();
  const region = live();
  const announcements = vi.fn();
  const observer = new MutationObserver(announcements);
  observer.observe(region, { childList: true });
  try {
    await fetched();
    const time = localTime(startsAt);
    expect(banner().textContent).toBe(
      `Maintenance is scheduled for ${time}. ${scheduled.impact} ${scheduled.action}`,
    );
    expect(region.textContent).toBe(banner().textContent);
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-atomic')).toBe('true');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(announcements).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('online'));
    await fetched();
    expect(announcements).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(region.textContent).toContain('Verification is continuing.');
    expect(announcements).toHaveBeenCalledTimes(2);
    expect(ackRequests()).toHaveLength(1);

    const action = 'Play solo while multiplayer maintenance starts.';
    fetcher.mockResolvedValueOnce(reply({ ...scheduled, phase: 'starting', action }));
    window.dispatchEvent(new Event('pageshow'));
    await fetched();
    expect(region.textContent).toBe(
      `Maintenance is starting (estimated start ${time}). ${scheduled.impact} ${action}`,
    );
    expect(banner().classList.contains('gm-maintenance-starting')).toBe(true);
    expect(announcements).toHaveBeenCalledTimes(3);
    expect(ackRequests().map(([url]) => new URL(href(url)).searchParams.get('phase'))).toEqual([
      'scheduled',
      'starting',
    ]);
    expect(banner().previousElementSibling).toBe(player);
    expect(document.activeElement).toBe(play);
  } finally {
    observer.disconnect();
  }
});

it('acknowledges a new id after rendering and keeps polling through an ack failure', async () => {
  let next = scheduled;
  let rejectAck!: (reason: unknown) => void;
  const pendingAck = new Promise<Response>((_, reject) => (rejectAck = reject));
  const shown = vi.fn();
  fetcher.mockImplementation((request) => {
    const id = new URL(href(request)).searchParams.get('shown');
    if (id === null) return Promise.resolve(reply(next));
    shown(id, banner().hidden, banner().textContent);
    return id === scheduled.id ? pendingAck : Promise.resolve(new Response(null, { status: 204 }));
  });

  start();
  await fetched();
  expect(shown).toHaveBeenCalledExactlyOnceWith(scheduled.id, false, banner().textContent);
  expect(banner().textContent).toContain(scheduled.impact);

  next = { ...scheduled, id: 'maintenance-2' };
  window.dispatchEvent(new Event('online'));
  await fetched();
  expect(shown).toHaveBeenLastCalledWith(next.id, false, banner().textContent);

  rejectAck(new TypeError('offline'));
  window.dispatchEvent(new Event('online'));
  await fetched();
  expect(pollRequests()).toHaveLength(3);
  expect(ackRequests()).toHaveLength(2);
  const tabs = pollRequests().map(([url]) => new URL(href(url)).searchParams.get('tab'));
  expect(tabs).toEqual([tabs[0], tabs[0], tabs[0]]);
});

it('polls only while visible and refreshes on entry, return, reconnect and pageshow', async () => {
  visibility = 'hidden';
  start();
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('pageshow'));
  await vi.advanceTimersByTimeAsync(40_000);
  expect(fetcher).not.toHaveBeenCalled();

  setVisibility('visible');
  expect(pollRequests()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(pollRequests()).toHaveLength(2);
  setVisibility('hidden');
  await vi.advanceTimersByTimeAsync(40_000);
  expect(pollRequests()).toHaveLength(2);

  setVisibility('visible');
  window.dispatchEvent(new Event('online'));
  expect(pollRequests()).toHaveLength(4);
  window.dispatchEvent(new Event('pagehide'));
  await vi.advanceTimersByTimeAsync(40_000);
  expect(pollRequests()).toHaveLength(4);
  window.dispatchEvent(new Event('pageshow'));
  expect(pollRequests()).toHaveLength(5);
  expect(ackRequests()).toHaveLength(0);
});

it('ignores an older response when its JSON arrives after a newer response', async () => {
  const old = reply(scheduled);
  let resolveOld!: (data: unknown) => void;
  vi.spyOn(old, 'json').mockReturnValue(new Promise((resolve) => (resolveOld = resolve)));
  fetcher.mockResolvedValueOnce(old);
  start();
  await fetched();
  const first = pollRequests()[0][1]?.signal;

  fetcher.mockResolvedValueOnce(reply({ ...scheduled, phase: 'starting' }));
  window.dispatchEvent(new Event('online'));
  await fetched();
  expect(first?.aborted).toBe(true);
  resolveOld({ environment: 'staging', notice: scheduled });
  await fetched();
  expect(live().textContent).toContain('Maintenance is starting');
  expect(pollRequests()).toHaveLength(2);
  expect(ackRequests()).toHaveLength(1);
  expect(new URL(href(ackRequests()[0][0])).searchParams.get('phase')).toBe('starting');
});

it('ignores a notice whose response arrives while the document is hidden', async () => {
  let resolvePoll!: (response: Response) => void;
  fetcher.mockReturnValueOnce(new Promise((resolve) => (resolvePoll = resolve)));
  start();
  setVisibility('hidden');
  resolvePoll(reply(scheduled));
  await fetched();
  expect(banner().hidden).toBe(true);
  expect(pollRequests()).toHaveLength(1);
  expect(ackRequests()).toHaveLength(0);
});

it('keeps a valid notice through errors and acknowledges only the valid notice', async () => {
  fetcher.mockResolvedValueOnce(reply(scheduled));
  start();
  await fetched();
  const initial = live().textContent;

  fetcher.mockRejectedValueOnce(new TypeError('offline'));
  window.dispatchEvent(new Event('online'));
  await fetched();
  expect(live().textContent).toBe(initial);

  const ignored = [
    new Response(null, { status: 503 }),
    new Response('{'),
    reply(null, 'production'),
    reply({ ...scheduled, id: 'invalid-date', startsAt: '2026-02-30T17:00:00Z' }),
    reply({ ...scheduled, id: 'invalid-surface', surfaces: ['unknown'] }),
    reply({ ...scheduled, id: ' ' }),
  ];
  for (const response of ignored) {
    fetcher.mockResolvedValueOnce(response);
    window.dispatchEvent(new Event('online'));
    await fetched();
    expect(live().textContent).toBe(initial);
  }
  expect(ackRequests()).toHaveLength(1);
});

it.each([null, { ...scheduled, id: 'studio-only', surfaces: ['studio'] }])(
  'clears a visible notice without acknowledging %j',
  async (next) => {
    fetcher.mockResolvedValueOnce(reply(scheduled));
    start();
    await fetched();
    expect(banner().hidden).toBe(false);

    fetcher.mockResolvedValueOnce(reply(next));
    window.dispatchEvent(new Event('online'));
    await fetched();
    expect(banner().hidden).toBe(true);
    expect(live().textContent).toBe('The maintenance notice has been cleared.');
    expect(pollRequests()).toHaveLength(2);
    expect(ackRequests()).toHaveLength(1);
  },
);

it('renders and announces an active Player issue', async () => {
  fetcher.mockResolvedValueOnce(reply(null, 'staging', activeIssue));
  start();
  await fetched();

  expect(document.querySelectorAll('.gm-maintenance-notice')).toHaveLength(1);
  expect(banner().hidden).toBe(false);
  expect(banner().dataset.kind).toBe('issue');
  expect(banner().dataset.state).toBe('active');
  expect(banner().textContent).toBe(issueMessage(activeIssue));
  expect(live().textContent).toBe(issueMessage(activeIssue));
  expect(acknowledgements()).toEqual([[activeIssue.id, 'issue']]);
});

it('shows the issue with a scheduled maintenance reminder', async () => {
  fetcher.mockResolvedValueOnce(reply(scheduled, 'staging', activeIssue));
  start();
  await fetched();

  expect(banner().dataset.kind).toBe('issue');
  expect(banner().textContent).toBe(
    `${issueMessage(activeIssue)} Planned maintenance is also scheduled for ${localTime(startsAt)}.`,
  );
  expect(live().textContent).toBe(issueMessage(activeIssue));
  expect(acknowledgements()).toEqual([[activeIssue.id, 'issue']]);

  await refreshWith(reply(scheduled, 'staging', null));
  expect(banner().dataset.kind).toBe('maintenance');
  expect(banner().dataset.state).toBeUndefined();
  expect(live().textContent).toBe(banner().textContent);
  expect(acknowledgements()).toEqual([
    [activeIssue.id, 'issue'],
    [scheduled.id, 'scheduled'],
  ]);
});

it('shows starting maintenance before an issue and acknowledges the issue when it surfaces', async () => {
  fetcher.mockResolvedValueOnce(reply({ ...scheduled, phase: 'starting' }, 'staging', activeIssue));
  start();
  await fetched();

  expect(banner().dataset.kind).toBe('maintenance');
  expect(banner().dataset.state).toBeUndefined();
  expect(banner().classList.contains('gm-maintenance-starting')).toBe(true);
  expect(banner().textContent).toContain('Maintenance is starting');
  expect(acknowledgements()).toEqual([[scheduled.id, 'starting']]);

  await refreshWith(reply(null, 'staging', activeIssue));
  expect(banner().dataset.kind).toBe('issue');
  expect(banner().classList.contains('gm-maintenance-starting')).toBe(false);
  expect(acknowledgements()).toEqual([
    [scheduled.id, 'starting'],
    [activeIssue.id, 'issue'],
  ]);
});

it('switches to the recovering state and acknowledges each issue phase once', async () => {
  fetcher.mockResolvedValueOnce(reply(null, 'staging', activeIssue));
  start();
  await fetched();
  await refreshWith(reply(null, 'staging', activeIssue));
  await refreshWith(reply(null, 'staging', recoveringIssue));

  expect(banner().dataset.kind).toBe('issue');
  expect(banner().dataset.state).toBe('recovering');
  expect(banner().textContent).toBe(issueMessage(recoveringIssue));
  expect(live().textContent).toBe(issueMessage(recoveringIssue));

  await refreshWith(reply(null, 'staging', recoveringIssue));
  await refreshWith(reply(null, 'staging', activeIssue));
  expect(acknowledgements()).toEqual([
    [activeIssue.id, 'issue'],
    [activeIssue.id, 'recovering'],
  ]);
});

it.each([
  { kind: 'unknown' },
  { state: 'resolved' },
  { id: ' ' },
  { since: '2026-02-30T17:00:00Z' },
  { impact: 'x'.repeat(501) },
  { action: 'Try again.\n' },
  { surfaces: ['player', 'unknown'] },
])('keeps valid maintenance alongside a malformed issue (%j)', async (invalid) => {
  fetcher.mockResolvedValueOnce(reply(scheduled, 'staging', { ...activeIssue, ...invalid }));
  start();
  await fetched();

  expect(banner().dataset.kind).toBe('maintenance');
  expect(banner().textContent).toContain(scheduled.impact);
  expect(acknowledgements()).toEqual([[scheduled.id, 'scheduled']]);
});

it('shows a valid issue alongside malformed maintenance', async () => {
  fetcher.mockResolvedValueOnce(reply({ ...scheduled, startsAt: '?' }, 'staging', activeIssue));
  start();
  await fetched();

  expect(banner().textContent).toBe(issueMessage(activeIssue));
  expect(acknowledgements()).toEqual([[activeIssue.id, 'issue']]);
});

it('ignores issues scoped to Studio', async () => {
  fetcher.mockResolvedValueOnce(reply(null, 'staging', { ...activeIssue, surfaces: ['studio'] }));
  start();
  await fetched();

  expect(banner().hidden).toBe(true);
  expect(live().textContent).toBe('');
  expect(ackRequests()).toHaveLength(0);
});

it('announces when the service issue notice clears', async () => {
  fetcher.mockResolvedValueOnce(reply(null, 'staging', activeIssue));
  start();
  await fetched();
  await refreshWith(reply(null, 'staging', null));

  expect(banner().hidden).toBe(true);
  expect(banner().dataset.kind).toBeUndefined();
  expect(banner().dataset.state).toBeUndefined();
  expect(live().textContent).toBe('The service issue notice has been cleared.');
  expect(acknowledgements()).toEqual([[activeIssue.id, 'issue']]);
});

it('reads only valid feeds from the build setting, and none without it', () => {
  expect(maintenanceEndpoints(undefined).size).toBe(0);
  expect(maintenanceEndpoints('not json').size).toBe(0);
  expect(maintenanceEndpoints('[]').size).toBe(0);
  const feeds = maintenanceEndpoints(
    JSON.stringify({
      [production]: { environment: 'production', url: 'https://status.test/v1/current' },
      'https://insecure.test': { environment: 'production', url: 'http://status.test/v1/current' },
      'https://path.test/x': { environment: 'production', url: 'https://status.test/v1/current' },
      'https://no-environment.test': { url: 'https://status.test/v1/current' },
    }),
  );
  expect([...feeds.keys()]).toEqual([production]);
  dispose = mountMaintenanceNotice(player, production, new Map());
  expect(dispose).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();
});
