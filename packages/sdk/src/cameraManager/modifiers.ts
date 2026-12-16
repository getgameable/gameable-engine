import type { CameraColorSettings } from './postProcess';
import type { ActorHandle } from '../actors/types';
import type { Vec3 } from '../types';
import type { CameraModifier, CameraPOV } from './types';

/**
 * Saved enable/alpha envelope, separate from game callbacks.
 *
 * @example const state = makeModifierState();
 */
export function makeModifierState() {
  return Array.from({ length: 16 }, () => ({
    id: '',
    enabled: true,
    alpha: 1,
    pendingDisable: false,
    blendTime: 0,
  }));
}
/**
 * Ordered modifier callbacks and serializable enable envelopes. Lower priority runs first.
 *
 * @example const stack = new CameraModifiers();
 */
export class CameraModifiers {
  /** Bound once by the owning camera manager. */
  viewTarget?: () => ActorHandle | null;
  private readonly callbacks: CameraModifier[] = [];
  /** Bind current saved state after restoration. */
  state = makeModifierState();
  /**
   * Add once by id. Equal-priority exclusive modifiers reject later entries.
   *
   * @param modifier
   * @example stack.addNewCameraModifier(modifier);
   */
  addNewCameraModifier(modifier: CameraModifier): CameraModifier | null {
    const found = this.findCameraModifierByClass(modifier.id);
    if (found) return found;
    let registered: CameraModifier | undefined;
    for (const old of this.callbacks) if (old.id === modifier.id) registered = old;
    if (!registered && this.callbacks.length >= 64) return null;
    for (const old of this.callbacks)
      if (
        this.findCameraModifierByClass(old.id) &&
        (modifier.exclusive || old.exclusive) &&
        (old.priority ?? 127) === (modifier.priority ?? 127)
      )
        return null;
    const slot = this.state.find((s) => !s.id);
    if (!slot) return null;
    slot.id = modifier.id;
    slot.enabled = true;
    slot.alpha = 1;
    slot.pendingDisable = false;
    if (!registered) this.callbacks.push(modifier);
    this.callbacks.sort((a, b) => (a.priority ?? 127) - (b.priority ?? 127));
    const result = registered ?? modifier;
    result.addedToCamera?.();
    return result;
  }
  /**
   * Find by stable game-defined id.
   *
   * @param id
   * @example const modifier = stack.findCameraModifierByClass('zoom');
   */
  findCameraModifierByClass(id: string): CameraModifier | null {
    let active = false;
    for (const s of this.state) if (s.id === id) active = true;
    if (!active) return null;
    for (const callback of this.callbacks) if (callback.id === id) return callback;
    return null;
  }
  /**
   * Remove a callback and its saved envelope.
   *
   * @param modifier
   * @example stack.removeCameraModifier(modifier);
   */
  removeCameraModifier(modifier: CameraModifier): boolean {
    const index = this.callbacks.indexOf(modifier);
    if (index < 0 || !this.findCameraModifierByClass(modifier.id)) return false;
    for (const slot of this.state) if (slot.id === modifier.id) slot.id = '';
    return true;
  }
  /**
   * Enumerate in priority order; false stops enumeration.
   *
   * @param fn
   * @example stack.forEachCameraModifier(modifier => modifier.id !== 'zoom');
   */
  forEachCameraModifier(fn: (modifier: CameraModifier) => unknown): void {
    for (const modifier of this.callbacks)
      if (this.findCameraModifierByClass(modifier.id) && fn(modifier) === false) break;
  }
  /**
   * Enable a modifier, optionally ramping its alpha.
   *
   * @param id
   * @param blendTime
   * @example stack.enableModifier('zoom', 0.2);
   */
  enableModifier(id: string, blendTime = 0): void {
    for (const s of this.state)
      if (s.id === id) {
        s.enabled = true;
        s.pendingDisable = false;
        s.blendTime = Math.max(0, blendTime);
        if (!blendTime) s.alpha = 1;
      }
  }
  /**
   * Disable immediately or fade alpha to zero.
   *
   * @param id
   * @param blendTime
   * @example stack.disableModifier('zoom', 0.2);
   */
  disableModifier(id: string, blendTime = 0): void {
    for (const s of this.state)
      if (s.id === id) {
        s.pendingDisable = blendTime > 0;
        s.blendTime = Math.max(0, blendTime);
        if (!blendTime) {
          s.enabled = false;
          s.alpha = 0;
        }
      }
  }
  /**
   * Whether a modifier is disabled.
   *
   * @param id
   * @example const off = stack.isDisabled('zoom');
   */
  isDisabled(id: string): boolean {
    for (const s of this.state) if (s.id === id) return !s.enabled;
    return true;
  }
  /**
   * Whether a disabling envelope is still running.
   *
   * @param id
   * @example const fading = stack.isPendingDisable('zoom');
   */
  isPendingDisable(id: string): boolean {
    for (const s of this.state) if (s.id === id) return s.pendingDisable;
    return false;
  }
  /**
   * Toggle enabled state.
   *
   * @param id
   * @example stack.toggleModifier('zoom');
   */
  toggleModifier(id: string): void {
    if (this.isDisabled(id)) this.enableModifier(id);
    else this.disableModifier(id);
  }
  /**
   * Read the owner manager's view target.
   *
   * @example const target = stack.getViewTarget();
   */
  getViewTarget(): ActorHandle | null {
    return this.viewTarget?.() ?? null;
  }
  /**
   * Advance one saved alpha envelope and return its current weight.
   *
   * @param id
   * @param dt
   * @example const alpha = stack.updateAlpha('zoom', dt);
   */
  updateAlpha(id: string, dt: number): number {
    for (const s of this.state)
      if (s.id === id && s.enabled) {
        if (s.pendingDisable) {
          s.alpha = Math.max(0, s.alpha - dt / s.blendTime);
          if (!s.alpha) {
            s.enabled = false;
            s.pendingDisable = false;
          }
        } else s.alpha = s.blendTime > 0 ? Math.min(1, s.alpha + dt / s.blendTime) : 1;
        return s.alpha;
      }
    return 0;
  }
  /**
   * Let enabled modifiers adjust radian rotation input before manager limits.
   *
   * @param rotation
   * @param dt
   * @example stack.processViewRotation(angles, dt);
   */
  processViewRotation(rotation: Vec3, dt: number): void {
    for (const modifier of this.callbacks)
      for (const s of this.state)
        if (
          s.id === modifier.id &&
          s.enabled &&
          s.alpha > 0 &&
          modifier.processViewRotation?.(rotation, dt, s.alpha) === true
        )
          return;
  }
  /**
   * Modify supported grading after cached blends and before host application.
   *
   * @param settings
   * @param dt
   * @example stack.modifyPostProcess(settings, dt);
   */
  modifyPostProcess(settings: CameraColorSettings, dt: number): void {
    for (const modifier of this.callbacks)
      for (const s of this.state)
        if (
          s.id === modifier.id &&
          s.enabled &&
          s.alpha > 0 &&
          modifier.modifyPostProcess?.(settings, dt, s.alpha) === true
        )
          return;
  }
  /** Whether a grading hook is registered in the active stack. */
  get hasPostProcess(): boolean {
    for (const modifier of this.callbacks)
      if (modifier.modifyPostProcess && this.findCameraModifierByClass(modifier.id)) return true;
    return false;
  }
  /**
   * Camera-modifier naming alias for evaluating the ordered stack.
   *
   * @param view
   * @param dt
   * @example stack.modifyCamera(view, dt);
   */
  modifyCamera(view: CameraPOV, dt: number): void {
    this.applyCameraModifiers(view, dt);
  }
  /**
   * Advance alpha envelopes and apply callbacks without allocations.
   *
   * @param view
   * @param dt
   * @example stack.applyCameraModifiers(view, dt);
   */
  applyCameraModifiers(view: CameraPOV, dt: number): void {
    for (let i = 0; i < this.callbacks.length; i++) {
      const modifier = this.callbacks[i];
      for (let j = 0; j < this.state.length; j++) {
        const s = this.state[j];
        if (s.id !== modifier.id || !s.enabled) continue;
        this.updateAlpha(s.id, dt);
        if (s.alpha > 0 && modifier.modify(view, dt, s.alpha) === true) return;
      }
    }
  }
}
