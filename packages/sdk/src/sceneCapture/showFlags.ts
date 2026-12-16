/** Capture draw switches shared with the editor. Omitted flags draw normally; sky defaults off,
 * preserving the capture background colour. Enable sky to draw the scene background.
 *
 * @example const flags: SceneCaptureShowFlags = { fog: false, staticMeshes: false };
 */
export type SceneCaptureShowFlags = Partial<Record<SceneCaptureShowFlag, boolean>>;

/** Supported capture-local editor flag names; editor overlays and view modes are excluded.
 *
 * @example const flag: SceneCaptureShowFlag = 'splats';
 */
export type SceneCaptureShowFlag =
  | 'splats'
  | 'characters'
  | 'skeletalMeshes'
  | 'staticMeshes'
  | 'particles'
  | 'fog'
  | 'shadows'
  | 'sky'
  | 'translucency'
  | 'directionalLights'
  | 'pointLights'
  | 'spotLights'
  | 'directLighting'
  | 'skyLighting'
  | 'billboardSprites'
  | 'lighting'
  | 'tonemapper';

/** Internal transport allowlist, also used to reset omitted flags on replacement. */
export const captureShowFlagNames: readonly SceneCaptureShowFlag[] = [
  'splats',
  'characters',
  'skeletalMeshes',
  'staticMeshes',
  'particles',
  'fog',
  'shadows',
  'sky',
  'translucency',
  'directionalLights',
  'pointLights',
  'spotLights',
  'directLighting',
  'skyLighting',
  'billboardSprites',
  'lighting',
  'tonemapper',
];

/** Copy and validate caller-owned settings before publishing them. */
export function copyShowFlags(flags: SceneCaptureShowFlags): SceneCaptureShowFlags {
  for (const [key, value] of Object.entries(flags))
    if (!captureShowFlagNames.some((name) => name === key) || typeof value !== 'boolean')
      throw new Error('sceneCapture: unsupported show flag');
  return { ...flags };
}
