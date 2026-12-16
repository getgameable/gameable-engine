/**
 * The music player behind `gameable/audio`: streamed tracks with crossfades
 * and playlists, sample-locked stems, and a beat clock on the AudioContext
 * clock.
 */
import { gameUrl } from '@gameable/assets';

/** When something starts relative to the current music's grid. */
export type Quantize = 'now' | 'beat' | 'bar';

/** A track's beat grid. */
export interface BeatGrid {
  /** Beats per minute. 0 or less: no grid. */
  bpm: number;
  /** Beats in a bar. Defaults to 4. */
  beatsPerBar?: number;
  /** Seconds from the start of the file to beat 0. Defaults to 0. */
  firstBeat?: number;
}

/** A track the player streams through a media element. */
export interface StreamedTrack {
  /** Resolved URL. Game code never sees it: the module resolves asset ids. */
  url: string;
}

/** One {@link MusicPlayer.play}. */
export interface PlayMusicArgs {
  /** Streamed tracks in order; more than one is a playlist. Ignored when `stems` is non-empty. */
  tracks?: readonly StreamedTrack[];
  /** Decoded, sample-locked layers, all started with one `start(when)`. */
  stems?: readonly AudioBuffer[];
  /** Initial gain per stem, 0..1; missing entries are 1. */
  stemGains?: readonly number[];
  /** The beat grid of every track (or of the stems). Omit for no beat clock. */
  grid?: BeatGrid;
  /** Crossfade from whatever is playing, in milliseconds. Defaults to 0 (a cut). */
  fadeMs?: number;
  /** Start now, or on the current music's next beat or bar. Defaults to `'now'`. */
  start?: Quantize;
  /** Loop the track, the playlist or the stems. Defaults to false. */
  loop?: boolean;
  /** Linear gain, 0..1. Defaults to 1. */
  volume?: number;
}

/** A beat the player heard, as drained by {@link MusicPlayer.drain}. Pooled: do not keep it. */
export interface BeatTick {
  /** Beat number since the music started, from 0. */
  beat: number;
  /** Bar number, from 0. */
  bar: number;
  /** Beat within the bar, from 0. */
  beatInBar: number;
  /** How long ago the beat was heard, in milliseconds (0 or more). */
  lateMs: number;
}

/** Options for the music player. */
export interface MusicPlayerOptions {
  /** Build a media element for a deck. Defaults to `document.createElement('audio')`. */
  createMediaElement?: () => HTMLAudioElement;
}

/** The music service, `engine.music`. */
export interface MusicPlayer {
  /** True while a track or stem set is playing (or fading in). */
  readonly playing: boolean;
  /** True when the browser refused `play()` outside a gesture; the next gesture retries. */
  readonly blocked: boolean;
  /** The current grid, or undefined when the music has none. */
  readonly grid: Readonly<Required<BeatGrid>> | undefined;
  /**
   * Start music, crossfading from what is playing.
   *
   * @param args What to play and how.
   */
  play(args: PlayMusicArgs): void;
  /**
   * Fade the music out and stop it.
   *
   * @param fadeMs Fade length; 0 cuts.
   */
  stop(fadeMs?: number): void;
  /**
   * Change one stem's gain.
   *
   * @param index Stem index in the `stems` passed to `play`.
   * @param gain Linear gain, 0..1.
   * @param fadeMs Ramp length; 0 sets it now.
   */
  setLayer(index: number, gain: number, fadeMs?: number): void;
  /**
   * The context time of the next grid point after now (+10 ms of lead).
   *
   * @param quantize `'beat'` or `'bar'`; `'now'` returns `context.currentTime`.
   * @param subdivision Grid points per beat for `'beat'`. Defaults to 1.
   * @returns Context seconds, or undefined when the music has no grid.
   */
  nextGridTime(quantize: Quantize, subdivision?: number): number | undefined;
  /**
   * Call synchronously inside a user gesture: unlocks the deck elements on
   * phones and retries a blocked `play()`.
   */
  prime(): void;
  /** Advance crossfades, playlists, drift correction and the beat clock. Allocation-free. */
  update(): void;
  /**
   * Hand the beats and track starts since the last drain to the host, then forget them.
   *
   * @param onBeat Called once per beat heard (at most 16 per drain), oldest first.
   * @param onTrack Called with the index of each track that started.
   */
  drain(onBeat: (tick: Readonly<BeatTick>) => void, onTrack: (index: number) => void): void;
  /** Stop and release the decks. */
  dispose(): void;
}

