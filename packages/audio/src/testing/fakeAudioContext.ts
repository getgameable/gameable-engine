/**
 * A dependency-free fake `AudioContext`, enough of one to run
 * `gameable/audio` under vitest's node environment.
 *
 * It records every node it creates and every connection made between them, so
 * a test can assert on routing and parameter values instead of on sound. It is
 * exported from `gameable/audio/testing` so other packages' tests can drive
 * the audio module without a browser.
 */

/**
 * An automation call, in invocation order. Cancellation calls stay in this log.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext } from 'gameable/audio/testing';
 * const events = createFakeAudioContext().createGain().gain.events;
 * console.log(events.length);
 * ```
 */
export type FakeAutomationEvent =
  | {
      type: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime';
      value: number;
      time: number;
    }
  | { type: 'setTargetAtTime'; value: number; time: number; timeConstant: number }
  | { type: 'setValueCurveAtTime'; value: Float32Array; time: number; duration: number }
  | { type: 'cancelScheduledValues' | 'cancelAndHoldAtTime'; time: number };

/**
 * A recorded AudioParam with an independently evaluable automation timeline.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext } from 'gameable/audio/testing';
 * const gain = createFakeAudioContext().createGain().gain;
 * gain.setValueAtTime(0, 0).linearRampToValueAtTime(1, 2);
 * console.log(gain.valueAt(1)); // 0.5
 * ```
 */
export interface FakeAudioParam {
  /** Immediate inspection value; assignments do not record events. */
  value: number;
  /** Calls in invocation order, including cancelled events. */
  readonly events: FakeAutomationEvent[];
  /** Evaluate the current automation timeline at a context time. */
  valueAt(time: number): number;
  /** Record a set and preserve the fake's immediate value assignment. */
  setValueAtTime(value: number, when: number): FakeAudioParam;
  /** Schedule a linear ramp endpoint. */
  linearRampToValueAtTime(value: number, when: number): FakeAudioParam;
  /** Schedule an exponential ramp endpoint. */
  exponentialRampToValueAtTime(value: number, when: number): FakeAudioParam;
  /** Approach a target exponentially, starting at `when`. */
  setTargetAtTime(value: number, when: number, timeConstant: number): FakeAudioParam;
  /** Schedule a copied curve, linearly interpolated between samples. */
  setValueCurveAtTime(
    curve: Float32Array | number[],
    when: number,
    duration: number,
  ): FakeAudioParam;
  /** Remove automation at or after `when`. */
  cancelScheduledValues(when: number): FakeAudioParam;
  /** Cancel future automation while preserving the value and preceding ramp. */
  cancelAndHoldAtTime(when: number): FakeAudioParam;
}

/**
 * What kind of node a {@link FakeAudioNode} is.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeNodeKind } from 'gameable/audio/testing';
 * const kind: FakeNodeKind = 'gain';
 * console.log(kind);
 * ```
 */
export type FakeNodeKind =
  | 'destination'
  | 'gain'
  | 'panner'
  | 'source'
  | 'biquad'
  | 'convolver'
  | 'compressor'
  | 'mediaElementSource';

/**
 * The common node surface: a kind tag and a record of outgoing connections.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeAudioNode } from 'gameable/audio/testing';
 * const node: FakeAudioNode = createFakeAudioContext().destination;
 * console.log(node.outputs.length);
 * ```
 */
export interface FakeAudioNode {
  /** Discriminant. */
  readonly kind: FakeNodeKind;
  /** Nodes this one is currently connected to, in connection order. */
  readonly outputs: FakeAudioNode[];
  /**
   * Connect to another node.
   *
   * @param destination The node to feed.
   * @returns `destination`, matching the WebAudio chaining API.
   */
  connect(destination: FakeAudioNode): FakeAudioNode;
  /** Drop every outgoing connection. */
  disconnect(): void;
}

