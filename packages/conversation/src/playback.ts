import type { ServerAction } from './actions';

/**
 * Face frames, with seconds relative to their audio chunk: 52 weights in ARKit-52 order, or, when the session asked
 * the conversation service for the head model's own face (`a2f=isaac-gnm`), its 383 expression codes.
 */
export interface FaceFrame {
  timeCode: number;
  blendshapeWeights: readonly number[];
}
/** One bounded speech performance, already decoded from the service wire format. */
export interface SpeechChunk {
  pcm: Uint8Array;
  text: string;
  frames: readonly FaceFrame[];
  /** A prepared performance's gesture, or the first action's name (the older road). */
  gesture?: string;
  /** The actions the service sent with this sentence (its own clips, or stock tags), as the studio reads them. */
  actions?: readonly ServerAction[];
  /** The sentence's number in its reply (what an `ActionTracks` message names). */
  sentenceNum?: number;
  /** This chunk continues a sentence whose first chunk already carried its text. */
  continuation?: boolean;
}
/** What a face vector holds: ARKit-52 weights, or the head model's native `gnm` coefficients. */
export type SpeechFaceSpace = 'arkit52' | 'gnm';
/** A sentence as the player scheduled it: its loudness ahead of time, on the audio clock. */
export interface ScheduledSentence {
  text: string;
  sentenceNum: number;
  /** When it starts, on `clock`. */
  at: number;
  /** Seconds per level (1/50). */
  step: number;
  /** Its loudness, 0..1, one per `step` seconds (`voiceLoudness`). */
  levels: Float32Array;
  /** The audio clock the sentence is scheduled on. */
  clock: () => number;
  /**
   * Its face frames as they came, their times from `at`: a drawn mouth is planned over the whole sentence
   * (`gameable/character`, `DrawnFace.speak`).
   */
  frames: readonly FaceFrame[];
}
/** Presentation callbacks run on the audio clock. */
export interface SpeechPresentation {
  subtitle(text: string, continuation?: boolean): void;
  /**
   * The face now. `space` says what `weights` holds: 52 ARKit weights in [0, 1] (`arkit52`), or, from native frames,
   * the head's 387 `gnm` coefficients (the character bridge takes both as they are:
   * `characters.setExpression(entity, space, weights)`). A presentation that only drives ARKit may ignore `space`:
   * a player made without `gnmVoice` never sends `gnm`.
   */
  expression(weights: Float32Array, space: SpeechFaceSpace): void;
  gesture(id: string): void;
  /**
   * The sentence's actions, the moment its voice starts (the studio plays a reply's clip as its sentence is spoken,
   * never ahead of the words it goes with).
   */
  actions?(actions: readonly ServerAction[], sentenceNum: number): void;
  /**
   * A sentence was scheduled: its whole loudness and its words are known before it plays (the studio plans the
   * talking gestures from the two at this moment).
   */
  scheduled?(sentence: ScheduledSentence): void;
  speaking(active: boolean): void;
  reset(): void;
}
/** The loudness meter's rate: fifty levels a second (the studio's `LEVEL_FPS`). */
export const LEVEL_FPS = 50;
/** Seconds per loudness level. */
export const LEVEL_STEP = 1 / LEVEL_FPS;
/** The service's sample rate. */
const SAMPLE_RATE = 16000;
/**
 * A sentence's loudness from its sound, fifty a second (the studio's `loudness`): the RMS of each
 * 20 ms, on the meter's own scale (0 at a whisper's floor, 1 at a raised voice).
 *
 * @param pcm Mono PCM16 at 16 kHz, little-endian.
 * @returns One level per 20 ms, 0..1.
 * @example
 * ```ts
 * import { voiceLoudness } from 'gameable/conversation';
 * console.log(voiceLoudness(new Uint8Array(3200)).length); // 5
 * ```
 */
export function voiceLoudness(pcm: Uint8Array): Float32Array {
  const samples = Math.floor(pcm.length / 2);
  const step = Math.round(SAMPLE_RATE / LEVEL_FPS);
  const out = new Float32Array(Math.ceil(samples / step));
  const view = new DataView(pcm.buffer, pcm.byteOffset, samples * 2);
  for (let i = 0, k = 0; i < samples; i += step, k++) {
    let sum = 0;
    const n = Math.min(step, samples - i);
    for (let j = 0; j < n; j++) {
      const s = view.getInt16((i + j) * 2, true) / 32768;
      sum += s * s;
    }
    const rms = Math.sqrt(sum / Math.max(1, n));
    out[k] = Math.min(1, Math.max(0, (rms - 0.012) / 0.09));
  }
  return out;
}
/** ARKit weights in one frame. */
export const ARKIT_FRAME_WIDTH = 52;
/** The head model's expression codes in one native frame (`a2f=isaac-gnm`). */
export const GNM_FRAME_WIDTH = 383;
/** The `gnm` expression space: the 383 coefficients, then a four-wide gaze tail the player leaves at zero. */
export const GNM_SPACE_DIM = 387;
/** How many standard deviations of the voice model's training spread a coefficient may reach. */
export const GNM_CLAMP_STD = 3;
/**
 * The voice model's published information, which turns a native frame's codes into head coefficients:
 * coefficient = scale x (code - offset), held within `limit` (see {@link parseGnmVoice}).
 */
