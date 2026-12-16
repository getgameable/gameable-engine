/**
 * THE SOUND ON THE MICROPHONE BUTTON: the talk buttons take no room of their own in a card. In a short picture (a card on
 * another site) the level that the strip under the buttons showed is drawn on the microphone button itself, and the
 * strip is not drawn: the button says, without a word, whether it listens, how loud the visitor is, and how loud the
 * character is while she speaks.
 *
 * The same kind of graphic as the strip's (the microphone library's waveform): bars about the middle line, the newest
 * at the right, moving on at a steady pace, kept inside the button's round face. Dark on the button's mint while it
 * is the visitor's level (faint while the room is quiet, strong while the visitor is heard); mint on a dark face
 * while it is the character's voice (the stylesheet turns the face, `data-voice`). Both levels are the sound's own
 * loudness on one scale: the microphone's from its own measure, hers from a listener beside her voice's bus.
 *
 * Drawn once per engine frame from the page's own frame hook: one clear and at most `BARS` rectangles on a canvas the
 * size of the button. Nothing is drawn, and nothing runs, while the microphone is off and she is silent.
 */

/** How many bars cross the button, and how often the graphic moves on by one, ms. */
export const BARS = 12;
export const STEP_MS = 40;
/** A level from a sound's loudness (the strip's own gain): the visitor's and the character's alike. */
export const HEARD_GAIN = 3;
/** The share of the button's width the bars cross, and of its height the tallest bar takes at the middle. */
export const SPAN = 0.8;
export const TALLEST = 0.8;
/** The bars' colours: the visitor in a quiet room, the visitor heard, the character (the page's mint). */
export const INK = {
  quiet: 'rgba(14, 31, 26, 0.26)',
  heard: 'rgba(14, 31, 26, 0.78)',
  her: 'rgba(116, 236, 198, 0.96)',
} as const;

/** One bar: whose level it is, how loud (0..1), and for the visitor whether the room was only quiet. */
export interface Bar {
  who: 'you' | 'her';
  level: number;
  quiet: boolean;
}

/** The levels as they move across the button. */
export interface Levels {
  /** The microphone's loudness now (its own measure, every 32 ms), and whether it was taken for the room's own noise. */
  heard(amplitude: number, gated: boolean): void;
  /** The loudness of the character's voice now, on the microphone's scale; null while she is silent. */
  voice(amplitude: number | null): void;
  /** Whether the microphone is on. Off: nothing of the visitor is shown. */
  listening(on: boolean): void;
  /**
   * Move on to `now` (the page's clock, ms).
   *
   * @returns The bars to draw, oldest first; empty when nothing is to be shown.
   */
  at(now: number): readonly Bar[];
}

const level = (amplitude: number): number => Math.min(1, Math.max(0, amplitude * HEARD_GAIN));

/**
 * The levels, kept as the bars that are on the button.
 *
 * @returns The levels.
 */
export function createLevels(): Levels {
  const bars: Bar[] = [];
  let on = false;
  /** the loudest she has been since the last step; null while she is silent */
  let her: number | null = null;
  /** the loudest the microphone has been since the last step, and whether any of it was heard as more than the room */
  let peak = 0;
  let clear = false;
  let last = -1;
  return {
    heard(amplitude, gated) {
      peak = Math.max(peak, level(amplitude));
      if (!gated) clear = true;
    },
    voice(amplitude) {
      her = amplitude === null ? null : Math.max(her ?? 0, level(amplitude));
    },
    listening(value) {
      on = value;
      if (!value) {
        peak = 0;
        clear = false;
      }
    },
    at(now) {
      if (!on && her === null) {
        // nothing to show: what was on the button goes at once (a talk that is over shows no old sound)
        if (bars.length) bars.length = 0;
        last = -1;
        return bars;
      }
      if (last < 0) last = now - STEP_MS;
      // (a page that stood still for a while moves on by what a button holds at most)
      let steps = Math.min(BARS, Math.floor((now - last) / STEP_MS));
      if (steps > 0) last += Math.floor((now - last) / STEP_MS) * STEP_MS;
      while (steps-- > 0) {
        bars.push(
          her !== null
            ? { who: 'her', level: her, quiet: false }
            : { who: 'you', level: peak, quiet: !clear },
        );
        peak = 0;
        clear = false;
        if (her !== null) her = 0;
        if (bars.length > BARS) bars.shift();
      }
      return bars;
    },
  };
}

