import {
  defineGame,
  createMatchModule,
  createCheckpointModule,
  createPlacingModule,
  createMoverModule,
  createWalkJumpModule,
  createMatchHudModule,
  type MatchModuleOptions,
  type CheckpointModuleOptions,
  type PlacingModuleOptions,
  type MoverModuleOptions,
  type WalkJumpModuleOptions,
} from 'gameable';
import settings from '../settings.json';

const g = settings.gameplay;
const match = createMatchModule({
  ...g.match,
  spawns: g.spawns,
  maxPlayers: settings.maxPlayers,
  history: 8,
} as MatchModuleOptions);
const checkpoints = createCheckpointModule(match, {
  ...g.checkpoints,
  spawns: g.spawns,
} as CheckpointModuleOptions);
const placing = createPlacingModule(match, g.placing as PlacingModuleOptions);
const movers = createMoverModule(match, {
  floors: g.floors,
  movers: g.movers,
  contact: g.contact,
  knock: g.knock,
  palette: settings.scene.palette,
} as MoverModuleOptions);
const walk = createWalkJumpModule(match, {
  ...g.walk,
  camera: settings.player,
  spawns: g.spawns,
  characters: g.characters,
} as WalkJumpModuleOptions);
const hud = createMatchHudModule(match, { namespace: 'race', secondsStep: 0.1 });

export default defineGame({
  features: settings.features,
  assets: g.characters,
  world: settings.world,
  player: walk.player,
  spawns: movers.spawns,
  rules: {
    gameplay: g,
    ...g.walk,
    cameraDistance: settings.player.distance,
    cameraHeight: settings.player.height,
  },
  init(ctx) {
    match.init(ctx);
    checkpoints.init(ctx);
    placing.init(ctx);
    movers.init(ctx);
    walk.init(ctx);
    hud.init(ctx);
  },
  systems: [
    { run: placing.system, on: 'authority' },
    { run: match.system, on: 'authority' },
    { run: checkpoints.system, on: 'authority' },
    { run: movers.system, on: 'authority' },
    { run: walk.system, on: 'both' },
    { run: hud.system, on: 'authority' },
  ],
});
