import { applyManagerRig } from './rigMode';
import { stepPostProcess } from './postProcess';
import { applyProjectionDefaults } from './projection';
import { resetCameraState } from '../camera';
import type { GameContext } from '../defineGame';
import type { ActorHandle } from '../actors/types';
import type { LiveActor } from '../actors/handle';
import { actorState } from '../actors/state';
import { pawnOf, seatOf } from '../actors/framework/possession';
import { requireRuntime } from '../state';
import type { Vec3 } from '../types';
import { copyViewSettings } from './viewSettings';
import { readRigView, writeRigView } from './rigView';
import { blendAlpha, blendPOV, copyPOV } from './blend';
import { calcActorCamera, getActorEyesViewPoint } from './actorView';
import { anglesRotation, rotationAngles } from './limits';
import { stepFade } from './fade';
import { stepShakes } from './shake';
import { CameraModifiers } from './modifiers';
import { CameraManagerControls } from './controls';
import { makeManagerState } from './state';
import type { CameraPOV, CameraModifier, ViewTargetTransitionParams } from './types';

const NO_TRANSITION: ViewTargetTransitionParams = Object.freeze({});

/**
 * One seat's final camera, transitions and effects. Obtain with cameraManager.forSeat.
 * Stored values survive actor snapshots; register callbacks during init in each guest.
 *
 * @example const manager = cameraManager.forSeat(0); manager?.setFOV(60);
 */
