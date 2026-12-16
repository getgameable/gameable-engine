import { expect, it } from 'vitest';
import { boot, gate, move } from './testHelpers';
import { createMockHost, createGameConfig } from '@gameable/test-harness';
import { createGuest } from '../../runtime';
import { defineGame, type GameContext } from '../../defineGame';
import { createCircuitRace } from './circuitRace';

it('restores previous poses, safe poses and finish order for identical continuation', () => {
  const a = boot();
  a.race.register(a.ctx, { racer: 1, seat: null, entity: 1 });
  move(a, 1, 1);
  move(a, 1, 11);
  const snapshot = a.race.snapshot();
  const b = boot();
  b.race.restore(snapshot);
  for (const z of [21, -1, 1, 11, 21, -1, 1]) {
    move(a, 1, z);
    move(b, 1, z);
    expect(b.race.snapshot()).toEqual(a.race.snapshot());
  }
  expect(() => {
    b.race.restore({});
  }).toThrow();
});
it('automatically composes circuit state into defineGame actor snapshots', () => {
  const race = createCircuitRace({
    id: 'saved',
    laps: 2,
    maxRacers: 2,
    gates: [gate(0), gate(10)],
  });
  let ctx!: GameContext;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(c) {
        ctx = c;
        race.init(c);
      },
    }),
  );
  guest.init(createGameConfig());
  race.register(ctx, { racer: 7, seat: null, entity: 0 });
  race.crossGate(ctx, 7, 1, 0.5);
  const saved = guest.snapshot(),
    expected = race.snapshot();
  race.reset();
  guest.restore(saved);
  expect(race.snapshot()).toEqual(expected);
});