/**
 * A fake `GainNode`.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeGainNode } from 'gameable/audio/testing';
 * const node: FakeGainNode = createFakeAudioContext().createGain();
 * node.gain.value = 0.5;
 * ```
 */
export interface FakeGainNode extends FakeAudioNode {
  /** Discriminant. */
  readonly kind: 'gain';
  /** Linear gain. */
  readonly gain: FakeAudioParam;
}

/**
 * A fake `PannerNode`.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakePannerNode } from 'gameable/audio/testing';
 * const node: FakePannerNode = createFakeAudioContext().createPanner();
 * node.positionX.value = 2;
 * ```
 */
export interface FakePannerNode extends FakeAudioNode {
  /** Discriminant. */
  readonly kind: 'panner';
  /** Set to `'HRTF'` by the engine for every positional voice. */
  panningModel: string;
  /** Distance attenuation curve. */
  distanceModel: string;
  /** World x. */
  readonly positionX: FakeAudioParam;
  /** World y. */
  readonly positionY: FakeAudioParam;
  /** World z. */
  readonly positionZ: FakeAudioParam;
}

/**
 * A fake filter with native defaults.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext } from 'gameable/audio/testing';
 * const filter = createFakeAudioContext().createBiquadFilter();
 * filter.type = 'lowpass';
 * ```
 */
export interface FakeBiquadFilterNode extends FakeAudioNode {
  readonly kind: 'biquad';
  type: BiquadFilterType;
  readonly frequency: FakeAudioParam;
  readonly Q: FakeAudioParam;
  readonly gain: FakeAudioParam;
  readonly detune: FakeAudioParam;
}

/**
 * A fake convolver retaining its impulse response.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext } from 'gameable/audio/testing';
 * const context = createFakeAudioContext();
 * context.createConvolver().buffer = context.createBuffer(2, 48000, 48000);
 * ```
 */
export interface FakeConvolverNode extends FakeAudioNode {
  readonly kind: 'convolver';
  buffer: AudioBuffer | null;
  normalize: boolean;
}

/**
 * A fake compressor with native parameter defaults.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext } from 'gameable/audio/testing';
 * const compressor = createFakeAudioContext().createDynamicsCompressor();
 * compressor.threshold.value = -20;
 * ```
 */
export interface FakeDynamicsCompressorNode extends FakeAudioNode {
  readonly kind: 'compressor';
  readonly threshold: FakeAudioParam;
  readonly knee: FakeAudioParam;
  readonly ratio: FakeAudioParam;
  readonly attack: FakeAudioParam;
  readonly release: FakeAudioParam;
  reduction: number;
}

/**
 * A fake source retaining the exact media element supplied to it.
 *
 * @example
 * ```ts
 * import { asMediaElement, createFakeMediaElement, createFakeAudioContext } from 'gameable/audio/testing';
 * const source = createFakeAudioContext().createMediaElementSource(asMediaElement(createFakeMediaElement()));
 * console.log(source.mediaElement.paused);
 * ```
 */
export interface FakeMediaElementAudioSourceNode extends FakeAudioNode {
  readonly kind: 'mediaElementSource';
  readonly mediaElement: HTMLMediaElement;
}

/**
 * A fake `AudioBufferSourceNode`.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeBufferSourceNode } from 'gameable/audio/testing';
 * const node: FakeBufferSourceNode = createFakeAudioContext().createBufferSource();
 * node.start(1);
 * ```
 */
