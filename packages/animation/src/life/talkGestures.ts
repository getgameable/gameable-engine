/**
 * talkGestures — the talking gestures, planned from the speech itself.
 *
 * Ported from the Gameable studio's talking gestures, with the studio's numbers: this is what a
 * character does with its hands while it speaks on the studio's stage, and the published page
 * plays the same.
 *
 * Gestures must not be constant or evenly spread. They vary with the speech itself (its loudness
 * and its text): sometimes none, sometimes small, sometimes big, going in and out as a person's
 * do.
 *
 * A sentence's whole loudness is known before it plays (the speech player schedules it), and so
 * is its text; from the two, each sentence gets a plan the moment it is scheduled:
 *
 * 1. the moments a gesture could land: the stressed syllables (the loudest in 0.6 s, well above
 *    the voice's own mean), the start of each phrase (after a pause), the words that carry
 *    weight in the text (a word said in capitals, one with "!" after it, "really", "never",
 *    "love" and their kind, numbers, list items, "you", "this"), and the last word of a question;
 * 2. how much there is to say it with: a slow wandering level ("energy") around the liveliness
 *    (the Life setting's level: Calm, Natural, Lively), steady at Variation 0, swinging wide and
 *    slow at 100 (long quiet stretches, then bursts);
 * 3. a moment becomes a stroke by chance, likelier the heavier the moment and the higher the
 *    energy; its size is the two together (small, medium or big); strokes close together are one
 *    gesture with several beats;
 * 4. a gesture has the phases people's gestures have: the hands rise to the first stroke (0.3 to
 *    0.6 s, the stroke's peak just before the stressed syllable), settle a little between beats,
 *    hold a moment after the last, and go back down (0.45 to 0.8 s); after one, the arms rest a
 *    while before the next can begin;
 * 5. a gesture is a stretch of one of the talking clips (its motion and its posture), laid at the
 *    gesture's size, one hand or both (a small one is mostly one hand): {@link GestureClips}.
 *
 * The plan is in the voice's own clock (the audio clock), so it stays on the words whatever the
 * frame rate. Plain numbers and a seed: it runs in a test.
 */
import { seededRandom } from './lifeModel';
import type { LifeSetting } from './lifeSetting';

/** The planner's knobs: the studio's `GESTURE`. */
export const GESTURE = {
  /** Loudness above this is voice (0..1, the meter's own scale). */
  voiced: 0.04,
  /** A silence at least this long between two stretches of voice ends a phrase, seconds. */
  pauseS: 0.14,
  /** A stressed syllable: the loudest within this many seconds either side, and this many times the voice's mean. */
  stressWinS: 0.3,
  stressOver: 1.1,
  /** Two moments closer than this are one, seconds. */
  mergeS: 0.3,
  /** A stroke this soon after the last one is a beat of the same gesture (seconds at Liveliness 0 and 100). */
  beatJoinS: [0.9, 1.7] as readonly [number, number],
  /** The peak of a stroke comes this long before its stressed syllable. */
  leadS: 0.06,
  /** A gesture's size: below `small` it is small, at or above `big` it is big. */
  small: 0.35,
  big: 0.7,
  /** The other hand of a one-handed gesture moves this much along. */
  offHand: 0.2,
  /** The clips a gesture is a stretch of (the studio's `talking_a/b/c`), and their length in seconds. */
  clips: ['talking_a', 'talking_b', 'talking_c'] as readonly string[],
  clipSeconds: 8,
  /** The energy's grid, seconds. */
  energyStep: 0.25,
};

/** How much, and how evenly, a character gestures while it talks (the studio's `TalkMotion`), 0 to 100 each. */
export interface TalkMotion {
  /** 0 none; 40 is Natural. */
  liveliness: number;
  /** 0 steady, 100 in bursts. */
  variation: number;
}

/** The studio's default: Natural, Variation 50. */
export const TALK_MOTION_DEFAULT: Readonly<TalkMotion> = Object.freeze({
  liveliness: 40,
  variation: 50,
});

/**
 * The Life level's gain as the planner's liveliness: 0 (off) = 0, Calm (0.6) = 20, Natural (1) = 40,
 * Lively (1.4) = 65, straight lines between (70 at 1.5). Measured in the studio on a 37 s reply: a
 * gesture on about 16 %, 29 % and 52 % of the time.
 *
 * @param gain The Life setting's liveliness (0.6, 1, 1.4; 0 when the life is off).
 * @returns The planner's liveliness, 0 to 70.
 * @example
 * ```ts
 * import { livelinessOfGain } from 'gameable/animation';
 * console.log(livelinessOfGain(1)); // 40
 * ```
 */