export interface GnmVoice {
  scale: Float32Array;
  offset: Float32Array;
  /**
   * Per coefficient, GNM_CLAMP_STD x |std x scale| (std: the spread the voice model was trained with). Past it the
   * head model's lips cross and the splats on them tear, so each coefficient is held inside. Absent when the file
   * carries no std.
   */
  limit?: Float32Array;
}
/** Options for {@link createSpeechPlayer}. */
export interface SpeechPlayerOptions {
  /**
   * Take native frames: the parsed voice information ({@link parseGnmVoice}), or a getter while it loads (null then:
   * the audio plays and the face rests). Without it a 383-wide chunk is refused, as it always was.
   */
  gnmVoice?: GnmVoice | (() => GnmVoice | null);
}
/**
 * Read a voice information file (`gnm_voice.json`: `scale`, `offset` and optionally `std`, 383 numbers each).
 *
 * @param raw The parsed JSON.
 * @returns The voice, with `limit` when the file carries a valid `std`; null when it cannot be used.
 */
export function parseGnmVoice(raw: unknown): GnmVoice | null {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    scale?: unknown;
    offset?: unknown;
    std?: unknown;
  };
  if (!Array.isArray(r.scale) || !Array.isArray(r.offset)) return null;
  if (r.scale.length !== GNM_FRAME_WIDTH || r.offset.length !== GNM_FRAME_WIDTH) return null;
  const scale = Float32Array.from(r.scale, Number);
  const offset = Float32Array.from(r.offset, Number);
  if (!scale.every(Number.isFinite) || !offset.every(Number.isFinite)) return null;
  if (!Array.isArray(r.std) || r.std.length !== GNM_FRAME_WIDTH) return { scale, offset };
  const std = r.std.map(Number);
  if (!std.every((v) => Number.isFinite(v) && v >= 0)) return { scale, offset };
  const limit = Float32Array.from(std, (v, k) => GNM_CLAMP_STD * Math.abs(v * scale[k]));
  return { scale, offset, limit };
}
/**
 * One native frame's codes as head coefficients, each held within the voice's limit, with a zero gaze tail.
 *
 * @param codes The frame's 383 codes as the service sends them.
 * @param voice The voice information.
 * @param out Output of length GNM_SPACE_DIM, reused.
 * @returns out.
 */
export function gnmCoefficients(
  codes: ArrayLike<number>,
  voice: GnmVoice,
  out: Float32Array = new Float32Array(GNM_SPACE_DIM),
): Float32Array {
  const limit = voice.limit;
  for (let k = 0; k < GNM_FRAME_WIDTH; k++) {
    const v = voice.scale[k] * (codes[k] - voice.offset[k]);
    const safe = Number.isFinite(v) ? v : 0;
    out[k] = limit === undefined ? safe : Math.max(-limit[k], Math.min(limit[k], safe));
  }
  out.fill(0, GNM_FRAME_WIDTH);
  return out;
}
/**
 * The space a chunk's frames drive, from their width.
 *
 * @param width Numbers per frame.
 * @param native Whether the player takes native frames (it was given `gnmVoice`).
 * @returns `arkit52` for 52, `gnm` for 383 when native frames are taken; null for anything else (refused).
 */