export interface FakeBufferSourceNode extends FakeAudioNode {
  /** Discriminant. */
  readonly kind: 'source';
  /** The buffer handed to it, or null. */
  buffer: AudioBuffer | null;
  /** Whether it loops. */
  loop: boolean;
  /** End-of-playback handler; the engine clears it before stopping a voice. */
  onended: (() => void) | null;
  /** How many times `start` was called. */
  startCount: number;
  /** How many times `stop` was called. */
  stopCount: number;
  /**
   * Begin playback.
   *
   * @param when Context time, recorded only.
   */
  start(when?: number, offset?: number, duration?: number): void;
  /** Last start time, undefined before playback. Omitted times default to zero. */
  startedAt: number | undefined;
  /** Last start offset, defaulting to zero. */
  startOffset: number | undefined;
  /** Last optional duration. */
  startDuration: number | undefined;
  /** Last stop time, undefined before stopping. */
  stoppedAt: number | undefined;
  /** Playback speed, initially one. */
  readonly playbackRate: FakeAudioParam;
  /**
   * End playback. Does not fire `onended`; call it yourself to simulate the
   * browser's asynchronous notification.
   *
   * @param when Context time, recorded only.
   */
  stop(when?: number): void;
  /** Fire `onended`, as the browser would when the buffer runs out. */
  end(): void;
}

/**
 * A fake `AudioListener`, as nine plain params.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeAudioListener } from 'gameable/audio/testing';
 * const listener: FakeAudioListener = createFakeAudioContext().listener;
 * listener.positionX.value = 1;
 * ```
 */
export interface FakeAudioListener {
  /** World x. */
  readonly positionX: FakeAudioParam;
  /** World y. */
  readonly positionY: FakeAudioParam;
  /** World z. */
  readonly positionZ: FakeAudioParam;
  /** Forward x. */
  readonly forwardX: FakeAudioParam;
  /** Forward y. */
  readonly forwardY: FakeAudioParam;
  /** Forward z. */
  readonly forwardZ: FakeAudioParam;
  /** Up x. */
  readonly upX: FakeAudioParam;
  /** Up y. */
  readonly upY: FakeAudioParam;
  /** Up z. */
  readonly upZ: FakeAudioParam;
}

/**
 * Options for {@link createFakeAudioContext}.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeAudioContextOptions } from 'gameable/audio/testing';
 * const options: FakeAudioContextOptions = { state: 'running' };
 * const context = createFakeAudioContext(options);
 * ```
 */
export interface FakeAudioContextOptions {
  /** Initial `state`. Defaults to `'suspended'`, like a real page. */
  state?: AudioContextState;
  /** Duration, in seconds, of buffers produced by `decodeAudioData`. Defaults to 1. */
  decodedDuration?: number;
}

/**
 * The fake context, plus the inspection surface tests actually use.
 *
 * @example
 * ```ts
 * import { createFakeAudioContext, type FakeAudioContext } from 'gameable/audio/testing';
 * const context: FakeAudioContext = createFakeAudioContext();
 * context.currentTime = 1;
 * ```
 */