/** A gain envelope retained so interrupted ramps start at the audible value. */
interface Envelope {
  node: GainNode;
  from: number;
  to: number;
  start: number;
  end: number;
}

interface Stem extends Envelope {
  source: AudioBufferSourceNode;
}

/** A playlist's starts form an index sequence, so stalls need no growing queue. */
interface TrackRun {
  length: number;
  count: number;
  index: number;
  next: TrackRun | undefined;
}

interface Deck extends Envelope {
  element: HTMLAudioElement | undefined;
  mediaSource: MediaElementAudioSourceNode | undefined;
  stems: Stem[];
  mediaPlaying: boolean;
  onPlaying: () => void;
  onPause: () => void;
  primed: boolean;
  active: boolean;
  pending: boolean;
  blocked: boolean;
  anchored: boolean;
  anchor: number;
  loopOffset: number;
  startTime: number;
  stopTime: number;
  naturalEnd: number;
  index: number;
  reported: boolean;
  trackRun: TrackRun | undefined;
  priming: boolean;
  reject: (error: unknown) => void;
}

/**
 * Evaluate a retained linear envelope without reading browser-specific parameter state.
 *
 * @param envelope The scheduled ramp.
 * @param time Context seconds.
 * @returns The gain at that time.
 */
function envelopeValue(envelope: Envelope, time: number): number {
  if (time >= envelope.end) return envelope.to;
  if (time <= envelope.start) return envelope.from;
  return (
    envelope.from +
    (envelope.to - envelope.from) * ((time - envelope.start) / (envelope.end - envelope.start))
  );
}

/**
 * Replace a ramp, anchoring it at its current interpolated gain.
 *
 * @param envelope Gain and retained automation.
 * @param target Destination gain.
 * @param start Context start time.
 * @param seconds Ramp duration.
 */
function ramp(envelope: Envelope, target: number, start: number, seconds: number): void {
  const current = envelopeValue(envelope, start);
  envelope.node.gain.cancelScheduledValues(start);
  envelope.node.gain.setValueAtTime(current, start);
  envelope.node.gain.linearRampToValueAtTime(target, start + seconds);
  envelope.from = current;
  envelope.to = target;
  envelope.start = start;
  envelope.end = start + seconds;
}

/**
 * Create the music player on a context, feeding `output` (the music bus).
 *
 * @param context The engine's context.
 * @param output Node the decks connect to.
 * @param options Media element factory.
 * @returns The player.
 */
