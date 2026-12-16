import type { GameContext } from '../../defineGame';
import type { Vec3 } from '../../types';

/**
 * JSON camera pose; save this object and restore it with Object.assign(rig.state, saved).
 *
 * @example const state: TopDownCameraState = createTopDownCamera().state;
 */
export interface TopDownCameraState {
  /** Ground point to look at. */
  focus: Vec3;
  /** Radians about +Y; zero puts the eye on the +Z side. */
  yaw: number;
  /** Radians below the horizon, in (0, PI/2]. */
  pitch: number;
  /** Metres from focus to eye. */
  distance: number;
  /** Vertical field of view, degrees. */
  fovYDeg: number;
}

/**
 * Controls and limits for a perspective top-down rig.
 *
 * @example const options: TopDownCameraOptions = { distance: 20, edgePan: true };
 */
export interface TopDownCameraOptions {
  /** Tilt below the horizon, radians; default 55 degrees. */
  pitch?: number;
  /** Initial boom length, metres; default 14. */
  distance?: number;
  /** Minimum boom length, metres; default 6. */
  minDistance?: number;
  /** Maximum boom length, metres; default 40. */
  maxDistance?: number;
  /** Vertical field of view, degrees; default 45. */
  fovYDeg?: number;
  /** Metres/second at distance 10, scaled by distance; default 10. */
  panSpeed?: number;
  /** Enable viewport edge panning; default false. */
  edgePan?: boolean;
  /** Edge band width in pixels; default 24. */
  edgeMarginPx?: number;
  /** Q/E rotation speed in radians/second; default PI/2. */
  rotateStep?: number;
  /** Fractional wheel zoom per line/notch; default 0.1. */
  zoomStep?: number;
  /** Focus limits in world x/z. */
  bounds?: { min: [number, number]; max: [number, number] };
  /** Pan keys (arrows also work with defaults), and rotation keys. */
  keys?: {
    up?: string;
    down?: string;
    left?: string;
    right?: string;
    rotateLeft?: string;
    rotateRight?: string;
  };
}

/**
 * A deterministic camera rig. Do not also declare player.camera in defineGame.
 *
 * @example const rig: TopDownCamera = createTopDownCamera(); rig.pan(2, 0);
 */
export interface TopDownCamera {
  /** Plain JSON pose, including saved follow bookkeeping. */
  readonly state: TopDownCameraState;
  /** Read controls, clamp, and write the frame camera; call once per tick. */
  update(ctx: GameContext, dt: number): void;
  /** Jump to a world point and stop following. */
  focusOn(point: Vec3): void;
  /** Track a Transform; zero stops. Pan input breaks follow. */
  follow(entity: number): void;
  /** Camera-relative metres; +dx is right, +dz is forward. */
  pan(dx: number, dz: number): void;
  /** Add radians about +Y. */
  rotate(dYaw: number): void;
  /** Multiply distance by a positive factor, clamped to limits. */
  zoom(factor: number): void;
}