export function livelinessOfGain(gain: number): number {
  const P: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.6, 20],
    [1, 40],
    [1.4, 65],
    [1.5, 70],
  ];
  const g = Number.isFinite(gain) ? Math.min(1.5, Math.max(0, gain)) : 1;
  for (let k = 1; k < P.length; k++)
    if (g <= P[k][0])
      return P[k - 1][1] + ((g - P[k - 1][0]) / (P[k][0] - P[k - 1][0])) * (P[k][1] - P[k - 1][1]);
  return P[P.length - 1][1];
}

/** The studio's `LIFE_GAIN`: how much of every small motion each level is. */
const LIFE_GAIN: Record<LifeSetting['level'], number> = { calm: 0.6, natural: 1, lively: 1.4 };

/**
 * The talking gestures' how much and how evenly, from a character's Life setting (the studio's
 * `talkMotionOfLife`): its level (off = none) and its variation.
 *
 * @param s The setting.
 * @returns The two numbers the planner runs with.
 * @example
 * ```ts
 * import { readLifeSetting, talkMotionOf } from 'gameable/animation';
 * console.log(talkMotionOf(readLifeSetting({ level: 'lively', variation: 80 }))); // { liveliness: 65, variation: 80 }
 * ```
 */
export function talkMotionOf(s: Pick<LifeSetting, 'on' | 'level' | 'variation'>): TalkMotion {
  return {
    liveliness: s.on ? livelinessOfGain(LIFE_GAIN[s.level]) : 0,
    variation: Math.min(100, Math.max(0, s.variation)),
  };
}

/** A moment a gesture could land on, and why. */
export interface GestureMoment {
  t: number;
  weight: number;
  why: string[];
}

/** One stroke of a gesture: when its peak lands and how big it is. */
export interface GestureStroke {
  t: number;
  size: number;
}

/** One gesture: from the hands' rise to their return, with its beats. */
export interface GestureUnit {
  /** Audio-clock seconds: the hands start to rise; they are back down. */
  start: number;
  end: number;
  /** The envelope's key points [seconds, 0..1], eased between (no speed at a key). */
  keys: [number, number][];
  strokes: GestureStroke[];
  /** The biggest it gets, 0..1. */
  peak: number;
  clip: string;
  /** Where in the clip the gesture's stretch begins, seconds. */
  offset: number;
  /** How much of the gesture each arm takes (one hand: the other at `GESTURE.offHand`). */
  sides: { l: number; r: number };
  why: string[];
}

/** What the arms do now. */
export interface GestureNow {
  /** 0..1: how far into the gesture (0 = the arms at rest, 1 = the whole of the clip's arms). */
  amount: number;
  clip: string | null;
  /** The clip's own time. */
  time: number;
  sides: { l: number; r: number };
  /** The slow energy level, 0..1. */
  energy: number;
  /** The head's and the upper body's share while talking: 1, swinging with the energy as Variation says. */
  head: number;
}

/** What a plan carries from one sentence to the next. */
export interface PlanState {
  rnd: () => number;
  /** The energy (a slow random walk around the Liveliness) and when it was last stepped. */
  e: number;
  eAt: number;
  /** The last gesture's end, and when the arms may rise again. */
  lastEnd: number;
  freeAt: number;
  lastClip: string;
  /** The voice's own level so far (its voiced loudness, averaged over the sentences), to tell a louder sentence by. */
  loudAvg: number;
}

/**
 * A fresh plan state.
 *
 * @param seed The random seed.
 * @param motion The liveliness and variation to start the energy at.
 * @returns The state.
 * @example
 * ```ts
 * import { newPlanState } from 'gameable/animation';
 * console.log(newPlanState(7).e); // 0.4
 * ```
 */