export interface FakeAudioContext {
  /** Playback state. */
  state: AudioContextState;
  /** Context clock, seconds. Advance it yourself if a test cares. */
  currentTime: number;
  /** The graph sink. */
  readonly destination: FakeAudioNode;
  /** The listener. */
  readonly listener: FakeAudioListener;
  /** Every gain node created, in creation order. */
  readonly gains: FakeGainNode[];
  /** Every panner created, in creation order. */
  readonly panners: FakePannerNode[];
  /** Every buffer source created, in creation order. */
  readonly sources: FakeBufferSourceNode[];
  /** Every buffer handed to `decodeAudioData`, in call order. */
  readonly decodeCalls: ArrayBuffer[];
  /** How many times `resume` was called. */
  resumeCount: number;
  /** Whether `close` was called. */
  closed: boolean;
  /** Samples per second, as a real context reports it. */
  sampleRate: number;
  /** Device latency, settable by tests. */
  baseLatency: number;
  /** Output latency, settable by tests. */
  outputLatency: number;
  /** Filters in creation order. */
  readonly biquads: FakeBiquadFilterNode[];
  /** Convolvers in creation order. */
  readonly convolvers: FakeConvolverNode[];
  /** Compressors in creation order. */
  readonly compressors: FakeDynamicsCompressorNode[];
  /** Media sources in creation order. */
  readonly mediaElementSources: FakeMediaElementAudioSourceNode[];
  /** Create a filter. */
  createBiquadFilter(): FakeBiquadFilterNode;
  /** Create a convolver. */
  createConvolver(): FakeConvolverNode;
  /** Create a compressor. */
  createDynamicsCompressor(): FakeDynamicsCompressorNode;
  /** Create a source for an existing media element. */
  createMediaElementSource(element: HTMLMediaElement): FakeMediaElementAudioSourceNode;
  /**
   * Hear `statechange` (the only event the fake raises).
   *
   * @param type The event type.
   * @param listener The listener.
   */
  addEventListener(type: string, listener: () => void): void;
  /**
   * Stop hearing an event.
   *
   * @param type The event type.
   * @param listener The listener.
   */
  removeEventListener(type: string, listener: () => void): void;
  /**
   * Move to a state the way a phone does (a call, the lock screen), telling
   * the `statechange` listeners.
   *
   * @param state The new state.
   */
  setState(state: AudioContextState): void;
  /**
   * A silent buffer, as `createBuffer` on a real context gives one.
   *
   * @param channels Channel count.
   * @param length Samples.
   * @param sampleRate Samples per second.
   * @returns A fake buffer of that length.
   */
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  /**
   * Create a gain node.
   *
   * @returns The new node, also pushed onto `gains`.
   */
  createGain(): FakeGainNode;
  /**
   * Create a buffer source.
   *
   * @returns The new node, also pushed onto `sources`.
   */
  createBufferSource(): FakeBufferSourceNode;
  /**
   * Create a panner.
   *
   * @returns The new node, also pushed onto `panners`.
   */
  createPanner(): FakePannerNode;
  /**
   * Pretend to decode.
   *
   * @param data Encoded bytes; recorded on `decodeCalls`.
   * @returns A fake buffer of `options.decodedDuration` seconds.
   */
  decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer>;
  /**
   * Move to `'running'`.
   *
   * @returns Resolves immediately.
   */
  resume(): Promise<void>;
  /**
   * Move to `'closed'`.
   *
   * @returns Resolves immediately.
   */
  close(): Promise<void>;
}

type ScheduledEvent = Exclude<
  FakeAutomationEvent,
  { type: 'cancelScheduledValues' | 'cancelAndHoldAtTime' }
>;

/**
 * Evaluate a timeline without mutating it.
 *
 * @param timeline Scheduled events in time order.
 * @param initial Intrinsic value before automation starts.
 * @param time Context time to evaluate.
 * @returns The interpolated value.
 */
function evaluate(timeline: ScheduledEvent[], initial: number, time: number): number {
  let value = initial;
  let anchor = 0;
  let active: ScheduledEvent | undefined;
  let targetStart = initial;
  const continuing = (at: number): number => {
    if (active?.type === 'setTargetAtTime') {
      return active.timeConstant === 0
        ? active.value
        : active.value +
            (targetStart - active.value) * Math.exp(-(at - active.time) / active.timeConstant);
    }
    if (active?.type === 'setValueCurveAtTime') {
      const index = Math.min(
        active.value.length - 1,
        Math.max(0, ((at - active.time) / active.duration) * (active.value.length - 1)),
      );
      const lo = Math.floor(index);
      const left = active.value[lo] ?? 0;
      return (
        left +
        ((active.value[Math.min(lo + 1, active.value.length - 1)] ?? left) - left) * (index - lo)
      );
    }
    return value;
  };
  for (const event of timeline) {
    const ramp =
      event.type === 'linearRampToValueAtTime' || event.type === 'exponentialRampToValueAtTime';
    if (ramp && time < event.time && time >= anchor) {
      const fraction = (time - anchor) / (event.time - anchor);
      if (event.type === 'exponentialRampToValueAtTime' && value * event.value <= 0) return value;
      return event.type === 'linearRampToValueAtTime'
        ? value + (event.value - value) * fraction
        : value * Math.pow(event.value / value, fraction);
    }
    if (time < event.time) return continuing(time);
    const previous = continuing(event.time);
    active = event;
    anchor = event.time;
    if (event.type === 'setValueCurveAtTime') {
      value = event.value[event.value.length - 1] ?? previous;
      anchor += event.duration;
    } else if (event.type === 'setTargetAtTime') {
      targetStart = previous;
      value = previous;
    } else {
      value = event.value;
    }
  }
  return continuing(time);
}

