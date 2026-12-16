/**
 * locomotion — the speed-matched 1D blend between locomotion clips.
 *
 * There used to be no locomotion clips: walk and run were generated
 * server-side per request. The engine needs a local, deterministic fallback, so
 * this is the classic 1D blend space: clips are tagged with the ground speed
 * they were authored at, the character's planar speed picks the bracketing
 * pair, and the two are crossfaded.
 *
 * The part that matters visually is the time scale, and the phase. Each clip
 * plays at `speed / clipSpeed`, so on its own it would carry the character at
 * exactly the ground speed (its planted feet still on the ground); the two
 * clips of the bracket then share ONE phase, so their feet land on the same
 * beat and the mix of the two carries the character at the ground speed too.
 * With each clip at its own rate and phase inside the bracket, a walk at 88
 * steps a minute mixed with a jog at 129 lost its cadence (86 steps a minute
 * at 4.5 m/s) and the feet slid at 0.6 to 2 m/s. The rate is clamped to `[0.5, 2]` at the clamped ends only.
 */

/** One retargeted locomotion clip, as `locomotion.json` records it. */
export interface LocomotionClipMeta {
  /** Runtime clip name. */
  name: string;
  /** GLB file name, relative to the index. */
  file: string;
  /** Whether the clip loops. */
  loop: boolean;
  /** Authored ground speed in metres per second; 0 for idle. */
  speed: number;
  /**
   * When each foot is on the ground over the clip, when the clip says or its feet were
   * read: what the feet's layer holds a foot by (`createFootPlant`), and, when `authored`,
   * what lines the clip's steps up with the other gaits' on the shared phase.
   */
  contacts?: FootContacts;
}

/** A clip's feet on the ground, frame by frame. */
export interface FootContacts {
  /** One value per frame: 1 while the left foot is down, 0 while it is up. */
  readonly left: ArrayLike<number>;
  /** The same for the right foot. */
  readonly right: ArrayLike<number>;
  /** The frames a second the tracks are sampled at (the clip's own). */
  readonly fps: number;
  /**
   * True when the clip's file states them (a reading of the performance it was made from);
   * false when they were read off the feet's height.
   */
  readonly authored: boolean;
}

/** How a looping clip's steps sit in its cycle, read off its contacts. */
export interface StrideReading {
  /** Strides in the loop (a stride: one left step and one right); at least 1. */
  strides: number;
  /** Where in the loop the left foot first lands, as a share of the loop, in `[0, 1)`. */
  offset: number;
}

/**
 * A foot is down for at least this many frames, or it is a flicker of the reading (a run's
 * foot is down for only two or three frames of a 30 frames a second clip).
 */
const MIN_STANCE_FRAMES = 2;

/**
 * The first frame of every stance in a looping contact track (a stance across the loop's
 * seam counts once, from where it begins near the end).
 *
 * @param track One value per frame, 1 while the foot is down.
 * @param starts Filled with the stances' first frames; its length is set.
 */
function stanceStarts(track: ArrayLike<number>, starts: number[]): void {
  starts.length = 0;
  const frames = track.length;
  let down = 0;
  for (let f = 0; f < frames; f += 1) if (track[f] >= 0.5) down += 1;
  if (down === 0 || down === frames) return;
  for (let f = 0; f < frames; f += 1) {
    if (track[f] < 0.5 || track[(f + frames - 1) % frames] >= 0.5) continue;
    let length = 0;
    while (length < frames && track[(f + length) % frames] >= 0.5) length += 1;
    if (length >= MIN_STANCE_FRAMES) starts.push(f);
  }
}

/**
 * Read how a looping clip's steps sit in its cycle: how many strides it holds and where the
 * left foot first lands. The walk blend's shared phase turns every gait's clip to that
 * landing, so two clips cut at different moments of the step still put the same foot down
 * together. Run once per clip at load.
 *
 * @param contacts The clip's contacts.
 * @returns The reading; one stride from the loop's start when the contacts say nothing.
 *
 * @example
 * ```ts
 * import { readStrides } from 'gameable/animation';
 *
 * // a loop of eight frames: the left foot lands at frame 2, the right at frame 6
 * const reading = readStrides({
 *   left: [0, 0, 1, 1, 1, 0, 0, 0],
 *   right: [1, 1, 0, 0, 0, 0, 1, 1],
 *   fps: 30,
 *   authored: true,
 * });
 * console.log(reading); // { strides: 1, offset: 0.25 }
 * ```
 */
