import { describe, expect, it } from 'vitest';
import type { AudioEngine } from '@gameable/audio';
import type { GameEvent } from '@gameable/sdk';
import { MusicEvents } from './MusicEvents';

describe('MusicEvents', () => {
  it('drains beats and tracks into reusable events with stable callbacks', () => {
    const queue = new MusicEvents();
    const events: GameEvent[] = [];
    const callbacks: unknown[] = [];
    const audio = {
      music: {
        drain(
          onBeat: (tick: { beat: number; bar: number; beatInBar: number; lateMs: number }) => void,
          onTrack: (index: number) => void,
        ) {
          callbacks.push(onBeat, onTrack);
          onBeat({ beat: 5, bar: 1, beatInBar: 1, lateMs: 4 });
          onTrack(1);
        },
      },
    } as unknown as AudioEngine;
    queue.drain(audio, events, [10, 20], true);
    expect(events).toEqual([
      { tag: 'beat', val: { beat: 5, bar: 1, beatInBar: 1, lateMs: 4 } },
      { tag: 'music-track', val: { index: 1, asset: 20 } },
    ]);
    const [beat, track] = events;
    events.length = 0;
    queue.drain(audio, events, [10, 30], true);
    expect(events[0]).toBe(beat);
    expect(events[1]).toBe(track);
    expect(callbacks[2]).toBe(callbacks[0]);
    expect(callbacks[3]).toBe(callbacks[1]);
    expect(events[1].val).toEqual({ index: 1, asset: 30 });
    events.length = 0;
    queue.drain(audio, events, [], false);
    expect(events).toEqual([]);
    queue.drain(null, events, [], false);
  });
});
