import { CameraRigControls } from './rigControls';
import type { GameContext } from '../defineGame';
import type { Vec3 } from '../types';
import type { makeManagerState } from './state';
import { startFade } from './fade';
import { startShake, stopShake } from './shake';
import { limitRotation } from './limits';
import { copyPOV } from './blend';
import type { CameraPOV, CameraShakeOptions, CameraModifier } from './types';
import type { CameraModifiers } from './modifiers';

/**
 * Camera controls shared by the per-seat evaluator.
 *
 * @example manager.unlockFOV();
 */
export abstract class CameraManagerControls extends CameraRigControls {
  abstract get state(): ReturnType<typeof makeManagerState>;
  abstract get modifiers(): CameraModifiers;
  /**
   * Lock the vertical field of view.
   *
   * @param value
   * @example manager.setFOV(60);
   */
  setFOV(value: number): void {
    this.validateFov(value);
    this.state.lockedFOV = value;
    this.state.enabled = true;
  }
  /**
   * Alias for controller FOV calls.
   *
   * @param value
   * @example manager.setFov(60);
   */
  setFov(value: number): void {
    this.setFOV(value);
  }
  /**
   * Release the FOV override.
   *
   * @example manager.unlockFOV();
   */
  unlockFOV(): void {
    this.state.lockedFOV = 0;
  }
  /**
   * Locked FOV, or zero when unlocked.
   *
   * @example const fov = manager.getLockedFOV();
   */
  getLockedFOV(): number {
    return this.state.lockedFOV;
  }
  /**
   * Final vertical FOV.
   *
   * @example const fov = manager.getFOVAngle();
   */
  getFOVAngle(): number {
    return this.state.final.fovYDeg;
  }
  /**
   * Start a color fade, optionally retaining its endpoint.
   *
   * @param from
   * @param to
   * @param duration
   * @param color
   * @param hold
   * @example manager.startCameraFade(0, 1, 0.5, { x: 0, y: 0, z: 0 }, true);
   */
  startCameraFade(from: number, to: number, duration: number, color: Vec3, hold = false): void {
    startFade(this.state.fade, from, to, duration, color, hold);
  }
  /**
   * Controller alias for starting a camera fade.
   *
   * @param from
   * @param to
   * @param duration
   * @param color
   * @param hold
   * @example manager.fade(0, 1, 0.5, { x: 0, y: 0, z: 0 });
   */
  fade(from: number, to: number, duration: number, color: Vec3, hold = false): void {
    this.startCameraFade(from, to, duration, color, hold);
  }
  /**
   * Set a persistent manual fade.
   *
   * @param amount
   * @param color
   * @example manager.setManualCameraFade(0.5, { x: 0, y: 0, z: 0 });
   */
  setManualCameraFade(amount: number, color: Vec3): void {
    const fade = this.state.fade;
    startFade(fade, amount, amount, 0, color, true);
    fade.amount = fade.to;
    fade.active = false;
  }
  /**
   * Clear camera fading.
   *
   * @example manager.stopCameraFade();
   */
  stopCameraFade(): void {
    this.state.fade.active = false;
    this.state.fade.amount = 0;
  }
  /**
   * Start a seeded procedural shake; returns zero if the fixed pool is full.
   *
   * @param ctx
   * @param options
   * @example const id = manager.startCameraShake(ctx, { amplitude: 0.1 });
   */
  startCameraShake(ctx: GameContext, options: CameraShakeOptions): number {
    if (ctx.net.role === 'client') return 0;
    this.state.enabled = true;
    return startShake(this.state.shakes, ctx, options, this.state.nextShake++);
  }
  /**
   * Stop an instance immediately or with its configured blendOut.
   *
   * @param id
   * @param immediate
   * @example manager.stopCameraShake(id, false);
   */
  stopCameraShake(id: number, immediate = true): void {
    for (const s of this.state.shakes) if (s.id === id) stopShake(s, immediate);
  }
  /**
   * Stop all procedural shakes.
   *
   * @param immediate
   * @example manager.stopAllCameraShakes();
   */
  stopAllCameraShakes(immediate = true): void {
    for (const s of this.state.shakes) stopShake(s, immediate);
  }
  /**
   * Stop all instances with a game-defined name.
   *
   * @param name
   * @param immediate
   * @example manager.stopAllInstancesOfCameraShake('explosion');
   */
  stopAllInstancesOfCameraShake(name: string, immediate = true): void {
    for (const s of this.state.shakes) if (s.name === name) stopShake(s, immediate);
  }
  /**
   * Set pitch/yaw/roll limits in radians and clamp in place.
   *
   * @param angles
   * @param dt
   * @example manager.processViewRotation(angles);
   */
  processViewRotation(angles: Vec3, dt = 0): void {
    this.modifiers.processViewRotation(angles, dt);
    limitRotation(angles, this.state.limits);
  }
  /**
   * Get a borrowed current view.
   *
   * @example const view = manager.getViewPoint();
   */
  getViewPoint(): Readonly<CameraPOV> {
    return this.state.final;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getCameraLocation();
   */
  getCameraLocation(): Readonly<Vec3> {
    return this.state.final.position;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getCameraRotation();
   */
  getCameraRotation(): Readonly<CameraPOV['rotation']> {
    return this.state.final.rotation;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getCameraViewPoint();
   */
  getCameraViewPoint(): Readonly<CameraPOV> {
    return this.state.final;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getCameraCacheView();
   */
  getCameraCacheView(): Readonly<CameraPOV> {
    return this.state.final;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getLastFrameCameraCacheView();
   */
  getLastFrameCameraCacheView(): Readonly<CameraPOV> {
    return this.state.previous;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getCameraCacheTime();
   */
  getCameraCacheTime(): number {
    return this.state.time;
  }
  /**
   * Read the saved resolved camera cache.
   *
   * @example const value = manager.getLastFrameCameraCacheTime();
   */
  getLastFrameCameraCacheTime(): number {
    return this.state.lastTime;
  }
  /**
   * Copy a view into the saved camera cache.
   *
   * @param view
   * @example manager.setCameraCachePOV(view);
   */
  setCameraCachePOV(view: CameraPOV): void {
    copyPOV(this.state.final, view);
  }
  /**
   * Copy a view into the saved camera cache.
   *
   * @param view
   * @example manager.fillCameraCache(view);
   */
  fillCameraCache(view: CameraPOV): void {
    copyPOV(this.state.final, view);
  }
  /**
   * Copy a view into the saved camera cache.
   *
   * @param view
   * @example manager.setLastFrameCameraCachePOV(view);
   */
  setLastFrameCameraCachePOV(view: CameraPOV): void {
    copyPOV(this.state.previous, view);
  }
  /**
   * Add a priority-ordered camera modifier.
   *
   * @param modifier
   * @example manager.addNewCameraModifier(modifier);
   */
  addNewCameraModifier(modifier: CameraModifier): CameraModifier | null {
    this.state.enabled = true;
    if (modifier.modifyPostProcess) this.state.post.enabled = true;
    return this.modifiers.addNewCameraModifier(modifier);
  }
  /**
   * Find a modifier by stable callback id.
   *
   * @param id
   * @example const modifier = manager.findCameraModifierByClass('zoom');
   */
  findCameraModifierByClass(id: string): CameraModifier | null {
    return this.modifiers.findCameraModifierByClass(id);
  }
  /**
   * Remove a camera modifier.
   *
   * @param modifier
   * @example manager.removeCameraModifier(modifier);
   */
  removeCameraModifier(modifier: CameraModifier): boolean {
    return this.modifiers.removeCameraModifier(modifier);
  }
  /**
   * Visit modifiers in priority order.
   *
   * @param fn
   * @example manager.forEachCameraModifier(modifier => modifier.id !== "zoom");
   */
  forEachCameraModifier(fn: (modifier: CameraModifier) => unknown): void {
    this.modifiers.forEachCameraModifier(fn);
  }
  /**
   * Apply the ordered stack to a borrowed view.
   *
   * @param view
   * @param dt
   * @example manager.applyCameraModifiers(view, ctx.dt);
   */
  applyCameraModifiers(view: CameraPOV, dt: number): void {
    this.modifiers.applyCameraModifiers(view, dt);
  }
  /**
   * Mark a one-step guest camera cut. Host render interpolation is independent.
   *
   * @example manager.setGameCameraCutThisFrame();
   */
  setGameCameraCutThisFrame(): void {
    this.state.cutPending = true;
  }
  /**
   * Clamp pitch radians to configured limits.
   *
   * @param value
   * @example const angle = manager.limitViewPitch(0);
   */
  limitViewPitch(value: number): number {
    return Math.max(
      this.state.limits.viewPitchMin,
      Math.min(this.state.limits.viewPitchMax, value),
    );
  }
  /** Pitch limit in radians. */
  get viewPitchMin(): number {
    return this.state.limits.viewPitchMin;
  }
  set viewPitchMin(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera limit');
    this.state.limits.viewPitchMin = value;
  }
  /** Pitch limit in radians. */
  get viewPitchMax(): number {
    return this.state.limits.viewPitchMax;
  }
  set viewPitchMax(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera limit');
    this.state.limits.viewPitchMax = value;
  }
  /**
   * Clamp yaw radians to configured limits.
   *
   * @param value
   * @example const angle = manager.limitViewYaw(0);
   */
  limitViewYaw(value: number): number {
    return Math.max(this.state.limits.viewYawMin, Math.min(this.state.limits.viewYawMax, value));
  }
  /** Yaw limit in radians. */
  get viewYawMin(): number {
    return this.state.limits.viewYawMin;
  }
  set viewYawMin(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera limit');
    this.state.limits.viewYawMin = value;
  }
  /** Yaw limit in radians. */
  get viewYawMax(): number {
    return this.state.limits.viewYawMax;
  }
  set viewYawMax(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera limit');
    this.state.limits.viewYawMax = value;
  }
  /**
   * Clamp roll radians to configured limits.
   *
   * @param value
   * @example const angle = manager.limitViewRoll(0);
   */
  limitViewRoll(value: number): number {
    return Math.max(this.state.limits.viewRollMin, Math.min(this.state.limits.viewRollMax, value));
  }
  /** Roll limit in radians. */
  get viewRollMin(): number {
    return this.state.limits.viewRollMin;
  }
  set viewRollMin(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera limit');
    this.state.limits.viewRollMin = value;
  }
  /** Roll limit in radians. */
  get viewRollMax(): number {
    return this.state.limits.viewRollMax;
  }
  set viewRollMax(value: number) {
    if (!Number.isFinite(value)) throw new Error('Invalid camera limit');
    this.state.limits.viewRollMax = value;
  }
  /**
   * Start a spatially attenuated shake from a stable numeric source id.
   *
   * @param ctx
   * @param options
   * @param source
   * @param position
   * @param innerRadius
   * @param outerRadius
   * @param falloff
   * @example manager.startCameraShakeFromSource(ctx, options, 1, epicenter, 2, 20);
   */
  startCameraShakeFromSource(
    ctx: GameContext,
    options: CameraShakeOptions,
    source: number,
    position: Vec3,
    innerRadius = 0,
    outerRadius = 100,
    falloff = 1,
  ): number {
    const id = this.startCameraShake(ctx, options);
    if (!id) return 0;
    for (const shake of this.state.shakes)
      if (shake.id === id) {
        shake.source = source;
        shake.x = position.x;
        shake.y = position.y;
        shake.z = position.z;
        shake.inner = Math.max(0, innerRadius);
        shake.outer = Math.max(shake.inner, outerRadius);
        shake.falloff = Math.max(0, falloff);
      }
    return id;
  }
  /**
   * Play a world-space shake attenuated at this camera.
   *
   * @param ctx
   * @param options
   * @param epicenter
   * @param innerRadius
   * @param outerRadius
   * @param falloff
   * @example manager.playWorldCameraShake(ctx, options, epicenter, 2, 20);
   */
  playWorldCameraShake(
    ctx: GameContext,
    options: CameraShakeOptions,
    epicenter: Vec3,
    innerRadius: number,
    outerRadius: number,
    falloff = 1,
  ): number {
    return this.startCameraShakeFromSource(
      ctx,
      options,
      -1,
      epicenter,
      innerRadius,
      outerRadius,
      falloff,
    );
  }
  /**
   * Stop all instances associated with one source.
   *
   * @param source
   * @param immediate
   * @example manager.stopAllCameraShakesFromSource(1);
   */
  stopAllCameraShakesFromSource(source: number, immediate = true): void {
    for (const s of this.state.shakes) if (s.source === source) stopShake(s, immediate);
  }
  /**
   * Stop named instances associated with one source.
   *
   * @param name
   * @param source
   * @param immediate
   * @example manager.stopAllInstancesOfCameraShakeFromSource('explosion', 1);
   */
  stopAllInstancesOfCameraShakeFromSource(name: string, source: number, immediate = true): void {
    for (const s of this.state.shakes)
      if (s.source === source && s.name === name) stopShake(s, immediate);
  }
  /**
   * Alias for controller source-stop calls.
   *
   * @param source
   * @param immediate
   * @example manager.stopCameraShakesFromSource(1);
   */
  stopCameraShakesFromSource(source: number, immediate = true): void {
    this.stopAllCameraShakesFromSource(source, immediate);
  }
  protected validateFov(value: number): void {
    if (!Number.isFinite(value) || value <= 0 || value >= 180)
      throw new Error('Invalid camera fov');
  }
}