export function readStrides(contacts: FootContacts): StrideReading {
  const starts: number[] = [];
  const frames = contacts.left.length;
  if (frames === 0) return { strides: 1, offset: 0 };
  stanceStarts(contacts.left, starts);
  if (starts.length > 0) return { strides: starts.length, offset: starts[0] / frames };
  // No left landing in the reading: the right foot's, half a stride earlier.
  stanceStarts(contacts.right, starts);
  if (starts.length === 0) return { strides: 1, offset: 0 };
  const strides = starts.length;
  const offset = (starts[0] / frames - 0.5 / strides + 1) % 1;
  return { strides, offset };
}

/** The `locomotion.json` index a retarget run emits. */
export interface LocomotionIndex {
  /** The clips, in any order; {@link sortLocomotionClips} orders them. */
  clips: readonly LocomotionClipMeta[];
}

/** The result of a 1D blend, reused across frames so the hot path allocates nothing. */
export interface LocomotionBlend {
  /** Lower-speed clip name, or null when the index is empty. */
  a: string | null;
  /** Higher-speed clip name; equals `a` outside the bracketed range. */
  b: string | null;
  /** Mix from `a` to `b`, in `[0, 1]`. */
  alpha: number;
  /**
   * Playback rate of `a`, so its stride matches the ground speed (`speed / a.speed`); 1 for
   * an in-place idle. `timeScaleB` is `b`'s. At a clamped end the two are equal.
   */
  timeScale: number;
  /** Playback rate of `b`. */
  timeScaleB: number;
}

/** The widest the stride may be stretched before it looks wrong. */
const MIN_TIME_SCALE = 0.5;

/** The tightest the stride may be compressed before it looks wrong. */
const MAX_TIME_SCALE = 2;

/**
 * Create an empty blend result to reuse every frame.
 *
 * @returns A zeroed {@link LocomotionBlend}.
 */
export function createLocomotionBlend(): LocomotionBlend {
  return { a: null, b: null, alpha: 0, timeScale: 1, timeScaleB: 1 };
}

/**
 * Order an index by authored speed, ascending.
 *
 * @param index The index.
 *
 * @returns A new array, sorted. Sort once at load; never per frame.
 */
export function sortLocomotionClips(index: LocomotionIndex): LocomotionClipMeta[] {
  return [...index.clips].sort((x, y) => x.speed - y.speed);
}

/**
 * Pick and mix the two clips bracketing `speed`.
 *
 * Below the slowest clip and above the fastest one the blend clamps to that
 * clip — an idle at speed 0 and a run at 4 m/s bound the space — and only the
 * time scale keeps changing.
 *
 * @param sorted Clips ordered by ascending speed, from {@link sortLocomotionClips}.
 * @param speed Planar ground speed in metres per second.
 * @param out Result written in place, from {@link createLocomotionBlend}.
 *
 * @returns `out`.
 */
export function blendLocomotion(
  sorted: readonly LocomotionClipMeta[],
  speed: number,
  out: LocomotionBlend,
): LocomotionBlend {
  out.a = null;
  out.b = null;
  out.alpha = 0;
  out.timeScale = 1;
  out.timeScaleB = 1;
  if (sorted.length === 0) return out;

  const s = speed > 0 ? speed : 0;
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (s <= first.speed || sorted.length === 1) {
    out.a = first.name;
    out.b = first.name;
    out.alpha = 0;
    out.timeScale = timeScaleFor(s, first.speed);
    out.timeScaleB = out.timeScale;
    return out;
  }
  if (s >= last.speed) {
    out.a = last.name;
    out.b = last.name;
    out.alpha = 0;
    out.timeScale = timeScaleFor(s, last.speed);
    out.timeScaleB = out.timeScale;
    return out;
  }

  let lo = sorted[0];
  let hi = sorted[sorted.length - 1];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    if (s >= sorted[i].speed && s <= sorted[i + 1].speed) {
      lo = sorted[i];
      hi = sorted[i + 1];
      break;
    }
  }

  const span = hi.speed - lo.speed;
  const alpha = span > 0 ? (s - lo.speed) / span : 0;
  out.a = lo.name;
  out.b = hi.name;
  out.alpha = alpha;
  // Each clip at the rate that carries the character at `s` on its own (an in-place
  // idle at 1); the two then share one phase, so the mix carries it at `s` too.
  out.timeScale = rateFor(s, lo.speed);
  out.timeScaleB = rateFor(s, hi.speed);
  return out;
}

