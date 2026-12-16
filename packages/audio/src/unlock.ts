/**
 * Sound on the first touch, on every phone.
 *
 * A browser keeps an `AudioContext` suspended until the page sees a user
 * gesture, and phones add their own rules on top: the context must be resumed
 * INSIDE the tap's own event; some only really open the output once something
 * has played in that tap; an iPhone plays the page under the ring/silent switch
 * unless the page says it is media (`navigator.audioSession.type =
 * 'playback'`), and an older iPhone without that setting needs a silent loop
 * playing through an `<audio>` element to keep the output open; a phone call,
 * the lock screen or a tab in the background suspends the context again, and
 * the next touch must open it again. Every game on the engine so far wrote
 * this itself; this is the one copy.
 */

/** The `audioSession` setting Safari and Chrome on a phone expose. */
interface WithAudioSession {
  audioSession?: { type: string };
}

/** Options for {@link createAudioUnlock}. */
export interface AudioUnlockOptions {
  /**
   * Where the first-touch listeners go. Defaults to the global window, so a
   * tap anywhere on the page (a button, the canvas, the talk panel) counts.
   */
  target?: EventTarget;
  /**
   * Play the page as media, so a phone's ring/silent switch does not mute it
   * (`navigator.audioSession.type = 'playback'`). Default true; false for a
   * page that records the microphone and wants the call-style session.
   */
  playback?: boolean;
  /**
   * On a phone with no `audioSession` setting (an older iPhone), keep the
   * output open with a silent looping `<audio>` element. Default true.
   */
  keepAlive?: boolean;
  /** Called synchronously on every gesture, including while the context is running. */
  onGesture?: () => void;
  /** Told each time the context's state changes. */
  onChange?: (running: boolean) => void;
  /** The navigator to read the session and the device from; the global one by default. */
  navigator?: Navigator;
}

/** The unlock. */
export interface AudioUnlock {
  /** The context can make sound right now. */
  readonly running: boolean;
  /**
   * Do everything a tap allows, now: the session type, the silent loop, the
   * resume, a silent sample. Call it from your own gesture handler if you
   * have one; the listeners call it for you.
   */
  unlock(): void;
  /** Remove the listeners and stop the silent loop. */
  dispose(): void;
}

/** A one-sample silent WAV, the smallest thing an `<audio>` element will loop. */
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

/** The gestures a browser counts; `touchend` for phones that fire it before a click. */
const GESTURES = ['pointerdown', 'touchend', 'keydown', 'click'] as const;

/**
 * Whether this is a phone or tablet whose output needs keeping open: an iPhone
 * or an iPad (which reports itself as a Mac with a touch screen).
 *
 * @param nav The navigator.
 *
 * @returns True on an iPhone, an iPod or an iPad.
 */
export function isAppleTouchDevice(nav: Navigator | undefined): boolean {
  if (!nav) return false;
  const agent = nav.userAgent;
  if (/iPhone|iPad|iPod/.test(agent)) return true;
  return /Macintosh/.test(agent) && nav.maxTouchPoints > 1;
}

/**
 * Arm the unlock on a context: the first gesture opens the output, and every
 * gesture after a suspension opens it again.
 *
 * @param context The context to unlock.
 * @param options See {@link AudioUnlockOptions}.
 *
 * @returns The unlock; `dispose()` when the engine shuts down.
 *
 * @example
 * ```ts
 * import { createAudioUnlock } from 'gameable/audio';
 *
 * const unlock = createAudioUnlock(new AudioContext(), { onChange: (on) => console.log(on) });
 * unlock.dispose();
 * ```
 */
export function createAudioUnlock(
  context: AudioContext,
  options: AudioUnlockOptions = {},
): AudioUnlock {
  const nav: (Navigator & WithAudioSession) | undefined =
    options.navigator ?? (typeof navigator === 'undefined' ? undefined : navigator);
  const session = nav?.audioSession;
  const target = options.target ?? (typeof window === 'undefined' ? undefined : window);
  const playback = options.playback ?? true;
  const wantKeepAlive = options.keepAlive ?? true;
  let keepAlive: HTMLAudioElement | null = null;
  let armed = false;
  let lastRunning = context.state === 'running';

  const unlock = (): void => {
    options.onGesture?.();
    // The phone plays this page as media, so the ring/silent switch does not mute it.
    if (session) {
      if (playback) {
        try {
          session.type = 'playback';
        } catch {
          // Not allowed here: sound still plays, the switch may mute it.
        }
      }
    } else if (
      wantKeepAlive &&
      keepAlive === null &&
      isAppleTouchDevice(nav) &&
      typeof Audio !== 'undefined'
    ) {
      // An older iPhone: a silent loop through an element keeps the output open.
      try {
        const element = new Audio(SILENT_WAV);
        element.loop = true;
        element.setAttribute('playsinline', '');
        keepAlive = element;
        void element.play().catch(() => {
          keepAlive = null;
        });
      } catch {
        keepAlive = null;
      }
    }
    if (context.state !== 'running') {
      void context.resume().catch(() => undefined);
      // A silent sample started inside the tap: some phones only open the output
      // once something has played in the gesture itself.
      try {
        const source = context.createBufferSource();
        source.buffer = context.createBuffer(1, 1, context.sampleRate);
        source.connect(context.destination);
        source.start(0);
      } catch {
        // Nothing to play into yet.
      }
    }
    // Keep gesture hooks armed: media playback can be blocked even on a running context.
    if (context.state === 'running' && !options.onGesture) disarm();
  };

  /** The first gesture, whatever it is, unlocks. */
  const onGesture = (): void => {
    unlock();
  };

  /** Listen for the next gesture. */
  function arm(): void {
    if (armed || !target) return;
    armed = true;
    for (const type of GESTURES) target.addEventListener(type, onGesture, { passive: true });
  }

  /** Stop listening: the output is open. */
  function disarm(): void {
    if (!armed || !target) return;
    armed = false;
    for (const type of GESTURES) target.removeEventListener(type, onGesture);
  }

  /** Suspended again (a call, the lock screen, a background tab): the next touch opens it. */
  const onStateChange = (): void => {
    const running = context.state === 'running';
    if (running && !options.onGesture) disarm();
    else arm();
    if (running !== lastRunning) {
      lastRunning = running;
      options.onChange?.(running);
    }
  };
  context.addEventListener('statechange', onStateChange);
  if (context.state !== 'running' || options.onGesture) arm();

  return {
    get running(): boolean {
      return context.state === 'running';
    },
    unlock,
    dispose(): void {
      disarm();
      context.removeEventListener('statechange', onStateChange);
      if (keepAlive !== null) {
        keepAlive.pause();
        keepAlive.removeAttribute('src');
        keepAlive = null;
      }
    },
  };
}
