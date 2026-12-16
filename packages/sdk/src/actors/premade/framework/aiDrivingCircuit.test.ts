import { afterEach, expect, it } from 'vitest';
import { createCircuitRace } from '../../../gameplay/circuitRace';
import { yawRotation } from '../../../facing';
import { spawnActor } from '../../spawn';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { possess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { spline } from '../components/spline';
import { CheckpointVolume } from '../gameplay/checkpointVolume';
import { AIController } from './AIController';
import { driveTowards, followRacingLine, stopDriving } from './aiDriving';
import { WheeledVehicle } from './WheeledVehicle';
import { vehicleTestGame } from './vehicleTestHelpers';
import '../components/view';

const route: [number, number, number][] = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * Math.PI) / 8;
  return [30 * Math.cos(angle), 0, 30 * Math.sin(angle)];
});
const Track = defineActor('AICircuitTrack', {
  components: {
    root: scene(),
    line: spline(route, { closed: true }),
  },
});
function heading(angle: number) {
  const q = yawRotation(angle);
  return { x: q[0], y: q[1], z: q[2], w: q[3] };
}
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});
it('four AI rivals complete two laps through lap-mode gates on real host arcade car physics', async () => {
  const brains: ActorHandle[] = [];
  const race = createCircuitRace({
    id: 'ai-circuit',
    laps: 2,
    maxRacers: 4,
    gates: ['ai-gate0', 'ai-gate1', 'ai-gate2', 'ai-gate3'],
    line: { actor: 'ai-track', component: 'line' },
  });
  const t = await vehicleTestGame({
    init(ctx) {
      spawnActor(ctx, Track, { position: { x: 0, y: 0, z: 0 }, name: 'ai-track' });
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        spawnActor(ctx, CheckpointVolume, {
          name: `ai-gate${String(i)}`,
          position: { x: 30 * Math.cos(angle), y: 1, z: 30 * Math.sin(angle) },
          rotation: heading(-angle),
          scale: [8, 3, 1],
          props: { mode: 'lap', raceId: 'ai-circuit', order: i },
        });
      }
      race.init(ctx);
      for (let i = 0; i < 4; i++) {
        const angle = -i * 0.2;
        const pawn = spawnActor(ctx, WheeledVehicle, {
          position: { x: 30 * Math.cos(angle), y: 0.8, z: 30 * Math.sin(angle) },
          rotation: heading(-angle),
          props: { handling: 'grippy' },
        });
        const ai = spawnActor(ctx, AIController, { position: { x: 0, y: 0, z: 0 } });
        possess(ctx, ai, pawn);
        brains.push(ai);
        followRacingLine(
          ctx,
          ai,
          { actor: 'ai-track', component: 'line' },
          {
            speed: 10 + i * 0.15,
            lateralOffset: (i - 1.5) * 0.6,
            cornerSpeed: 6,
          },
        );
        race.register(ctx, { racer: i + 1, seat: null, entity: pawn.entity });
      }
    },
    systems: [
      (ctx) => {
        race.system(ctx);
        for (let i = 0; i < 4; i++)
          if (race.progress(i + 1)?.status === 'finished') stopDriving(ctx, brains[i]);
      },
    ],
  });
  dispose = t.dispose;
  // Fixed seed from fixture, dt=1/60; at most 100 simulation seconds.
  let ticks = 0;
  while (ticks++ < 6000 && race.standings.some((p) => p.status !== 'finished')) t.tick();
  expect(race.standings.map((p) => ({ laps: p.completedLaps, status: p.status }))).toEqual(
    Array.from({ length: 4 }, () => ({ laps: 2, status: 'finished' })),
  );
  expect(new Set(race.standings.map((p) => p.finishPlace)).size).toBe(4);
}, 30000);

it('brakes and arrives at a point using only real host car forces', async () => {
  let pawn!: ActorHandle, ai!: ActorHandle;
  const t = await vehicleTestGame({
    init(ctx) {
      pawn = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 0.8, z: 0 } });
      ai = spawnActor(ctx, AIController, { position: { x: 0, y: 0, z: 0 } });
      possess(ctx, ai, pawn);
      driveTowards(ctx, ai, { x: 0, y: 0, z: 25 }, { speed: 12, acceptanceRadius: 1 });
    },
  });
  dispose = t.dispose;
  for (let i = 0; i < 900; i++) t.tick();
  expect(ai.state.aiMovement).toMatchObject({ moving: false, drive: null });
  expect(pawn.position.z).toBeGreaterThanOrEqual(24);
  expect(pawn.position.z).toBeLessThan(26);
});
