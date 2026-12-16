import { describe, expect, it, vi } from 'vitest';
import { createMatchModel, matchView } from './matchModel.js';
import { createSessionLifetime } from './sessionLifetime.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';

import { model } from './testing.js';
const hud = parseSettings(fixture).ui!.hud!;

describe('match snapshots', () => {
  it('replaces rather than merges; detects serialized reused-array mutations and preserves undefined frames', () => {
    const store = createMatchModel('race');
    const race = model();
    expect(store.set(JSON.stringify({ race }))).toBe(true);
    const old = store.current;
    race.roster[0].ready = true;
    race.revision++;
    expect(store.set(JSON.stringify({ race }))).toBe(true);
    expect(old!.roster[0].ready).toBe(false);
    expect(store.current!.roster[0].ready).toBe(true);
    expect(store.set(undefined)).toBe(false);
    expect(store.set('{}')).toBe(true);
    expect(store.current).toBeNull();
    store.clear();
    expect(store.set('{}')).toBe(true);
  });
  it('draws configured phases, countdown, timer and ordered results without DOM', () => {
    const race = model();
    expect(matchView(race, hud).rows).toContain('Race · Lobby');
    race.phase = 'countdown';
    expect(matchView(race, hud).banner).toBe(hud.countdown.instruction);
    race.seconds = 1.5;
    expect(matchView(race, hud).banner).toBe('3');
    race.phase = 'racing';
    race.seconds = 12.3;
    expect(matchView(race, hud).rows).toContain('12.3s');
    race.phase = 'results';
    race.roster[0].place = 1;
    expect(matchView(race, hud).rows).toContain('#1 · Solo');
  });
});

describe('session load barrier', () => {
  it('waits for absent character, polls unchanged HUD, retries transport and rejects stale round acks', () => {
    let loaded = false;
    const send = vi.fn().mockReturnValue(false);
    const session = createSessionLifetime({
      timeoutSeconds: 90,
      character: () => (loaded ? 'ready' : 'loading'),
      send,
    });
    const race = model();
    race.phase = 'loading';
    race.roster[0].ready = true;
    session.frame(race);
    expect(send).not.toHaveBeenCalled();
    loaded = true;
    session.frame(race);
    expect(send).toHaveBeenCalledWith('race-loaded', { round: 1 });
    send.mockReturnValue(true);
    session.frame(race);
    session.frame(race);
    expect(send).toHaveBeenCalledTimes(2);
    race.round = 2;
    session.frame(race);
    race.round = 1;
    session.frame(race);
    expect(send).toHaveBeenCalledTimes(3);
    session.dispose();
    session.frame(race);
    session.ready();
    expect(send).toHaveBeenCalledTimes(3);
  });
  it('accepts failed stand-ins and times out missing entries, including remote racers', () => {
    let now = 0;
    const send = vi.fn().mockReturnValue(true);
    const session = createSessionLifetime({
      timeoutSeconds: 1,
      now: () => now,
      character: (entity) => (entity === 7 ? 'failed' : 'loading'),
      send,
    });
    const race = model();
    race.roster[0].ready = true;
    race.roster = [...race.roster, { ...race.roster[0], entity: 8, seat: 1 }];
    session.frame(race);
    session.ready();
    expect(send).toHaveBeenCalledWith('race-ready', null);
    expect(session.character(race)).toBe('failed');
    race.phase = 'loading';
    session.frame(race);
    expect(send).toHaveBeenCalledTimes(1);
    now = 1000;
    session.frame(race);
    expect(send).toHaveBeenCalledWith('race-loaded', { round: 1 });
  });
  it('never readies or acknowledges an absent or spectator local seat', () => {
    const send = vi.fn();
    const session = createSessionLifetime({ timeoutSeconds: 0, character: () => 'ready', send });
    const race = model();
    race.phase = 'loading';
    race.roster[0].spectator = true;
    session.frame(race);
    session.ready();
    race.roster = [];
    session.frame(race);
    session.ready();
    expect(send).not.toHaveBeenCalled();
  });
});
