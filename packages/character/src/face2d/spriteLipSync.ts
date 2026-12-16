/**
 * The drawn mouth's lip sync, written for the Reading Monster to give him more mouth shapes and a better lip
 * sync.
 *
 * WHAT IT WAS, measured on two sentences in his own voice with the frames Play gives his face (the 52 ARKit weights the
 * conversation service sends a drawn face, 30 a second): the mouth was chosen one display frame at a time from the
 * weights of that moment (spriteMotion.ts PoseStepper over face2d.ts spriteMouthWeights). The service's frames are
 * small and never settle, they hold a half-open face through the pauses, and they say "lips together" with rolled lips
 * (mouthRollUpper / Lower), not with mouthClose, which stays at zero. So his open resting grin showed for most of the
 * speech and every pause, a closed mouth almost never showed on m, b, p, and the F shape came on with the rolled lips
 * of m, b, p instead of on f and v.
 *
 * WHAT IT IS: a sentence's frames are all known the moment it is scheduled, and so is the loudness of its sound (the
 * Talk session hands the level meter a sentence's whole loudness, on the same clock and at the same start, just before
 * it hands the face its frames: studio/talk.ts play). So the mouth is PLANNED over the sentence, then played:
 *
 *   1. every frame gets a shape from its weights (`frameShape`): lips pressed or rolled together = mm; the lower lip
 *      tucked (rolled lower lip, a shrugged upper lip) = fv; the tongue out = th; flared lips apart = ch (ch / sh);
 *      round lips = oo (small jaw) or oh; then by the jaw: the widest = ah_wide, open = aa, a spread mid = ih, a spread
 *      small = ee, a lax mid = uh, else closed; a meant smile or frown while open = smile_teeth / sad_open;
 *   2. the sound's own pauses (quiet for three frames or more) are closed, whatever the frames hold there, and where the
 *      voice is only a murmur the mouth is not drawn wide open (without the sound: three still frames are closed);
 *   3. each shape is the character's own or its nearest (`MOUTH_FALLBACK`: mm -> closed, th -> fv or ee, ...), so a
 *      face with the nine (or fewer) speaks the same plan with what it has;
 *   4. no shape is shorter than the hold (two to three frames: the record's hold, at least 67 ms): a short mm, fv or th
 *      takes its time from the shape before it (the consonant shows, the vowel before is a little shorter), any other
 *      short shape joins its neighbour;
 *   5. every change lands on its frame, and is a pop, or with the `smooth` style a dissolve of at most 50 ms between two
 *      whole shapes, never a standing ghost. No extra lead: the service's frames already run about a frame ahead of
 *      their sound (the jaw meets the loudness best 33 ms early), which is the coarticulation; a frame more put the
 *      closures one to four frames before the m, b, p heard (`leadS` can still ask for one);
 *   6. after the sound ends (else the last frame) the mouth stays closed a beat, then it is his resting mouth again (the
 *      base: rest, or the smile / frown the expression latch holds).
 *
 * Measured on his two sentences (the stage's own code stepped 60 times a second on them): m, b, p with a closed
 * mouth within two frames 0 of 9 before, 7 of 9 now; f, v with the F mouth 0 of 4 before, 3 of 4 now; pauses closed
 * 0 % before, 84 to 86 % now; no mouth shorter than two frames; the drawn opening follows the jaw (correlation -0.08
 * before, 0.59 with the nine mouths, 0.73 with all 17) with a frame of extra lead; without it (as now) m, b, p closed 9
 * of 9 within two frames, 7 of 9 within one, pauses closed 92 %, the opening following the loudness 0.31 (before: 0.03).
 *
 * The open shapes follow the jaw inside their hold (`jawScale`): drawn up to 12 % taller or shorter, anchored at the
 * upper lip line (face2d.ts drawSpritePoses). Plain math on plain numbers: no DOM, tested directly.
 */

