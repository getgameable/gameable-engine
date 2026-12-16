export const MODE_FLAGS = [
  'wireframe',
  'unlit',
  'lightingOnly',
  'detailLighting',
  'reflectionOverride',
  'clay',
  'frontBackFace',
  'randomColor',
  'vertexColors',
] as const;
export function modeFlag(flag: EditorShowFlag): flag is (typeof MODE_FLAGS)[number] {
  return MODE_FLAGS.some((mode) => mode === flag);
}
export const DEFAULTS = {
  detailLighting: false,
  reflectionOverride: false,
  clay: false,
  frontBackFace: false,
  randomColor: false,
  vertexColors: false,
  materialNormal: true,
  materialAmbientOcclusion: true,
  materials: true,
  spotLights: true,
  billboardSprites: true,
  skyLighting: true,
  cameras: false,
  cameraFrustums: false,
  pivot: false,
  aspectRatioBars: false,
  safeFrames: false,
  grid: false,
  bounds: false,
  pivots: false,
  selection: true,
  widgets: true,
  editor: true,
  game: false,
  collision: false,
  splats: true,
  characters: true,
  skeletalMeshes: true,
  staticMeshes: true,
  particles: true,
  fog: true,
  shadows: true,
  hud: true,
  sky: true,
  translucency: true,
  directionalLights: true,
  pointLights: true,
  lighting: true,
  directLighting: true,
  meshEdges: false,
  buffer: false,
  tonemapper: true,
  wireframe: false,
  unlit: false,
  lightingOnly: false,
};
/** Only flags with an implemented editor draw path are accepted.
 * Material switches affect normal/bump and AO maps on mesh material clones;
 * skyLighting filters scene environment, ambient and hemisphere lights. Cameras
 * adds axis markers; cameraFrustums adds frusta without hiding camera objects.
 *
 * @example
 * ```ts
 * editor.showFlags.set('cameraFrustums', true);
 * ```
 */
export type EditorShowFlag = keyof typeof DEFAULTS;