/**
 * The rate at which a clip's planted feet carry the character at `speed`, unclamped (the
 * bracket's own clips are never far from 1; an idle stays at 1).
 *
 * @param speed The ground speed.
 * @param clipSpeed The clip's speed.
 * @returns The rate.
 */
function rateFor(speed: number, clipSpeed: number): number {
  if (clipSpeed <= 1e-6) return 1;
  return speed / clipSpeed;
}

/**
 * The playback rate that matches a clip's stride to the ground speed.
 *
 * @param speed Actual ground speed.
 * @param clipSpeed The clip's authored speed.
 *
 * @returns A rate in `[0.5, 2]`, or 1 when the clip is an in-place idle.
 */
export function timeScaleFor(speed: number, clipSpeed: number): number {
  if (clipSpeed <= 1e-6) return 1;
  const raw = speed / clipSpeed;
  return Math.max(MIN_TIME_SCALE, Math.min(MAX_TIME_SCALE, raw));
}

/**
 * Write a blend result into the weight / speed maps the base layer applies.
 *
 * @param blend A result from {@link blendLocomotion}.
 * @param weights Cleared and filled with clip name to weight.
 * @param speeds Cleared and filled with clip name to time scale.
 */
export function writeLocomotionWeights(
  blend: LocomotionBlend,
  weights: Map<string, number>,
  speeds: Map<string, number>,
): void {
  weights.clear();
  speeds.clear();
  if (blend.a === null || blend.b === null) return;
  if (blend.a === blend.b) {
    weights.set(blend.a, 1);
    speeds.set(blend.a, blend.timeScale);
    return;
  }
  weights.set(blend.a, 1 - blend.alpha);
  weights.set(blend.b, blend.alpha);
  speeds.set(blend.a, blend.timeScale);
  speeds.set(blend.b, blend.timeScaleB);
}

/**
 * The shared phase of the walk blend: where the two clips of the bracket are in their
 * cycle, in `[0, 1)`, advanced each frame by the weighted cadence of the two (each at
 * its own rate), so their feet land on the same beat. One per animator; reused.
 */
export interface LocomotionPhase {
  /** The cycle's phase, in `[0, 1)`. */
  phase: number;
  /** How many whole cycles went by in the last advance (0 or 1): a 'loop' for the listeners. */
  looped: number;
  /**
   * Whole cycles gone by since the phase began: which stride a clip holding several
   * strides is in.
   */
  cycle: number;
}

/**
 * Create a phase to reuse every frame.
 *
 * @returns A phase at 0.
 */
export function createLocomotionPhase(): LocomotionPhase {
  return { phase: 0, looped: 0, cycle: 0 };
}

/**
 * Advance the shared phase so the mix carries the character at the ground speed, and give
 * each travelling clip its time.
 *
 * Both clips of the bracket cycle once per phase cycle. At a cadence of `f` cycles a
 * second a clip plays at the rate `f * duration` and its planted feet carry the character
 * at `speed * f * duration`; the mix carries it at the weighted sum, so the cadence that
 * makes that the ground speed `s` is
 *
 * ```text
 * f = s / (w_a * speed_a * duration_a + w_b * speed_b * duration_b)
 * ```
 *
 * which is the clip's own `s / speed / duration` when one clip has the whole weight. A
 * clip that stands in place (speed 0) adds nothing to the sum, keeps its own time and
 * is left to the mixer; the phase holds still when nothing travels.
 *
 * With `strides` (a clip's reading from its contacts, {@link readStrides}), one phase cycle
 * is one stride: a clip holding `n` strides plays `1 / n` of itself per cycle, turned so its
 * left foot lands at phase 0, and so do the other gaits' clips: the same foot is down in
 * both clips of the bracket whatever moment of the step each was cut at. A clip without a
 * reading is one stride from its own start, as before.
 *
 * @param blend The blend this frame.
 * @param speed The ground speed, metres a second.
 * @param speeds Clip name to the clip's speed (its planted feet's travel at rate 1).
 * @param durations Clip name to the clip's duration in seconds.
 * @param dt Seconds since the last advance.
 * @param phase The phase, advanced in place.
 * @param times Cleared and filled with clip name to the clip's time this frame, seconds,
 *   for the clips on the phase.
 * @param strides Clip name to how its steps sit in its cycle, for the clips that say.
 * @param direction Clock direction: 1 forward (default), -1 for a held backward gait.
 */