/** the mouth shapes the lip sync knows, beyond the nine every drawn mouth has */
export const MORE_MOUTHS = [
  'mm',
  'th',
  'ch',
  'ih',
  'uh',
  'ah_wide',
  'smile_teeth',
  'sad_open',
] as const;
/** the shapes a face may show while it speaks */
export const SPEECH_MOUTHS = [
  'closed',
  'mm',
  'fv',
  'th',
  'ch',
  'ee',
  'ih',
  'uh',
  'aa',
  'ah_wide',
  'oh',
  'oo',
  'smile_teeth',
  'sad_open',
  'smile',
  'frown',
] as const;

/**
 * A missing shape falls to its nearest existing one, in this order (the first the face has wins; a chain is followed
 * through, so a face with even fewer still finds one). Nothing found: the mouth's rest.
 */
export const MOUTH_FALLBACK: Readonly<Record<string, readonly string[]>> = {
  mm: ['closed', 'fv'],
  th: ['fv', 'ee'],
  ch: ['oo', 'ee'],
  ih: ['ee', 'aa'],
  uh: ['oh', 'aa'],
  ah_wide: ['aa'],
  smile_teeth: ['smile'],
  sad_open: ['frown', 'aa'],
  // the nine among themselves, for a face with fewer
  closed: ['mm', 'fv'],
  fv: ['th', 'closed'],
  ee: ['ih', 'smile_teeth', 'closed'],
  aa: ['ah_wide', 'uh', 'oh'],
  oh: ['uh', 'oo', 'aa'],
  oo: ['oh', 'ch', 'closed'],
  smile: ['smile_teeth'],
  frown: ['sad_open'],
};

/** the shape the face shows for `pose`: its own, else the nearest it has (breadth first through MOUTH_FALLBACK), else null */
export function resolveMouth(pose: string, has: (p: string) => boolean): string | null {
  if (has(pose)) return pose;
  const seen = new Set([pose]);
  let ring = [pose];
  while (ring.length) {
    const next: string[] = [];
    for (const p of ring) {
      for (const q of MOUTH_FALLBACK[p] ?? []) {
        if (seen.has(q)) continue;
        if (has(q)) return q;
        seen.add(q);
        next.push(q);
      }
    }
    ring = next;
  }
  return null;
}

const clamp01 = (x: number) => (x > 0 ? (x < 1 ? x : 1) : 0);
const ramp = (x: number, a: number, b: number) => clamp01((x - a) / (b - a));

/** what the frame's weights say of the mouth: the jaw, and the cues the shapes are read from */
export interface LipCues {
  jaw: number;
  /** lips pressed or rolled together, the jaw nearly shut */
  seal: number;
  /** the lower lip tucked under the upper teeth */
  tuck: number;
  /** the tongue out between the teeth */
  tongue: number;
  /** lips flared apart (sh, ch) */
  flare: number;
  /** lips rounded */
  round: number;
  /** lips spread (ee) */
  spread: number;
  smile: number;
  frown: number;
  /** how much anything moves the mouth at all */
  activity: number;
}

