import type { GameEvent } from '@gameable/sdk';
import { describe, expect, it } from 'vitest';

import type { CharacterClipEnd } from '../hostCharacters';

import { ClipEvents } from './ClipEvents';

describe('ClipEvents', () => {
  it("sends a clip's end as an anim-event and the movement system's word as a motion-event", () => {
    const drain = new ClipEvents();
    const ends: CharacterClipEnd[] = [
      { entity: 3, clip: 'wave', name: 'ended', time: 1.5 },
      {
        entity: 3,
        clip: 'motion',
        name: 'ended',
        time: 0,
        motion: {
          kind: 'ready',
          name: 'shared',
          reason: '',
          limb: -1,
          object: -1,
          point: [1, 0, 2],
          velocity: [0, 0, 0],
          facing: 0,
          amount: 0,
        },
      },
      { entity: 4, clip: 'left-foot', name: 'step', time: 0.4 },
      {
        entity: 4,
        clip: 'motion',
        name: 'ended',
        time: 0,
        motion: {
          kind: 'failed',
          name: 'hurdle',
          reason: 'too-high',
          limb: 2,
          object: 9,
          point: [0, 0.6, 4],
          velocity: [0, 1, 3],
          facing: 0,
          amount: 0,
        },
      },
    ];
    const events: GameEvent[] = [];
    drain.drain(ends, events);
    expect(ends).toEqual([]);
    expect(events.map((event) => event.tag)).toEqual([
      'anim-event',
      'motion-event',
      'anim-event',
      'motion-event',
    ]);
    expect(events[0].val).toEqual({ entity: 3, clip: 'wave', name: 'ended', time: 1.5 });
    expect(events[1].val).toEqual({
      entity: 3,
      kind: 'ready',
      name: 'shared',
      reason: '',
      limb: -1,
      object: -1,
      point: { x: 1, y: 0, z: 2 },
      velocity: { x: 0, y: 0, z: 0 },
      facing: 0,
      amount: 0,
    });
    expect(events[3].val).toMatchObject({
      entity: 4,
      kind: 'failed',
      name: 'hurdle',
      reason: 'too-high',
      limb: 2,
      object: 9,
      velocity: { x: 0, y: 1, z: 3 },
    });
    // the next step's events are the same pooled records, rewritten
    const first = events[1];
    const again: GameEvent[] = [];
    drain.drain(
      [
        {
          entity: 7,
          clip: 'motion',
          name: 'ended',
          time: 0,
          motion: {
            kind: 'arrived',
            name: 'walk',
            reason: '',
            limb: -1,
            object: -1,
            point: [5, 0, 5],
            velocity: [0, 0, 0],
            facing: 1.5,
            amount: 0.08,
          },
        },
      ],
      again,
    );
    expect(again[0]).toBe(first);
    expect(again[0].val).toMatchObject({
      entity: 7,
      kind: 'arrived',
      name: 'walk',
      facing: 1.5,
      amount: 0.08,
    });
    drain.drain(null, again);
    expect(again).toHaveLength(1);
  });
});
