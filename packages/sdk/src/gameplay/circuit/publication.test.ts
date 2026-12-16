import { expect, it } from 'vitest';
import type { GameContext } from '../../defineGame';
import { createHudFacade } from '../../hud';
import { circuitStandings, createPublication } from './publication';
import { boot } from './testHelpers';

it('publishes only public changes, restores and clears rosters, and gives unchanged full state to late joiners', () => {
  const r = boot();
  const publication = createPublication('track', 8);
  const messages: string[] = [];
  const state = { last: null, pending: undefined } as import('../../state').HudState;
  const player = {
    hud: createHudFacade({ state: () => state, emit: (json) => messages.push(json) }),
  };
  const players = [player];
  const ctx = {
    world: r.ctx.world,
    net: { role: 'authority' },
    players: { list: players },
  } as unknown as GameContext;
  publication.init(ctx);
  r.race.register(r.ctx, { racer: 7, seat: null, entity: 1 });
  publication.system(ctx, r.race.standings);
  const first = circuitStandings(JSON.parse(messages[0]), 'track')!;
  expect(first.rows).toHaveLength(1);
  expect(first.rows[0]).toMatchObject({ racer: 7, completedLaps: 0, place: 1 });
  publication.system(ctx, r.race.standings);
  expect(messages).toHaveLength(1);
  const late: string[] = [];
  const lateState: import('../../state').HudState = { last: null, pending: undefined };
  players.push({
    hud: createHudFacade({ state: () => lateState, emit: (json) => late.push(json) }),
  });
  publication.system(ctx, r.race.standings);
  expect(messages).toHaveLength(1);
  expect(late).toEqual(messages);
  const saved = r.race.snapshot();
  r.race.unregister(7);
  publication.system(ctx, r.race.standings);
  const empty = circuitStandings(JSON.parse(messages[1]), 'track')!;
  expect(empty.rows).toEqual([]);
  expect(empty.revision).toBe(first.revision + 1);
  r.race.restore(saved);
  publication.system(ctx, r.race.standings);
  const restored = circuitStandings(JSON.parse(messages[2]), 'track')!;
  expect(restored.rows).toEqual(first.rows);
  expect(restored.revision).toBe(empty.revision + 1);
  expect(circuitStandings(undefined, 'track')).toBeUndefined();
  expect(circuitStandings({}, 'track')).toBeUndefined();
  r.guest.shutdown();
});