export function advanceLocomotionPhase(
  blend: LocomotionBlend,
  speed: number,
  speeds: ReadonlyMap<string, number>,
  durations: ReadonlyMap<string, number>,
  dt: number,
  phase: LocomotionPhase,
  times: Map<string, number>,
  strides?: ReadonlyMap<string, StrideReading>,
  direction = 1,
): void {
  times.clear();
  phase.looped = 0;
  if (blend.a === null || blend.b === null) return;
  const sa = speeds.get(blend.a) ?? 0;
  const sb = speeds.get(blend.b) ?? 0;
  const da = sa > 1e-6 ? (durations.get(blend.a) ?? 0) : 0;
  const db = sb > 1e-6 ? (durations.get(blend.b) ?? 0) : 0;
  const same = blend.a === blend.b;
  const wa = same ? 1 : 1 - blend.alpha;
  const wb = same ? 0 : blend.alpha;
  const ra = strides?.get(blend.a);
  const rb = strides?.get(blend.b);
  const na = ra?.strides ?? 1;
  const nb = rb?.strides ?? 1;
  // What one phase cycle (one stride) of each clip carries the character.
  const carry = (wa * sa * da) / na + (wb * sb * db) / nb;
  const s = speed > 0 ? speed : 0;
  const cadence = carry > 1e-9 ? s / carry : 0;
  let next = phase.phase + cadence * dt * direction;
  if (next >= 1) {
    phase.looped = Math.floor(next);
    next -= phase.looped;
    phase.cycle += phase.looped;
  }
  if (next < 0 && direction < 0) {
    const crossed = Math.floor(next);
    next -= crossed;
    phase.cycle += crossed;
    phase.looped = -crossed;
  }
  phase.phase = next;
  if (da > 0) times.set(blend.a, clipTime(next, phase.cycle, da, na, ra?.offset ?? 0));
  if (db > 0 && !same) times.set(blend.b, clipTime(next, phase.cycle, db, nb, rb?.offset ?? 0));
}

/**
 * A clip's time at a phase: the stride it is in of the `strides` it holds, turned by where
 * its left foot lands.
 *
 * @param phase The stride's phase, in `[0, 1)`.
 * @param cycle Whole strides gone by.
 * @param duration The clip's duration, seconds.
 * @param strides Strides in the clip.
 * @param offset Where the clip's left foot first lands, as a share of the clip.
 * @returns The clip's time, seconds.
 */
function clipTime(
  phase: number,
  cycle: number,
  duration: number,
  strides: number,
  offset: number,
): number {
  if (strides === 1 && offset === 0) return phase * duration;
  const turn = ((cycle % strides) + phase) / strides + offset;
  return (turn - Math.floor(turn)) * duration;
}

/**
 * Validate an unknown value as a {@link LocomotionIndex}.
 *
 * `locomotion.json` is produced by an offline tool and shipped as an asset, so
 * it is untrusted input by the time it reaches the runtime.
 *
 * @param value Parsed JSON.
 *
 * @returns The validated index.
 *
 * @throws {TypeError} When the shape is wrong.
 */
export function validateLocomotionIndex(value: unknown): LocomotionIndex {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('locomotion index: expected an object');
  }
  const raw = (value as { clips?: unknown }).clips;
  if (!Array.isArray(raw)) throw new TypeError('locomotion index: `clips` must be an array');
  const clips: LocomotionClipMeta[] = raw.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new TypeError(`locomotion index: clips[${String(i)}] must be an object`);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.name !== 'string' || e.name === '') {
      throw new TypeError(`locomotion index: clips[${String(i)}].name must be a non-empty string`);
    }
    if (typeof e.file !== 'string' || e.file === '') {
      throw new TypeError(`locomotion index: clips[${String(i)}].file must be a non-empty string`);
    }
    if (typeof e.speed !== 'number' || !Number.isFinite(e.speed) || e.speed < 0) {
      throw new TypeError(`locomotion index: clips[${String(i)}].speed must be a speed in m/s`);
    }
    return { name: e.name, file: e.file, loop: e.loop !== false, speed: e.speed };
  });
  return { clips };
}