export function faceSpaceOf(width: number, native: boolean): SpeechFaceSpace | null {
  if (width === ARKIT_FRAME_WIDTH) return 'arkit52';
  if (width === GNM_FRAME_WIDTH && native) return 'gnm';
  return null;
}
interface Scheduled {
  source: AudioBufferSourceNode;
  start: number;
  end: number;
  chunk: SpeechChunk;
  announced: boolean;
  cursor: number;
  /** The sentence's loudness, one per LEVEL_STEP seconds from `start`. */
  levels: Float32Array;
  /** Native frames only: their coefficients, frames x 383 (null: the voice was not there yet, the face rests). */
  gnm?: Float32Array | null;
}
/** Audio-clock speech queue; update reuses a single facial vector. */
export interface SpeechPlayer {
  enqueue(chunk: SpeechChunk): void;
  update(): void;
  stop(): void;
  dispose(): void;
  /** The voice's loudness right now, 0..1 (the studio's level meter). */
  level(): number;
  /** The loudness `seconds` from now, 0..1: a sentence's whole loudness is scheduled before it plays. */
  levelAhead(seconds: number): number;
  /** The audio clock the sentences are scheduled on, seconds. */
  clock(): number;
}
/** Native frames ease in over the first 0.1 s of a run of speech and out over its last 0.15 s. */
const EASE_IN_S = 0.1;
const EASE_OUT_S = 0.15;
const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/**
 * Build a bounded PCM player. The caller creates/resumes the context in a user gesture.
 *
 * Frames 52 wide play as ARKit-52 weights. Frames 383 wide (the head model's own face, `a2f=isaac-gnm`) play as the
 * head's `gnm` coefficients when `options.gnmVoice` is given: coefficient = scale x (code - offset), held within
 * GNM_CLAMP_STD x |std x scale|, interpolated at the frames' own times and eased in and out at the ends of a run of
 * speech; without it they are refused.
 *
 * @param context Shared or dedicated audio clock.
 * @param presentation Subtitles, gestures and facial rig.
 * @param destination Voice bus; defaults to the context destination.
 * @param options Native frames (`gnmVoice`).
 * @returns A player which owns only its sources, not the context.
 */
