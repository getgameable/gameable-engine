/** Compose engine rules with the course data; extend these modules for new races. */
import {
  createMatchModule,
  createCheckpointModule,
  createPlacingModule,
  createMatchHudModule,
  createMoverModule,
  createWalkJumpModule,
} from 'gameable';
import {
  MAX_PLAYERS,
  SPAWNS,
  TIMES,
  CHECK_Z,
  CHECKPOINTS,
  CONTACT,
  TOP,
  FALL_Y,
  FINISH_Z,
  FLOORS,
  MOVER_OPTIONS,
  KNOCK,
  PALETTE,
  CAMERA,
  RULES,
  PLAYER_BODY,
} from './course';

export const match = createMatchModule({
  maxPlayers: MAX_PLAYERS,
  history: 8,
  spawns: SPAWNS,
  start: 'all-ready',
  minPlayers: 2,
  soloMinPlayers: 1,
  lateJoin: 'spectate-after-loading',
  spectatorSpawnZ: 3,
  loadingSeconds: TIMES.loading,
  cardSeconds: TIMES.card,
  countdownSeconds: TIMES.countdown,
  limitSeconds: TIMES.limit,
  afterFirstSeconds: TIMES.afterFirst,
  resultsSeconds: TIMES.results,
});
export const checkpoints = createCheckpointModule(match, {
  axis: 'z',
  direction: 'decreasing',
  thresholds: CHECK_Z,
  points: CHECKPOINTS.slice(1),
  spawns: SPAWNS,
  maxAbsX: CONTACT.checkpointWidth,
  minY: TOP,
  fallY: FALL_Y,
  lobbyRespawn: 'seat-start',
  resetKnock: true,
});
export const placing = createPlacingModule(match, {
  axis: 'z',
  direction: 'decreasing',
  at: FINISH_Z,
  maxAbsX: CONTACT.finishWidth,
  minY: TOP,
  maxY: CONTACT.finishMaxY,
  tieBreak: 'seat',
  requiresAllCheckpoints: false,
  freezeFinishers: true,
});
export const movers = createMoverModule(match, {
  floors: FLOORS,
  movers: MOVER_OPTIONS,
  contact: CONTACT,
  knock: KNOCK,
  palette: PALETTE,
});
const characters = Array.from({ length: MAX_PLAYERS }, (_, seat) => `char.p${seat}`);
export const walk = createWalkJumpModule(match, {
  scheme: 'third-person',
  prediction: 'own-body',
  body: PLAYER_BODY,
  camera: { camera: 'thirdPerson', ...CAMERA },
  spawns: SPAWNS,
  characters,
  ...RULES,
});
export const hud = createMatchHudModule(match, { namespace: 'race', secondsStep: 0.1 });
export { characters };