/**
 * Build a param, keeping the call log separate from the effective timeline.
 *
 * @param initial Starting value.
 * @param now The settable context clock.
 * @returns A recording param.
 */
function param(initial: number, now: () => number): FakeAudioParam {
  let intrinsic = initial;
  let visible = initial;
  let timeline: ScheduledEvent[] = [];
  const events: FakeAutomationEvent[] = [];
  const schedule = (event: ScheduledEvent): FakeAudioParam => {
    events.push(event);
    // The same type at the same time replaces the prior scheduled event.
    timeline = timeline.filter((old) => old.time !== event.time || old.type !== event.type);
    if (event.type === 'linearRampToValueAtTime' || event.type === 'exponentialRampToValueAtTime') {
      const previous = timeline.filter((old) => old.time <= event.time).at(-1);
      if (!previous) {
        timeline.push({ type: 'setValueAtTime', value: intrinsic, time: now() });
      } else if (previous.type === 'setTargetAtTime') {
        // A ramp interrupts an already running target at the scheduling clock.
        // A future target is replaced by a ramp starting at that target's start.
        const time = Math.max(previous.time, now());
        const value = evaluate(
          previous.time >= now() ? timeline.filter((old) => old !== previous) : timeline,
          intrinsic,
          time,
        );
        timeline.push({ type: 'setValueAtTime', value, time });
      }
    }
    timeline.push(event);
    timeline.sort((a, b) => a.time - b.time);
    return p;
  };
  const p: FakeAudioParam = {
    get value() {
      return visible;
    },
    set value(value: number) {
      intrinsic = value;
      visible = value;
    },
    events,
    valueAt(time) {
      return evaluate(timeline, intrinsic, time);
    },
    setValueAtTime(value, time) {
      visible = value;
      return schedule({ type: 'setValueAtTime', value, time });
    },
    linearRampToValueAtTime(value, time) {
      return schedule({ type: 'linearRampToValueAtTime', value, time });
    },
    exponentialRampToValueAtTime(value, time) {
      return schedule({ type: 'exponentialRampToValueAtTime', value, time });
    },
    setTargetAtTime(value, time, timeConstant) {
      return schedule({ type: 'setTargetAtTime', value, time, timeConstant });
    },
    setValueCurveAtTime(curve, time, duration) {
      return schedule({
        type: 'setValueCurveAtTime',
        value: new Float32Array(curve),
        time,
        duration,
      });
    },
    cancelScheduledValues(time) {
      events.push({ type: 'cancelScheduledValues', time });
      timeline = timeline.filter(
        (event) =>
          event.time < time &&
          !(event.type === 'setValueCurveAtTime' && event.time + event.duration >= time),
      );
      return p;
    },
    cancelAndHoldAtTime(time) {
      const value = p.valueAt(time);
      const next = timeline.find((event) => event.time >= time);
      events.push({ type: 'cancelAndHoldAtTime', time });
      timeline = timeline.filter((event) => event.time < time);
      // Retain a truncated ramp so values before the hold time do not change.
      if (
        next?.type === 'linearRampToValueAtTime' ||
        next?.type === 'exponentialRampToValueAtTime'
      ) {
        timeline.push({ type: next.type, value, time });
      }
      // A retained curve is interrupted by the set without changing its sampling rate.
      timeline.push({ type: 'setValueAtTime', value, time });
      return p;
    },
  };
  return p;
}

/**
 * Build the connection-recording half of a node.
 *
 * @param kind Node discriminant.
 * @returns A bare node.
 */
