/**
 * The character bridge's clip ends as pooled `anim-event` guest events: a once-only clip
 * that finished is `name: 'ended'`, a looping clip that came round is `name: 'loop'`, both
 * with the clip's local time; a physics body's `hit`, `fell` and `recovered` ride on the
 * clip `ragdoll`. What the movement system says (a record with `motion`: its set has the
 * body, a walk arrived, an action's moments, why one failed) goes out as a `motion-event`.
 */
import type { GameEvent } from '@gameable/sdk';

import type { CharacterClipEnd } from '../hostCharacters';

/** One `anim-event`. */
type AnimEvent = Extract<GameEvent, { tag: 'anim-event' }>;
/** One `motion-event`. */
type MotionGameEvent = Extract<GameEvent, { tag: 'motion-event' }>;

/** Turns the clips' ends into guest events from a pool rewound every step. */
export class ClipEvents {
  /** Pooled `anim-event`s, rewound every step like the sounds'. */
  private readonly pool: AnimEvent[] = [];
  /** Pooled `motion-event`s, rewound every step too. */
  private readonly motionPool: MotionGameEvent[] = [];

  /**
   * Drain the bridge's clip ends onto a guest event queue, and empty them.
   *
   * @param ends The bridge's clip ends (`CharacterBridge.clipEnds`), or null without a bridge.
   * @param events The queue the next tick reads.
   * @returns Nothing.
   */
  drain(ends: CharacterClipEnd[] | null, events: GameEvent[]): void {
    if (ends === null || ends.length === 0) return;
    let motions = 0;
    for (let i = 0; i < ends.length; i += 1) {
      const said = ends[i].motion;
      if (said !== undefined) {
        let event = this.motionPool[motions] as MotionGameEvent | undefined;
        if (event === undefined) {
          event = {
            tag: 'motion-event',
            val: {
              entity: 0,
              kind: 'ready',
              name: '',
              reason: '',
              limb: -1,
              object: -1,
              point: { x: 0, y: 0, z: 0 },
              velocity: { x: 0, y: 0, z: 0 },
              facing: 0,
              amount: 0,
            },
          };
          this.motionPool[motions] = event;
        }
        motions += 1;
        const val = event.val;
        val.entity = ends[i].entity;
        val.kind = said.kind;
        val.name = said.name;
        val.reason = said.reason;
        val.limb = said.limb;
        val.object = said.object;
        val.point.x = said.point[0];
        val.point.y = said.point[1];
        val.point.z = said.point[2];
        val.velocity.x = said.velocity[0];
        val.velocity.y = said.velocity[1];
        val.velocity.z = said.velocity[2];
        val.facing = said.facing;
        val.amount = said.amount;
        events.push(event);
        continue;
      }
      let event = this.pool[i] as AnimEvent | undefined;
      if (event === undefined) {
        event = { tag: 'anim-event', val: { entity: 0, clip: '', name: '', time: 0 } };
        this.pool[i] = event;
      }
      const end = ends[i];
      event.val.entity = end.entity;
      event.val.clip = end.clip;
      event.val.name = end.name;
      event.val.time = end.time;
      events.push(event);
    }
    ends.length = 0;
  }
}
