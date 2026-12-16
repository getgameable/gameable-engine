/**
 * `gameable/screens`: the screen kit. A fighting game's loading screen, its
 * choose-your-fighter screen, the versus screen before a fight, the HUD, the
 * touch controls, the controllers and the pause screen, as named slots the
 * kit fills and drives. A page game writes its own markup and CSS and names
 * the slots (`data-screen="select"`, `data-slot="p1-health"`); a script game
 * writes nothing and gets the kit's default markup, styled by a small theme.
 */
export { createScreens, SCREENS_KEYS } from './screens';
export type {
  FullScreen,
  PadNoteWords,
  Screens,
  ScreensEvents,
  ScreensKeys,
  ScreensOptions,
  SelectKeyMap,
} from './screens';
export { screensEvents, screensHud } from './hudRenderer';
export type { ScreensModel } from './hudRenderer';
export { bindSlots, cloneSlots } from './slots';
export type { Bound } from './slots';
export { findOrMakeScreen } from './defaults';
export type { ScreenName } from './defaults';
export { applyTheme, DEFAULT_CSS, ensureDefaultCss, resolveScreensTheme } from './theme';
export type { FullTheme, ScreensTheme } from './theme';
export { createFigures, FIGURE_LIMIT, figureKeys, VERSUS_MIN_MS, versusDone } from './figures';
export type { Figure, Figures, LoadFigure } from './figures';
export { createPictureFigure } from './pictures';
export type { Facing, FigureOf, FigureView, Pictures, PicturesOf, Place } from './pictures';
export { createLoadingScreen } from './loading';
export type { LoadingMode, LoadingModel, LoadingScreen } from './loading';
export { createSelectScreen } from './select';
export type {
  PickHow,
  RosterEntry,
  SelectEvents,
  SelectModel,
  SelectOptions,
  SelectScreen,
  SelectTags,
  Tape,
} from './select';
export { createVersusScreen, VERSUS_WORDS } from './versus';
export type { VersusOptions, VersusScreen, VersusWords } from './versus';
export { createHud, HUD_TIMES, HUD_WORDS } from './hud';
export type { HudModel, HudScreen, HudSide, HudTimes, HudWords } from './hud';
export { createTouchControls } from './touch';
export type { TouchButton, TouchControls, TouchOptions, TouchState } from './touch';
export { createPads } from './pads';
export type { PadNavigator, PadRead, Pads, PadStep } from './pads';
export { createKeys } from './keys';
export type { Keys } from './keys';
export { createPauseScreen, keyCapsHtml } from './pause';
export type { KeyCap, PauseModel, PauseRow, PauseScreen } from './pause';

/**
 * Package identity marker for `gameable/screens`.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/screens';
 *
 * console.log(PACKAGE); // '@gameable/screens'
 * ```
 */
export const PACKAGE = '@gameable/screens' as const;
