/** Mint Circuit: edit tables for tuning, level.json for the course. */
import {
  CheckpointVolume,
  MeshActor,
  TargetPoint,
  TriggerBox,
  VehicleGripVolume,
  defineGame,
  spawnActor,
  validateLevel,
} from 'gameable';
import cast from './cast.json';
import data from './level.json';
import { setupGrid, seatDrivers } from './grid';
import { driving } from './driving';
import { publishHud } from './hud';
import { ItemBox } from './items';
import { KartMode } from './mode';
import { race, run } from './state';
import { PHYSICS_OPTIONS } from './physicsOptions';

void CheckpointVolume;
void MeshActor;
void TargetPoint;
void TriggerBox;
void VehicleGripVolume;
void ItemBox;
export { PHYSICS_OPTIONS } from './physicsOptions';

export default defineGame({
  features: { characters: true },
  world: { gravity: PHYSICS_OPTIONS.gravity[1], maxEntities: 256 },
  assets: cast.drivers.map((driver) => driver.asset),
  level: validateLevel(data),
  init(ctx) {
    run.phase = 'waiting';
    run.countdown = 3;
    setupGrid(ctx);
    spawnActor(ctx, KartMode, { position: { x: 0, y: 0, z: 0 } });
  },
  systems: [
    (ctx) => {
      if (run.phase === 'racing') race.system(ctx);
    },
    driving,
    seatDrivers,
    publishHud,
  ],
});
