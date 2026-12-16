import {
  AIController,
  BlockingVolume,
  CheckpointVolume,
  LevelSettings,
  PlayerController,
  PlayerStart,
  WheeledVehicle,
  actors,
  bindVehicleInput,
  chaseVehicle,
  createCircuitRace,
  defineActor,
  defineGame,
  followRacingLine,
  loadLevel,
  possess,
  box,
  scene,
  setSeat,
  spawnActor,
  spline,
  stopDriving,
} from 'gameable';
import type { ActorHandle, GameContext, LevelFile } from 'gameable';
import level from './level.json';

// Composition only: the actor adds no tick, steering, physics or race behavior.
const points = level.actors[0].props!.points as [number, number, number][];
defineActor('SliceRacingLine', {
  props: { points },
  components: { root: scene(), line: spline(points, { closed: true }) },
});
// A road composed of the SDK's primitive and named collision policy.
defineActor('SliceRoad', {
  components: { root: box([48, 1, 48], { body: 'static', collision: 'BlockAll' }) },
});
// Register level-placeable premade classes even with import tree shaking.
void [BlockingVolume, CheckpointVolume, PlayerStart, LevelSettings];
export const line = { actor: 'track', component: 'line' };

export function createRaceGame(humans = 1) {
  const race = createCircuitRace({
    id: 'slice',
    laps: 3,
    maxRacers: 6,
    racerRadius: 2,
    gates: ['gate0', 'gate1', 'gate2', 'gate3'],
    line,
  });
  const cars: ActorHandle[] = [];
  const brains: ActorHandle[] = [];
  const controllers: ActorHandle[] = [];
  let track!: ActorHandle;
  let police!: ActorHandle;
  let policeBrain!: ActorHandle;
  let context!: GameContext;
  const definition = defineGame({
    world: { maxEntities: 256 },
    features: { multiplayer: { maxPlayers: 2, predict: false } },
    init(ctx) {
      context = ctx;
      track = loadLevel(ctx, level as unknown as LevelFile).named.track;
      race.init(ctx);
      for (let seat = 0; seat < humans; seat++) {
        const start = actors.named(`start${String(seat)}`)!;
        const car = spawnActor(ctx, WheeledVehicle, {
          name: `human${String(seat)}`,
          position: start.position,
          props: { handling: 'grippy' },
        });
        const controller = spawnActor(ctx, PlayerController, { position: start.position });
        setSeat(controller, seat);
        possess(ctx, controller, car);
        bindVehicleInput(controller, { brake: 'Control' });
        cars.push(car);
        controllers.push(controller);
        race.register(ctx, { racer: seat + 1, seat, entity: car.entity });
      }
      for (let i = 0; i < 4; i++) {
        const angle = -0.4 - i * 0.25;
        const car = spawnActor(ctx, WheeledVehicle, {
          name: `rival${String(i)}`,
          position: { x: 30 * Math.cos(angle), y: 0.8, z: 30 * Math.sin(angle) },
          yaw: (-angle * 180) / Math.PI,
          props: { handling: 'grippy' },
        });
        const brain = spawnActor(ctx, AIController, { position: car.position });
        possess(ctx, brain, car);
        followRacingLine(ctx, brain, line, {
          speed: 8.5 + i * 1.5,
          cornerSpeed: 6,
          lateralOffset: (i - 1.5) * 0.6,
        });
        cars.push(car);
        brains.push(brain);
        race.register(ctx, { racer: 10 + i, seat: null, entity: car.entity });
      }
      police = spawnActor(ctx, WheeledVehicle, {
        name: 'police',
        position: { x: 35, y: 0.8, z: -15 },
        props: { handling: 'grippy' },
      });
      policeBrain = spawnActor(ctx, AIController, { position: police.position });
      possess(ctx, policeBrain, police);
      chaseVehicle(ctx, policeBrain, cars[0], {
        speed: 24,
        leadTime: 0.3,
        maxLead: 6,
        ramDistance: 8,
        ramCooldown: 4,
      });
    },
    systems: [
      (ctx) => {
        // Seat slots become available only on join, after level initialization.
        for (let seat = 0; seat < humans; seat++) {
          const player = ctx.players.get(seat);
          if (ctx.net.role === 'authority' && player && player.entity !== cars[seat].entity)
            player.possess(cars[seat].entity);
        }
        race.system(ctx);
        for (let i = 0; i < brains.length; i++)
          if (race.progress(10 + i)?.status === 'finished') stopDriving(ctx, brains[i]);
      },
    ],
  });
  return {
    definition,
    race,
    cars,
    brains,
    controllers,
    get track() {
      return track;
    },
    get police() {
      return police;
    },
    get policeBrain() {
      return policeBrain;
    },
    get ctx() {
      return context;
    },
  };
}
