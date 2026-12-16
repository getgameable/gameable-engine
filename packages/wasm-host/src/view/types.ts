import type { Object3D } from 'three/webgpu';

/** An existing guest id, numeric string, or spawn name (case-insensitive fallback). */
export type EntityRef = number | string;
/** A copied world-space vector. */
export type XYZ = [number, number, number];
/** World-space renderable bounds. */
export interface Bounds {
  min: XYZ;
  max: XYZ;
  center: XYZ;
  size: XYZ;
}
/** The asset requested by a host entity. */
export interface AssetStatus {
  handle?: number;
  name?: string;
  state: 'none' | 'loading' | 'loaded' | 'failed';
  error?: string;
}
/** The adapter's existing entity record, borrowed only during a tool call. */
export interface ViewRecord {
  readonly root: Object3D;
  readonly placeholder: boolean;
  readonly asset: number;
}
/** Drawing and loading diagnostics for one entity. */
export interface DrawStatus {
  found: boolean;
  inScene: boolean;
  visible: boolean;
  renderables: number;
  placeholder: boolean;
  asset: AssetStatus;
}
/**
 * One host record, including undrawn entities; default spawn names are null.
 *
 * @example const entity: ViewEntity = { id: 1, name: 'visited', renderables: 2, visible: true, inScene: true, asset: { state: 'loaded' } };
 */
export interface ViewEntity {
  id: number;
  name: string | null;
  renderables: number;
  visible: boolean;
  inScene: boolean;
  asset: AssetStatus;
}
/** Independent camera and scene filters for a photograph. */
export interface CaptureOptions {
  target?: EntityRef | XYZ;
  from?: XYZ;
  direction?: XYZ;
  distanceScale?: number;
  fovYDeg?: number;
  width?: number;
  height?: number;
  showOnly?: EntityRef[];
  hidden?: EntityRef[];
  viewMode?: 'lit' | 'unlit' | 'wireframe' | 'collision' | 'normal' | 'depth' | 'basecolor';
  background?: string;
}
/** The camera actually used for a photograph. */
export interface CaptureCamera {
  position: XYZ;
  target: XYZ;
  fovYDeg: number;
  up: XYZ;
}
/** A JPEG and, for entity targets, coverage measured on a small mask. */
export interface CaptureResult {
  dataUrl: string;
  width: number;
  height: number;
  camera: CaptureCamera;
  target?: { onScreen: boolean; pixels: number; coverage: number };
}
/** Page tools; these never move the player's camera. */
export interface View {
  /** Copied column-major matrices for the actual host camera, with WebGPU depth 0..1. */
  cameraMatrices(): {
    view: number[];
    inverseView: number[];
    projection: number[];
    inverseProjection: number[];
    viewProjection: number[];
  };
  bounds(entity: EntityRef): Bounds | null;
  drawStatus(entity: EntityRef): DrawStatus;
  /** List every host record with its spawn name, drawing state and asset status. */
  entities(): ViewEntity[];
  capture(options?: CaptureOptions): Promise<CaptureResult>;
}
