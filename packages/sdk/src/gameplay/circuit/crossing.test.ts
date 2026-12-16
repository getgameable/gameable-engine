import { expect, it } from 'vitest';
import { boot, gate, lap, move } from './testHelpers';

it('awards two laps only in ordered sequence; start, skipped and duplicate gates do nothing', () => {
  const r = boot();
  r.race.register(r.ctx, { racer: 1, seat: 0, entity: 1 });
  expect(r.race.crossGate(r.ctx, 1, 0, 0.2)).toBe(false);
  expect(r.race.crossGate(r.ctx, 1, 2, 0.2)).toBe(false);
  expect(r.race.crossGate(r.ctx, 1, 1, 0.2)).toBe(true);
  expect(r.race.crossGate(r.ctx, 1, 1, 0.3)).toBe(false);
  r.race.crossGate(r.ctx, 1, 2, 0.4);
  r.race.crossGate(r.ctx, 1, 0, 0.5);
  expect(r.race.progress(1)).toMatchObject({
    completedLaps: 1,
    nextGate: 1,
    lastGate: 0,
    finishPlace: 0,
  });
  expect(r.race.progress(1)!.respawnPose).toEqual({
    position: [0, 1, -1],
    yaw: 0,
  });
  lap(r, 1);
  const saved = r.race.snapshot();
  lap(r, 1);
  expect(r.race.snapshot()).toEqual(saved);
  expect(r.race.progress(1)).toMatchObject({
    completedLaps: 2,
    finishPlace: 1,
    status: 'finished',
  });
});
it('orders two gates crossed in one tick and tunnels through whole gates', () => {
  const r = boot();
  r.race.register(r.ctx, { racer: 1, seat: null, entity: 1 });
  move(r, 1, 1);
  move(r, 1, 1000);
  expect(r.race.progress(1)).toMatchObject({ lastGate: 2, nextGate: 0 });
  move(r, 1, -1);
  expect(r.race.progress(1)!.completedLaps).toBe(0);
  move(r, 1, 1);
  expect(r.race.progress(1)!.completedLaps).toBe(1);
});
it('consumes physical fraction order rather than authored gate order', () => {
  const r = boot({ gates: [gate(0), gate(20), gate(10)] });
  r.race.register(r.ctx, { racer: 1, seat: null, entity: 1 });
  move(r, 1, 1);
  move(r, 1, 30);
  expect(r.race.progress(1)).toMatchObject({ lastGate: 1, nextGate: 2 });
});
it('does not award on marked teleports, replacement entities or respawn history reset', () => {
  const r = boot();
  r.race.register(r.ctx, { racer: 1, seat: 0, entity: 1 });
  move(r, 1, 1);
  r.race.markTeleported(1);
  move(r, 1, 30);
  expect(r.race.progress(1)!.lastGate).toBe(0);
  r.race.bindEntity(1, 2);
  move(r, 1, 100);
  expect(r.race.progress(1)!.lastGate).toBe(0);
  r.race.markTeleported(1);
  move(r, 1, 1);
  move(r, 1, 11);
  expect(r.race.progress(1)!.lastGate).toBe(1);
});
it('reuses progress, standings, pose and staging storage with bounded steady-state heap', () => {
  const r = boot({ laps: 1000000 });
  r.race.register(r.ctx, { racer: 1, seat: null, entity: 1 });
  move(r, 1, 1);
  const standings = r.race.standings,
    progress = r.race.progress(1),
    pose = progress!.respawnPose;
  for (let i = 0; i < 1000; i++) r.race.system(r.ctx);
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 20000; i++) {
    move(r, 1, 21);
    move(r, 1, -1);
    move(r, 1, 1);
  }
  global.gc?.();
  const growth = process.memoryUsage().heapUsed - before;
  expect(r.race.standings).toBe(standings);
  expect(r.race.progress(1)).toBe(progress);
  expect(progress!.respawnPose).toBe(pose);
  expect(growth).toBeLessThan(512 * 1024);
});
