import type { MatchModel } from './models.js';
import type { UISettings } from './settings.js';

/**
 * Replace snapshots even when the authority reuses its roster and cue arrays.
 *
 * @param source Configured HUD namespace.
 * @returns A DOM-free model sink. Undefined frames preserve the snapshot; clear removes it.
 */
export function createMatchModel(source: string) {
  let current: MatchModel | null = null;
  let previous: string | undefined;
  return {
    get current() {
      return current;
    },
    set(json: string | undefined): boolean {
      if (json === undefined || json === previous) return false;
      const envelope = JSON.parse(json) as Record<string, MatchModel | undefined>;
      current = envelope[source] ?? null;
      previous = json;
      return true;
    },
    clear() {
      current = null;
      previous = undefined;
    },
  };
}

/**
 * Derive visible match text independently of the drawing implementation.
 *
 * @param model Latest authority snapshot.
 * @param settings Authored match labels and timing.
 * @param theme Named presentation preset for reference text and roster layout.
 * @returns Text rows and a countdown/result banner.
 */
export function matchView(
  model: MatchModel,
  settings: NonNullable<UISettings['hud']>,
  theme: 'gameable' | 'raceCandy' = 'gameable',
) {
  const candy = theme === 'raceCandy';
  const ordinal = (place: number) =>
    `${String(place)}${place === 1 ? 'st' : place === 2 ? 'nd' : place === 3 ? 'rd' : 'th'}`;
  const roster: string[] = [];
  const own = model.roster.find((row) => row.seat === model.me);
  const rows: string[] = [];
  let banner = '';
  if (model.phase === 'lobby') {
    rows.push(
      settings.labels.lobby,
      `${String(model.roster.length)} / ${String(settings.capacity)} players`,
    );
    for (const row of model.roster)
      rows.push(
        `${row.name}${row.seat === model.me ? ' (you)' : ''} · ${row.ready ? (candy ? '✓ Ready' : 'Ready') : candy ? '⋯ Not ready' : 'Not ready'}`,
      );
    if (candy)
      rows.push(
        `Waiting for: ${
          model.roster
            .filter((row) => !row.ready)
            .map((row) => row.name)
            .join(', ') || 'nobody'
        }`,
      );
  } else if (model.phase === 'loading') {
    const racers = model.roster.filter((row) => !row.spectator && row.ready);
    rows.push(
      `Loading players ${String(racers.filter((row) => row.loaded).length)}/${String(racers.length)}`,
    );
    if (candy) banner = rows[0];
  } else if (model.phase === 'countdown') {
    if (!candy) rows.push('Countdown');
    banner =
      model.seconds < settings.countdown.cardSeconds
        ? settings.countdown.instruction
        : String(
            Math.max(
              1,
              settings.countdown.from - Math.floor(model.seconds - settings.countdown.cardSeconds),
            ),
          );
  } else if (model.phase === 'racing') {
    const racers = model.roster.filter((row) => !row.spectator);
    if (candy)
      rows.push(
        `${model.seconds.toFixed(1)}s`,
        `Qualified ${String(racers.filter((row) => row.place > 0).length)} / ${String(racers.length)}`,
      );
    else rows.push('Racing', `${model.seconds.toFixed(1)}s`);
    for (const row of model.roster)
      (candy ? roster : rows).push(
        `${row.name} · ${row.spectator ? (candy ? 'next round' : settings.results.spectator) : row.place ? (candy ? ordinal(row.place) : `#${String(row.place)}`) : 'racing'}`,
      );
    banner = own?.place
      ? candy
        ? `QUALIFIED! ${ordinal(own.place)}`
        : `Qualified! #${String(own.place)}`
      : model.seconds < settings.countdown.goSeconds
        ? 'GO!'
        : '';
  } else {
    rows.push('Results');
    for (const row of [...model.roster].sort(
      (a, b) => (a.place || Infinity) - (b.place || Infinity),
    ))
      rows.push(
        `${row.place ? (candy ? ordinal(row.place) : `#${String(row.place)}`) : row.spectator ? settings.results.spectator : settings.results.missingPlace} · ${row.name}`,
      );
    rows.push(settings.results.returnLabel);
  }
  if (own?.spectator && model.phase !== 'results') rows.push(settings.results.spectator);
  return { rows, banner, roster };
}
