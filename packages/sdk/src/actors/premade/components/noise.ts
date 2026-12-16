import type { GameContext } from '../../../defineGame';
import type { Vec3 } from '../../../types';
import { actors } from '../../query';

/** Serialized, reusable noise record. @example const event: PawnNoise = { active: false, frame: 0, sequence: 0, instigator: 0, loudness: 1, location: { x: 0, y: 0, z: 0 } }; */
export interface PawnNoise {
  active: boolean;
  frame: number;
  sequence: number;
  instigator: number;
  loudness: number;
  location: Vec3;
}
/** Component-owned inbox saved with actor state. @example const inbox: NoiseInbox = { senses: true, sequence: 0, noises: [] }; */
export interface NoiseInbox {
  senses: true;
  sequence: number;
  noises: PawnNoise[];
}

/**
 * Report an authority noise event. Listeners consume it
 * on their next sensing update; records more than one fixed frame old expire.
 * The location is copied. Inbox slots are reused after their high-water mark.
 *
 * @param ctx Fixed-step context.
 * @param location World position in metres.
 * @param loudness Nonnegative distance multiplier.
 * @param instigator Source pawn entity, or zero when unspecified.
 * @example reportNoise(ctx, self.position, 1, self.entity);
 */
export function reportNoise(
  ctx: GameContext,
  location: Vec3,
  loudness: number,
  instigator = 0,
): void {
  if (ctx.net.role === 'client') return;
  if (
    !Number.isFinite(loudness) ||
    loudness < 0 ||
    !Number.isFinite(location.x) ||
    !Number.isFinite(location.y) ||
    !Number.isFinite(location.z)
  )
    throw new Error('Invalid noise event');
  const list = actors.all();
  for (let i = 0; i < list.length; i++) {
    const self = list[i];
    for (let k = 0; k < self.class.order.length; k++) {
      const inbox = self.state[self.class.order[k]] as NoiseInbox | undefined;
      if (!inbox?.senses) continue;
      let slot: PawnNoise | undefined;
      for (let n = 0; n < inbox.noises.length; n++) {
        const event = inbox.noises[n];
        if (ctx.frame - event.frame > 1) event.active = false;
        if (!event.active && !slot) slot = event;
      }
      if (!slot) {
        slot = {
          active: false,
          frame: 0,
          sequence: 0,
          instigator: 0,
          loudness: 0,
          location: { x: 0, y: 0, z: 0 },
        };
        inbox.noises.push(slot);
      }
      slot.active = true;
      slot.frame = ctx.frame;
      slot.sequence = ++inbox.sequence;
      slot.instigator = instigator;
      slot.loudness = loudness;
      slot.location.x = location.x;
      slot.location.y = location.y;
      slot.location.z = location.z;
    }
  }
}
