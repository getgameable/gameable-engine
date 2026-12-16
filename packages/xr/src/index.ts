/**
 * `gameable/xr` — headsets and phones' camera views, one shared part any game switches on.
 *
 * A game registers the module, says which views it offers and where its content stands, and the module shows
 * "Enter VR" on a headset and "View in your room" on a phone that can, runs the session, lets the headset track
 * the head, puts the controllers onto the game's existing input, places the scene on a real floor or table on a
 * phone, and shows the test readout. The scene itself never moves: the camera gets a parent, the rig.
 *
 * Boot order on a device: ask the browser ({@link detectXrSupport}), pick the backend ({@link pickXrBackend}: the
 * WebGL path on every Quest and Android phone today), `createEngine({ xr: true, renderer: { backend } })`.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { detectXrSupport, pickXrBackend, xr } from 'gameable/xr';
 *
 * const support = await detectXrSupport();
 * const engine = await createEngine({
 *   canvas,
 *   xr: true,
 *   renderer: { backend: pickXrBackend(support) },
 *   modules: [xr({ support, views: { vr: ['lifeSize', 'tabletop'], ar: ['lifeSize'] } })],
 * });
 * engine.start();
 * ```
 */

export { xr } from './module.js';
export { TURN_RATE } from './module.js';
export { lightFactorsFor, xrLights } from './lights.js';
export type {
  FollowView,
  SpeedResult,
  SpeedStep,
  XrEvents,
  XrFollow,
  XrMode,
  XrModule,
  XrOptions,
  XrService,
} from './module.js';

export {
  canEnter,
  detectXrSupport,
  deviceKind,
  framebufferScaleFor,
  pickXrBackend,
  viewsByDevice,
} from './support.js';
export type { XrDeviceKind, XrNavigatorLike, XrSupport } from './support.js';

export {
  applyGesture,
  fingers,
  followRig,
  headsetTarget,
  placedTarget,
  rigFor,
  SHOULDER_DEFAULTS,
  shoulderPoint,
  VIEW_DEFAULTS,
  VIEW_WORDS,
  XR_VIEWS,
  yawOf,
} from './views.js';
export type {
  ContentFrame,
  RealTarget,
  RigPose,
  ShoulderNumbers,
  Vec3,
  ViewNumbers,
  XrView,
} from './views.js';

export {
  ARRIVED,
  CATCH_UP_RATE,
  catchUp,
  COMFORT_DEFAULTS,
  createFollowState,
  DEAD_ZONE,
  narrowStep,
  SMOOTH_TURN_RATE,
  SNAP_NARROW_SECONDS,
  YAW_DEAD_ZONE,
  yawDelta,
} from './comfort.js';
export type { ComfortOptions, FollowState } from './comfort.js';
export { createNarrow } from './narrow.js';
export type { XrNarrow } from './narrow.js';

export { FLOOR_REACH, rayFloorHit, rayNearStanding, tapAction } from './floor.js';
export type { TapAction, TapFacts } from './floor.js';

export {
  clickCanvas,
  createKeyPresser,
  SNAP_FLICK,
  SNAP_REARM,
  SNAP_STEP,
  smoothTurn,
  snapTurn,
  STICK_THRESHOLD,
  stickKeys,
} from './controls.js';
export type { SnapTurn, StickKeys } from './controls.js';

export { countPoints, createReadout, readoutWords } from './readout.js';
export { createPanel, PANEL_BUTTON, PANEL_FOLLOW, PANEL_HANDLE, PANEL_PLACE } from './panel.js';
export type { PanelAngles, PanelButton, XrPanel } from './panel.js';
export { createLevers, LEVER_WORDS, shownWord, SHOWN_WORDS } from './levers.js';
export type { LeverId, XrLeverHooks, XrLevers } from './levers.js';
export { createTelemetry } from './telemetry.js';
export type { XrTelemetry, XrTelemetryOptions, XrTelemetrySources } from './telemetry.js';
export type { XrReadout, XrStats } from './readout.js';

export { buttonRow, pillButton, XR_WORDS } from './buttons.js';
export type { XrWords } from './buttons.js';

import type { XrService } from './module.js';

/*
 * Merge the xr service into the engine's typed service table, so `engine.get('xr')` is an `XrService` with no
 * cast at the call site.
 */
declare module '@gameable/core' {
  interface EngineServices {
    /** The headset and camera-view service, published by the `'xr'` module. */
    xr: XrService;
  }
}

/**
 * Package identity marker for `gameable/xr`.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/xr';
 *
 * console.log(PACKAGE); // 'gameable/xr'
 * ```
 */
export const PACKAGE = '@gameable/xr' as const;

export { teleportArc, teleportValid } from './teleport.js';
export type { TeleportFloor } from './teleport.js';
export { createGrabTracker } from './grab.js';
export { createRoomControls } from './roomControls.js';
export type { RoomControlsOptions } from './roomControls.js';
