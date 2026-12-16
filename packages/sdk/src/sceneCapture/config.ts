import { copyShowFlags } from './showFlags';
import type { SceneCaptureConfig, SceneCaptureOptions } from './types';

/** Internal shared defaults. A new config owns its nested values. */
export function captureConfig(options: SceneCaptureOptions = {}): SceneCaptureConfig {
  const config: SceneCaptureConfig = {
    kind: '2d',
    captureRotation: false,
    showFlags: {},
    enabled: true,
    compositeMode: 'overwrite',
    overlayColor: { r: 0, g: 0, b: 0, a: 0 },
    postProcessSettings: {},
    postProcessBlendWeight: 1,
    inheritPostProcess: false,
    blendables: [],
    source: 'finalColor',
    primitiveRenderMode: 'all',
    everyFrame: true,
    autoCalculateOrthoPlanes: false,
    autoPlaneShift: 0,
    updateOrthoPlanes: false,
    useCameraHeightAsViewTarget: false,
    onMovement: true,
    projection: 'perspective',
    fovYDeg: 70,
    orthoWidth: 10,
    lodDistanceFactor: 1,
    near: 0.1,
    overrideNear: false,
    far: 1000,
    maxViewDistance: 0,
    width: 256,
    height: 256,
    priority: 0,
    lightingLayers: 0xffffffff,
    viewOwner: 0,
    unlit: false,
    useViewportSize: false,
    fullResolution: false,
    divisorX: 1,
    divisorY: 1,
    overscan: 0,
    backgroundColor: { r: 0, g: 0, b: 0, a: 1 },
    useCustomProjection: false,
    projectionMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    tiling: { enabled: false, columns: 4, rows: 4 },
    clipPlane: { enabled: false, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
    hiddenActors: [],
    hiddenComponents: [],
    showOnlyActors: [],
    showOnlyComponents: [],
  };
  applyOptions(config, options);
  return config;
}

/** Validate before publishing any configuration, so failed changes are atomic. */
export function applyOptions(config: SceneCaptureConfig, options: SceneCaptureOptions): void {
  const next = {
    ...config,
    ...options,
    source: options.captureSource ?? options.source ?? config.source,
    everyFrame: options.captureEveryFrame ?? options.everyFrame ?? config.everyFrame,
    onMovement: options.captureOnMovement ?? options.onMovement ?? config.onMovement,
    width: options.target?.width ?? config.width,
    height: options.target?.height ?? config.height,
    divisorX: options.resolutionDivisor?.x ?? config.divisorX,
    divisorY: options.resolutionDivisor?.y ?? config.divisorY,
  };
  const showFlags = copyShowFlags(next.showFlags);
  if (!['2d', 'cube'].includes(next.kind)) throw new Error('sceneCapture: invalid kind');
  if (
    next.kind === 'cube' &&
    (next.width !== next.height ||
      next.projection !== 'perspective' ||
      next.tiling.enabled ||
      next.useCustomProjection ||
      next.useViewportSize)
  )
    throw new Error('sceneCapture: cube requires a square perspective target');
  if (
    !['finalColor', 'sceneColor', 'depth', 'normal', 'baseColor'].includes(next.source) ||
    !['all', 'showOnlyList', 'hiddenList', 'scene', 'legacy', 'showOnly'].includes(
      next.primitiveRenderMode,
    ) ||
    !['perspective', 'orthographic'].includes(next.projection)
  )
    throw new Error('sceneCapture: invalid capture mode');
  if (
    !['overwrite', 'additive', 'composite'].includes(next.compositeMode) ||
    !Number.isFinite(next.postProcessBlendWeight) ||
    next.postProcessBlendWeight < 0 ||
    next.postProcessBlendWeight > 1 ||
    (next.tiling.enabled && next.compositeMode !== 'overwrite')
  )
    throw new Error('sceneCapture: invalid compositing or post weight');
  for (const value of Object.values(next.postProcessSettings)) {
    if (typeof value === 'number' && !Number.isFinite(value))
      throw new Error('sceneCapture: invalid grading');
  }
  if (
    next.postProcessSettings.tint &&
    !Object.values(next.postProcessSettings.tint).every(Number.isFinite)
  )
    throw new Error('sceneCapture: invalid grading tint');
  if (
    (next.postProcessSettings.exposure ?? 1) <= 0 ||
    (next.postProcessSettings.contrast ?? 1) < 0 ||
    (next.postProcessSettings.saturation ?? 1) < 0 ||
    (next.postProcessSettings.vignette ?? 0) < 0 ||
    (next.postProcessSettings.vignette ?? 0) > 1 ||
    next.overlayColor.a < 0 ||
    next.overlayColor.a > 1
  )
    throw new Error('sceneCapture: invalid grading or overlay bounds');
  for (const value of Object.values(next.overlayColor))
    if (!Number.isFinite(value)) throw new Error('sceneCapture: invalid overlay colour');
  for (const value of Object.values(next.backgroundColor))
    if (!Number.isFinite(value)) throw new Error('sceneCapture: invalid background colour');
  for (const point of [next.clipPlane.point, next.clipPlane.normal])
    for (const value of Object.values(point))
      if (!Number.isFinite(value)) throw new Error('sceneCapture: invalid clipping plane');
  if (
    next.clipPlane.enabled &&
    Math.hypot(next.clipPlane.normal.x, next.clipPlane.normal.y, next.clipPlane.normal.z) === 0
  )
    throw new Error('sceneCapture: clipping normal cannot be zero');
  if (
    !Number.isInteger(next.lightingLayers) ||
    next.lightingLayers < -0x80000000 ||
    next.lightingLayers > 0xffffffff ||
    !Number.isInteger(next.priority) ||
    next.priority < -0x80000000 ||
    next.priority > 0x7fffffff
  )
    throw new Error('sceneCapture: invalid layer mask or priority');
  next.lightingLayers >>>= 0;
  for (const key of ['width', 'height', 'divisorX', 'divisorY'] as const)
    if (!Number.isInteger(next[key]) || next[key] < 1 || next[key] > 8192)
      throw new Error(`sceneCapture: invalid ${key}`);
  for (const key of [
    'autoPlaneShift',
    'fovYDeg',
    'orthoWidth',
    'near',
    'far',
    'maxViewDistance',
    'priority',
    'overscan',
    'lodDistanceFactor',
  ] as const)
    if (!Number.isFinite(next[key])) throw new Error(`sceneCapture: invalid ${key}`);
  if (
    next.lodDistanceFactor <= 0 ||
    next.fovYDeg <= 0 ||
    next.fovYDeg >= 180 ||
    next.orthoWidth <= 0 ||
    next.near <= 0 ||
    next.far <= next.near ||
    next.maxViewDistance < 0 ||
    next.overscan < 0 ||
    next.overscan > 1
  )
    throw new Error('sceneCapture: invalid lens');
  if (
    !Number.isInteger(next.tiling.columns) ||
    !Number.isInteger(next.tiling.rows) ||
    next.tiling.columns < 1 ||
    next.tiling.rows < 1 ||
    (next.tiling.enabled && (next.tiling.columns > next.width || next.tiling.rows > next.height)) ||
    (next.tiling.enabled && (next.projection !== 'orthographic' || next.useCustomProjection))
  )
    throw new Error('sceneCapture: tiling requires an orthographic lens and valid tile counts');
  if (next.projectionMatrix.length !== 16 || !next.projectionMatrix.every(Number.isFinite))
    throw new Error('sceneCapture: projection matrix needs sixteen finite values');
  for (const key of Object.keys(config) as (keyof SceneCaptureConfig)[])
    Object.assign(config, { [key]: next[key] });
  config.showFlags = showFlags;
  config.overlayColor = { ...next.overlayColor };
  config.postProcessSettings = {
    ...next.postProcessSettings,
    tint: next.postProcessSettings.tint ? { ...next.postProcessSettings.tint } : undefined,
  };
  config.tiling = { ...next.tiling };
  config.backgroundColor = { ...next.backgroundColor };
  config.projectionMatrix = [...next.projectionMatrix];
  config.clipPlane = {
    enabled: next.clipPlane.enabled,
    point: { ...next.clipPlane.point },
    normal: { ...next.clipPlane.normal },
  };
}