/** the weights' cues (ARKit names; a missing weight is 0) */
export function lipCues(w: Readonly<Record<string, number>>): LipCues {
  const g = (k: string) => {
    const v = w[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const avg = (a: string) => 0.5 * (g(a + 'Left') + g(a + 'Right'));
  const close = g('mouthClose');
  const jaw = clamp01(g('jawOpen') * (1 - 0.85 * close));
  const funnel = g('mouthFunnel'),
    pucker = g('mouthPucker');
  const press = avg('mouthPress'),
    rollU = g('mouthRollUpper'),
    rollL = g('mouthRollLower'),
    shrugU = g('mouthShrugUpper');
  const lowerDown = avg('mouthLowerDown'),
    upperUp = avg('mouthUpperUp');
  const apart = Math.max(lowerDown, upperUp);
  const stretch = avg('mouthStretch'),
    dimple = avg('mouthDimple');
  const smile = avg('mouthSmile'),
    frown = avg('mouthFrown');
  const round = Math.max(funnel, pucker);
  // lips together: closed, pressed, or rolled in (the service's way of saying m, b, p), or pushed lightly together with
  // the jaw shut (a strong pucker is an oo); never while the lips are drawn apart off the teeth, a flare, or the jaw well open
  const seal = clamp01(
    Math.max(
      close,
      1.5 * press,
      rollU + 0.5 * rollL,
      0.7 * pucker * ramp(0.16 - jaw, 0, 0.08) * ramp(0.55 - pucker, 0, 0.1),
    ) -
      2 * apart -
      0.6 * Math.max(0, jaw - 0.3) -
      funnel,
  );
  // the lower lip tucked: a rolled lower lip on its own, or the upper lip shrugged with a press, the jaw small
  const tuck = clamp01(
    Math.max(rollL - 0.6 * rollU, 1.6 * shrugU + 0.8 * press) -
      1.5 * lowerDown -
      0.6 * Math.max(0, jaw - 0.2) -
      funnel,
  );
  const tongue = clamp01(1.6 * g('tongueOut') * (1 - 2 * Math.max(0, jaw - 0.35)));
  const flare = clamp01(
    1.4 * funnel * ramp(lowerDown + upperUp, 0.15, 0.35) - Math.max(0, jaw - 0.25),
  );
  const spread = clamp01(1.3 * stretch + 0.5 * dimple + 0.4 * smile + 0.3 * apart - 1.2 * round);
  const activity = Math.max(
    jaw,
    round,
    stretch,
    apart,
    rollU,
    rollL,
    press,
    close,
    shrugU,
    g('tongueOut'),
  );
  return { jaw, seal, tuck, tongue, flare, round, spread, smile, frown, activity };
}

/** the marks a cue must reach to decide the shape (on the scale of the service's small weights, as measured) */
export const LIP = {
  tongue: 0.25,
  seal: 0.18,
  tuck: 0.16,
  flare: 0.2,
  round: 0.22,
  /** the jaw: the widest, open, mid (ih, uh), slightly open (the teeth together: most consonants); under `lax` it is shut */
  wide: 0.44,
  open: 0.25,
  mid: 0.18,
  lax: 0.1,
  /** a smile or a frown this strong while the mouth is open is the talking smile / the sad open mouth */
  expression: 0.38,
  /** an `ee` this spread stays an ee even with the jaw at mid */
  spreadEE: 0.5,
};

/** a frame's shape from its weights alone (one of SPEECH_MOUTHS); `closed` when nothing moves the mouth */
export function frameShape(c: LipCues): string {
  if (c.tongue >= LIP.tongue) return 'th';
  if (c.seal >= LIP.seal && c.seal >= c.tuck) return 'mm';
  if (c.tuck >= LIP.tuck) return 'fv';
  if (c.flare >= LIP.flare) return 'ch';
  if (c.round >= LIP.round && c.round >= c.spread) return c.jaw >= LIP.open ? 'oh' : 'oo';
  const smiling = c.smile >= LIP.expression && c.smile > c.frown;
  const sad = c.frown >= LIP.expression && c.frown > c.smile;
  if (c.jaw >= LIP.wide) return sad ? 'sad_open' : smiling ? 'smile_teeth' : 'ah_wide';
  if (c.jaw >= LIP.open)
    return sad ? 'sad_open' : smiling ? 'smile_teeth' : c.spread >= LIP.spreadEE ? 'ih' : 'aa';
  if (smiling && c.jaw >= LIP.mid) return 'smile_teeth';
  if (c.spread >= LIP.spreadEE) return 'ee';
  if (c.jaw >= LIP.mid) return c.spread >= 0.2 ? 'ih' : 'uh';
  // slightly open with the teeth together: ee (the cartoon mouth of s, t, d, n, k and ee)
  if (c.jaw >= LIP.lax || c.spread >= 0.25) return 'ee';
  return 'closed';
}

/** the shapes that must show on their consonant, for the hold, even when short */
const CONSONANT = new Set(['mm', 'fv', 'th']);
/** shapes the jaw scales (open shapes), and the jaw each is drawn at */
export const OPEN_AT: Readonly<Record<string, number>> = {
  aa: 0.33,
  ah_wide: 0.5,
  oh: 0.3,
  uh: 0.2,
  ih: 0.22,
  sad_open: 0.3,
  smile_teeth: 0.25,
};
/** an open shape is drawn at most this much taller or shorter with the jaw */
export const JAW_SCALE = 0.12;

/** how tall an open shape is drawn for this jaw: 1 at the jaw it was drawn for, within 1 +- JAW_SCALE; others 1 */
export function jawScale(pose: string, jaw: number): number {
  const at = OPEN_AT[pose] as number | undefined;
  if (at === undefined || !Number.isFinite(jaw)) return 1;
  return 1 + JAW_SCALE * Math.max(-1, Math.min(1, (jaw - at) / 0.2));
}

export interface LipFrame {
  /** seconds on the frames' clock */
  t: number;
  w: Readonly<Record<string, number>>;
  /** the sound's loudness at this frame (0..1, the level meter's scale); NaN when not known */
  loud?: number;
}

export interface PlanOptions {
  /** the least a shape shows, in seconds (the record's hold, kept within 67..100 ms) */
  holdS?: number;
  /** a change lands this early (one frame at 30 a second) */
  leadS?: number;
  /** a pause: quieter than this ... */
  quiet?: number;
  /** ... for at least this long (three frames) */
  pauseS?: number;
  /** the voice quieter than this is a murmur: no wide-open mouth */
  murmur?: number;
  /** the base the mouth rests on (rest, or the smile / frown the expression latch holds): what a still mouth shows */
  base?: string;
}
export const PLAN_DEFAULT = { holdS: 0.08, leadS: 0, quiet: 0.03, pauseS: 0.1, murmur: 0.12 };
/** what an open shape becomes where the voice is only a murmur (quieter than PLAN_DEFAULT.murmur) */
const MURMUR: Readonly<Record<string, string>> = {
  ah_wide: 'ee',
  aa: 'ee',
  sad_open: 'ee',
  smile_teeth: 'ee',
  uh: 'ee',
  ih: 'ee',
  oh: 'oo',
};

/** a planned mouth: shape `pose` from `t` on (times already moved one frame early), until the next step; over at `end` */
export interface MouthPlan {
  steps: { t: number; pose: string }[];
  /** where the sound ends (else the last frame): after it the mouth is closed for a beat, then the base */
  end: number;
  /** the first step's time, a frame before the first frame (before it the plan says nothing) */
  start: number;
  /** the last frame's time */
  last: number;
}

/**
 * The mouth over a sentence's frames (time-sorted, about 30 a second), for a face that has the shapes `has` says.
 * Answers the shapes the face really has (fallbacks resolved), each held at least the hold, the consonants shown on
 * their own frames, the pauses closed, every change one frame early.
 */
export function planMouth(
  frames: readonly LipFrame[],
  has: (p: string) => boolean,
  opts: PlanOptions = {},
): MouthPlan | null {
  if (!frames.length) return null;
  const o = { ...PLAN_DEFAULT, ...opts };
  // the hold in whole frames of 30 a second: two or three (67 or 100 ms), the nearer to the record's own
  const holdS = Math.max(2, Math.min(3, Math.round(o.holdS * 30))) / 30;
  const base = o.base && has(o.base) ? o.base : null;
  const closedPose = resolveMouth('closed', has) ?? base;
  const n = frames.length;
  // 1. a shape per frame from its weights
  const shape: string[] = frames.map((f) => frameShape(lipCues(f.w)));
  // a still mouth (nothing moves it) rests on the base the latch holds when that is a smile or a frown
  if (base && base !== 'rest')
    for (let i = 0; i < n; i++)
      if (shape[i] === 'closed' && lipCues(frames[i].w).activity < 0.12) shape[i] = base;
  // 2. the sound's pauses are closed: quiet for `pauseS` or more (when the sound's loudness is known); and where the
  // voice is only a murmur (an m's hum, the breath before a word) the mouth is not drawn wide open, whatever the frames
  // hold there: the service opens the jaw ahead of a word, and in the hum of an m
  const known = frames.some((f) => typeof f.loud === 'number' && Number.isFinite(f.loud));
  if (known) {
    for (let i = 0; i < n; i++) {
      const v = frames[i].loud;
      if (typeof v === 'number' && Number.isFinite(v) && v < o.murmur && MURMUR[shape[i]])
        shape[i] = MURMUR[shape[i]];
    }
    let i = 0;
    while (i < n) {
      const q = (k: number) => {
        const v = frames[k].loud;
        return typeof v === 'number' && Number.isFinite(v) && v < o.quiet;
      };
      if (!q(i)) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && q(j + 1)) j++;
      const span = frames[j].t - frames[i].t + (j + 1 < n ? frames[j + 1].t - frames[j].t : 1 / 30);
      if (span >= o.pauseS - 1e-6) for (let k = i; k <= j; k++) shape[k] = 'closed';
      i = j + 1;
    }
  } else {
    // no sound to listen to: a mouth that the frames leave still for three frames is closed
    let i = 0;
    while (i < n) {
      if (lipCues(frames[i].w).activity >= 0.1) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && lipCues(frames[j + 1].w).activity < 0.1) j++;
      if (frames[j].t - frames[i].t + 1 / 30 >= o.pauseS - 1e-6)
        for (let k = i; k <= j; k++) shape[k] = base && base !== 'rest' ? base : 'closed';
      i = j + 1;
    }
  }
  // 3. the face's own shapes
  const pose = shape.map((s) => resolveMouth(s, has) ?? closedPose ?? s);
  // runs of one pose: [pose, first frame, last frame]
  type Run = { pose: string; consonant: boolean; a: number; b: number };
  const runs: Run[] = [];
  for (let i = 0; i < n; i++) {
    const last = runs[runs.length - 1] as Run | undefined;
    if (last && last.pose === pose[i]) {
      last.b = i;
      last.consonant ||= CONSONANT.has(shape[i]);
    } else runs.push({ pose: pose[i], consonant: CONSONANT.has(shape[i]), a: i, b: i });
  }
  // 4. the hold: a run's time is from its first frame to the next run's first frame
  const tOf = (i: number) => (i < n ? frames[i].t : frames[n - 1].t + 1 / 30);
  const len = (r: Run) => tOf(r.b + 1) - tOf(r.a);
  const short = (r: Run) => len(r) < holdS - 1e-6;
  const one = 1 / 30;
  const canGive = (x: Run | undefined) => !!x && !x.consonant && len(x) - one >= holdS - 1e-6;
  const vowel = (x: Run | undefined) => !!x && !x.consonant;
  for (let guard = 0; guard < 4 * n && runs.length > 1; guard++) {
    const k = runs.findIndex(short);
    if (k < 0) break;
    const r = runs[k];
    const prev = runs[k - 1] as Run | undefined,
      next = runs[k + 1] as Run | undefined;
    if (r.consonant) {
      // a short m, f or th still shows for the hold: its time taken from the vowel before it (else the one after)
      if (prev && canGive(prev)) {
        prev.b -= 1;
        r.a -= 1;
        continue;
      }
      if (next && canGive(next)) {
        next.a += 1;
        r.b += 1;
        continue;
      }
      // a vowel too short to give a frame is taken over by the consonant (the one before first)
      if (prev && vowel(prev)) {
        r.a = prev.a;
        runs.splice(k - 1, 1);
      } else if (next && vowel(next)) {
        r.b = next.b;
        runs.splice(k + 1, 1);
      } else if (prev && (!next || len(prev) >= len(next))) {
        prev.b = r.b;
        runs.splice(k, 1);
      } else if (next) {
        next.a = r.a;
        runs.splice(k, 1);
      }
    } else if (next && vowel(next) && short(next)) {
      // two short shapes side by side are one (the first's)
      r.b = next.b;
      runs.splice(k + 1, 1);
    } else {
      // a short shape joins its longer neighbour, a vowel before a consonant (a consonant is not drawn out for it)
      const into =
        prev && next && vowel(prev) && vowel(next)
          ? len(prev) >= len(next)
            ? prev
            : next
          : vowel(prev)
            ? prev
            : vowel(next)
              ? next
              : prev && (!next || len(prev) >= len(next))
                ? prev
                : next;
      if (into === prev && prev) prev.b = r.b;
      else if (next) next.a = r.a;
      runs.splice(k, 1);
    }
    // two neighbours of one pose become one run
    for (let m = runs.length - 1; m > 0; m--) {
      if (runs[m].pose === runs[m - 1].pose) {
        runs[m - 1].b = runs[m].b;
        runs[m - 1].consonant = runs[m - 1].consonant || runs[m].consonant;
        runs.splice(m, 1);
      }
    }
  }
  // 5. one frame early (the first change too: the mouth is on its way before the sentence's first frame)
  const lead = Math.max(0, o.leadS);
  const steps = runs.map((r) => ({ t: frames[r.a].t - lead, pose: r.pose }));
  // over where the sound is (the service's frames run on a little past it), else at the last frame
  let end = frames[n - 1].t;
  if (known) {
    let last = -1;
    for (let i = 0; i < n; i++) {
      const v = frames[i].loud;
      if (typeof v === 'number' && Number.isFinite(v) && v >= o.quiet) last = i;
    }
    if (last >= 0) end = Math.min(end, tOf(last + 1));
  }
  // the last shape is held its hold too before the closing beat (a sentence's end cut it to one frame)
  let lastOn = -1;
  for (let k = 0; k < steps.length; k++) if (steps[k].t < end - 1e-9) lastOn = k;
  if (lastOn >= 0) end = Math.max(end, steps[lastOn].t + holdS);
  return { steps, start: frames[0].t - lead, end, last: frames[n - 1].t };
}

