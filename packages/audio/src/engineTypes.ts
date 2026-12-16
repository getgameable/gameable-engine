import type { ConcurrencyOptions } from './concurrency';
import type { BusFx, DistanceLowpass } from './fx';
import type { MusicPlayer, MusicPlayerOptions } from './music';

/** A world-space position, as a plain `[x, y, z]` array. */
export type Vec3 = readonly [number, number, number];

/** A rotation, as a plain `[x, y, z, w]` quaternion (three.js / Jolt order). */
export type Quat = readonly [number, number, number, number];

/** The buses a voice can be routed to. `master` is the sum of the other three. */
export type BusName = 'master' | 'sfx' | 'music' | 'voice';

/** The bus gain nodes, keyed by name. */
export interface AudioBuses {
  /** Sums `sfx`, `music` and `voice`; connected to `context.destination`. */
  readonly master: GainNode;
  /** One-shot gameplay sounds. */
  readonly sfx: GainNode;
  /** Music beds. */
  readonly music: GainNode;
  /** Dialogue and `say` lines. */
  readonly voice: GainNode;
}

/** Options for `createAudioEngine`. */
export interface AudioEngineOptions extends ConcurrencyOptions {
  /**
   * An existing context to drive. When omitted a new `AudioContext` is
   * constructed, which requires a DOM environment. Pass one in tests.
   */
  context?: AudioContext;
  /** Linear gain on the master bus, 0..1. Defaults to 1. */
  masterVolume?: number;
  /**
   * The low-pass every positioned voice gets with distance, or `false` for
   * none. Defaults to `DEFAULT_DISTANCE_LOWPASS` (8 m, 80 m, 2.5 kHz).
   */
  distanceLowpass?: Partial<DistanceLowpass> | false;
  /** Options for the music player (`engine.music`). */
  music?: MusicPlayerOptions;
}

/** One call to {@link AudioEngine.play}. */
export interface PlayArgs {
  /** Guest-minted sound handle. Replaces any sound already using this handle. */
  id: number;
  /** The decoded buffer to play, normally from {@link AudioEngine.decode}. */
  buffer: AudioBuffer;
  /** World position. When given the voice gets an HRTF `PannerNode`. */
  pos?: Vec3;
  /** Linear gain, 0..1. Defaults to 1. */
  volume?: number;
  /** Loop until stopped. Looping voices never end on their own. Defaults to false. */
  loop?: boolean;
  /** Bus to route through. Defaults to `'sfx'`; `'dialogue'` aliases `'voice'`. */
  bus?: BusName | 'dialogue';
  /** Concurrency group. Defaults to the decoded asset id, otherwise this call's id. */
  group?: string;
  /**
   * Context time (seconds, `context.currentTime` clock) to start at, for a
   * sample-accurate scheduled start. Past times start now. Defaults to now.
   */
  when?: number;
  /** Playback-rate multiplier; also scales the natural end time. Defaults to 1. */
  pitch?: number;
}

/** The audio service: everything the host needs to run a frame of sound. */
export interface AudioEngine {
  /** The context the graph lives on. */
  readonly context: AudioContext;
  /** The bus gain nodes. Adjust `bus.gain.value` for mixer sliders. */
  readonly buses: AudioBuses;
  /** The music player: streamed tracks, playlists, stems and the beat clock. */
  readonly music: MusicPlayer;
  /**
   * Handles of sounds that ended naturally or were stolen since the host last
   * cleared this array. {@link AudioEngine.update} appends to it; the host
   * turns each entry into a `sound-ended` event and then clears it with
   * `ended.length = 0`.
   *
   * A voice the game stopped itself — {@link AudioEngine.stop}, or a
   * {@link AudioEngine.play} reusing a live handle — is **not** listed: the
   * game already knows, and reporting it would claim a completion that never
   * happened. Capped at 256 entries so a host that never drains it cannot grow
   * the array without bound.
   */
  readonly ended: number[];
  /**
   * Decode encoded audio bytes, memoised by `id`.
   *
   * @param id Manifest asset id, the cache key.
   * @param data Encoded bytes.
   * @returns The decoded buffer. Repeat calls with the same id share a promise.
   */
  decode(id: string, data: ArrayBuffer): Promise<AudioBuffer>;
  /**
   * Start a voice, silently dropping requests rejected by concurrency limits.
   *
   * @param args What to play, where and how loud.
   */
  play(args: PlayArgs): void;
  /**
   * Current admitted voices (including reserved), reserved voices, and lifetime drop/steal totals.
   * Fade tails are excluded. The returned snapshot is safe for callers to retain.
   *
   * @example
   * ```ts
   * import { createAudioEngine } from 'gameable/audio';
   * const engine = createAudioEngine();
   * console.log(engine.stats().dropped);
   * ```
   */
  stats(): { voices: number; reserved: number; dropped: number; stolen: number };
  /**
   * Stop a voice, optionally fading it out. Nothing is added to {@link AudioEngine.ended}: the
   * caller asked for this, so it is not a completion.
   *
   * @param id The handle passed to {@link AudioEngine.play}. Unknown ids are ignored.
   * @param fadeMs Fade-out before the stop, in milliseconds. 0 (the default) cuts.
   */
  stop(id: number, fadeMs?: number): void;
  /**
   * Set a bus's effects: a preset plus optional overrides. The chain is built
   * on first use and only re-parameterised after that.
   *
   * @param bus The bus.
   * @param fx Preset and overrides.
   * @param fadeMs Ramp from the current setting, in milliseconds.
   */
  setBusFx(bus: BusName, fx: BusFx, fadeMs?: number): void;
  /**
   * How occluded a positioned voice is: 0 clear, 1 behind a wall. Lowers its
   * low-pass cutoff and its gain.
   *
   * @param id The sound handle. Unknown and non-positioned ids are ignored.
   * @param amount 0..1.
   * @param fadeMs Ramp length, in milliseconds.
   */
  setOcclusion(id: number, amount: number, fadeMs?: number): void;
  /**
   * Move the listener.
   *
   * @param pos World position.
   * @param rotQuat Orientation; forward is local -Z, up is local +Y.
   */
  setListener(pos: Vec3, rotQuat: Quat): void;
  /**
   * Change a playing voice's gain.
   *
   * @param id The sound handle. Unknown ids are ignored.
   * @param v Linear gain, 0..1.
   */
  setVolume(id: number, v: number): void;
  /**
   * Retire every voice whose buffer has run out and drain them into `ended`.
   *
   * Timing comes from `context.currentTime`, the clock the voices themselves
   * run on, not from the caller's frame delta: a long frame, a background tab
   * or a `timeScale` change cannot drift the two apart. A suspended context
   * does not advance, and neither does playback, so nothing ends early.
   */
  update(): void;
  /**
   * Resume a context the browser suspended. Safe to call repeatedly.
   *
   * @returns Resolves once the context is running.
   */
  resume(): Promise<void>;
  /** Stop everything, drop the graph, and close a context this engine created. */
  dispose(): void;
}