/**
 * Draw the bars on the button's canvas: about its middle line, the newest at the right, inside the round face (a bar
 * is at most as tall as the face is there, less a margin).
 *
 * @param ctx The canvas.
 * @param width Its width, CSS pixels.
 * @param height Its height.
 * @param bars The bars, oldest first.
 */
export function drawBars(
  ctx: Pick<CanvasRenderingContext2D, 'clearRect' | 'fillRect' | 'fillStyle'>,
  width: number,
  height: number,
  bars: readonly Bar[],
): void {
  ctx.clearRect(0, 0, width, height);
  const step = (width * SPAN) / BARS;
  const left = (width * (1 - SPAN)) / 2;
  const thick = Math.max(1, step * 0.58);
  const middle = height / 2;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const x = left + (BARS - bars.length + i + 0.5) * step;
    // how tall the round face is at this bar, as a share of its middle
    const off = (x - width / 2) / (width / 2);
    const face = Math.sqrt(Math.max(0, 1 - off * off));
    // (never nothing: a quiet room is a short dash, so the button is seen to listen)
    const tall = Math.max(2, bar.level * height * TALLEST * face);
    ctx.fillStyle = bar.who === 'her' ? INK.her : bar.quiet ? INK.quiet : INK.heard;
    ctx.fillRect(x - thick / 2, middle - tall / 2, thick, tall);
  }
}

/**
 * The loudness of the character's voice as it sounds: a listener beside the voice's bus (it passes nothing on and
 * changes nothing that is heard), made at the first asking and read when asked.
 *
 * @param context The page's audio.
 * @param bus The bus her voice plays into.
 * @returns The loudness now, on the microphone's scale (the root of the mean square of the last 21 ms).
 */
export function voiceMeter(context: BaseAudioContext, bus: AudioNode): () => number {
  let listener: AnalyserNode | null = null;
  let samples: Float32Array<ArrayBuffer> | null = null;
  return () => {
    if (listener === null || samples === null) {
      listener = context.createAnalyser();
      listener.fftSize = 1024;
      bus.connect(listener);
      samples = new Float32Array(listener.fftSize);
    }
    listener.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / samples.length);
  };
}

/** The graphic on a page's button. */
export interface MicWave extends Pick<Levels, 'heard' | 'voice' | 'listening'> {
  /** Draw this frame (the page's own frame hook). */
  frame(now: number): void;
  /** Let the canvas go. */
  dispose(): void;
}

/**
 * The graphic on a canvas inside the microphone button.
 *
 * @param canvas The canvas, the size of the button.
 * @returns The graphic.
 */
export function createMicWave(canvas: HTMLCanvasElement): MicWave {
  const levels = createLevels();
  const ctx = canvas.getContext('2d');
  let size = { w: 0, h: 0 };
  let empty = true;
  const fit = (w: number, h: number): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    size = { w, h };
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    empty = true;
  };
  // (the button's size is read when it changes, never once a frame)
  const watch =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          const box = entries[0]?.contentRect;
          if (box) fit(box.width, box.height);
        });
  watch?.observe(canvas);
  return {
    heard: (amplitude, gated) => {
      levels.heard(amplitude, gated);
    },
    voice: (amplitude) => {
      levels.voice(amplitude);
    },
    listening: (on) => {
      levels.listening(on);
    },
    frame(now) {
      if (!ctx || size.w < 1 || size.h < 1) return;
      const bars = levels.at(now);
      if (!bars.length) {
        if (!empty) ctx.clearRect(0, 0, size.w, size.h);
        empty = true;
        return;
      }
      drawBars(ctx, size.w, size.h, bars);
      empty = false;
    },
    dispose() {
      watch?.disconnect();
    },
  };
}