export function newPlanState(seed = 7, motion: TalkMotion = TALK_MOTION_DEFAULT): PlanState {
  return {
    rnd: seededRandom(seed),
    e: motion.liveliness / 100,
    eAt: -Infinity,
    lastEnd: -Infinity,
    freeAt: -Infinity,
    lastClip: '',
    loudAvg: 0,
  };
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0 -> 1 with no speed at either end. */
const ease = (u: number): number => {
  const x = clamp01(u);
  return x * x * x * (x * (6 * x - 15) + 10);
};
/** A normal draw. */
function gauss(rnd: () => number): number {
  const u = Math.max(1e-9, rnd());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

// ---------------------------------------------------------------- the text

const INTENSE = new Set(
  'really very so never always absolutely totally completely huge massive amazing incredible love hate best worst everything nothing everyone everybody nobody all every must definitely literally seriously exactly only most biggest tiny whole wonderful gorgeous terrible awful perfect'.split(
    ' ',
  ),
);
const NUMBERS = new Set(
  'one two three four five six seven eight nine ten hundred thousand million billion first second third last'.split(
    ' ',
  ),
);
const POINTING = new Set('you this that these those here there'.split(' '));

/** A word of a sentence, with how much it carries. */
export interface Word {
  text: string;
  syllables: number;
  weight: number;
  why: string[];
  /** The last word of a question. */
  question: boolean;
}

/**
 * The syllables of a word, near enough (vowel groups; a silent final e).
 *
 * @param w The word.
 * @returns At least 1.
 * @example
 * ```ts
 * import { syllablesOf } from 'gameable/animation';
 * console.log(syllablesOf('incredible')); // 4
 * ```
 */
export function syllablesOf(w: string): number {
  const s = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return /\d/.test(w) ? Math.max(1, w.replace(/\D/g, '').length) : 1;
  const groups = s.match(/[aeiouy]+/g)?.length ?? 1;
  return Math.max(
    1,
    groups - (s.length > 2 && s.endsWith('e') && !/[aeiouy]le$/.test(s) && groups > 1 ? 1 : 0),
  );
}

/**
 * A sentence's words, each with how much it carries.
 *
 * @param text The sentence.
 * @returns The words, whether the sentence is exclaimed or shouted, whether it is a question.
 * @example
 * ```ts
 * import { wordsOf } from 'gameable/animation';
 * console.log(wordsOf('I really mean it!').loud); // true
 * ```
 */
export function wordsOf(text: string): { words: Word[]; loud: boolean; question: boolean } {
  const raw = text
    .split(/\s+/)
    .filter(Boolean);
  const letters = raw.join('').replace(/[^A-Za-z]/g, '');
  const shouted = letters.length >= 3 && letters === letters.toUpperCase();
  const commas = (text.match(/,/g) ?? []).length;
  const words: Word[] = [];
  let afterComma = false;
  raw.forEach((tok, k) => {
    const bare = tok.replace(/[^A-Za-z0-9']/g, '');
    const low = bare.toLowerCase().replace(/'.*$/, '');
    const why: string[] = [];
    let weight = 0;
    const caps =
      !shouted &&
      bare.replace(/[^A-Za-z]/g, '').length >= 2 &&
      bare === bare.toUpperCase() &&
      /[A-Z]/.test(bare);
    if (caps) {
      weight += 0.6;
      why.push('said in capitals');
    }
    if (/!/.test(tok)) {
      weight += 0.35;
      why.push('exclaimed');
    }
    if (INTENSE.has(low)) {
      weight += 0.35;
      why.push(`"${low}"`);
    }
    if (NUMBERS.has(low) || /\d/.test(bare)) {
      weight += 0.3;
      why.push('a number');
    }
    if (afterComma && commas >= 2) {
      weight += 0.2;
      why.push('a list item');
    }
    if (POINTING.has(low)) {
      weight += 0.12;
      why.push(`"${low}"`);
    }
    afterComma = /,$/.test(tok);
    words.push({
      text: tok,
      syllables: syllablesOf(bare || tok),
      weight: Math.min(1, weight),
      why,
      question: false,
    });
    if (k === raw.length - 1 && /\?/.test(tok)) words[k].question = true;
  });
  return { words, loud: shouted || /!/.test(text), question: /\?\s*$/.test(text.trim()) };
}

// ---------------------------------------------------------------- the voice

/**
 * The moments a gesture could land on in one stretch of voice (seconds from its start).
 *
 * @param levels The loudness, one per `step` seconds (0..1).
 * @param step Seconds per level.
 * @param text The words, when known.
 * @returns The moments, in time order, one per place.
 * @example
 * ```ts
 * import { momentsOf } from 'gameable/animation';
 * const levels = Float32Array.from({ length: 100 }, (_, i) => (i % 25 < 12 ? 0.5 : 0));
 * console.log(momentsOf(levels, 0.02).length > 0); // true
 * ```
 */
export function momentsOf(levels: Float32Array, step: number, text = ''): GestureMoment[] {
  const G = GESTURE;
  const n = levels.length;
  if (!n || !(step > 0)) return [];
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++)
    sm[i] = (levels[Math.max(0, i - 1)] + 2 * levels[i] + levels[Math.min(n - 1, i + 1)]) / 4;
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < n; i++)
    if (sm[i] > G.voiced) {
      sum += sm[i];
      cnt++;
    }
  if (!cnt) return [];
  const mean = sum / cnt;
  // The phrases: stretches of voice between pauses.
  const pauseN = Math.round(G.pauseS / step);
  const phraseStart: number[] = [];
  const phraseNew: number[] = [];
  let quiet = Math.round(0.6 / step);
  for (let i = 0; i < n; i++) {
    if (sm[i] > G.voiced) {
      if (quiet >= pauseN) {
        phraseStart.push(i);
        phraseNew.push(clamp01((quiet * step - G.pauseS) / 0.4));
      }
      quiet = 0;
    } else quiet++;
  }
  // The stressed syllables.
  const w = Math.max(1, Math.round(G.stressWinS / step));
  const peaks: { i: number; strength: number }[] = [];
  for (let i = 0; i < n; i++) {
    const v = sm[i];
    if (v <= G.voiced || v < G.stressOver * mean) continue;
    let top = true;
    for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w) && top; k++)
      if (sm[k] > v || (sm[k] === v && k < i)) top = false;
    if (top) peaks.push({ i, strength: clamp01((v / mean - 1) / 0.9) });
  }
  const out: GestureMoment[] = peaks.map((p) => ({
    t: p.i * step,
    weight: 0.12 + 0.5 * p.strength,
    why: ['a stressed syllable'],
  }));
  // Each phrase's start: its first stressed syllable, or its loudest moment early on.
  for (let k = 0; k < phraseStart.length; k++) {
    const a = phraseStart[k];
    const b = k + 1 < phraseStart.length ? phraseStart[k + 1] : n;
    const first = peaks.find((p) => p.i >= a && p.i < b);
    const bonus = 0.06 + 0.16 * phraseNew[k];
    if (first && first.i - a < 0.8 / step) {
      const m = out[peaks.indexOf(first)];
      m.weight += bonus;
      m.why.push('a new phrase');
    } else {
      let best = a;
      for (let i = a; i < Math.min(b, a + Math.round(0.6 / step)); i++)
        if (sm[i] > sm[best]) best = i;
      out.push({
        t: best * step,
        weight: 0.1 + bonus + 0.15 * clamp01(sm[best] / mean - 0.5),
        why: ['a new phrase'],
      });
    }
  }
  // The text: its words laid over the voice by their syllables (the voice's own time, pauses left out).
  const { words, loud } = wordsOf(text);
  if (words.length) {
    const voicedAt: number[] = [];
    for (let i = 0; i < n; i++) if (sm[i] > G.voiced) voicedAt.push(i);
    const total = words.reduce((s, x) => s + x.syllables, 0);
    let before = 0;
    for (const word of words) {
      const from =
        voicedAt[Math.min(voicedAt.length - 1, Math.floor((before / total) * voicedAt.length))];
      before += word.syllables;
      const to =
        voicedAt[
          Math.min(
            voicedAt.length - 1,
            Math.max(0, Math.ceil((before / total) * voicedAt.length) - 1),
          )
        ];
      if (!(word.weight > 0) && !word.question) continue;
      let best = from;
      for (let i = from; i <= to; i++) if (sm[i] > sm[best]) best = i;
      const extra = 0.5 * word.weight + (word.question ? 0.15 : 0);
      const why = word.question ? [...word.why, 'the end of a question'] : word.why;
      const near = out.find((m) => Math.abs(m.t - best * step) <= G.mergeS);
      if (near) {
        near.weight += extra;
        near.why.push(...why);
      } else out.push({ t: best * step, weight: 0.12 + extra, why });
    }
  }
  // The sentence as a whole: an exclaimed or shouted one is said with more.
  if (loud) for (const m of out) m.weight *= 1.15;
  // One moment per place.
  out.sort((a, b) => a.t - b.t);
  const merged: GestureMoment[] = [];
  for (const m of out) {
    const last = merged.at(-1);
    if (last !== undefined && m.t - last.t <= G.mergeS) {
      if (m.weight > last.weight) {
        last.t = m.t;
        last.weight = m.weight;
      }
      for (const y of m.why) if (!last.why.includes(y)) last.why.push(y);
    } else merged.push({ t: m.t, weight: m.weight, why: [...m.why] });
  }
  for (const m of merged) m.weight = clamp01(m.weight);
  return merged;
}

// ---------------------------------------------------------------- the plan

/** The planner's parameters for a liveliness and a variation. */
export interface PlanParams {
  L: number;
  V: number;
  mean: number;
  spread: number;
  slowS: number;
  threshold: number;
  softness: number;
  sizeJitter: number;
  restMinS: number;
  restMeanS: number;
  unitMaxS: number;
  joinS: number;
}

/**
 * The knobs as the planner uses them.
 *
 * @param m The liveliness and the variation.
 * @returns The parameters.
 * @example
 * ```ts
 * import { paramsOf } from 'gameable/animation';
 * console.log(paramsOf({ liveliness: 40, variation: 50 }).L); // 0.4
 * ```
 */
export function paramsOf(m: TalkMotion): PlanParams {
  const L = clamp01(m.liveliness / 100);
  const V = clamp01(m.variation / 100);
  return {
    L,
    V,
    mean: L,
    spread: 0.03 + 0.36 * V,
    slowS: 1.5 + 4.5 * V,
    threshold: 0.3,
    softness: 0.025 + 0.075 * V,
    sizeJitter: 0.7 * V,
    restMinS: (0.35 + 2.9 * (1 - L)) * (1 - (0.15 + 0.85 * V)),
    restMeanS: (0.35 + 2.9 * (1 - L)) * (0.15 + 0.85 * V),
    unitMaxS: 1.6 + 2.4 * L + 2 * L ** 3,
    joinS:
      GESTURE.beatJoinS[0] +
      (GESTURE.beatJoinS[1] - GESTURE.beatJoinS[0]) * (0.25 * L + 0.75 * L ** 3),
  };
}

interface EnergyGrid {
  t0: number;
  dt: number;
  e: Float32Array;
}

/** The energy from `st.eAt` on, sampled on its grid over [t0, t1] (the walk is stepped in place). */
function energyGrid(st: PlanState, p: PlanParams, t0: number, t1: number): EnergyGrid {
  const dt = GESTURE.energyStep;
  const n = Math.max(1, Math.ceil((t1 - t0) / dt) + 1);
  const e = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const t = t0 + k * dt;
    const gap = st.eAt === -Infinity ? Infinity : Math.max(0, t - st.eAt);
    // An Ornstein-Uhlenbeck step: back toward the mean at `slowS`, a random push that keeps its spread.
    const keep = Number.isFinite(gap) ? Math.exp(-gap / p.slowS) : 0;
    st.e =
      p.mean +
      (st.e - p.mean) * keep +
      p.spread * Math.sqrt(Math.max(0, 1 - keep * keep)) * gauss(st.rnd);
    st.eAt = t;
    e[k] = clamp01(st.e);
  }
  return { t0, dt, e };
}

