/**
 * The sound on the microphone button (the talk buttons take no room of their own in a card): in a short
 * picture the
 * button itself shows whose sound it is and how loud, and the strip under the buttons is not drawn.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  BARS,
  HEARD_GAIN,
  INK,
  SPAN,
  STEP_MS,
  TALLEST,
  createLevels,
  drawBars,
  voiceMeter,
  type Bar,
} from '../src/micWave';

const read = (path: string): string =>
  readFileSync(join(import.meta.dirname, path), 'utf8').replace(/\r\n/g, '\n');

/** A canvas that only notes what is drawn on it. */
function canvas(): {
  ctx: Parameters<typeof drawBars>[0];
  rects: { x: number; y: number; w: number; h: number; ink: string }[];
  cleared: number;
} {
  const rects: { x: number; y: number; w: number; h: number; ink: string }[] = [];
  const note = { rects, cleared: 0 };
  const ctx = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    clearRect: () => {
      note.cleared++;
      rects.length = 0;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, ink: typeof this.fillStyle === 'string' ? this.fillStyle : '' });
    },
  };
  return Object.assign(note, { ctx });
}

describe('the levels on the microphone button', () => {
  it('nothing is shown while the microphone is off and she is silent', () => {
    const levels = createLevels();
    levels.heard(0.2, false);
    expect(levels.at(1000)).toHaveLength(0);
    expect(levels.at(2000)).toHaveLength(0);
  });

  it("listening: the visitor's level moves on by a bar every 40 ms, the loudest of each step, and never more bars than the button holds", () => {
    const levels = createLevels();
    levels.listening(true);
    expect(levels.at(0)).toHaveLength(1);
    levels.heard(0.05, true);
    levels.heard(0.2, false);
    levels.heard(0.1, false);
    const bars = levels.at(STEP_MS);
    expect(bars).toHaveLength(2);
    expect(bars[1]).toEqual({ who: 'you', level: Math.min(1, 0.2 * HEARD_GAIN), quiet: false });
    // a quiet room: a bar all the same, marked quiet
    levels.heard(0.004, true);
    expect(levels.at(STEP_MS * 2)[2]).toMatchObject({ who: 'you', quiet: true });
    for (let t = 3; t < 80; t++) levels.at(STEP_MS * t);
    expect(levels.at(STEP_MS * 80)).toHaveLength(BARS);
  });

  it('a page that stood still moves on by what the button holds at most, not by every step it missed', () => {
    const levels = createLevels();
    levels.listening(true);
    levels.at(0);
    expect(levels.at(60_000)).toHaveLength(BARS);
  });

  it('while she speaks the bars are her voice, whatever the microphone hears; after her, the visitor again', () => {
    const levels = createLevels();
    levels.listening(true);
    levels.at(0);
    levels.voice(0.05);
    levels.voice(0.2);
    levels.voice(0.1);
    levels.heard(0.3, false);
    // (the loudest of the step, on the microphone's own scale)
    expect(levels.at(STEP_MS).at(-1)).toEqual({
      who: 'her',
      level: Math.min(1, 0.2 * HEARD_GAIN),
      quiet: false,
    });
    // a pause in her line: a dash, hers still
    levels.voice(0);
    expect(levels.at(STEP_MS * 2).at(-1)).toEqual({ who: 'her', level: 0, quiet: false });
    levels.voice(null);
    levels.heard(0.1, false);
    expect(levels.at(STEP_MS * 3).at(-1)).toMatchObject({ who: 'you' });
  });

  it('she speaks with the microphone off (a typed line): her voice is shown; when she is silent again the button is clear at once', () => {
    const levels = createLevels();
    levels.voice(1.7);
    expect(levels.at(0).at(-1)).toEqual({ who: 'her', level: 1, quiet: false });
    levels.voice(null);
    expect(levels.at(STEP_MS)).toHaveLength(0);
  });

  it('the talk ends: nothing of the old sound stays, and the next talk starts from an empty button', () => {
    const levels = createLevels();
    levels.listening(true);
    for (let t = 0; t < 10; t++) levels.at(STEP_MS * t);
    levels.listening(false);
    expect(levels.at(STEP_MS * 11)).toHaveLength(0);
    levels.listening(true);
    expect(levels.at(STEP_MS * 400)).toHaveLength(1);
  });
});