export function createSpeechPlayer(
  context: AudioContext,
  presentation: SpeechPresentation,
  destination: AudioNode = context.destination,
  options: SpeechPlayerOptions = {},
): SpeechPlayer {
  const queue: Scheduled[] = [];
  const weights = new Float32Array(52);
  const gnm = new Float32Array(GNM_SPACE_DIM);
  const native = options.gnmVoice !== undefined;
  const voiceNow = (): GnmVoice | null =>
    typeof options.gnmVoice === 'function' ? options.gnmVoice() : (options.gnmVoice ?? null);
  let end = 0;
  let runStart = 0;
  let active = false;
  let announcedSentence: number | undefined;
  let disposed = false;
  let gnmShown = false;
  /** Native coefficients back to neutral, once, when they were the last thing shown. */
  const restGnm = (): void => {
    if (!gnmShown) return;
    gnm.fill(0);
    presentation.expression(gnm, 'gnm');
    gnmShown = false;
  };
  /** The loudness at a moment of the audio clock, from the scheduled sentences (0 between and after them). */
  const levelAt = (at: number): number => {
    for (const c of queue) {
      if (at < c.start) return 0;
      const x = (at - c.start) / LEVEL_STEP;
      if (x >= c.levels.length) continue;
      const i = Math.floor(x);
      const a = c.levels[i];
      const b = i + 1 < c.levels.length ? c.levels[i + 1] : 0;
      return Math.min(1, Math.max(0, a + (b - a) * (x - i)));
    }
    return 0;
  };
  const stop = (): void => {
    for (const item of queue) {
      item.source.onended = null;
      item.source.stop();
      item.source.disconnect();
    }
    queue.length = 0;
    announcedSentence = undefined;
    end = context.currentTime;
    restGnm();
    weights.fill(0);
    presentation.expression(weights, 'arkit52');
    presentation.subtitle('');
    presentation.reset();
    if (active) presentation.speaking(false);
    active = false;
  };
  return {
    enqueue(chunk) {
      if (disposed) throw new Error('Speech player disposed');
      if (
        chunk.pcm.length === 0 ||
        chunk.pcm.length % 2 !== 0 ||
        chunk.pcm.length > 960000 ||
        chunk.frames.length > 1800 ||
        chunk.text.length > 8192
      )
        throw new Error('Invalid speech chunk');
      const duration = chunk.pcm.length / 32000;
      const start = Math.max(context.currentTime + 0.02, end);
      if (queue.length >= 64 || start + duration - context.currentTime > 30)
        throw new Error('Speech buffer full');
      const width =
        faceSpaceOf(chunk.frames.at(0)?.blendshapeWeights.length ?? 0, native) === 'gnm'
          ? GNM_FRAME_WIDTH
          : 52;
      let previous = -1;
      for (const frame of chunk.frames) {
        if (
          !Number.isFinite(frame.timeCode) ||
          frame.timeCode < previous ||
          frame.timeCode < 0 ||
          frame.timeCode > 30 ||
          frame.blendshapeWeights.length !== width ||
          frame.blendshapeWeights.some((v) => !Number.isFinite(v))
        )
          throw new Error('Invalid facial track');
        previous = frame.timeCode;
      }
      let coefficients: Float32Array | null | undefined;
      if (width === GNM_FRAME_WIDTH) {
        const voice = voiceNow();
        coefficients = null;
        if (voice !== null) {
          const rows = new Float32Array(chunk.frames.length * GNM_FRAME_WIDTH);
          const row = new Float32Array(GNM_SPACE_DIM);
          chunk.frames.forEach((frame, i) => {
            gnmCoefficients(frame.blendshapeWeights, voice, row);
            rows.set(row.subarray(0, GNM_FRAME_WIDTH), i * GNM_FRAME_WIDTH);
          });
          coefficients = rows;
        }
      }
      const buffer = context.createBuffer(1, chunk.pcm.length / 2, 16000);
      const channel = buffer.getChannelData(0);
      const view = new DataView(chunk.pcm.buffer, chunk.pcm.byteOffset, chunk.pcm.byteLength);
      for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(destination);
      try {
        source.start(start);
      } catch (error) {
        source.disconnect();
        throw error;
      }
      if (queue.length === 0) runStart = start;
      end = start + duration;
      const levels = voiceLoudness(chunk.pcm);
      const item: Scheduled = { source, start, end, chunk, announced: false, cursor: 0, levels };
      if (coefficients !== undefined) item.gnm = coefficients;
      queue.push(item);
      presentation.scheduled?.({
        text: chunk.text,
        sentenceNum: chunk.sentenceNum ?? 0,
        at: start,
        step: LEVEL_STEP,
        levels,
        clock: () => context.currentTime,
        frames: chunk.frames,
      });
    },
    level() {
      return levelAt(context.currentTime);
    },
    levelAhead(seconds) {
      return levelAt(context.currentTime + Math.max(0, seconds));
    },
    clock() {
      return context.currentTime;
    },
    update() {
      const now = context.currentTime;
      while (queue.length > 0 && queue[0].end <= now) {
        queue[0].source.disconnect();
        queue.shift();
      }
      const item = queue.at(0);
      if (item === undefined) {
        if (active) {
          restGnm();
          weights.fill(0);
          presentation.expression(weights, 'arkit52');
          presentation.subtitle('');
          presentation.reset();
          presentation.speaking(false);
          active = false;
        }
        return;
      }
      if (now < item.start) return;
      if (!item.announced) {
        item.announced = true;
        const { continuation, sentenceNum, text } = item.chunk;
        // A frame may arrive after the first piece ended. Let the first visible piece announce the sentence.
        if (continuation === true && sentenceNum !== undefined && sentenceNum === announcedSentence)
          presentation.subtitle(text, true);
        else presentation.subtitle(text);
        announcedSentence = sentenceNum;
        if (item.chunk.gesture !== undefined) presentation.gesture(item.chunk.gesture);
        if (item.chunk.actions !== undefined && item.chunk.actions.length > 0)
          presentation.actions?.(item.chunk.actions, item.chunk.sentenceNum ?? 0);
        if (!active) {
          active = true;
          presentation.speaking(true);
        }
      }
      const frames = item.chunk.frames;
      const time = now - item.start;
      const codes = item.gnm;
      if (codes !== undefined && codes !== null) {
        while (item.cursor + 1 < frames.length && frames[item.cursor + 1].timeCode <= time)
          item.cursor++;
        const a = item.cursor;
        const b = Math.min(a + 1, frames.length - 1);
        const ta = frames[a].timeCode;
        const tb = frames[b].timeCode;
        const mix = tb > ta ? Math.max(0, Math.min(1, (time - ta) / (tb - ta))) : 0;
        const last = queue[queue.length - 1];
        const ease = smooth((now - runStart) / EASE_IN_S) * smooth((last.end - now) / EASE_OUT_S);
        for (let k = 0; k < GNM_FRAME_WIDTH; k++) {
          const va = codes[a * GNM_FRAME_WIDTH + k];
          const vb = codes[b * GNM_FRAME_WIDTH + k];
          gnm[k] = (va + (vb - va) * mix) * ease;
        }
        gnm.fill(0, GNM_FRAME_WIDTH);
        gnmShown = true;
        presentation.expression(gnm, 'gnm');
        return;
      }
      restGnm();
      if (frames.length === 0 || codes === null) {
        weights.fill(0);
        presentation.expression(weights, 'arkit52');
        return;
      }
      while (item.cursor + 1 < frames.length && frames[item.cursor + 1].timeCode <= time)
        item.cursor++;
      const a = frames[item.cursor];
      const b = frames[Math.min(item.cursor + 1, frames.length - 1)];
      const mix =
        b.timeCode > a.timeCode
          ? Math.max(0, Math.min(1, (time - a.timeCode) / (b.timeCode - a.timeCode)))
          : 0;
      for (let i = 0; i < 52; i++)
        weights[i] = Math.max(
          0,
          Math.min(
            1,
            a.blendshapeWeights[i] + (b.blendshapeWeights[i] - a.blendshapeWeights[i]) * mix,
          ),
        );
      presentation.expression(weights, 'arkit52');
    },
    stop,
    dispose() {
      stop();
      disposed = true;
    },
  };
}