const energyAt = (g: EnergyGrid, t: number): number => {
  const x = (t - g.t0) / g.dt;
  const i = Math.max(0, Math.min(g.e.length - 1, Math.floor(x)));
  const j = Math.min(g.e.length - 1, i + 1);
  const a = clamp01(x - i);
  return g.e[i] + (g.e[j] - g.e[i]) * a;
};

/** One sentence's plan. */
export interface ChunkPlan {
  units: GestureUnit[];
  moments: GestureMoment[];
  energy: EnergyGrid;
  motion: TalkMotion;
}

/**
 * How much more (or less) a sentence is said with than the voice so far: -0.25 .. 0.5 of the
 * liveliness (its voiced loudness against the running level, an exclamation or a shout); the
 * running level takes the sentence in.
 *
 * @param levels The sentence's loudness.
 * @param text Its words.
 * @param st The plan state (its running level is updated).
 * @returns The lift.
 * @example
 * ```ts
 * import { arousalOf, newPlanState } from 'gameable/animation';
 * console.log(arousalOf(new Float32Array(0), '', newPlanState())); // 0
 * ```
 */
export function arousalOf(levels: Float32Array, text: string, st: PlanState): number {
  let sum = 0;
  let n = 0;
  for (const v of levels)
    if (v > GESTURE.voiced) {
      sum += v;
      n++;
    }
  if (!n) return 0;
  const mean = sum / n;
  const rel = st.loudAvg > 0 ? mean / st.loudAvg : 1;
  st.loudAvg = st.loudAvg > 0 ? 0.6 * st.loudAvg + 0.4 * mean : mean;
  const loud = wordsOf(text).loud;
  return Math.min(0.5, Math.max(-0.25, 0.8 * (rel - 1)) + (loud ? 0.2 : 0));
}

