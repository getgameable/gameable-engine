import type { CameraPostProcessSettings, CameraState, Vec3 } from '../types';
import type { makeManagerState } from './state';
import { CameraProjectionControls } from './projection';

/**
 * Camera grading subset shared with the host camera extension.
 *
 * @example const settings: CameraColorSettings = { exposure: 1.2, tint: { x: 1, y: 0.8, z: 0.8 } };
 */
export type CameraColorSettings = Pick<
  CameraPostProcessSettings,
  'exposure' | 'contrast' | 'saturation' | 'vignette' | 'tint'
>;
const keys = ['exposure', 'contrast', 'saturation', 'vignette'] as const;
/** One saved grading blend slot. */
export interface PostBlend {
  weight: number;
  order: 'base' | 'override';
  settings: CameraColorSettings;
  tint: Vec3;
}
/**
 * Allocate saved grading caches outside stepping.
 *
 * @example const post = makePostState();
 */
export function makePostState() {
  return {
    enabled: false,
    count: 0,
    colorTime: 0,
    colorDuration: 0,
    base: {} as CameraPostProcessSettings,
    baseWeight: 1,
    baseTint: { x: 1, y: 1, z: 1 },
    color: { x: 1, y: 1, z: 1 },
    colorFrom: { x: 1, y: 1, z: 1 },
    colorTo: { x: 1, y: 1, z: 1 },
    final: {
      exposure: 1,
      contrast: 1,
      saturation: 1,
      vignette: 0,
      tint: { x: 1, y: 1, z: 1 },
      depthOfField: undefined as CameraPostProcessSettings['depthOfField'],
    },
    dof: { focus: 1, fStop: 1.4, strength: 1, maxRadius: 24 },
    blends: Array.from({ length: 16 }, (): PostBlend => ({
      weight: 0,
      order: 'base',
      settings: {},
      tint: { x: 1, y: 1, z: 1 },
    })),
  };
}
/**
 * Saved grading overrides and interpolated color scaling.
 *
 * @example manager.setDesiredColorScale({ x: 1, y: 0.8, z: 0.8 }, 0.5);
 */
export abstract class CameraPostProcessControls extends CameraProjectionControls {
  abstract get state(): ReturnType<typeof makeManagerState>;
  /**
   * Cache one grading blend; call clearCachedPPBlends before replacing the list.
   *
   * @param settings
   * @param weight
   * @param order
   * @example manager.addCachedPPBlend({ exposure: 1.2 }, 0.5, 'override');
   */
  addCachedPPBlend(
    settings: CameraColorSettings,
    weight = 1,
    order: 'base' | 'override' = 'base',
  ): boolean {
    if (!Number.isFinite(weight)) throw new Error('Invalid camera blend weight');
    const p = this.state.post;
    if (p.count >= p.blends.length) return false;
    const slot = p.blends[p.count++];
    slot.weight = Math.max(0, Math.min(1, weight));
    slot.order = order;
    for (const key of keys) slot.settings[key] = settings[key];
    if (settings.tint) {
      slot.tint.x = settings.tint.x;
      slot.tint.y = settings.tint.y;
      slot.tint.z = settings.tint.z;
    }
    slot.settings.tint = settings.tint ? slot.tint : undefined;
    p.enabled = true;
    return true;
  }
  /**
   * Borrow the active prefix of the saved cache pool without allocation.
   *
   * @example const cache = manager.getCachedPostProcessBlends(); for (let i=0; i<cache.count; i++) console.log(cache.blends[i]);
   */
  getCachedPostProcessBlends() {
    return this.state.post;
  }
  /**
   * Clear cached blends, retaining the color scale.
   *
   * @example manager.clearCachedPPBlends();
   */
  clearCachedPPBlends(): void {
    this.state.post.count = 0;
  }
  /**
   * Interpolate a linear RGB multiplier in simulated seconds.
   *
   * @param color
   * @param duration
   * @example manager.setDesiredColorScale({ x: 1, y: 0.8, z: 0.8 }, 0.5);
   */
  setDesiredColorScale(color: Vec3, duration = 0): void {
    if (!Number.isFinite(color.x + color.y + color.z + duration))
      throw new Error('Invalid camera color scale');
    const p = this.state.post;
    p.enabled = true;
    p.colorTime = 0;
    p.colorDuration = Math.max(0, duration);
    p.colorFrom.x = p.color.x;
    p.colorFrom.y = p.color.y;
    p.colorFrom.z = p.color.z;
    p.colorTo.x = color.x;
    p.colorTo.y = color.y;
    p.colorTo.z = color.z;
  }
}
/**
 * Blend saved grading around the component's supported grading and advance color scaling.
 *
 * @param camera
 * @param state
 * @param dt
 * @example stepPostProcess(camera, state, dt);
 */
