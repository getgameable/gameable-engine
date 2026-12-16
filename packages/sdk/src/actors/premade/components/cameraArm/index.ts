import { stepActorAttachments } from '../../../attachment';
import { afterAttachmentSteps, attachmentSockets } from '../../../stepHooks';
import { actorState } from '../../../state';
import { armRecord, arms, STATE } from './state';
import type { CameraArmComponent, CameraArmOptions } from './types';
import { stepCameraArm } from './step';
import './catalog';

export type { CameraArmComponent, CameraArmOptions } from './types';
export { stepCameraArm } from './step';

/**
 * Hold children behind an origin with collision retraction and deterministic lag.
 * Settings belong to the declaration; lag history and reader results live in actor
 * state and survive saves. Offsets are metres; inheritance uses YXZ angles.
 * Position lag smooths the origin, rotation lag smooths the boom orientation,
 * and collision is applied last so damping cannot move the eye through a wall.
 * Defaults retain ray probing, all-axis inheritance and disabled lag.
 *
 * @param length Unshortened boom length in metres.
 * @param opts Local transform and boom settings.
 * @returns A scene declaration with allocation-free readers for its arm entities.
 *
 * @example const arm = cameraArm(4, { probeSize: 0.12, socketOffset: [0.5, 0, 0] });
 */
export function cameraArm(length: number, opts: CameraArmOptions = {}): CameraArmComponent {
  const settings = {
    length,
    collide: opts.doCollisionTest ?? opts.collide ?? true,
    doCollisionTest: opts.doCollisionTest ?? opts.collide ?? true,
    probeMargin: opts.probeMargin ?? 0.2,
    probeSize: opts.probeSize ?? 0,
    probeMask: opts.probeMask,
    targetOffset: opts.targetOffset ?? ([0, 0, 0] as const),
    socketOffset: opts.socketOffset ?? ([0, 0, 0] as const),
    rotation: opts.rotation,
    usePawnControlRotation: opts.usePawnControlRotation ?? true,
    inheritPitch: opts.inheritPitch ?? true,
    inheritYaw: opts.inheritYaw ?? true,
    inheritRoll: opts.inheritRoll ?? true,
    lagSpeed: opts.lagSpeed ?? 0,
    rotationLag: opts.rotationLag ?? false,
    rotationLagSpeed: opts.rotationLagSpeed ?? 10,
    lagSubstepping: opts.lagSubstepping ?? false,
    lagMaxTimeStep: opts.lagMaxTimeStep ?? 1 / 60,
    lagMaxDistance: opts.lagMaxDistance ?? 0,
    clampToPhysicsStep: opts.clampToPhysicsStep ?? false,
  };
  for (const value of [
    length,
    settings.probeMargin,
    settings.probeSize,
    settings.lagSpeed,
    settings.rotationLagSpeed,
    settings.lagMaxTimeStep,
    settings.lagMaxDistance,
  ])
    if (!Number.isFinite(value) || value < 0) throw new Error('Invalid spring arm setting');
  if (settings.lagMaxTimeStep === 0) throw new Error('Invalid spring arm timestep');
  for (const value of [...settings.targetOffset, ...settings.socketOffset])
    if (!Number.isFinite(value)) throw new Error('Invalid spring arm offset');
  const component: CameraArmComponent = {
    ...opts,
    kind: 'scene',
    create(self, _ctx, name) {
      const records = (self.state[STATE] ??= {}) as Record<string, number[]>;
      const socket = new Array<number>(51).fill(0);
      socket[6] = socket[19] = socket[23] = socket[27] = socket[31] = socket[45] = socket[49] = 1;
      socket[11] = -1;
      records[name] = socket;
    },
    step(self, ctx, name) {
      stepActorAttachments();
      stepCameraArm(self, ctx, name);
    },
    desiredRotation(entity, out) {
      return readRotation(entity, out, 24);
    },
    targetRotation(entity, out) {
      return readRotation(entity, out, 28);
    },
    unfixedPosition(entity, out) {
      const s = armRecord(entity, component);
      if (!s) return false;
      out.x = s[32];
      out.y = s[33];
      out.z = s[34];
      return true;
    },
    collisionFixApplied(entity) {
      return armRecord(entity, component)?.[35] === 1;
    },
    targetArmLength(entity) {
      return armRecord(entity, component)?.[50] ?? null;
    },
  };
  /**
   * Copy a saved quaternion into caller-owned storage.
   *
   * @param entity Arm component entity.
   * @param out Quaternion to overwrite.
   * @param offset Quaternion start in persisted storage.
   * @returns Whether the entity belongs to this declaration and has stepped.
   */
  function readRotation(
    entity: number,
    out: Parameters<CameraArmComponent['targetRotation']>[1],
    offset: number,
  ): boolean {
    const s = armRecord(entity, component);
    if (!s) return false;
    out.x = s[offset];
    out.y = s[offset + 1];
    out.z = s[offset + 2];
    out.w = s[offset + 3];
    return true;
  }
  arms.set(component, settings);
  return component;
}

/**
 * Borrow the saved world socket for the children of an arm entity.
 *
 * @param entity Parent entity.
 * @returns Endpoint xyz and quaternion xyzw, or null before the first step.
 *
 * @example const socket = cameraArmSocket(armEntity);
 */
export function cameraArmSocket(entity: number): readonly number[] | null {
  return armRecord(entity);
}

attachmentSockets.push((parent, out) => {
  const socket = cameraArmSocket(parent);
  if (!socket) return false;
  for (let i = 0; i < 7; i++) out[i] = socket[i];
  return true;
});

afterAttachmentSteps.push((ctx) => {
  const state = actorState(false);
  if (!state) return;
  for (let i = 0; i < state.limit; i++) {
    const actor = state.list[i];
    if (!actor.alive || actor.pending) continue;
    for (let k = 0; k < actor.class.order.length; k++)
      if (stepCameraArm(actor, ctx, actor.class.order[k])) stepActorAttachments();
  }
});