/** How long the hands take to rise to a stroke of this size, seconds. */
const prepOf = (size: number): number => 0.3 + 0.3 * size;

function unitOf(
  strokes: GestureStroke[],
  why: string[],
  st: PlanState,
  p: PlanParams,
): GestureUnit {
  const G = GESTURE;
  const first = strokes[0];
  const last = strokes[strokes.length - 1];
  const peak = Math.max(...strokes.map((s) => s.size));
  const start = first.t - prepOf(first.size);
  const keys: [number, number][] = [[start, 0]];
  strokes.forEach((s, k) => {
    keys.push([s.t, s.size]);
    const next = strokes.at(k + 1);
    // Between two beats the hand settles back a little (never to rest: it is one gesture).
    if (next !== undefined) keys.push([s.t + Math.min(0.25, (next.t - s.t) * 0.45), s.size * 0.72]);
  });
  // A moment's hold after the last stroke, then back down.
  const hold = 0.15 + 0.35 * st.rnd() * (0.4 + p.V);
  const back = 0.45 + 0.35 * peak;
  keys.push([last.t + hold, last.size * 0.85]);
  const end = last.t + hold + back;
  keys.push([end, 0]);
  // The clip: another than the last, a stretch of it that fits.
  const choices = G.clips.filter((c) => c !== st.lastClip);
  const clip = choices[Math.floor(st.rnd() * choices.length) % choices.length];
  st.lastClip = clip;
  const offset = st.rnd() * Math.max(0, G.clipSeconds - (end - start) - 0.2);
  // One hand or both: a small gesture is mostly one hand, a big one mostly both.
  const oneHand = st.rnd() < (peak < G.small ? 0.75 : peak < G.big ? 0.45 : 0.15);
  const right = st.rnd() < 0.65;
  const sides = oneHand
    ? right
      ? { l: G.offHand, r: 1 }
      : { l: 1, r: G.offHand }
    : { l: 0.85 + 0.15 * st.rnd(), r: 0.85 + 0.15 * st.rnd() };
  return { start, end, keys, strokes, peak, clip, offset, sides, why };
}

