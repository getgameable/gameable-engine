import { expect, it } from 'vitest';
import { Transform } from '../../ecs';
import { createMockHost, createGameConfig } from '@gameable/test-harness';
import { createGuest } from '../../runtime';
import type { GameContext } from '../../defineGame';
import { createCircuitRace } from './circuitRace';
import { defineActor } from '../../actors/registry';
import { spawnActor } from '../../actors/spawn';
import { box, scene } from '../../actors/components';
import { spline } from '../../actors/premade/components/spline';

const GateActor = defineActor('CircuitTestBox', {
  components: { root: box([3, 2, 1]) },
});
const LineActor = defineActor('CircuitTestLine', {
  components: {
    root: scene(),
    path: spline(
      [
        [0, 0, 0],
        [0, 0, 10],
        [1, 0, 10],
        [1, 0, 0],
      ],
      { closed: true, curve: 'linear' },
    ),
  },
});

it('resolves named box gates and authored spline at init, keeping box half extents', () => {
  const race = createCircuitRace({
    id: 'named',
    laps: 2,
    maxRacers: 2,
    gates: ['start', 'turn'],
    line: { actor: 'line', component: 'path' },
  });
  let ctx!: GameContext;
  const guest = createGuest(createMockHost(), {
    init(c) {
      ctx = c;
      spawnActor(c, GateActor, {
        name: 'start',
        position: { x: 0, y: 0, z: 0 },
      });
      spawnActor(c, GateActor, {
        name: 'turn',
        position: { x: 0, y: 0, z: 10 },
      });
      spawnActor(c, LineActor, {
        name: 'line',
        position: { x: 0, y: 0, z: 0 },
      });
      race.init(c);
    },
  });
  guest.init(createGameConfig());
  race.register(ctx, { racer: 1, seat: null, entity: 100 });
  Transform.x[100] = 2.5;
  Transform.y[100] = 0;
  Transform.z[100] = 1;
  race.system(ctx);
  Transform.z[100] = 20;
  race.system(ctx);
  expect(race.progress(1)!.lastGate).toBe(1);
});