function node(kind: FakeNodeKind): FakeAudioNode {
  const outputs: FakeAudioNode[] = [];
  return {
    kind,
    outputs,
    connect(destination: FakeAudioNode): FakeAudioNode {
      outputs.push(destination);
      return destination;
    },
    disconnect(): void {
      outputs.length = 0;
    },
  };
}

/**
 * A stand-in `AudioBuffer` of a fixed duration.
 *
 * @param duration Seconds.
 * @param sampleRate Samples per second. Defaults to 48000.
 * @returns A buffer the engine can hand to a source node.
 * @example
 * ```ts
 * import { createFakeAudioBuffer } from 'gameable/audio/testing';
 *
 * const buffer = createFakeAudioBuffer(0.5);
 * ```
 */
export function createFakeAudioBuffer(duration: number, sampleRate = 48_000): AudioBuffer {
  const length = Math.max(1, Math.round(duration * sampleRate));
  const data = new Float32Array(length);
  const buffer = {
    duration,
    length,
    numberOfChannels: 1,
    sampleRate,
    getChannelData: (): Float32Array => data,
    copyFromChannel: (): void => undefined,
    copyToChannel: (): void => undefined,
  };
  return buffer as unknown as AudioBuffer;
}

/**
 * Create a fake context.
 *
 * @param options Initial state and decoded buffer duration.
 * @returns The fake; pass `asAudioContext(fake)` to `createAudioEngine`.
 *
 * @example
 * ```ts
 * import { asAudioContext, createFakeAudioContext } from 'gameable/audio/testing';
 * import { createAudioEngine } from 'gameable/audio';
 *
 * const fake = createFakeAudioContext();
 * const engine = createAudioEngine({ context: asAudioContext(fake) });
 * ```
 */