/**
 * One stretch of voice (a sentence, as the speech player schedules it) planned: `levels` one per
 * `step` seconds from `at` on the audio clock, its text if known. `st` carries the energy, the
 * last gesture and the chance from the sentence before.
 *
 * @param levels The sentence's loudness.
 * @param at When it starts, audio-clock seconds.
 * @param step Seconds per level.
 * @param text Its words.
 * @param motion The liveliness and the variation.
 * @param st The plan state.
 * @returns The plan.
 * @example
 * ```ts
 * import { newPlanState, planChunk } from 'gameable/animation';
 * const levels = Float32Array.from({ length: 200 }, (_, i) => (i % 40 < 20 ? 0.6 : 0));
 * const plan = planChunk(levels, 0, 0.02, 'I really mean it!', { liveliness: 65, variation: 50 }, newPlanState());
 * console.log(plan.units.length >= 0); // true
 * ```
 */
export function planChunk(
  levels: Float32Array,
  at: number,
  step: number,
  text: string,
  motion: TalkMotion,
  st: PlanState,
): ChunkPlan {
  const G = GESTURE;
  const p = paramsOf(motion);
  const dur = levels.length * step;
  const energy = energyGrid(st, p, at, at + dur + 1);
  // The sentence as said: louder than the voice has been so far, or exclaimed, it is said with
  // more (the energy is lifted for it by up to half again); a quieter one with less.
  const lift = p.L * arousalOf(levels, text, st);
  if (lift !== 0)
    for (let k = 0; k < energy.e.length; k++) energy.e[k] = clamp01(energy.e[k] + lift);
  const moments = momentsOf(levels, step, text).map((m) => ({ ...m, t: m.t + at }));
  const units: GestureUnit[] = [];
  if (p.L <= 0) return { units, moments, energy, motion };
  let open: { strokes: GestureStroke[]; why: string[] } | null = null;
  const close = (): void => {
    if (!open) return;
    const u = unitOf(open.strokes, open.why, st, p);
    units.push(u);
    st.lastEnd = u.end;
    // The rest before the next: at least `restMinS`, and a random stretch on top (steady at Variation 0).
    st.freeAt = u.end + p.restMinS + -Math.log(Math.max(1e-6, st.rnd())) * p.restMeanS;
    open = null;
  };
  for (const m of moments) {
    const e = energyAt(energy, m.t);
    const drive = e * (0.3 + 0.7 * m.weight) + 0.25 * m.weight * p.L;
    const chance = 1 / (1 + Math.exp(-(drive - p.threshold) / p.softness));
    const roll = st.rnd();
    const jitter = 1 + p.sizeJitter * (st.rnd() * 2 - 1);
    if (roll >= chance) continue;
    const size = Math.min(1, Math.max(0.1, e * (0.4 + 0.9 * m.weight) * jitter));
    const apex = m.t - G.leadS;
    if (open) {
      const first = open.strokes[0].t;
      const last = open.strokes[open.strokes.length - 1].t;
      if (apex - last <= p.joinS && apex - first <= p.unitMaxS) {
        open.strokes.push({ t: apex, size });
        for (const y of m.why) if (!open.why.includes(y)) open.why.push(y);
        continue;
      }
      close();
    }
    // A new gesture only once the arms have rested: they rise over `prepOf(size)` to the stroke.
    if (apex - prepOf(size) < st.freeAt || apex - prepOf(size) < at - 0.2) continue;
    open = { strokes: [{ t: apex, size }], why: [...m.why] };
  }
  close();
  return { units, moments, energy, motion };
}

