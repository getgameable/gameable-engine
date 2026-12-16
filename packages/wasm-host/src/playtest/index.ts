/**
 * Playtests in the page (`gameable/host`): record a person playing, learn to
 * play from it in the browser, let the agent play, and report where players
 * die and get stuck.
 *
 * The page's host loop makes a {@link PlaytestController} for itself and
 * publishes it as `window.__gameable.playtest`; games tell it what only they
 * know through the SDK's `playtest` facade (`playtest.death('lava')`).
 *
 * @example
 * ```ts
 * import { playtestOf } from 'gameable/host';
 *
 * const playtest = playtestOf();
 * playtest?.record();
 * ```
 */
export { foldInput, InputWriter, moveClass, moveX, moveY, turnClass } from './actions';
export type { PlaytestInput } from './actions';
export { assess } from './assess';
export type {
  Assessment,
  Difficulty,
  JumpCheck,
  LevelAssessment,
  PlayedRun,
  Player,
} from './assess';
export { AutoEvents, ENDS_LIFE } from './events';
export { apex, carry, jumpSpeedFor, MoveStats } from './jumps';
export type { Movement } from './jumps';
export type { PlaytestEvent } from './events';
export { CELL, LevelMap, MAP_SIDE } from './levelmap';
export type { MapPoint } from './levelmap';
export { Observer } from './observe';
export type { Goal, Heading, RayWorld, Start, Waypoint } from './observe';
export { createPlaytest, PlaytestController } from './playtest';
export type {
  AgentOptions,
  PlaytestHost,
  PlaytestMode,
  PlaytestNotice,
  PlannedJump,
  PlaytestStatus,
  PracticeOptions,
  PracticeResult,
  PracticeRound,
  RunOptions,
  RunResult,
} from './playtest';
export { advantageWeights, REWARD, stepRewards } from './practice';
export { Route, STEP } from './route';
export type { Reach, RouteGap } from './route';
export { RoutePilot } from './pilot';
export { Policy, Rng } from './policy';
export type { PolicyJson } from './policy';
export {
  ACTION_SIZE,
  HEAD,
  HEADS,
  LOGITS,
  OBS,
  OBS_SIZE,
  OBS_VERSION,
  HEIGHT_COLS,
  HEIGHT_ROWS,
  heightCell,
  RAY_COUNT,
  RAY_HEIGHTS,
} from './schema';
export type { Head } from './schema';
export { summarise, summariseAll } from './summary';
export type { GoalStretch, Hotspot, Pace, PlaytestSummary, RunEvents } from './summary';
export { decodeTrace, encodeTrace, gunzip, gzip, TraceRecorder } from './trace';
export type { Trace, TraceHeader, TraceKind } from './trace';
export { BODY_STRIDE, GROUND, PlayerTracker } from './track';
export type { PlayerState } from './track';
export {
  buildDataset,
  mirrorAction,
  mirrorObs,
  Trainer,
  trainBehaviourCloning,
  trainDataset,
} from './train';
export type { Dataset, TrainOptions, TrainProgress, TrainResult } from './train';
export { playtestOf, publishPlaytest } from './page';
