/** Pooled music events drained once per fixed step. */
import type { AudioEngine } from '@gameable/audio';
import type { GameEvent } from '@gameable/sdk';

type Beat = Extract<GameEvent, { tag: 'beat' }>;
type Track = Extract<GameEvent, { tag: 'music-track' }>;
/** Converts the host music clock into guest events. */
export class MusicEvents {
  private readonly beats: Beat[] = [];
  private readonly tracks: Track[] = [];
  private beatCount = 0;
  private trackCount = 0;
  private events: GameEvent[] = [];
  private assets: readonly number[] = [];
  private enabled = false;
  private readonly onBeat = (tick: {
    beat: number;
    bar: number;
    beatInBar: number;
    lateMs: number;
  }): void => {
    if (!this.enabled) return;
    const i = this.beatCount++;
    let event = this.beats[i] as Beat | undefined;
    if (event === undefined) {
      event = { tag: 'beat', val: { beat: 0, bar: 0, beatInBar: 0, lateMs: 0 } };
      this.beats[i] = event;
    }
    event.val.beat = tick.beat;
    event.val.bar = tick.bar;
    event.val.beatInBar = tick.beatInBar;
    event.val.lateMs = tick.lateMs;
    this.events.push(event);
  };
  private readonly onTrack = (index: number): void => {
    if (!this.enabled) return;
    const i = this.trackCount++;
    let event = this.tracks[i] as Track | undefined;
    if (event === undefined) {
      event = { tag: 'music-track', val: { index: 0, asset: 0 } };
      this.tracks[i] = event;
    }
    event.val.index = index;
    event.val.asset = this.assets[index] ?? 0;
    this.events.push(event);
  };
  /**
   * Drain with stable callbacks.
   *
   * @param audio Audio service, if present.
   * @param events Guest event queue.
   * @param assets Current track handles.
   * @param enabled Whether the guest requested a bpm.
   */
  drain(
    audio: AudioEngine | null,
    events: GameEvent[],
    assets: readonly number[],
    enabled: boolean,
  ): void {
    this.beatCount = 0;
    this.trackCount = 0;
    this.events = events;
    this.assets = assets;
    this.enabled = enabled;
    audio?.music.drain(this.onBeat, this.onTrack);
  }
}
