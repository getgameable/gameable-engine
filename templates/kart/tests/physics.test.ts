/** No renderer: the production headless loop and Jolt actually drive the five bots. */
import { expect, it } from 'vitest';
import { createHeadlessEngine } from 'gameable/core/headless';
import { physics } from 'gameable/physics';
import {
  createDirectSandbox,
  createGameSlot,
  createServerAdapter,
  createServerHost,
  createServerLoop,
} from 'gameable/host/server';
import { createInputState } from 'gameable/test';
import game from '../src/game';
import assets from '../src/assets.json';
import { brains, cars, race, run } from '../src/state';

it('five seeded AI karts follow TargetPoints and finish three laps on real Jolt forces', async () => {
  const input = createInputState(),
    slot = createGameSlot();
  const engine = await createHeadlessEngine({
    manifest: assets,
    modules: [physics(), slot.module],
  });
  const adapter = createServerAdapter(engine.get('physics'));
  const host = createServerHost(engine.get('physics'), engine.assets, adapter, { seed: 7 });
  const sandbox = createDirectSandbox({ mode: 'direct', game, host });
  try {
    await slot.attach(
      createServerLoop(
        engine,
        sandbox,
        adapter,
        { players: () => [], snapshotFor: () => input },
        { seed: 7, singlePlayer: true },
      ),
      engine.ctx,
    );
    adapter.events.push({ tag: 'start', val: { reason: 'playtest' } });
    engine.step(0);
    let ticks = 0;
    while (
      ticks++ < 10980 &&
      (run.phase !== 'racing' ||
        race.standings.filter((r) => r.racer > 1 && r.status === 'finished').length < 5)
    ) {
      engine.step((ticks * 1000) / 60);
      if (run.phase === 'results') break;
    }
    expect(sandbox.dead).toBe(false);
    expect(brains).toHaveLength(5);
    const diagnostic = JSON.stringify(
      race.standings.map((r) => ({
        racer: r.racer,
        lap: r.completedLaps,
        gate: r.nextGate,
        status: r.status,
        x: cars[r.racer - 1].position.x,
        z: cars[r.racer - 1].position.z,
        brain: r.racer > 1 ? brains[r.racer - 2].state.aiMovement : null,
      })),
    );
    expect(
      race.standings
        .filter((r) => r.racer > 1)
        .map((r) => ({ laps: r.completedLaps, status: r.status })),
      diagnostic,
    ).toEqual(Array.from({ length: 5 }, () => ({ laps: 3, status: 'finished' })));
  } finally {
    await engine.dispose();
  }
}, 120000);