describe('the bars as they are drawn', () => {
  const bar = (who: Bar['who'], level: number, quiet = false): Bar => ({ who, level, quiet });

  it('about the middle line, the newest at the right', () => {
    const c = canvas();
    drawBars(c.ctx, 52, 52, [bar('you', 0.2), bar('you', 1)]);
    expect(c.cleared).toBe(1);
    expect(c.rects).toHaveLength(2);
    const [older, newest] = c.rects;
    expect(newest.x).toBeGreaterThan(older.x);
    for (const r of c.rects) expect(r.y + r.h / 2).toBeCloseTo(26);
  });

  it('inside the round face at every size: the loudest sound, all the way across, never reaches the rim', () => {
    for (const size of [44, 52, 72]) {
      const c = canvas();
      drawBars(
        c.ctx,
        size,
        size,
        Array.from({ length: BARS }, () => bar('her', 1)),
      );
      expect(c.rects).toHaveLength(BARS);
      const r = size / 2;
      for (const b of c.rects) {
        for (const x of [b.x, b.x + b.w]) {
          for (const y of [b.y, b.y + b.h]) expect(Math.hypot(x - r, y - r)).toBeLessThan(r);
        }
      }
      // across the share of the face it is given, and tallest at the middle
      expect(c.rects[0].x).toBeGreaterThanOrEqual((size * (1 - SPAN)) / 2);
      expect(c.rects.at(-1)!.x + c.rects.at(-1)!.w).toBeLessThanOrEqual((size * (1 + SPAN)) / 2);
      const tallest = Math.max(...c.rects.map((b) => b.h));
      expect(tallest).toBeLessThanOrEqual(size * TALLEST);
      expect(c.rects[0].h).toBeLessThan(tallest);
    }
  });

  it('three inks: a quiet room faint, the visitor heard strong, the character in mint; a quiet room is still a dash', () => {
    const c = canvas();
    drawBars(c.ctx, 72, 72, [bar('you', 0, true), bar('you', 0.5), bar('her', 0.5)]);
    expect(c.rects.map((r) => r.ink)).toEqual([INK.quiet, INK.heard, INK.her]);
    expect(c.rects[0].h).toBe(2);
    expect(new Set(Object.values(INK)).size).toBe(3);
  });

  it('no bars: the canvas is cleared and nothing is drawn', () => {
    const c = canvas();
    drawBars(c.ctx, 52, 52, []);
    expect(c.cleared).toBe(1);
    expect(c.rects).toHaveLength(0);
  });
});

describe('the loudness of her voice as it sounds', () => {
  /** An audio graph that only notes what is asked of it. */
  function graph(sound: number[]): {
    context: BaseAudioContext;
    bus: AudioNode;
    made: number;
    joined: unknown[];
  } {
    const note = { made: 0, joined: [] as unknown[] };
    const listener = {
      fftSize: 0,
      getFloatTimeDomainData(into: Float32Array) {
        for (let i = 0; i < into.length; i++) into[i] = sound[i % sound.length];
      },
    };
    const context = {
      createAnalyser: () => {
        note.made++;
        return listener;
      },
    } as unknown as BaseAudioContext;
    const bus = { connect: (to: unknown) => void note.joined.push(to) } as unknown as AudioNode;
    return Object.assign(note, { context, bus });
  }

  it('nothing is made until it is first asked; then one listener beside the bus, read each time', () => {
    const g = graph([0.2, -0.2]);
    const now = voiceMeter(g.context, g.bus);
    expect(g.made).toBe(0);
    expect(now()).toBeCloseTo(0.2);
    expect(now()).toBeCloseTo(0.2);
    expect(g.made).toBe(1);
    expect(g.joined).toHaveLength(1);
  });

  it('silence is nought', () => {
    const g = graph([0]);
    expect(voiceMeter(g.context, g.bus)()).toBe(0);
  });
});

describe('where it is drawn', () => {
  it('only in a short picture: there the strip is not drawn and the canvas on the button is; a full page keeps its strip', () => {
    const css = read('../src/style.css');
    const at = css.indexOf('@media (max-height: 599px)');
    expect(at).toBeGreaterThan(0);
    const short = css.slice(at);
    expect(short).toMatch(/\.page-wave \{\n\s+display: none !important;\n\s+\}/);
    expect(short).toMatch(/\.page-mic-wave \{\n\s+display: block;\n\s+\}/);
    expect(css.slice(0, at)).toMatch(/\.page-mic-wave \{[^}]*display: none;/);
    // the face turned while she speaks: there only as well
    expect(short).toMatch(
      /\.page-mic\[data-voice='her'\] \.disc \{\n\s+background: var\(--onmint\);\n\s+\}/,
    );
    expect(css.slice(0, at)).not.toContain('data-voice');
  });

  it('the canvas is inside the button, fed by the microphone and by her voice, and drawn once a frame', () => {
    const page = read('../src/page.ts');
    expect(page).toContain('\'<canvas class="page-mic-wave" aria-hidden="true"></canvas>\' +');
    expect(page).toContain("micWave.listening(l === 'on' || l === 'hearing');");
    const talk = read('../src/talk.ts');
    expect(talk).toMatch(
      /capture\.on\('vad-frame', \(frame\) => \{\n\s+ui\.heard\(frame\.amplitude, frame\.gated\);\n\s+\}\);/,
    );
    expect(talk).toContain('const voiceNow = voiceMeter(audio.context, audio.buses.voice);');
    expect(talk).toContain('ui.voice(speaking ? voiceNow() : null);');
    // an older copy of the page under this host has no graphic: the host's calls are safe there
    const ui = read('../src/ui.ts');
    expect(ui).toContain('sound.heard?.(amplitude, gated);');
    expect(ui).toContain('sound.voice?.(amplitude);');
    expect(ui).toContain('sound.frame?.(performance.now());');
  });
});
