import type { Vec3 } from '../types';

/**
 * View dimensions in the screen point's units.
 *
 * @example const view: Viewport = { width: 800, height: 600 };
 */
export interface Viewport {
  /** Full CSS rectangle; populated by viewport(). */
  unscaled?: { x: number; y: number; width: number; height: number };
  /** Camera drawing rectangle after aspect constraint; populated by viewport(). */
  constrained?: { x: number; y: number; width: number; height: number };
  width: number;
  height: number;
}
/**
 * World ray with a normalised direction; allocate once and reuse.
 *
 * @example const ray: ScreenRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };
 */
export interface ScreenRay {
  origin: Vec3;
  direction: Vec3;
}
/**
 * Screen position and distance along the view axis, in metres.
 *
 * @example const point: ScreenPoint = { x: 0, y: 0, depth: 0, visible: false };
 */
export interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}
/**
 * Caller-owned cursor query result; allocate once and reuse.
 *
 * @example const hit: CursorHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, entity: 0, distance: 0 };
 */
export interface CursorHit {
  point: Vec3;
  normal: Vec3;
  entity: number;
  distance: number;
}
