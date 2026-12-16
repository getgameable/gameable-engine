import {
  CharacterActor,
  CheckpointVolume,
  MeshActor,
  PlayerController,
  VehicleGripVolume,
  WheeledVehicle,
  actors,
  bindVehicleInput,
  defineGame,
  possess,
  setSeat,
  spawnActor,
  validateLevel,
} from 'gameable';
import settings from '../settings.json';
import data from './level.json';
import { trial, initTrial, stepTrial } from './trial';

// Register the classes before validating the authored level.
void CharacterActor;
void CheckpointVolume;
void MeshActor;
void VehicleGripVolume;
void WheeledVehicle;

export default defineGame({
  features: settings.features,
  world: settings.world,
  assets: ['cube-muted', 'char.p0'],
  level: validateLevel(data),
  actions: { reset: { keys: ['R'], gamepad: [1], touch: 'button:Reset' } },
  init(ctx) {
    const car = actors.named('4x4');
    if (!car) throw new Error('Missing 4x4');
    const controller = spawnActor(ctx, PlayerController, { position: car.position });
    setSeat(controller, 0);
    possess(ctx, controller, car);
    bindVehicleInput(controller, { brake: 'Control' });
    car.state.frozen = true;
    initTrial(ctx, car);
  },
  systems: [stepTrial],
});

// Named export lets headless tests inspect the borrowed circuit state.
export { trial };
