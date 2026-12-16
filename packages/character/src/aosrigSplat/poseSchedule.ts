/**
 * Time-sliced posing: a character drawn at 90 frames a second does not need a new pose every frame. One scheduler
 * for the page shares a budget of points re-posed per frame among every character that asks; each character may
 * also hold its own rate. A character not granted a pose this frame draws its last posed buffers (the pass skin
 * keeps them in the sink's textures or attributes; the vertex-stage skin keeps its bones and head as they were),
 * which at 30 poses a second on an idle hero 3 m away is not stepping the eye can see (on the Quest 3:
 * four heroes at 256, 252k points, where the per-point work, not the pixels, is the limit).
 *
 * Who goes first when the budget is short: the character that has waited longest, weighted by its size on screen
 * (the nearer, the sooner); every character gets its turn (round robin by staleness), nobody starves.
 *
 * A frame has no clock here: a new frame begins when a character that already asked this frame asks again.
 */

/** What a character tells the scheduler each frame. */
export interface PoseAsk {
  /** The character's key. */
  readonly id: string;
  /** Points it would pose. */
  readonly points: number;
  /** Its distance from the eye, metres (0 when unknown: treated as near). */
  readonly distanceM: number;
  /** Its own rate, poses a second; 0 = every frame the budget allows. */
  readonly hz: number;
  /** The frame's time, seconds. */
  readonly nowS: number;
}

/** The scheduler. */
export interface PoseScheduler {
  /** Set the scene budget, points re-posed a frame; 0 = no limit (every character every frame, its own rate aside). */
  setBudgetPoints(points: number): void;
  readonly budgetPoints: number;
  /** Ask to pose this frame; true grants it (the caller then poses). */
  grant(ask: PoseAsk): boolean;
  /** A character left the scene. */
  forget(id: string): void;
  /** The scheduler's own view, for the log. */
  state(): {
    budgetPoints: number;
    frames: number;
    characters: { id: string; lastPoseAtS: number; waitedFrames: number }[];
  };
}

/**
 * Make a scheduler.
 *
 * @returns The scheduler.
 * @example
 * ```ts
 * const schedule = createPoseScheduler();
 * schedule.setBudgetPoints(120_000);
 * if (schedule.grant({ id: 'tala', points: 62_193, distanceM: 1.8, hz: 0, nowS: performance.now() / 1000 })) pose();
 * ```
 */
export function createPoseScheduler(): PoseScheduler {
  let budget = 0;
  let frames = 0;
  let spent = 0;
  const askedThisFrame = new Set<string>();
  const seen = new Map<
    string,
    { lastPoseAtS: number; waitedFrames: number; lastDistance: number; lastPoints: number }
  >();
  // the asks of this frame, decided together once the frame turns: simpler to decide each ask as it comes, with the
  // rule that a character whose turn it is (the longest wait, size-weighted) is never refused for a cheaper one
  const beginFrame = (): void => {
    frames++;
    spent = 0;
    askedThisFrame.clear();
  };
  // the rank: frames waited first, the nearer first among equals (a fraction, so waiting always wins)
  const weight = (waited: number, distance: number): number =>
    waited + 1 / (1 + Math.max(0, distance));
  return {
    setBudgetPoints(points) {
      budget = Math.max(0, points);
    },
    get budgetPoints() {
      return budget;
    },
    grant(ask) {
      if (askedThisFrame.has(ask.id)) beginFrame();
      askedThisFrame.add(ask.id);
      let me = seen.get(ask.id);
      if (me === undefined) {
        me = {
          lastPoseAtS: -Infinity,
          waitedFrames: 0,
          lastDistance: ask.distanceM,
          lastPoints: ask.points,
        };
        seen.set(ask.id, me);
      }
      me.lastDistance = ask.distanceM;
      me.lastPoints = ask.points;
      // the character's own rate first: not due yet, not posed
      if (ask.hz > 0 && ask.nowS - me.lastPoseAtS < 1 / ask.hz - 1e-6) {
        me.waitedFrames++;
        return false;
      }
      if (budget > 0) {
        // The frame's order: every character not yet served this frame (those still to ask, by their last numbers),
        // ranked by the wait; the budget walked down the rank. Granted when this character falls within it (the
        // first in rank always is, so a budget under one character's points still poses one a frame).
        const pending = [...seen]
          .filter(([id]) => id === ask.id || !askedThisFrame.has(id))
          .map(([id, c]) => ({
            id,
            weight: weight(c.waitedFrames, c.lastDistance),
            points: c.lastPoints,
          }))
          .sort((x, y) => y.weight - x.weight);
        let within = false;
        let planned = spent;
        for (let i = 0; i < pending.length; i++) {
          const p = pending[i];
          const fits = planned + p.points <= budget || (i === 0 && planned === 0);
          if (!fits) continue;
          planned += p.points;
          if (p.id === ask.id) {
            within = true;
            break;
          }
        }
        if (!within) {
          me.waitedFrames++;
          return false;
        }
      }
      spent += ask.points;
      me.lastPoseAtS = ask.nowS;
      me.waitedFrames = 0;
      return true;
    },
    forget(id) {
      seen.delete(id);
      askedThisFrame.delete(id);
    },
    state() {
      return {
        budgetPoints: budget,
        frames,
        characters: [...seen].map(([id, s]) => ({
          id,
          lastPoseAtS: s.lastPoseAtS,
          waitedFrames: s.waitedFrames,
        })),
      };
    },
  };
}

let shared: PoseScheduler | null = null;

/**
 * The page's one scheduler (every fallback skin asks it).
 *
 * @returns The scheduler.
 */
export function poseScheduler(): PoseScheduler {
  shared ??= createPoseScheduler();
  return shared;
}

/**
 * The scene budget: points re-posed a frame across every character; 0 (the default) is no limit.
 *
 * @param points The budget.
 * @returns The budget in force.
 * @example
 * ```ts
 * setPoseBudgetPoints(120_000); // four heroes at 256 pose in turn, about two a frame
 * ```
 */
export function setPoseBudgetPoints(points: number): number {
  poseScheduler().setBudgetPoints(points);
  return poseScheduler().budgetPoints;
}