/**
 * A gesture's envelope at `t` (0 outside it).
 *
 * @param u The gesture.
 * @param t Audio-clock seconds.
 * @returns 0..1.
 * @example
 * ```ts
 * import { envelopeAt } from 'gameable/animation';
 * const u = { start: 0, end: 1, keys: [[0, 0], [0.5, 1], [1, 0]] as [number, number][], strokes: [], peak: 1, clip: 'talking_a', offset: 0, sides: { l: 1, r: 1 }, why: [] };
 * console.log(envelopeAt(u, 0.5)); // 1
 * ```
 */
export function envelopeAt(u: GestureUnit, t: number): number {
  const K = u.keys;
  if (t <= K[0][0] || t >= K[K.length - 1][0]) return 0;
  for (let k = 1; k < K.length; k++) {
    if (t <= K[k][0]) {
      const [t0, v0] = K[k - 1];
      const [t1, v1] = K[k];
      return v0 + (v1 - v0) * ease((t - t0) / Math.max(1e-6, t1 - t0));
    }
  }
  return 0;
}

/** No gesture: the arms at rest. */
export const NO_GESTURE: Readonly<GestureNow> = Object.freeze({
  amount: 0,
  clip: null,
  time: 0,
  sides: Object.freeze({ l: 1, r: 1 }),
  energy: 0.4,
  head: 1,
});

/**
 * The plans of the reply being spoken, in the audio clock: the host adds each sentence as the
 * speech player schedules its voice, and the life layer reads `now()` every frame.
 *
 * @example
 * ```ts
 * import { TalkGestures } from 'gameable/animation';
 * const gestures = new TalkGestures();
 * gestures.add(new Float32Array(100).fill(0.5), 0, 0.02, () => 0.5, 'Hello there!');
 * console.log(gestures.now() !== null); // true
 * ```
 */
export class TalkGestures {
  private readonly plans: ChunkPlan[] = [];
  private clock: (() => number) | null = null;
  private st: PlanState;
  private motion: TalkMotion;
  /**
   * @param seed The random seed.
   * @param motion The liveliness and the variation every sentence is planned with until `setMotion`.
   */
  constructor(seed = 7, motion: TalkMotion = TALK_MOTION_DEFAULT) {
    this.motion = { ...motion };
    this.st = newPlanState(seed, motion);
  }

  /** The liveliness and the variation from the next sentence on (the studio asks its Life setting once a sentence). */
  setMotion(motion: TalkMotion): void {
    this.motion = { ...motion };
  }

  /**
   * One sentence's voice, scheduled at `at` on `clock` (levels one per `step` seconds), and its words if known.
   *
   * @param levels The sentence's loudness.
   * @param at When it starts, on `clock`.
   * @param step Seconds per level.
   * @param clock The audio clock.
   * @param text Its words.
   * @returns The plan.
   */
  add(levels: Float32Array, at: number, step: number, clock: () => number, text = ''): ChunkPlan {
    this.clock = clock;
    const now = clock();
    while (
      this.plans.length &&
      this.plans[0].units.every((u) => u.end < now - 2) &&
      this.plans[0].energy.t0 + this.plans[0].energy.dt * this.plans[0].energy.e.length < now - 2
    )
      this.plans.shift();
    const plan = planChunk(levels, at, step, text, this.motion, this.st);
    this.plans.push(plan);
    return plan;
  }

  /** The voice was cut: nothing planned is played any more. */
  clear(): void {
    this.plans.length = 0;
    this.st.freeAt = -Infinity;
  }

  /** A test or a measurement: start again from this seed. */
  reset(seed: number): void {
    this.clear();
    this.st = newPlanState(seed, this.motion);
  }

  /** The plans still held. */
  get planned(): readonly ChunkPlan[] {
    return this.plans;
  }

