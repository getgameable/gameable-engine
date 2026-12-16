import type { CameraColorSettings } from './postProcess';
import type { Vec3, Quat } from '../types';

/**
 * Explicit camera eye pose; angles are radians, FOV is vertical degrees.
 *
 * @example const view: CameraPOV = { position: { x: 0, y: 2, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, fovYDeg: 60 };
 */
export interface CameraPOV {
  position: Vec3;
  rotation: Quat;
  fovYDeg: number;
}
/**
 * View transition curve.
 *
 * @example const curve: ViewTargetBlendFunction = 'easeInOut';
 */
export type ViewTargetBlendFunction =
  'linear' | 'cubic' | 'easeIn' | 'easeOut' | 'easeInOut' | 'preBlended';
/**
 * Transition options; zero time cuts immediately.
 *
 * @example const params: ViewTargetTransitionParams = { blendTime: 1, lockOutgoing: true };
 */
export interface ViewTargetTransitionParams {
  blendTime?: number;
  blendFunction?: ViewTargetBlendFunction;
  blendExp?: number;
  lockOutgoing?: boolean;
}
/**
 * Procedural, seeded positional/FOV shake. Rotation amplitude is in radians.
 *
 * @example const shake: CameraShakeOptions = { amplitude: 0.1, frequency: 8, duration: 0.5 };
 */
export interface CameraShakeOptions {
  amplitude: number;
  rotationAmplitude?: number;
  fovAmplitude?: number;
  frequency?: number;
  duration?: number;
  blendIn?: number;
  blendOut?: number;
  name?: string;
}
/**
 * Ordered camera callback. Return true to stop lower priority modifiers.
 * Callbacks belong to game code; re-register the same id during fresh guest init.
 *
 * @example const modifier: CameraModifier = { id: 'zoom', priority: 10, modify(view) { view.fovYDeg = 40; } };
 */
export interface CameraModifier {
  id: string;
  priority?: number;
  exclusive?: boolean;
  modify(view: CameraPOV, dt: number, alpha: number): unknown;
  addedToCamera?(): void;
  modifyPostProcess?(settings: CameraColorSettings, dt: number, alpha: number): unknown;
  processViewRotation?(rotation: Vec3, dt: number, alpha: number): unknown;
}
