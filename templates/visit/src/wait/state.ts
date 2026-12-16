/**
 * THE WAIT, STEP BY STEP (no drawing here: plain numbers, so the rules can be tested). What fills the page until
 * something of the character is on it, with the studio stage's own cloud and its own times:
 *
 *   waiting   a soft cloud where he will stand, fading in over 0.7 s
 *   leaving   something of him is on the page (his first copy, or all of him), or nothing more is coming: the cloud
 *             fades out over 0.9 s, over him
 *   gone      nothing of the wait is left
 *
 * The cloud only fills the time before him. It takes no shape of his, it lands on nothing, and nothing of him waits for it: the page shows
 * him the moment it has him. Whoever asks the system for less motion gets no particles (the ring alone).
 */
import {
  MATERIALISE,
  expectedCharacter,
  particleCount,
  particleSize,
  type Bounds,
} from './numbers';

const M = MATERIALISE;

export type Phase = 'waiting' | 'gone';

/** What the drawer is told for one frame (the shader's uniforms, by the studio's names). */
export interface Frame {
  /** Anything to draw at all. */
  on: boolean;
  /** How many particles. */
  count: number;
  energy: number;
  cloud: number;
  alpha: number;
  /** Where the cloud is. */
  bounds: Bounds;
  /** A particle's diameter, metres. */
  size: number;
}

/** The seconds after every byte is in by which his making has gone half of its tenth of the ring: his making (his
 * head, his bindings, his clips) has no count of its own, and the ring stood at 99 for 3 s on a computer while he was
 * made. It creeps on, slower as it goes and never to 100 before he is ready (the studio's stage: StageLoadRing.tsx
 * MAKING_HALF_S, the same rule). */
const MAKING_HALF_S = 2;

/**
 * A wait.
 *
 * @param quiet No particles (less motion asked for).
 * @returns The wait's state: told what happens, stepped once a drawn frame, read by the drawer and the ring.
 */
export function createWaitState(quiet = false) {
  let phase: Phase = 'waiting';
  let expected: Bounds = expectedCharacter(0, 1.7);
  let fraction: number | null = null;
  /** seconds the cloud has been up, and how much of it is there */
  let clock = 0;
  let cloud = 0;
  /** something of him is on the page, or nothing more is coming: what is on screen fades out */
  let leaving = false;
  let fade = 1;
  /** his first copy is on the page, not yet ready: the cloud stays, thinner, over his soft figure */
  let soft = false;
  let softness = 0;
  /** seconds since every byte came in: his making, the ring's last tenth */
  let makingS = 0;
  // the shader's eased value (Field.tsx: energy by a share a frame)
  let energy = 0.2;

  return {
    /** @returns Where the wait is. */
    get phase(): Phase {
      return phase;
    },
    /** @returns The ring's share, never less than it was; null before any is known. His files are nine tenths of it,
     * his making the last tenth; 1 when he is ready. */
    get fraction(): number | null {
      if (fraction === null) return null;
      return fraction >= 1 ? 1 : 0.9 * fraction + 0.099 * (makingS / (makingS + MAKING_HALF_S));
    },
    /** @returns Whether the cloud is fading out. */
    get leaving(): boolean {
      return leaving;
    },
    /** @returns Where the cloud is. */
    get bounds(): Bounds {
      return expected;
    },
    /**
     * Where he will stand.
     *
     * @param where The box his cloud waits in.
     */
    expect(where: Bounds): void {
      if (!leaving && phase === 'waiting') expected = where;
    },
    /**
     * How much of his files has come.
     *
     * @param part The share, 0..1.
     */
    progress(part: number): void {
      if (Number.isFinite(part)) fraction = Math.max(fraction ?? 0, Math.min(1, Math.max(0, part)));
    },
    /**
     * Something of him is on the page (his first copy, or all of him), a thing is shown instead, or he could not be
     * drawn: the cloud fades out and the wait is over.
     */
    letGo(): void {
      if (phase !== 'gone') leaving = true;
    },
    /** His first copy is on the page: the cloud stays, thinner, and the ring counts on until he is ready. */
    soften(): void {
      if (phase !== 'gone' && !leaving) soft = true;
    },
    /** @returns Whether his soft figure is on the page under the cloud. */
    get soft(): boolean {
      return soft;
    },
    /**
     * One drawn frame.
     *
     * @param dt Seconds since the last.
     */
    tick(dt: number): void {
      const d = Math.min(Math.max(0, dt), 0.05);
      if (phase === 'gone') return;
      if (leaving) {
        fade = Math.max(0, fade - d / M.cloudOutSeconds);
        // (a wait with no particles has nothing to fade)
        if (fade <= 0 || quiet) phase = 'gone';
      } else {
        clock += d;
        cloud = Math.min(1, clock / M.cloudInSeconds);
      }
      energy += (M.energy.download - energy) * 0.06;
      softness += ((soft ? 1 : 0) - softness) * Math.min(1, d * 3);
      if (fraction !== null && fraction >= 0.99) makingS += d;
    },
    /**
     * What the drawer is told this frame.
     *
     * @returns The frame.
     */
    frame(): Frame {
      return {
        on: !quiet && phase !== 'gone' && cloud > 0.004,
        count: particleCount(expected.radius),
        energy,
        cloud,
        alpha: fade * (1 - 0.5 * softness),
        bounds: expected,
        size: particleSize(expected.radius) * M.size.subject,
      };
    },
  };
}

export type WaitState = ReturnType<typeof createWaitState>;