  /**
   * What the arms do at `t` on the audio clock.
   *
   * @param t Audio-clock seconds.
   * @returns The gesture of that moment.
   */
  at(t: number): GestureNow {
    let unit: GestureUnit | null = null;
    let energy = -1;
    let motion: TalkMotion | null = null;
    for (const p of this.plans) {
      const g = p.energy;
      if (t >= g.t0 && t <= g.t0 + g.dt * (g.e.length - 1)) {
        energy = energyAt(g, t);
        motion = p.motion;
      }
      for (const u of p.units) if (t > u.start && t < u.end) unit = u;
    }
    if (!motion) return NO_GESTURE;
    const P = paramsOf(motion);
    // The head's dip and the small lean on a stressed word swing with the energy as the gestures do.
    const head = 1 - P.V + P.V * Math.min(2, Math.max(0, energy / Math.max(0.1, P.mean)));
    if (!unit) return { amount: 0, clip: null, time: 0, sides: NO_GESTURE.sides, energy, head };
    return {
      amount: envelopeAt(unit, t),
      clip: unit.clip,
      time: unit.offset + (t - unit.start),
      sides: unit.sides,
      energy,
      head,
    };
  }

  /** Now, on the clock the voice was scheduled on; null when nothing is planned. */
  now(): GestureNow | null {
    if (!this.clock || !this.plans.length) return null;
    return this.at(this.clock());
  }
}

/** A measurement of a stretch of gestures (the studio's tests and evidence sheets). */
export interface GestureMeasure {
  seconds: number;
  /** Share of the time a gesture is on (the arms off rest by more than 0.05 of the whole). */
  activeShare: number;
  gestures: number;
  small: number;
  medium: number;
  big: number;
  /** Seconds between one gesture's end and the next's start. */
  gaps: number[];
  /** The spread of the gaps against their mean (0 = a steady rhythm; above about 0.5 = uneven). */
  gapSpread: number;
  /** Seconds between the starts of two gestures in a row, and their spread. */
  starts: number[];
  startSpread: number;
  /** The envelope's strongest repeat: its autocorrelation's highest peak past 1 s (1 = a perfect rhythm). */
  repeat: number;
}

/**
 * Measure a stretch of gestures.
 *
 * @param units The gestures.
 * @param t0 From, seconds.
 * @param t1 To, seconds.
 * @param dt The sampling step.
 * @returns The measure.
 * @example
 * ```ts
 * import { measureUnits } from 'gameable/animation';
 * console.log(measureUnits([], 0, 10).gestures); // 0
 * ```
 */
export function measureUnits(
  units: readonly GestureUnit[],
  t0: number,
  t1: number,
  dt = 0.02,
): GestureMeasure {
  const G = GESTURE;
  const n = Math.max(1, Math.round((t1 - t0) / dt));
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = t0 + i * dt;
    for (const u of units) env[i] = Math.max(env[i], envelopeAt(u, t));
  }
  let on = 0;
  for (let i = 0; i < n; i++) if (env[i] > 0.05) on++;
  const inside = units.filter((u) => u.end > t0 && u.start < t1).sort((a, b) => a.start - b.start);
  const gaps: number[] = [];
  const starts: number[] = [];
  for (let k = 1; k < inside.length; k++) {
    gaps.push(inside[k].start - inside[k - 1].end);
    starts.push(inside[k].start - inside[k - 1].start);
  }
  const spread = (xs: number[]): number => {
    if (xs.length < 2) return 0;
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1);
    return m > 0 ? Math.sqrt(v) / m : 0;
  };
  let mean = 0;
  for (let i = 0; i < n; i++) mean += env[i];
  mean /= n;
  let var0 = 0;
  for (let i = 0; i < n; i++) var0 += (env[i] - mean) ** 2;
  let repeat = 0;
  if (var0 > 1e-9)
    for (let lag = Math.round(1 / dt); lag < n / 2; lag++) {
      let s = 0;
      for (let i = 0; i + lag < n; i++) s += (env[i] - mean) * (env[i + lag] - mean);
      repeat = Math.max(repeat, s / var0);
    }
  return {
    seconds: t1 - t0,
    activeShare: on / n,
    gestures: inside.length,
    small: inside.filter((u) => u.peak < G.small).length,
    medium: inside.filter((u) => u.peak >= G.small && u.peak < G.big).length,
    big: inside.filter((u) => u.peak >= G.big).length,
    gaps,
    gapSpread: spread(gaps),
    starts,
    startSpread: spread(starts),
    repeat,
  };
}
