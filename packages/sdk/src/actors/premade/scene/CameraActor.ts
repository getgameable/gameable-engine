import type { GameContext } from '../../../defineGame';
import { scene } from '../../components';
import { cameraComponent } from '../components/camera';
import { setViewTarget } from '../components/view';
import { actors } from '../../query';
import { defineActor, markPremadeActor } from '../../registry';
import type { ActorHandle } from '../../types';

import { hasTopDownCamera } from '../components/topDownCamera';

const ACTIVE = 'scene:active-camera';
const eye = cameraComponent({ fov: 60 });

/**
 * A placeable camera. The active actor writes its transform every actor step,
 * suppressing the built-in player camera through camera.set's cameraWritten flag.
 * Later game systems can override that frame's view. Activation survives snapshots.
 *
 * @example
 * const view = spawnActor(ctx, CameraActor, { position: { x: 0, y: 2, z: 5 },
 *   props: { fov: 55, activateOnStart: true } });
 * activateCamera(ctx, view);
 */
export const CameraActor = defineActor('CameraActor', {
  description: 'A placeable camera.',
  category: 'Scene',

  propsMeta: {
    fov: {
      description: 'Vertical camera field of view, degrees.',
      unit: 'degrees',
      min: 0,
    },
    autoActivateSeat: {
      description: 'Auto-activate for this seat; -1 disables automatic selection.',
      min: -1,
    },
    activateOnStart: {
      description: 'Select this view during construction; last activation wins.',
    },
  },
  events: [],
  components: { root: scene(), cameraComponent: eye },
  props: { fov: 60, activateOnStart: false, autoActivateSeat: -1 },
  construct(self, ctx) {
    if (self.props.activateOnStart || self.props.autoActivateSeat >= 0) activateCamera(ctx, self);
  },
  tick(self, ctx) {
    if (self.hasTag(ACTIVE) && !hasTopDownCamera(self)) writeCamera(ctx, self);
  },
});

/**
 * The CameraActor's owned component declaration. Instances use actor.component('cameraComponent').
 * Configure(actor, settings) edits saved per-instance settings rather than a shared declaration.
 *
 * @example cameraActorComponent.configure(view, { projection: 'orthographic', orthoWidth: 20 });
 */
export const cameraActorComponent = eye;

/**
 * Mark a CameraActor's next emitted view as a cut, resetting host interpolation.
 *
 * @example notifyCameraCut(view);
 */
export function notifyCameraCut(actor: ActorHandle): void {
  eye.notifyCameraCut(actor);
}

/** Emit one camera actor's view for its selected seat, without temporary records. */
function writeCamera(
  ctx: GameContext,
  actor: ActorHandle<{ fov: number; activateOnStart: boolean; autoActivateSeat?: number }>,
): void {
  const seat = Math.max(0, actor.props.autoActivateSeat ?? 0);
  const view =
    ctx.net.role === 'solo' ? (seat === 0 ? ctx.camera : null) : ctx.players.get(seat)?.camera;
  if (!view) return;
  view.set(actor.position, actor.rotation, actor.props.fov);
  const out = view.state;
  eye.getView(actor, out, 'cameraComponent', true);
  out.fovYDeg += actor.props.fov - eye.fov;
  if (out.desiredFOV !== undefined) out.desiredFOV += actor.props.fov - eye.fov;
}

/**
 * Select an actor as the view target, also writing the current frame immediately.
 * The last activation wins. A dead actor has no effect.
 *
 * @param ctx Running guest context.
 * @param actor Camera actor handle.
 * @example activateCamera(ctx, view);
 */
export function activateCamera(
  ctx: GameContext,
  actor: ActorHandle<{ fov: number; activateOnStart: boolean; autoActivateSeat?: number }>,
): void {
  if (!actor.alive || ctx.net.role === 'client') return;
  const seat = Math.max(0, actor.props.autoActivateSeat ?? 0);
  deactivateCamera(ctx, seat);
  setViewTarget(ctx, seat, actor);
  actor.addTag(ACTIVE);
  writeCamera(ctx, actor);
}

/**
 * Release the view target; normal game/player camera writes resume next step.
 * Without another camera writer the last view remains. Safe to repeat.
 *
 * @param ctx Running guest context.
 * @param seat Seat whose active camera is released; defaults to zero.
 * @example deactivateCamera(ctx);
 */
export function deactivateCamera(ctx: GameContext, seat = 0): void {
  if (ctx.net.role === 'client') return;
  const list = actors.all();
  for (let i = 0; i < list.length; i++) {
    const actor = list[i];
    const props = actor.props as { autoActivateSeat?: number };
    if (Math.max(0, props.autoActivateSeat ?? 0) === seat) actor.removeTag(ACTIVE);
  }
  setViewTarget(ctx, seat, null);
}

markPremadeActor(CameraActor);
