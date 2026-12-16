/**
 * Media events emitted by the headless fake.
 *
 * @example
 * ```ts
 * import { createFakeMediaElement, type FakeMediaEventType } from 'gameable/audio/testing';
 * const event: FakeMediaEventType = 'canplay';
 * createFakeMediaElement().emit(event);
 * ```
 */
export type FakeMediaEventType = 'playing' | 'ended' | 'pause' | 'error' | 'canplay';

type MediaListener = EventListenerOrEventListenerObject;

/**
 * A manually clocked audio element for streamed music tests.
 *
 * @example
 * ```ts
 * import { createFakeMediaElement } from 'gameable/audio/testing';
 * const media = createFakeMediaElement();
 * media.duration = 10;
 * await media.play();
 * media.advance(1);
 * ```
 */
export interface FakeMediaElement {
  src: string;
  crossOrigin: string | null;
  preload: string;
  loop: boolean;
  muted: boolean;
  volume: number;
  paused: boolean;
  currentTime: number;
  duration: number;
  readyState: number;
  /** Every invocation, including rejected plays. */
  playCalls: number;
  /** Start playback and emit `playing`, or reject the next blocked attempt. */
  play(): Promise<void>;
  /** Pause playback, emitting `pause` if playback was active. */
  pause(): void;
  /** Reset the playback position and readiness, as a fresh load does. */
  load(): void;
  addEventListener(
    type: FakeMediaEventType,
    listener: MediaListener | null,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: FakeMediaEventType,
    listener: MediaListener | null,
    options?: boolean | EventListenerOptions,
  ): void;
  /** Dispatch a media event synchronously; `canplay` also sets readiness to 3. */
  emit(type: FakeMediaEventType): void;
  /** Advance only while playing; wrap loops or emit `ended` at the duration. */
  advance(seconds: number): void;
  /** Make just the next play reject with a NotAllowedError. */
  rejectNextPlay(): void;
}

/**
 * Create a dependency-free fake HTMLAudioElement.
 *
 * @returns A paused element with no source and an unknown duration.
 * @example
 * ```ts
 * import { createFakeMediaElement } from 'gameable/audio/testing';
 * const media = createFakeMediaElement();
 * media.rejectNextPlay();
 * await media.play().catch(error => console.log(error.name)); // NotAllowedError
 * ```
 */
export function createFakeMediaElement(): FakeMediaElement {
  const listeners = new Map<
    FakeMediaEventType,
    Array<{ listener: MediaListener; once: boolean; capture: boolean }>
  >();
  let rejectPlay = false;
  const media: FakeMediaElement = {
    src: '',
    crossOrigin: null,
    preload: 'auto',
    loop: false,
    muted: false,
    volume: 1,
    paused: true,
    currentTime: 0,
    duration: Number.NaN,
    readyState: 0,
    playCalls: 0,
    play() {
      media.playCalls += 1;
      if (rejectPlay) {
        rejectPlay = false;
        return Promise.reject(
          new DOMException('Playback requires a user gesture', 'NotAllowedError'),
        );
      }
      const wasPaused = media.paused;
      media.paused = false;
      if (wasPaused) media.emit('playing');
      return Promise.resolve();
    },
    pause() {
      if (media.paused) return;
      media.paused = true;
      media.emit('pause');
    },
    load() {
      media.pause();
      media.currentTime = 0;
      media.readyState = 0;
    },
    addEventListener(type, listener, options) {
      if (!listener) return;
      const capture = typeof options === 'boolean' ? options : (options?.capture ?? false);
      const entries = listeners.get(type) ?? [];
      if (!entries.some((entry) => entry.listener === listener && entry.capture === capture)) {
        entries.push({
          listener,
          capture,
          once: typeof options === 'object' && options.once === true,
        });
      }
      listeners.set(type, entries);
    },
    removeEventListener(type, listener, options) {
      const capture = typeof options === 'boolean' ? options : (options?.capture ?? false);
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter(
          (entry) => entry.listener !== listener || entry.capture !== capture,
        ),
      );
    },
    emit(type) {
      if (type === 'canplay') media.readyState = 3;
      if (type === 'playing') media.paused = false;
      if (type === 'pause' || type === 'ended') media.paused = true;
      const event = new Event(type);
      Object.defineProperty(event, 'target', { value: media });
      Object.defineProperty(event, 'currentTarget', { value: media });
      for (const entry of [...(listeners.get(type) ?? [])]) {
        if (!(listeners.get(type) ?? []).includes(entry)) continue;
        if (entry.once) media.removeEventListener(type, entry.listener, entry.capture);
        if (typeof entry.listener === 'function') entry.listener.call(asMediaElement(media), event);
        else entry.listener.handleEvent(event);
      }
    },
    advance(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0)
        throw new RangeError('Advance requires finite, nonnegative seconds');
      if (media.paused) return;
      media.currentTime += seconds;
      if (media.currentTime >= media.duration) {
        if (media.loop && media.duration > 0) media.currentTime %= media.duration;
        else {
          media.currentTime = media.duration;
          media.emit('ended');
        }
      }
    },
    rejectNextPlay() {
      rejectPlay = true;
    },
  };
  return media;
}

/**
 * View a fake as the HTMLAudioElement accepted by browser audio APIs.
 *
 * @param fake The fake element.
 * @returns The same object, typed as HTMLAudioElement.
 * @example
 * ```ts
 * import { asMediaElement, createFakeMediaElement } from 'gameable/audio/testing';
 * const element = asMediaElement(createFakeMediaElement());
 * await element.play();
 * ```
 */
export function asMediaElement(fake: FakeMediaElement): HTMLAudioElement {
  return fake as unknown as HTMLAudioElement;
}
