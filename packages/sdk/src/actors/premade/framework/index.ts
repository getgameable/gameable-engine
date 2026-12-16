/**
 * Possessable character capsule with guest walking and jumping.
 *
 * @example const fighter = spawnActor(ctx, CharacterPawn, { position: { x: 0, y: 1, z: 0 } });
 */
export { CharacterPawn } from './Character';
/**
 * Flying pawn classes.
 *
 * @example spawnActor(ctx, FlyingPawn, { position: { x: 0, y: 0, z: 0 } });
 */
export { FlyingPawn } from './FlyingPawn';
/**
 * Collisionless spectator class.
 *
 * @example const cls = Spectator;
 */
export { Spectator } from './Spectator';
/**
 * AI possession and straight-line movement.
 *
 * @example moveTo(ctx, ai, target);
 */
export {
  AIController,
  defineAIController,
  moveTo,
  stopMovement,
  moveStatus,
  setFocus,
} from './AIController';
/**
 * AI authoring contracts.
 *
 * @example const speed: AIControllerProps['moveSpeed'] = 4;
 */
export type { AIControllerProps, AIControllerSpec } from './aiState';
/**
 * Flying movement component and saved velocity access.
 *
 * @example const movement = flyingMovement();
 */
export { flyingMovement, setMovementWish, pawnVelocity } from '../components/flyingMovement';
/**
 * Match rules and derived mode authoring.
 *
 * @example const mode = GameMode;
 */
export { GameMode, defineGameMode } from './GameMode';
/**
 * Match lifecycle, rules and extension contracts.
 *
 * @example const state: MatchState = 'inProgress';
 */
export type { MatchState, GameModeProps, GameModeHooks, RuleEvent } from './types';
/**
 * Match mirrors.
 *
 * @example const cls = GameState;
 */
export { GameState } from './GameState';
/**
 * Public match mirror properties.
 *
 * @example const elapsed = gameState()?.props.elapsed;
 */
export type { GameStateProps } from './GameState';
/**
 * Player statistics.
 *
 * @example const cls = PlayerState;
 */
export { PlayerState } from './PlayerState';
/**
 * Player statistics properties.
 *
 * @example const props: Partial<PlayerStateProps> = { team: 1 };
 */
export type { PlayerStateProps } from './PlayerState';
/**
 * Seated controller authoring.
 *
 * @example const cls = PlayerController;
 */
export { PlayerController, definePlayerController } from './PlayerController';
/**
 * Live framework lookups.
 *
 * @example const state = playerStateOf(0);
 */
export { gameMode, gameState, matchState, playerStateOf, playerControllerOf } from './data';
/**
 * Match control, respawning and scoring.
 *
 * @example addScore(ctx, 0, 1);
 */
export { startMatch, endMatch, restartPlayer, addScore } from './match';
/**
 * Borrow the match summary for the game's own HUD.
 *
 * @example ctx.hud.set({ match: matchSummary() });
 */
export { matchSummary } from './hud';
/**
 * Public match summary and player row contracts.
 *
 * @example const summary: Readonly<MatchSummary> = matchSummary();
 */
export type { MatchSummary, MatchPlayerSummary } from './hud';
/**
 * Round and phase control plus team helpers for game modes.
 *
 * @example endRound(ctx, mode, 1);
 */
export { endPhase, endRound, setTeam, teamOf, sameTeam, teamScore } from './rules';

/** @deprecated use FlyingPawn */
export { FlyingPawn as DefaultPawn } from './FlyingPawn';

/** @deprecated use Spectator */
export { Spectator as SpectatorPawn } from './Spectator';

/** @deprecated use flyingMovement */
export { flyingMovement as floatingPawnMovement } from '../components/flyingMovement';

/**
 * Four-wheel arcade pawn with an owned chase camera.
 *
 * @example spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 1, z: 0 } });
 */
export { WheeledVehicle } from './WheeledVehicle';
/**
 * Vehicle pawn visual and handling props.
 *
 * @example const props: WheeledVehicleProps = { handling: 'drift' };
 */
export type { WheeledVehicleProps } from './WheeledVehicle';
/**
 * Collect vehicle input before pawn steps.
 *
 * @example bindVehicleInput(controller, { brake: 'Control' });
 */
export { bindVehicleInput } from './vehicleControls';
/**
 * Vehicle controller key overrides.
 *
 * @example const bindings: VehicleBindings = { brake: 'Control' };
 */
export type { VehicleBindings } from './vehicleControls';

/**
 * Vehicle drive requests for possessed AI cars.
 *
 * @example driveTowards(ctx, ai, target, { speed: 12 });
 */
export { driveTowards, followRacingLine, chaseVehicle, stopDriving } from './aiDriving';
/**
 * Pure allocation-free vehicle pursuit policy.
 *
 * @example computeDrive(state, target, null, settings, input);
 */
export { computeDrive, defaultDriveTuning } from './drivingPolicy';
/**
 * AI drive tuning and borrowed chassis state.
 *
 * @example const tuning: Partial<DriveTuning> = { maxSpeed: 20 };
 */
export type { DriveTuning, DriveSettings, DriveState } from './drivingPolicy';
/**
 * Serializable AI drive request options.
 *
 * @example const options: RacingLineOptions = { speed: 15, lateralOffset: 1 };
 */
export type { DriveOptions, RacingLineOptions, ChaseOptions, DriveRequest } from './aiDriveState';

import './preset';
