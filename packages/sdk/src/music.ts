import { assetId } from './assets';
import { requireRuntime } from './state';
import type { BeatQuantize } from './types';

/** Music playback options.
 *
 * @example `music.play('theme', { bpm: 120 });`
 */
export interface MusicOptions {
  /** Beats per minute; zero disables the clock. */
  bpm?: number;
  /** Beats in each bar; defaults to four. */
  beatsPerBar?: number;
  /** Seconds to beat zero. */
  firstBeat?: number;
  /** Crossfade duration. */
  fadeMs?: number;
  /** Starting grid; defaults to now. */
  start?: BeatQuantize;
  /** Loop playback. */
  loop?: boolean;
  /** Linear gain. */
  volume?: number;
}
/** Stem playback options.
 *
 * @example `music.stems(['drums', 'bass'], { gains: [1, 0] });`
 */
export interface StemOptions extends MusicOptions {
  /** Initial gains; missing entries mean one. */
  gains?: readonly number[];
}

/** Resolve into per-runtime scratch storage, never allocating per call.
 *
 * @param assets Manifest ids or handles.
 * @returns Whether every asset resolved.
 */
function resolve(assets: string | number | readonly (string | number)[]): boolean {
  const out = requireRuntime().music.assets;
  const count = typeof assets === 'string' || typeof assets === 'number' ? 1 : assets.length;
  out.length = count;
  for (let i = 0; i < count; i += 1) {
    const value = typeof assets === 'string' || typeof assets === 'number' ? assets : assets[i];
    const id = typeof value === 'string' ? assetId(value) : value;
    if (id === 0) return false;
    out[i] = id;
  }
  return true;
}
/** Queue resolved music.
 *
 * @param stems Whether these are stems.
 * @param options Playback options.
 */
function play(stems: boolean, options?: StemOptions): void {
  const rt = requireRuntime();
  const m = rt.music;
  rt.commands.playMusic(
    stems ? m.empty : m.assets,
    stems ? m.assets : m.empty,
    options?.gains ?? m.empty,
    options?.bpm ?? 0,
    options?.beatsPerBar ?? 4,
    options?.firstBeat ?? 0,
    options?.fadeMs ?? 0,
    options?.start ?? 'now',
    options?.loop ?? false,
    options?.volume ?? 1,
  );
  // A new play restarts the beat count: the last one's beat no longer says where we are.
  m.hasBeat = false;
  m.bpm = options?.bpm ?? 0;
  m.beatsPerBar = options?.beatsPerBar || 4;
}
/** Music and the guest's beat clock.
 *
 * @example
 * ```ts
 * import { music } from 'gameable';
 * music.play('theme', { bpm: 120 });
 * music.layer(1, 0.5, 200);
 * ```
 */
export const music = {
  /** Stream a track or playlist.
   *
   * @param assets Manifest ids or handles.
   * @param options Playback options.
   */
  play(assets: string | number | readonly (string | number)[], options?: MusicOptions): void {
    if (resolve(assets)) play(false, options);
  },
  /** Play synchronized stems.
   *
   * @param assets Manifest ids or handles.
   * @param options Playback options and gains.
   */
  stems(assets: readonly (string | number)[], options?: StemOptions): void {
    if (resolve(assets)) play(true, options);
  },
  /** Change a stem gain.
   *
   * @param index Stem index.
   * @param gain Linear gain.
   * @param fadeMs Ramp duration.
   */
  layer(index: number, gain: number, fadeMs = 0): void {
    requireRuntime().commands.setMusicLayer(index, gain, fadeMs);
  },
  /** Stop music.
   *
   * @param fadeMs Fade duration.
   */
  stop(fadeMs = 0): void {
    const rt = requireRuntime();
    rt.commands.stopMusic(fadeMs);
    rt.music.hasBeat = false;
  },
  /** Last heard beat number. */
  get beat(): number {
    return requireRuntime().music.beat;
  },
  /** Last heard bar number. */
  get bar(): number {
    return requireRuntime().music.bar;
  },
  /** Last heard beat within the bar. */
  get beatInBar(): number {
    return requireRuntime().music.beatInBar;
  },
  /** Tempo of the last playback request. */
  get bpm(): number {
    return requireRuntime().music.bpm;
  },
  /** Beats per bar of the last playback request. */
  get beatsPerBar(): number {
    return requireRuntime().music.beatsPerBar;
  },
  /** Signed milliseconds since the nearest beat; negative when it is still ahead.
   *
   * @returns Offset, or NaN before a beat or without a tempo.
   */
  offsetMs(): number {
    const rt = requireRuntime();
    const m = rt.music;
    if (!m.hasBeat || m.bpm <= 0) return NaN;
    const period = 60000 / m.bpm;
    const elapsed = m.lateMs + (rt.elapsed - m.arrivedAt) * 1000;
    return elapsed - Math.round(elapsed / period) * period;
  },
  /**
   * The number of the beat nearest to now, as heard: the beat `offsetMs()` measures from. A
   * press just before beat 12 gives 12, just after it also 12, so a chart of beat numbers is
   * judged with `nearestBeat() === note` and `Math.abs(offsetMs())`.
   *
   * @example
   * ```ts
   * import { music } from 'gameable';
   *
   * if (music.nearestBeat() === 12 && Math.abs(music.offsetMs()) <= 45) console.log('perfect');
   * ```
   * @returns The beat number, or NaN before a beat or without a tempo.
   */
  nearestBeat(): number {
    const rt = requireRuntime();
    const m = rt.music;
    if (!m.hasBeat || m.bpm <= 0) return NaN;
    const elapsed = m.lateMs + (rt.elapsed - m.arrivedAt) * 1000;
    return m.beat + Math.round(elapsed / (60000 / m.bpm));
  },
};
