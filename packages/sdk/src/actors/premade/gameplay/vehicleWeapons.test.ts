import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { possess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { WheeledVehicle } from '../framework/WheeledVehicle';
import { AIController } from '../framework/AIController';
import { driveTowards } from '../framework/aiDriving';
import { vehicleStateOf } from '../components/vehicleMovement';
import { respawnPlayer, setRespawnPoint } from '../world/respawnPlayer';
import { vehicleTestGame } from '../framework/vehicleTestHelpers';
import { Rocket, fireRocket, dropOil } from './vehicleWeaponsRecipe';
import { actors } from '../../query';
import { VehicleGripVolume } from './VehicleGripVolume';

it('keeps the compiled recipe identical to the vehicles reference', () => {
  const source = readFileSync(new URL('./vehicleWeaponsRecipe.ts', import.meta.url), 'utf8')
    .split('\n')
    .slice(1)
    .join('\n')
    .replaceAll("from '../../../index'", "from 'gameable'");
  const docs = readFileSync(
    new URL('../../../../../../docs/reference/vehicles.md', import.meta.url),
    'utf8',
  );
  expect(docs).toContain(`\n${source}`);
});
it('the recipe rocket homes, strikes and slows an AI car on real physics; respawn cannot replay it', async () => {
  let car!: ActorHandle, shooter!: ActorHandle;
  const t = await vehicleTestGame(
    {
      init(ctx) {
        shooter = spawnActor(ctx, WheeledVehicle, { position: { x: 1, y: 0.8, z: 0 } });
        car = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 0.8, z: 12 } });
        const ai = spawnActor(ctx, AIController, { position: car.position });
        possess(ctx, ai, car);
        driveTowards(ctx, ai, { x: 0, y: 0, z: 1000 }, { speed: 16 });
      },
    },
    'solo',
    true,
  );
  try {
    for (let i = 0; i < 180; i++) t.tick();
    expect(vehicleStateOf(car)!.speed).toBeGreaterThan(8);
    t.run((ctx) => { fireRocket(ctx, shooter, car); });
    let hits = 0,
      speedAtHit = 0;
    for (let i = 0; i < 150; i++) {
      const out = t.tick();
      if (out.commands.some((c) => c.tag === 'apply-impulse')) {
        hits++;
        speedAtHit = vehicleStateOf(car)!.speed;
        break;
      }
    }
    expect(hits).toBe(1);
    expect(actors.ofClass(Rocket)).toHaveLength(0);
    const out = t.tick();
    expect(vehicleStateOf(car)!.speed).toBeLessThan(speedAtHit * 0.8);
    expect(
      out.commands.filter((c) => c.tag === 'set-vehicle-input').some((c) => c.val.gripScale < 0.4),
    ).toBe(true);
    for (let i = 0; i < 8; i++) t.tick();
    expect(Math.abs(car.rotation.y)).toBeGreaterThan(0.01);
    t.run((ctx) => {
      setRespawnPoint(car.entity, { x: 20, y: 0.8, z: 0 }, 0);
      respawnPlayer(ctx, car.entity);
    });
    for (let i = 0; i < 50; i++) {
      const next = t.tick();
      expect(next.commands.some((c) => c.tag === 'apply-impulse')).toBe(false);
      if (i > 0)
        expect(
          next.commands
            .filter((c) => c.tag === 'set-vehicle-input')
            .every((c) => c.val.gripScale === 1),
        ).toBe(true);
    }
    t.run((ctx) => { dropOil(ctx, car); });
    t.tick();
    expect(actors.ofClass(VehicleGripVolume)).toHaveLength(1);
    const oil = actors.ofClass(VehicleGripVolume)[0];
    expect(oil.position.z).toBeLessThan(car.position.z);
  } finally {
    t.dispose();
  }
}, 60_000);
