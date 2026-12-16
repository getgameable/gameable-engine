import { expect, it } from 'vitest';
import { boot, gate, lap } from './testHelpers';
import { createMockHost, createGameConfig } from '@gameable/test-harness';
import { createGuest } from '../../runtime';
import type { GameContext } from '../../defineGame';
import { createCircuitRace } from './circuitRace';

it('preserves same identity reconnect and prevents a reused seat inheriting progress', () => {
  const r = boot();
  r.race.register(r.ctx, { racer: 1, seat: 0, entity: 1 });
  lap(r, 1);
  r.race.disconnect(1);
  expect(() => r.race.register(r.ctx, { racer: 2, seat: 0, entity: 2 })).toThrow('unregister');
  r.race.register(r.ctx, { racer: 1, seat: 0, entity: 2 });
  expect(r.race.progress(1)!.completedLaps).toBe(1);
  r.race.unregister(1);
  r.race.register(r.ctx, { racer: 2, seat: 0, entity: 2 });
  expect(r.race.progress(2)!.completedLaps).toBe(0);
});
it('removes disconnected identities when configured', () => {
  const r = boot({ resetOnDisconnect: true });
  r.race.register(r.ctx, { racer: 1, seat: 0, entity: 1 });
  r.race.disconnect(1);
  expect(r.race.progress(1)).toBeUndefined();
});
it('supports two independent races and AI registration in one world', () => {
  const a = createCircuitRace({
      id: 'a',
      laps: 2,
      maxRacers: 2,
      gates: [gate(0), gate(10)],
    }),
    b = createCircuitRace({
      id: 'b',
      laps: 1,
      maxRacers: 2,
      gates: [gate(0), gate(10)],
    });
  let ctx!: GameContext;
  const guest = createGuest(createMockHost(), {
    init(c) {
      ctx = c;
      a.init(c);
      b.init(c);
    },
  });
  guest.init(createGameConfig());
  a.register(ctx, { racer: 40, seat: null, entity: 1 });
  b.register(ctx, { racer: 40, seat: null, entity: 1 });
  a.crossGate(ctx, 40, 1, 0.5);
  expect(a.progress(40)!.lastGate).toBe(1);
  expect(b.progress(40)!.lastGate).toBe(0);
});
it('rejects invalid gates, capacities and ambiguous racer/entity bindings', () => {
  expect(() => createCircuitRace({ id: 'x', laps: 0, maxRacers: 1, gates: [] })).toThrow();
  const r = boot({ maxRacers: 1 });
  r.race.register(r.ctx, { racer: 1, seat: null, entity: 1 });
  expect(() => r.race.register(r.ctx, { racer: 2, seat: null, entity: 2 })).toThrow('capacity');
  expect(() => {
    r.race.bindEntity(1, -1);
  }).toThrow();
});
