import { expect, it } from 'vitest';
import { Transform } from '../../ecs';
import { boot, gate, lap, move } from './testHelpers';

it('sorts finish ties by fraction then stable racer id, freezing once', () => {
  const r = boot({ laps: 1, gates: [gate(10), gate(0)] });
  for (const id of [9, 3, 5]) {
    r.race.register(r.ctx, { racer: id, seat: null, entity: id });
    r.race.crossGate(r.ctx, id, 1, 0.1);
    Transform.x[id] = 0;
    Transform.y[id] = 0;
    Transform.z[id] = id === 5 ? 8 : 0;
  }
  r.race.system(r.ctx);
  for (const id of [9, 3, 5]) Transform.z[id] = 20;
  r.race.system(r.ctx);
  expect(r.race.standings.map((p) => p.racer)).toEqual([5, 3, 9]);
  const frozen = r.race.snapshot();
  r.race.system(r.ctx);
  expect(r.race.snapshot()).toEqual(frozen);
});
it('ranks laps, gates, section arc and racer id; disconnected and spectators follow active racers', () => {
  const r = boot({
    gates: [gate(0), gate(0), gate(20)],
    line: [
      [
        [0, 0, 0],
        [0, 0, 10],
        [1, 0, 10],
        [1, 0, 0],
      ],
      [
        [1, 0, 0],
        [0, 0, 20],
      ],
      [
        [0, 0, 20],
        [0, 0, 0],
      ],
    ],
  });
  for (const id of [9, 3, 5]) r.race.register(r.ctx, { racer: id, seat: null, entity: id });
  Transform.x[9] = 1;
  Transform.z[9] = 2;
  Transform.x[3] = 0;
  Transform.z[3] = 3;
  Transform.x[5] = 0;
  Transform.z[5] = 3;
  r.race.system(r.ctx);
  expect(r.race.standings.map((p) => p.racer)).toEqual([9, 3, 5]);
  r.race.disconnect(9);
  expect(r.race.standings.map((p) => p.racer)).toEqual([3, 5, 9]);
  r.race.spectate(3, true);
  expect(r.race.standings[0].racer).toBe(5);
});
it('orders completed laps before gates, allows reversing section progress, and uses gate yaw for safe poses', () => {
  const r = boot({
    gates: [gate(0), { ...gate(10, Math.PI / 2), respawnOffset: [0, 2, -3] }, gate(20)],
  });
  for (const id of [1, 2]) r.race.register(r.ctx, { racer: id, seat: null, entity: id });
  lap(r, 1);
  r.race.crossGate(r.ctx, 2, 1, 0.1);
  r.race.crossGate(r.ctx, 2, 2, 0.2);
  expect(r.race.standings[0].racer).toBe(1);
  r.race.crossGate(r.ctx, 1, 1, 0.5);
  expect(r.race.progress(1)!.respawnPose.position[0]).toBeCloseTo(-3);
  expect(r.race.progress(1)!.respawnPose.position[1]).toBe(2);
  expect(r.race.progress(1)!.respawnPose.position[2]).toBeCloseTo(10);
  move(r, 1, 18);
  expect(r.race.progress(1)!.segmentDistance).toBeCloseTo(8);
  move(r, 1, 12);
  expect(r.race.progress(1)!.segmentDistance).toBeCloseTo(2);
});