export function stepPostProcess(
  camera: CameraState,
  state: ReturnType<typeof makePostState>,
  dt: number,
): ReturnType<typeof makePostState>['final'] {
  const post = state.final;
  let incoming = camera.postProcessSettings;
  let weight = Math.max(0, Math.min(1, camera.postProcessBlendWeight ?? 1));
  if (incoming === post || (incoming && state.enabled && sameGrade(incoming, post))) {
    incoming = state.base;
    weight = state.baseWeight;
  } else {
    for (const key of keys) state.base[key] = incoming?.[key];
    if (incoming?.tint) {
      state.baseTint.x = incoming.tint.x;
      state.baseTint.y = incoming.tint.y;
      state.baseTint.z = incoming.tint.z;
    }
    state.base.tint = incoming?.tint ? state.baseTint : undefined;
    state.base.depthOfField = incoming?.depthOfField;
    state.baseWeight = weight;
  }
  for (const key of keys) post[key] = key === 'vignette' ? 0 : 1;
  post.tint.x = 1;
  post.tint.y = 1;
  post.tint.z = 1;
  for (let i = 0; i < state.count; i++)
    if (state.blends[i].order === 'base')
      blend(post, state.blends[i].settings, state.blends[i].weight);
  if (incoming) blend(post, incoming, weight);
  for (let i = 0; i < state.count; i++)
    if (state.blends[i].order === 'override')
      blend(post, state.blends[i].settings, state.blends[i].weight);
  state.colorTime = Math.min(state.colorDuration, state.colorTime + dt);
  const t = state.colorDuration > 0 ? state.colorTime / state.colorDuration : 1;
  state.color.x = state.colorFrom.x + (state.colorTo.x - state.colorFrom.x) * t;
  state.color.y = state.colorFrom.y + (state.colorTo.y - state.colorFrom.y) * t;
  state.color.z = state.colorFrom.z + (state.colorTo.z - state.colorFrom.z) * t;
  post.tint.x *= state.color.x;
  post.tint.y *= state.color.y;
  post.tint.z *= state.color.z;
  const dof = incoming?.depthOfField;
  if (dof) {
    state.dof.focus = dof.focus;
    state.dof.fStop = dof.fStop ?? 1.4;
    state.dof.strength = (dof.strength ?? 1) * weight;
    state.dof.maxRadius = dof.maxRadius ?? 24;
    post.depthOfField = state.dof;
  } else post.depthOfField = undefined;
  return post;
}
/**
 *
 * @param out
 * @param settings
 * @param weight
 */
function blend(
  out: ReturnType<typeof makePostState>['final'],
  settings: CameraColorSettings,
  weight: number,
): void {
  for (const key of keys) out[key] += ((settings[key] ?? out[key]) - out[key]) * weight;
  if (settings.tint) {
    out.tint.x += (settings.tint.x - out.tint.x) * weight;
    out.tint.y += (settings.tint.y - out.tint.y) * weight;
    out.tint.z += (settings.tint.z - out.tint.z) * weight;
  }
}

/**
 *
 * @param a
 * @param b
 */
function sameGrade(a: CameraPostProcessSettings, b: CameraPostProcessSettings): boolean {
  for (const key of keys) if (a[key] !== b[key]) return false;
  return (
    a.tint?.x === b.tint?.x &&
    a.tint?.y === b.tint?.y &&
    a.tint?.z === b.tint?.z &&
    a.depthOfField?.focus === b.depthOfField?.focus &&
    a.depthOfField?.strength === b.depthOfField?.strength &&
    a.depthOfField?.fStop === b.depthOfField?.fStop &&
    a.depthOfField?.maxRadius === b.depthOfField?.maxRadius
  );
}