export class CameraManager extends CameraManagerControls {
  private readonly stack = new CameraModifiers();
  private readonly angles = { x: 0, y: 0, z: 0 };
  /** Called before modifiers to edit the computed POV. */
  onCalcCamera?: (target: ActorHandle, view: CameraPOV, dt: number) => void;
  /** Called exactly once when a timed transition completes. */
  onBlendComplete?: () => void;
  constructor(readonly seat: number) {
    super();
    this.stack.viewTarget = () => this.viewTarget;
  }
  /** Current controller; resolved again after snapshot restoration. */
  get controller(): ActorHandle {
    const list = actorState().list;
    for (const controller of list)
      if (controller.alive && !controller.pending && seatOf(controller) === this.seat)
        return controller;
    throw new Error('Camera manager seat has no controller');
  }
  /** JSON-safe saved settings and current/previous views. */
  get state(): ReturnType<typeof makeManagerState> {
    const controller = this.controller;
    if (!controller.state['camera:manager'])
      controller.state['camera:manager'] = makeManagerState();
    return controller.state['camera:manager'] as ReturnType<typeof makeManagerState>;
  }
  /** Ordered modifier stack, rebound to the restored saved envelopes. */
  get modifiers(): CameraModifiers {
    this.stack.state = this.state.modifiers;
    return this.stack;
  }
  /** Current explicit target (null restores automatic pawn routing). */
  get viewTarget(): ActorHandle | null {
    const state = actorState(false);
    if (state)
      for (const controller of state.list)
        if (controller.alive && !controller.pending && seatOf(controller) === this.seat)
          return this.actor(controller.state['camera:view-target']);
    return null;
  }
  /** Incoming target while a blend is running. */
  get pendingViewTarget(): ActorHandle | null {
    return this.state.blend.active
      ? (this.actor(this.state.pending) ??
          actorState().byEntity.get(pawnOf(this.controller)) ??
          null)
      : null;
  }
  /** Transition duration/function/exponent, lock state and elapsed time. */
  get blend(): ReturnType<typeof makeManagerState>['blend'] {
    return this.state.blend;
  }
  /** One-step camera-cut flag, cleared by the next update. */
  get gameCameraCutThisFrame(): boolean {
    return this.state.gameCameraCutThisFrame;
  }
  /** Register the game's default modifier definitions during init. */
  set defaultModifiers(value: readonly CameraModifier[]) {
    for (const modifier of value) this.addNewCameraModifier(modifier);
  }
  /** Unlocked fallback vertical FOV in degrees. */
  get defaultFOV(): number {
    return this.state.defaultFOV;
  }
  set defaultFOV(value: number) {
    this.validateFov(value);
    this.state.defaultFOV = value;
  }
  /** Final eye position; borrowed until the next step. */
  get cameraLocation(): Readonly<Vec3> {
    return this.state.final.position;
  }
  /** Final quaternion; borrowed until the next step. */
  get cameraRotation(): Readonly<CameraPOV['rotation']> {
    return this.state.final.rotation;
  }
  /** Final POV; borrowed until the next step. */
  get cameraPOV(): Readonly<CameraPOV> {
    return this.state.final;
  }
  /** Final vertical FOV in degrees. */
  get fovAngle(): number {
    return this.state.final.fovYDeg;
  }
  /**
   * Resolve a saved actor identity without reusing an ECS id.
   *
   * @param id
   */
  private actor(id: unknown): LiveActor<object> | null {
    if (typeof id !== 'number' || id <= 0) return null;
    for (const actor of actorState().list)
      if (actor.alive && !actor.pending && actor.id === id) return actor;
    return null;
  }
  /**
   * Set target, optionally blending from the current view.
   *
   * @param ctx
   * @param target
   * @param params
   * @example manager.setViewTarget(ctx, target, { blendTime: 1, blendFunction: 'cubic' });
   */
  setViewTarget(
    ctx: GameContext,
    target: ActorHandle | null,
    params: ViewTargetTransitionParams = NO_TRANSITION,
  ): void {
    if (ctx.net.role === 'client') return;
    if (
      !Number.isFinite(params.blendTime ?? 0) ||
      !Number.isFinite(params.blendExp ?? 2) ||
      (params.blendExp ?? 2) <= 0
    )
      throw new Error('Invalid camera blend');
    const record = target ? actorState().byEntity.get(target.entity) : null;
    if (target && (record !== target || !record.alive || record.pending)) return;
    const s = this.state,
      next = record?.id ?? 0;
    if (this.controller.state['camera:view-target'] === next && !s.blend.active) return;
    this.controller.state['camera:view-target'] = next || null;
    s.enabled = true;
    if (s.initialized) copyPOV(s.from, s.final);
    else if (ctx.net.role === 'solo') readRigView(requireRuntime().camera, s.from);
    else {
      const facade = this.facade(ctx);
      if (facade) readRigView(facade.state, s.from);
    }
    s.outgoing = s.current;
    s.pending = next;
    s.blend.duration = Math.max(0, params.blendTime ?? 0);
    s.blend.elapsed = 0;
    s.blend.function = params.blendFunction ?? 'linear';
    s.blend.exponent = params.blendExp ?? 2;
    // An interrupted blend starts from its visible pose, not the old outgoing actor.
    s.blend.lockOutgoing = (params.lockOutgoing ?? false) || s.blend.active;
    s.blend.active = s.blend.duration > 0;
    if (!s.blend.active) s.cutPending = true;
  }
  /**
   * Step after attachments. Returns false when ordinary pawn rigs retain ownership.
   *
   * @param ctx
   * @param fallback
   * @example manager.update(ctx);
   */
  update(ctx: GameContext, fallback = true): boolean {
    if (ctx.net.role === 'client') return false;
    const controllers = actorState(false);
    if (!controllers) return false;
    let owner: LiveActor<object> | undefined;
    for (const controller of controllers.list)
      if (controller.alive && !controller.pending && seatOf(controller) === this.seat) {
        owner = controller;
        break;
      }
    if (!owner) return false;
    const s = this.state,
      facade = this.facade(ctx);
    if (!facade) return false;
    if (s.frame === ctx.frame) return false;
    const explicit = this.viewTarget;
    const candidate = actorState().byEntity.get(explicit ? explicit.entity : pawnOf(owner));
    const target =
      candidate?.alive && !candidate.pending
        ? actorState().byEntity.get(candidate.entity)
        : undefined;
    const next = target?.alive ? target.id : 0;
    if (s.current !== next) {
      const old = this.actor(s.current);
      if (old) old.class.spec.onEndViewTarget?.(old, owner, ctx);
      target?.class.spec.onBecomeViewTarget?.(target, owner, ctx);
      s.current = next;
    }
    resetCameraState(s.incoming);
    s.incoming.fovYDeg = s.defaultFOV;
    const rt = requireRuntime();
    const overridden = applyManagerRig(
      s,
      facade,
      target?.entity ??
        (ctx.net.role === 'solo' ? rt.player : (ctx.players.get(this.seat)?.entity ?? 0)),
    );
    const resolved =
      !overridden && target?.alive ? calcActorCamera(target, ctx, s.incoming) : false;
    if (!resolved && !fallback) return false;
    const rigWritten = overridden || rt.cameraWritten;
    if (
      !resolved &&
      !s.enabled &&
      !s.projection.enabled &&
      !s.post.enabled &&
      ctx.net.role !== 'solo'
    ) {
      stepFade(s.fade, ctx.dt);
      s.frame = ctx.frame;
      return false;
    }
    const raw = ctx.net.role === 'solo' ? rt.camera : facade.state;
    if (!s.initialized) {
      readRigView(raw, s.base);
      copyPOV(s.final, s.base);
      s.initialized = true;
    }
    s.frame = ctx.frame;
    s.gameCameraCutThisFrame = s.cutPending;
    s.cutPending = false;
    stepFade(s.fade, ctx.dt);
    if (!resolved) {
      if (rigWritten) readRigView(raw, s.base);
      copyPOV(s.incoming, s.base);
    }
    if (!resolved && !s.enabled && !s.projection.enabled && !s.post.enabled) {
      copyPOV(s.previous, s.final);
      copyPOV(s.final, s.incoming);
      s.lastTime = s.time;
      s.time = ctx.elapsed;
      return false;
    }
    copyPOV(s.previous, s.final);
    s.lastTime = s.time;
    s.time = ctx.elapsed;
    if (resolved) copyPOV(s.base, s.incoming);
    let completed = false;
    if (s.blend.active) {
      const outgoing = this.actor(s.outgoing);
      if (!s.blend.lockOutgoing && outgoing) calcActorCamera(outgoing, ctx, s.from);
      s.blend.elapsed = Math.min(s.blend.duration, s.blend.elapsed + ctx.dt);
      blendPOV(
        s.final,
        s.from,
        s.incoming,
        blendAlpha(s.blend.elapsed / s.blend.duration, s.blend.function, s.blend.exponent),
      );
      if (s.blend.elapsed >= s.blend.duration) {
        s.blend.active = false;
        s.pending = 0;
        completed = true;
      }
    } else copyPOV(s.final, s.incoming);
    if (target) this.onCalcCamera?.(target, s.final, ctx.dt);
    this.modifiers.applyCameraModifiers(s.final, ctx.dt);
    stepShakes(s.shakes, s.final, ctx.dt, this.angles);
    rotationAngles(s.final.rotation, this.angles);
    this.angles.z += s.rig.roll;
    this.processViewRotation(this.angles, ctx.dt);
    anglesRotation(this.angles, s.final.rotation);
    s.final.fovYDeg = s.lockedFOV || s.final.fovYDeg;
    s.final.fovYDeg = Math.max(0.01, Math.min(179.99, s.final.fovYDeg));
    if (!resolved && rigWritten && !s.blend.active && !completed) {
      // Reading state marks ownership, but retains follow/arm/near/far and camera self hiding.
      writeRigView(facade.state, s.base, s.final);
    } else facade.set(s.final.position, s.final.rotation, s.final.fovYDeg);
    if (resolved) copyViewSettings(facade.state, s.incoming);
    applyProjectionDefaults(facade.state, s.projection);
    if (s.post.enabled || this.modifiers.hasPostProcess) {
      const state = facade.state;
      const post = stepPostProcess(state, s.post, ctx.dt);
      this.modifiers.modifyPostProcess(post, ctx.dt);
      state.postProcessSettings = post;
      state.postProcessBlendWeight = 1;
    }
    if (s.gameCameraCutThisFrame) facade.notifyCameraCut();
    if (completed) this.onBlendComplete?.();
    return true;
  }
  /**
   * Owning seated controller.
   *
   * @example const controller = manager.getOwningPlayerController();
   */
  getOwningPlayerController(): ActorHandle {
    return this.controller;
  }
  /**
   * Return the target only if it is possessed by a controller.
   *
   * @example const pawn = manager.getViewTargetPawn();
   */
  getViewTargetPawn(): ActorHandle | null {
    const target = this.actor(this.state.current);
    if (target)
      for (const controller of actorState().list)
        if (controller.alive && pawnOf(controller) === target.entity) return target;
    return null;
  }
  /**
   * Evaluate an actor's camera into caller-owned storage.
   *
   * @param ctx
   * @param actor
   * @param out
   * @example const resolved = manager.calcCamera(ctx, actor, view);
   */
  calcCamera(ctx: GameContext, actor: ActorHandle, out: CameraPOV): boolean {
    out.fovYDeg = this.defaultFOV;
    return calcActorCamera(actor, ctx, out);
  }
  /**
   * Read an actor's eye hook or root pose.
   *
   * @param ctx
   * @param actor
   * @param out
   * @example manager.getActorEyesViewPoint(ctx, actor, view);
   */
  getActorEyesViewPoint(ctx: GameContext, actor: ActorHandle, out: CameraPOV): void {
    getActorEyesViewPoint(actor, ctx, out);
  }
  /**
   * Camera facade for this seat.
   *
   * @param ctx
   */
  private facade(ctx: GameContext): GameContext['camera'] | undefined {
    return ctx.net.role === 'solo'
      ? this.seat === 0
        ? ctx.camera
        : undefined
      : ctx.players.get(this.seat)?.camera;
  }
}