/** the beat the mouth stays closed after the sound (or the last frame), before it is the base again */
export const REST_AFTER_S = 0.25;
/** the longest a change between two shapes dissolves (the `smooth` style); `snappy` pops */
export const LIP_DISSOLVE_S = 0.05;

/**
 * What the planned mouth shows at `t`: one whole shape, or (smooth) the shape before it whole with the new one
 * dissolving in over at most LIP_DISSOLVE_S. null outside the plan (before its first frame, or a beat after its last).
 */
export function mouthAt(
  plan: MouthPlan,
  t: number,
  smooth: boolean,
  closed: string | null,
): [string, number][] | null {
  if (!plan.steps.length || t < plan.start - 1e-9) return null;
  if (t > plan.end + REST_AFTER_S) return null;
  if (t > plan.end) return closed ? [[closed, 1]] : null;
  let k = 0;
  // (a step lands on the frame it is timed for, whatever the clock's last digit says)
  while (k + 1 < plan.steps.length && plan.steps[k + 1].t <= t + 1e-6) k++;
  const cur = plan.steps[k];
  if (smooth && k > 0) {
    const u = (t - cur.t) / LIP_DISSOLVE_S;
    if (u < 1)
      return [
        [plan.steps[k - 1].pose, 1],
        [cur.pose, Math.max(0, u)],
      ];
  }
  return [[cur.pose, 1]];
}
