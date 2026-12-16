import { describe, expect, it } from 'vitest';

import {
  GESTURE,
  TalkGestures,
  arousalOf,
  envelopeAt,
  livelinessOfGain,
  measureUnits,
  momentsOf,
  newPlanState,
  paramsOf,
  planChunk,
  syllablesOf,
  talkMotionOf,
  wordsOf,
} from './talkGestures';
import { readLifeSetting } from './lifeSetting';

/** A made-up reply's loudness: phrases of voice with pauses between, a louder stress every so often. */
function voice(seconds: number, step = 0.02, seed = 3): Float32Array {
  const n = Math.round(seconds / step);
  const out = new Float32Array(n);
  let s = seed;
  const rnd = (): number => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  let t = 0;
  while (t < n) {
    const phrase = Math.round((0.8 + rnd() * 1.6) / step);
    const pause = Math.round((0.15 + rnd() * 0.35) / step);
    for (let i = 0; i < phrase && t + i < n; i++) {
      const syllable = Math.sin((i * step) / 0.11) * 0.5 + 0.5;
      out[t + i] = 0.12 + 0.3 * syllable + (i % 23 === 0 ? 0.35 : 0);
    }
    t += phrase + pause;
  }
  return out;
}

describe("the talking gestures (the studio's planner)", () => {
  it('reads words as the studio does: syllables, weight, questions, shouting', () => {
    // The studio's rule (vowel groups, a silent final e taken off): near enough, never exact.
    expect(syllablesOf('incredible')).toBe(3);
    expect(syllablesOf('time')).toBe(1);
    expect(syllablesOf('banana')).toBe(3);
    const w = wordsOf('I REALLY mean it, one, two, three!');
    expect(w.loud).toBe(true);
    expect(w.words.find((x) => x.text === 'REALLY')?.why).toContain('said in capitals');
    expect(w.words.find((x) => x.text === 'two,')?.why).toContain('a list item');
    expect(wordsOf('Are you sure?').question).toBe(true);
    expect(wordsOf('Are you sure?').words.at(-1)?.question).toBe(true);
  });

  it('maps the Life setting to how much and how evenly: Calm 20, Natural 40, Lively 65, off 0', () => {
    expect(livelinessOfGain(0.6)).toBe(20);
    expect(livelinessOfGain(1)).toBe(40);
    expect(livelinessOfGain(1.4)).toBe(65);
    expect(talkMotionOf(readLifeSetting({ level: 'lively', variation: 80 }))).toEqual({
      liveliness: 65,
      variation: 80,
    });
    expect(talkMotionOf(readLifeSetting({ on: false })).liveliness).toBe(0);
    expect(paramsOf({ liveliness: 40, variation: 50 }).L).toBeCloseTo(0.4);
  });

  it('finds moments in a voice: stressed syllables and phrase starts, one per place, in time order', () => {
    const levels = voice(12);
    const moments = momentsOf(levels, 0.02, 'Hello there. I really mean it, you know!');
    expect(moments.length).toBeGreaterThan(4);
    for (let k = 1; k < moments.length; k++)
      expect(moments[k].t - moments[k - 1].t).toBeGreaterThan(GESTURE.mergeS);
    expect(moments.some((m) => m.why.includes('a new phrase'))).toBe(true);
    expect(moments.every((m) => m.weight >= 0 && m.weight <= 1)).toBe(true);
    expect(momentsOf(new Float32Array(100), 0.02)).toEqual([]);
  });

  it('plans gestures that come and go: not all the time, in sizes, never periodic; none when the life is off', () => {
    const st = newPlanState(7);
    const levels = voice(37);
    const plan = planChunk(
      levels,
      0,
      0.02,
      'I have so much to tell you about this place, really.',
      { liveliness: 40, variation: 50 },
      st,
    );
    const m = measureUnits(plan.units, 0, 37);
    expect(m.gestures).toBeGreaterThan(2);
    expect(m.activeShare).toBeGreaterThan(0.08);
    expect(m.activeShare).toBeLessThan(0.75);
    expect(m.repeat).toBeLessThan(0.9);
    for (const u of plan.units) {
      expect(GESTURE.clips).toContain(u.clip);
      expect(u.end).toBeGreaterThan(u.start);
      expect(envelopeAt(u, u.start - 0.01)).toBe(0);
      expect(envelopeAt(u, u.strokes[0].t)).toBeCloseTo(u.strokes[0].size, 5);
    }
    const off = planChunk(levels, 0, 0.02, '', { liveliness: 0, variation: 50 }, newPlanState(7));
    expect(off.units).toEqual([]);
    // The same seed plans the same gestures.
    const again = planChunk(
      levels,
      0,
      0.02,
      'I have so much to tell you about this place, really.',
      { liveliness: 40, variation: 50 },
      newPlanState(7),
    );
    expect(again.units.map((u) => [u.start, u.end, u.clip])).toEqual(
      plan.units.map((u) => [u.start, u.end, u.clip]),
    );
  });

  it('more liveliness, more gesture; a louder sentence lifts the energy', () => {
    const levels = voice(30);
    const calm = measureUnits(
      planChunk(levels, 0, 0.02, '', { liveliness: 20, variation: 50 }, newPlanState(5)).units,
      0,
      30,
    );
    const lively = measureUnits(
      planChunk(levels, 0, 0.02, '', { liveliness: 65, variation: 50 }, newPlanState(5)).units,
      0,
      30,
    );
    expect(lively.activeShare).toBeGreaterThan(calm.activeShare);
    const st = newPlanState(1);
    arousalOf(levels, '', st);
    const quiet = new Float32Array(levels.length);
    for (let i = 0; i < quiet.length; i++) quiet[i] = levels[i] * 0.5;
    expect(arousalOf(quiet, '', st)).toBeLessThan(0);
    expect(arousalOf(levels, 'Really!', st)).toBeGreaterThan(0);
  });

  it('answers what the arms do now on the audio clock, and nothing after a clear', () => {
    let now = 0;
    const g = new TalkGestures(7, { liveliness: 65, variation: 50 });
    expect(g.now()).toBeNull();
    const plan = g.add(
      voice(20),
      1,
      0.02,
      () => now,
      'Let me tell you something important about you and this.',
    );
    expect(plan.units.length).toBeGreaterThan(0);
    const u = plan.units[0];
    now = (u.start + u.strokes[0].t) / 2;
    const at = g.now();
    expect(at).not.toBeNull();
    expect(at!.amount).toBeGreaterThan(0);
    expect(at!.clip).toBe(u.clip);
    expect(at!.time).toBeCloseTo(u.offset + (now - u.start), 5);
    expect(at!.head).toBeGreaterThan(0);
    now = 0.5;
    expect(g.now()!.amount).toBe(0);
    g.clear();
    expect(g.now()).toBeNull();
  });
});