export function createMusicPlayer(
  context: AudioContext,
  output: AudioNode,
  options?: MusicPlayerOptions,
): MusicPlayer {
  const decks: Deck[] = [];
  const ticks: BeatTick[] = Array.from({ length: 16 }, () => ({
    beat: 0,
    bar: 0,
    beatInBar: 0,
    lateMs: 0,
  }));
  let tickHead = 0;
  let tickCount = 0;
  let trackHead: TrackRun | undefined;
  let trackTail: TrackRun | undefined;
  let current: Deck | undefined;
  let args: PlayMusicArgs = {};
  let grid: Required<BeatGrid> | undefined;
  let nextBeat = 0;
  let warnedMedia = false;
  let warnedMemory = false;
  let disposed = false;

  for (let i = 0; i < 2; i++) {
    const node = context.createGain();
    node.connect(output);
    node.gain.value = 0;
    const element =
      options?.createMediaElement?.() ??
      (typeof document === 'undefined' ? undefined : document.createElement('audio'));
    let mediaSource: MediaElementAudioSourceNode | undefined;
    if (element) {
      element.crossOrigin = 'anonymous';
      element.preload = 'auto';
      mediaSource = context.createMediaElementSource(element);
      mediaSource.connect(node);
    }
    const deck: Deck = {
      node,
      element,
      mediaSource,
      stems: [],
      from: 0,
      to: 0,
      start: 0,
      end: 0,
      mediaPlaying: false,
      onPlaying: () => {
        deck.mediaPlaying = true;
        if (deck.active && !deck.pending && !deck.priming) reportTrack(deck);
      },
      onPause: () => {
        deck.mediaPlaying = false;
      },
      primed: false,
      active: false,
      pending: false,
      blocked: false,
      anchored: false,
      anchor: 0,
      loopOffset: 0,
      startTime: 0,
      stopTime: Infinity,
      naturalEnd: Infinity,
      index: 0,
      reported: false,
      trackRun: undefined,
      priming: false,
      reject: (error: unknown): void => {
        if (deck.active && error instanceof Error && error.name === 'NotAllowedError') {
          deck.blocked = true;
        }
      },
    };
    element?.addEventListener('playing', deck.onPlaying);
    element?.addEventListener('pause', deck.onPause);
    element?.addEventListener('ended', deck.onPause);
    decks.push(deck);
  }

  /**
   * Record one actual track start in the current playlist sequence.
   *
   * @param deck The deck that started.
   */
  function reportTrack(deck: Deck): void {
    if (deck.reported) return;
    deck.reported = true;
    if (deck.trackRun) deck.trackRun.count++;
  }

  /**
   * Attempt playback with the deck's persistent rejection handler.
   *
   * @param deck The prepared streamed deck.
   */
  function startElement(deck: Deck): void {
    deck.pending = false;
    deck.blocked = false;
    deck.mediaPlaying = false;
    // The handler is created once per deck, including for playlist transitions.
    void deck.element?.play().catch(deck.reject);
  }

  /**
   * Release a deck's transient sources while retaining its media graph.
   *
   * @param deck Deck to stop.
   */
  function retire(deck: Deck): void {
    deck.active = false;
    deck.pending = false;
    deck.blocked = false;
    deck.element?.pause();
    for (let i = 0; i < deck.stems.length; i++) {
      const stem = deck.stems[i];
      if (deck.stopTime > context.currentTime) stem.source.stop(context.currentTime);
      stem.source.disconnect();
      stem.node.disconnect();
    }
    deck.stems.length = 0;
  }

  /**
   * Fade a deck and schedule buffer stops on the context clock.
   *
   * @param deck Outgoing deck.
   * @param start Context start time.
   * @param seconds Fade duration.
   */
  function fadeOut(deck: Deck, start: number, seconds: number): void {
    ramp(deck, 0, start, seconds);
    deck.stopTime = start + seconds;
    // Buffer sources stop on the audio clock, independently of frame cadence.
    for (let i = 0; i < deck.stems.length; i++) {
      deck.stems[i].source.stop(deck.stopTime);
    }
    if (deck.stopTime <= context.currentTime) retire(deck);
  }

  /**
   * Prepare an idle deck; playlist transitions only use the streaming branch.
   *
   * @param deck Incoming deck.
   * @param start Context start time.
   * @param index Playlist track index.
   */
  function begin(deck: Deck, start: number, index: number): void {
    retire(deck);
    deck.active = true;
    deck.startTime = start;
    deck.stopTime = Infinity;
    deck.naturalEnd = Infinity;
    deck.anchor = start;
    deck.anchored = false;
    deck.loopOffset = 0;
    deck.index = index;
    deck.reported = false;
    deck.trackRun = args.stems?.length ? undefined : trackTail;
    deck.node.gain.cancelScheduledValues(context.currentTime);
    deck.node.gain.setValueAtTime(0, context.currentTime);
    deck.from = 0;
    deck.to = 0;
    deck.start = start;
    deck.end = start;
    ramp(deck, args.volume ?? 1, start, Math.max(0, args.fadeMs ?? 0) / 1000);
    current = deck;
    nextBeat = 0;
    if (args.stems?.length) {
      deck.anchored = true;
      let bytes = 0;
      let duration = 0;
      for (let i = 0; i < args.stems.length; i++) {
        const buffer = args.stems[i];
        const source = context.createBufferSource();
        const node = context.createGain();
        const value = args.stemGains?.[i] ?? 1;
        node.gain.value = value;
        source.buffer = buffer;
        source.loop = args.loop ?? false;
        source.connect(node);
        node.connect(deck.node);
        deck.stems.push({ source, node, from: value, to: value, start, end: start });
        source.start(start);
        bytes += buffer.length * buffer.numberOfChannels * 4;
        duration = Math.max(duration, buffer.duration);
      }
      deck.naturalEnd = args.loop ? Infinity : start + duration;
      if (bytes > 48 * 1024 * 1024 && !warnedMemory) {
        warnedMemory = true;
        console.warn('audio: music stems exceed 48 MB of decoded PCM');
      }
    } else {
      const element = deck.element;
      const playlist = args.tracks;
      if (!element || !playlist?.length) return;
      element.src = gameUrl(playlist[index].url);
      element.currentTime = 0;
      element.loop = !!args.loop && playlist.length === 1;
      deck.pending = true;
      if (start <= context.currentTime + 0.01) startElement(deck);
    }
  }

  /**
   * Derive a grid point directly from its integer index.
   *
   * @param quantize Grid unit.
   * @param subdivision Points per beat.
   * @returns Context time, or undefined without a grid.
   */
  function nextGridTime(quantize: Quantize, subdivision = 1): number | undefined {
    if (quantize === 'now') return context.currentTime;
    if (!grid || !current?.active) return undefined;
    const step =
      (60 / grid.bpm) * (quantize === 'bar' ? grid.beatsPerBar : 1 / Math.max(1, subdivision));
    const origin = current.anchor - current.loopOffset + grid.firstBeat;
    const index = Math.floor((context.currentTime + 0.01 - origin) / step) + 1;
    return origin + Math.max(0, index) * step;
  }

  return {
    get playing(): boolean {
      return decks[0].active || decks[1].active;
    },
    get blocked(): boolean {
      return decks[0].blocked || decks[1].blocked;
    },
    get grid(): Required<BeatGrid> | undefined {
      return current?.active ? grid : undefined;
    },
    play(next: PlayMusicArgs): void {
      if (disposed || (!next.stems?.length && !next.tracks?.length)) return;
      if (!next.stems?.length && !decks[0].element) {
        if (!warnedMedia) {
          warnedMedia = true;
          console.warn('audio: streamed music requires a media element');
        }
        return;
      }
      const start = nextGridTime(next.start ?? 'now') ?? context.currentTime;
      const old = current;
      const deck = old === decks[0] ? decks[1] : decks[0];
      args = next;
      grid =
        next.grid && next.grid.bpm > 0
          ? {
              bpm: next.grid.bpm,
              beatsPerBar: next.grid.beatsPerBar || 4,
              firstBeat: next.grid.firstBeat ?? 0,
            }
          : undefined;
      if (!next.stems?.length) {
        const run: TrackRun = {
          length: next.tracks?.length ?? 1,
          count: 0,
          index: 0,
          next: undefined,
        };
        if (trackTail) trackTail.next = run;
        else trackHead = run;
        trackTail = run;
      }
      if (old?.active) fadeOut(old, start, Math.max(0, next.fadeMs ?? 0) / 1000);
      begin(deck, start, 0);
      if (deck.element && !next.stems?.length && !deck.pending && deck.mediaPlaying) {
        reportTrack(deck);
      }
    },
    stop(fadeMs = 0): void {
      for (let i = 0; i < 2; i++) {
        const deck = decks[i];
        if (deck.active) fadeOut(deck, context.currentTime, Math.max(0, fadeMs) / 1000);
      }
    },
    setLayer(index: number, gain: number, fadeMs = 0): void {
      const stem = current?.stems[index];
      if (stem) ramp(stem, gain, context.currentTime, Math.max(0, fadeMs) / 1000);
    },
    nextGridTime,
    prime(): void {
      if (disposed) return;
      for (let i = 0; i < 2; i++) {
        const deck = decks[i];
        const element = deck.element;
        if (!element) continue;
        let resume = false;
        if (!deck.primed) {
          deck.primed = true;
          resume = deck.active && !deck.pending && !element.paused;
          deck.priming = true;
          element.muted = true;
          void element.play().catch(ignoreRejection);
          element.pause();
          element.muted = false;
          deck.priming = false;
        }
        if (deck.blocked || resume) startElement(deck);
      }
    },
    update(): void {
      if (disposed) return;
      const now = context.currentTime;
      for (let i = 0; i < 2; i++) {
        const deck = decks[i];
        if (!deck.active) continue;
        if (now >= deck.stopTime || now >= deck.naturalEnd) {
          retire(deck);
          continue;
        }
        if (deck.pending && now >= deck.startTime) startElement(deck);
      }
      const deck = current;
      if (!deck?.active || now < deck.startTime) return;
      const element = deck.stems.length ? undefined : deck.element;
      if (element && !deck.pending && !deck.blocked) {
        if (deck.mediaPlaying) {
          reportTrack(deck);
          const measured = now - element.currentTime;
          if (
            deck.anchored &&
            element.loop &&
            element.duration > 0 &&
            Number.isFinite(element.duration)
          ) {
            // Infer whole wraps from the two clocks, including multiple loops during a stall.
            const wraps = Math.round((measured - deck.anchor) / element.duration);
            if (wraps > 0) {
              const elapsed = wraps * element.duration;
              deck.anchor += elapsed;
              deck.loopOffset += elapsed;
            }
          }
          if (!deck.anchored || Math.abs(measured - deck.anchor) > 0.02) {
            deck.anchor = measured;
            deck.anchored = true;
          }
        }
      }
      if (grid && deck.anchored) {
        const heard = now - (context.outputLatency || context.baseLatency || 0);
        const origin = deck.anchor - deck.loopOffset + grid.firstBeat;
        const spb = 60 / grid.bpm;
        const last = Math.floor((heard - origin) / spb);
        // A stalled tab only needs the newest 16, with constant bounded work.
        if (last - nextBeat >= 16) nextBeat = last - 15;
        while (nextBeat <= last) {
          if (tickCount === 16) {
            tickHead = (tickHead + 1) % 16;
            tickCount--;
          }
          const tick = ticks[(tickHead + tickCount) % 16];
          tick.beat = nextBeat;
          tick.bar = Math.floor(nextBeat / grid.beatsPerBar);
          tick.beatInBar = nextBeat % grid.beatsPerBar;
          tick.lateMs = (heard - (origin + nextBeat * spb)) * 1000;
          tickCount++;
          nextBeat++;
        }
      }
      const playlist = args.tracks;
      if (
        element &&
        playlist &&
        !deck.pending &&
        !deck.blocked &&
        deck.stopTime === Infinity &&
        Number.isFinite(element.duration)
      ) {
        const remaining = element.duration - element.currentTime;
        const fadeSeconds = Math.max(0, args.fadeMs ?? 0) / 1000;
        if (playlist.length > 1 && remaining <= (fadeSeconds || 0.05)) {
          let index = deck.index + 1;
          if (index === playlist.length && args.loop) index = 0;
          if (index < playlist.length) {
            const idle = deck === decks[0] ? decks[1] : decks[0];
            fadeOut(deck, now, fadeSeconds);
            begin(idle, now, index);
            if (idle.mediaPlaying) reportTrack(idle);
          } else if (remaining <= 0) retire(deck);
        } else if (!element.loop && remaining <= 0) retire(deck);
      }
    },
    drain(onBeat, onTrack): void {
      while (tickCount > 0) {
        const tick = ticks[tickHead];
        tickHead = (tickHead + 1) % 16;
        tickCount--;
        onBeat(tick);
      }
      while (trackHead) {
        if (trackHead.count === 0) {
          if (!trackHead.next) break;
          trackHead = trackHead.next;
          continue;
        }
        const index = trackHead.index;
        trackHead.index = (index + 1) % trackHead.length;
        trackHead.count--;
        onTrack(index);
      }
    },
    dispose(): void {
      disposed = true;
      grid = undefined;
      tickCount = 0;
      trackHead = trackTail = undefined;
      for (let i = 0; i < 2; i++) {
        const deck = decks[i];
        retire(deck);
        if (deck.element) {
          deck.element.removeEventListener('playing', deck.onPlaying);
          deck.element.removeEventListener('pause', deck.onPause);
          deck.element.removeEventListener('ended', deck.onPause);
          deck.element.src = '';
        }
        deck.mediaSource?.disconnect();
        deck.node.disconnect();
      }
    },
  };
}

/** Ignore best-effort media priming failures until a track is requested. */
function ignoreRejection(): void {
  /* Priming is best effort until a real track plays. */
}
