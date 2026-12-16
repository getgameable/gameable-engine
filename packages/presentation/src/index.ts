/**
 * Validate engine-owned presentation settings before creating host resources.
 *
 * @example
 * import { parseSettings } from 'gameable/presentation';
 * console.log(parseSettings({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 }).maxPlayers);
 */
export { parseSettings, assertDefinitionSettings, definitionSettings } from './settings.js';
/**
 * Portable host settings and match transport data contracts.
 *
 * @example
 * import type { ReadyRequest } from 'gameable/presentation';
 * const ready: ReadyRequest = null;
 * console.log(ready);
 */
export type {
  PlayerSettings,
  GameplaySettings,
  UISettings,
  SceneSettings,
  PresentationModule,
} from './settings.js';
/**
 * Authority-produced match HUD and existing ready/loaded/freeze wire payloads.
 *
 * @example
 * import type { LoadedRequest } from 'gameable/presentation';
 * const loaded: LoadedRequest = { round: 1 };
 * console.log(loaded.round);
 */
export type {
  MatchPhase,
  MatchSeat,
  MatchCue,
  MatchModel,
  ReadyRequest,
  LoadedRequest,
  FreezeMessage,
} from './models.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { createMatchModel } from 'gameable/presentation';
 * console.log(typeof createMatchModel);
 */
export { createMatchModel, matchView } from './matchModel.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { createMatchHud } from 'gameable/presentation';
 * console.log(typeof createMatchHud);
 */
export { createMatchHud, type MatchHudDrawing, type MatchHudView } from './matchHud.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { controlsModel } from 'gameable/presentation';
 * console.log(typeof controlsModel);
 */
export { controlsModel } from './controlsModel.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { createControls } from 'gameable/presentation';
 * console.log(typeof createControls);
 */
export { createControls, type ControlsDrawing, type ControlsView } from './controls.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { createCuesModel } from 'gameable/presentation';
 * console.log(typeof createCuesModel);
 */
export { createCuesModel } from './cuesModel.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { createCues } from 'gameable/presentation';
 * console.log(typeof createCues);
 */
export { createCues } from './cues.js';

/**
 * Common replaceable match presentation and lifecycle helpers.
 *
 * @example
 * import { createSessionLifetime } from 'gameable/presentation';
 * console.log(typeof createSessionLifetime);
 */
export { createSessionLifetime } from './sessionLifetime.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { createSession } from 'gameable/presentation';
 * console.log(typeof createSession);
 */
export { createSession, runSessions } from './session.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { roomCode } from 'gameable/presentation';
 * console.log(typeof roomCode);
 */
export { roomCode, directStart } from './startModel.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { createStartMenu } from 'gameable/presentation';
 * console.log(typeof createStartMenu);
 */
export { createStartMenu, type StartMenuDrawing, type StartMenuHooks } from './startMenu.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { roomsModel } from 'gameable/presentation';
 * console.log(typeof roomsModel);
 */
export { roomsModel } from './roomsModel.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { createRoomsScreen } from 'gameable/presentation';
 * console.log(typeof createRoomsScreen);
 */
export {
  createRoomsScreen,
  type RoomsDrawing,
  type RoomsRow,
  type RoomsState,
} from './roomsScreen.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { characterSelection } from 'gameable/presentation';
 * console.log(typeof characterSelection);
 */
export {
  characterSelection,
  characterPanel,
  characterName,
  canChangeCharacter,
} from './characterModel.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { openCharacterScreen } from 'gameable/presentation';
 * console.log(typeof openCharacterScreen);
 */
export { openCharacterScreen } from './characterScreen.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { connectionModel } from 'gameable/presentation';
 * console.log(typeof connectionModel);
 */
export { connectionModel, errorModel, errorView } from './connectionModel.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { createConnectionScreen, createErrorScreen } from 'gameable/presentation';
 * console.log(typeof createConnectionScreen);
 */
export { createConnectionScreen, createErrorScreen } from './connectionScreen.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { loadingModel } from 'gameable/presentation';
 * console.log(typeof loadingModel);
 */
export { loadingModel } from './loadingModel.js';

/**
 * Common menu and session presentation, with replaceable drawing.
 *
 * @example
 * import { createLoadingScreen } from 'gameable/presentation';
 * console.log(typeof createLoadingScreen);
 */
export { createLoadingScreen, type LoadingDrawing, type LoadingView } from './loadingScreen.js';

/**
 * Session intent selected before engine boot.
 *
 * @example
 * import type { StartIntent } from 'gameable/presentation';
 * const intent: StartIntent = { kind: 'solo' };
 * console.log(intent.kind);
 */
export type { StartIntent } from './startModel.js';

/**
 * Loading stages retain their source, outcome and optional byte progress.
 *
 * @example
 * import type { LoadingModel } from 'gameable/presentation';
 * const state: LoadingModel = { source: 'engine', stage: 'Starting', ready: false, failed: false };
 * console.log(state.source);
 */
export type { LoadingModel } from './loadingModel.js';

/**
 * Replaceable engine-owned course presentation.
 *
 * @example
 * import { installCourseScene } from 'gameable/presentation';
 * console.log(typeof installCourseScene);
 */
export { installCourseScene } from './courseScene.js';

/**
 * Replaceable engine-owned course presentation.
 *
 * @example
 * import { installPlayerVisuals } from 'gameable/presentation';
 * console.log(typeof installPlayerVisuals);
 */
export { installPlayerVisuals } from './playerVisuals.js';

/**
 * The racing kit's screens (from Roadkill): a home screen of pairs of words and a rider
 * select of tall panels, each on the game's own markup and stylesheet.
 */
export { HomeMenu } from './homeMenu.js';
export type { HomeHooks, HomeMenuElements, HomePair } from './homeMenu.js';
export { PanelSelect } from './panelSelect.js';
export type { PanelHooks, PanelRider, PanelSelectElements } from './panelSelect.js';
export { RaceMap } from './raceMap.js';
export type { MapContext, MapMark, MapPath } from './raceMap.js';
export { Feed } from './feed.js';
export type { FeedLine } from './feed.js';