export function createFakeAudioContext(options: FakeAudioContextOptions = {}): FakeAudioContext {
  const decodedDuration = options.decodedDuration ?? 1;
  const gains: FakeGainNode[] = [];
  const panners: FakePannerNode[] = [];
  const sources: FakeBufferSourceNode[] = [];
  const decodeCalls: ArrayBuffer[] = [];
  const biquads: FakeBiquadFilterNode[] = [];
  const convolvers: FakeConvolverNode[] = [];
  const compressors: FakeDynamicsCompressorNode[] = [];
  const mediaElementSources: FakeMediaElementAudioSourceNode[] = [];
  const makeParam = (value: number): FakeAudioParam => param(value, () => context.currentTime);

  const listeners = new Map<string, Set<() => void>>();
  const context: FakeAudioContext = {
    state: options.state ?? 'suspended',
    currentTime: 0,
    sampleRate: 48_000,
    baseLatency: 0,
    outputLatency: 0,
    biquads,
    convolvers,
    compressors,
    mediaElementSources,
    destination: node('destination'),
    listener: {
      positionX: makeParam(0),
      positionY: makeParam(0),
      positionZ: makeParam(0),
      forwardX: makeParam(0),
      forwardY: makeParam(0),
      forwardZ: makeParam(-1),
      upX: makeParam(0),
      upY: makeParam(1),
      upZ: makeParam(0),
    },
    gains,
    panners,
    sources,
    decodeCalls,
    resumeCount: 0,
    closed: false,

    createBiquadFilter(): FakeBiquadFilterNode {
      const filter: FakeBiquadFilterNode = {
        ...node('biquad'),
        kind: 'biquad',
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        gain: makeParam(0),
        detune: makeParam(0),
      };
      biquads.push(filter);
      return filter;
    },
    createConvolver(): FakeConvolverNode {
      const convolver: FakeConvolverNode = {
        ...node('convolver'),
        kind: 'convolver',
        buffer: null,
        normalize: true,
      };
      convolvers.push(convolver);
      return convolver;
    },
    createDynamicsCompressor(): FakeDynamicsCompressorNode {
      const compressor: FakeDynamicsCompressorNode = {
        ...node('compressor'),
        kind: 'compressor',
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        reduction: 0,
      };
      compressors.push(compressor);
      return compressor;
    },
    createMediaElementSource(mediaElement): FakeMediaElementAudioSourceNode {
      const source: FakeMediaElementAudioSourceNode = {
        ...node('mediaElementSource'),
        kind: 'mediaElementSource',
        mediaElement,
      };
      mediaElementSources.push(source);
      return source;
    },
    createGain(): FakeGainNode {
      const gain: FakeGainNode = { ...node('gain'), kind: 'gain', gain: makeParam(1) };
      gains.push(gain);
      return gain;
    },

    createPanner(): FakePannerNode {
      const panner: FakePannerNode = {
        ...node('panner'),
        kind: 'panner',
        panningModel: 'equalpower',
        distanceModel: 'inverse',
        positionX: makeParam(0),
        positionY: makeParam(0),
        positionZ: makeParam(0),
      };
      panners.push(panner);
      return panner;
    },

    createBufferSource(): FakeBufferSourceNode {
      const source: FakeBufferSourceNode = {
        ...node('source'),
        kind: 'source',
        buffer: null,
        loop: false,
        onended: null,
        startCount: 0,
        stopCount: 0,
        startedAt: undefined,
        startOffset: undefined,
        startDuration: undefined,
        stoppedAt: undefined,
        playbackRate: makeParam(1),
        start(when = 0, offset = 0, duration?: number): void {
          source.startedAt = when;
          source.startOffset = offset;
          source.startDuration = duration;
          source.startCount += 1;
        },
        stop(when = 0): void {
          source.stoppedAt = when;
          source.stopCount += 1;
        },
        end(): void {
          source.onended?.();
        },
      };
      sources.push(source);
      return source;
    },

    decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> {
      decodeCalls.push(data);
      return Promise.resolve(createFakeAudioBuffer(decodedDuration));
    },

    resume(): Promise<void> {
      context.resumeCount += 1;
      context.setState('running');
      return Promise.resolve();
    },

    close(): Promise<void> {
      context.closed = true;
      context.setState('closed');
      return Promise.resolve();
    },

    addEventListener(type, listener): void {
      let set = listeners.get(type);
      if (set === undefined) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },

    removeEventListener(type, listener): void {
      listeners.get(type)?.delete(listener);
    },

    setState(state): void {
      if (context.state === state) return;
      context.state = state;
      for (const listener of listeners.get('statechange') ?? []) listener();
    },

    createBuffer(channels, length, sampleRate): AudioBuffer {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(channel: number): Float32Array {
          if (!Number.isInteger(channel) || channel < 0 || channel >= channels) {
            throw new DOMException('Channel index out of bounds', 'IndexSizeError');
          }
          return data[channel];
        },
        copyFromChannel(destination: Float32Array, channel: number, offset = 0): void {
          destination.set(
            this.getChannelData(channel).subarray(offset, offset + destination.length),
          );
        },
        copyToChannel(source: Float32Array, channel: number, offset = 0): void {
          const destination = this.getChannelData(channel);
          destination.set(source.subarray(0, destination.length - offset), offset);
        },
      } as AudioBuffer;
    },
  };

  return context;
}

/**
 * View a fake as the DOM `AudioContext` the engine's types ask for.
 *
 * The cast lives here so tests can pass the fake to browser-facing APIs.
 *
 * @param fake The fake context.
 * @returns The same object, typed as `AudioContext`.
 *
 * @example
 * ```ts
 * import { asAudioContext, createFakeAudioContext } from 'gameable/audio/testing';
 *
 * const fake = createFakeAudioContext();
 * const context = asAudioContext(fake);
 * ```
 */
export function asAudioContext(fake: FakeAudioContext): AudioContext {
  return fake as unknown as AudioContext;
}

export { createFakeMediaElement, asMediaElement } from './fakeMediaElement';
export type { FakeMediaElement, FakeMediaEventType } from './fakeMediaElement';
