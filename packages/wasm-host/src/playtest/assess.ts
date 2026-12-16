/**
 * An assessment of a game from its playtests: can it be finished, how hard is
 * each level, and what in its pacing tends to make play less fun.
 *
 * It reads summaries of runs by who played them: the route pilot (a player
 * that follows the route to the goal; what it clears, a careful player can),
 * the learned agent (a player that copies people) and people. "Possible" needs
 * evidence: a level is possible when anyone reached its goal, impossible when
 * the route planner found no way there, and unknown otherwise. Difficulty is
 * attempts per clear. The fun signals are proxies, said as such: a spot where
 * most deaths happen (a spike), long play with nothing to collect, a level
 * cleared at once (too easy), deaths every few seconds (punishing), players
 * stuck, levels that get easier instead of harder.
 */
import type { GoalStretch, PlaytestSummary } from './summary';

/** Who played a run. */
export type Player = 'pilot' | 'agent' | 'human';

/** How hard a level is, from attempts per clear. */
export type Difficulty = 'trivial' | 'easy' | 'fair' | 'hard' | 'very hard' | 'unknown';

/** One level, as each player found it. */
export interface LevelAssessment {
  /** Where its goal is. */
  goal: { x: number; y: number; z: number };
  /** True when someone reached it, false when there is no route to it, null when unknown. */
  possible: boolean | null;
  /** How hard it is for the best of those who cleared it. */
  difficulty: Difficulty;
  /** Attempts per clear, by player; null where that player never cleared it. */
  attemptsPerClear: Partial<Record<Player, number | null>>;
  /** Where most deaths were. */
  hardest: { x: number; y: number; z: number; deaths: number; notes: string[] } | null;
  /**
   * What the player's movement says of the jumps on the route to it, when they were judged: every one within
   * reach, or one out of reach. Proof by physics, not by play: a jump within reach can still be missed.
   */
  physics?: 'every jump within reach' | 'a jump out of reach';
}

/** What the playtests say about a game. */
export interface Assessment {
  /** Can it be finished: every level reached by someone. */
  possible: 'yes' | 'no' | 'unknown';
  /** Why, in a sentence. */
  why: string;
  /** Each level in order. */
  levels: LevelAssessment[];
  /** Signals about fun, each a short sentence that says what it is a proxy for. */
  fun: string[];
  /** What to look at first. */
  findings: string[];
}

/** A jump on the route to a goal, judged against how the player moves (`PlaytestController.jumps`). */
export interface JumpCheck {
  /** Where it takes off. */
  from: { x: number; y: number; z: number };
  /** Metres across. */
  across: number;
  /** Metres up. */
  rise: number;
  /** Metres a walking jump carries there. */
  walkCarry: number;
  /** Metres a running jump carries there. */
  runCarry: number;
  /** What it takes. */
  needs: 'walk' | 'run' | 'out of reach';
  /** Reach left over, 0..1. */
  margin: number;
  /** The jump speed for a 30 % margin. */
  jumpSpeedForMargin: number;
  /** The gap for a 30 % margin. */
  acrossForMargin: number;
}

/** A jump with less reach left over than this is tight. */
const TIGHT = 0.15;

/** A run summed up, and who played it. */
export interface PlayedRun {
  /** Who played. */
  player: Player;
  /** Its summary (`summarise`, or `summariseAll` over several). */
  summary: PlaytestSummary;
}

/** Metres between goals that are the same goal. */
const SAME_GOAL = 2;

/**
 * Assess a game from its playtests.
 *
 * @param runs Runs summed up, by who played them.
 * @param jumps The jumps on the route to the goal the route was planned to (the first level met), judged
 *   against the player's movement; none to leave physics out.
 * @returns The assessment.
 * @example
 * ```ts
 * const pilot = await playtest.pilot({ episodes: 8, speed: 4 });
 * const verdict = assess([{ player: 'pilot', summary: pilot.summary }]);
 * console.log(verdict.possible, verdict.levels.map((l) => l.difficulty));
 * ```
 */
export function assess(runs: readonly PlayedRun[], jumps: readonly JumpCheck[] = []): Assessment {
  // The levels, in the order first met, each with every player's stretch toward it.
  const levels: { goal: GoalStretch['goal']; by: Map<Player, GoalStretch> }[] = [];
  for (const run of runs) {
    for (const stretch of run.summary.goals) {
      let level = levels.find(
        (l) => Math.hypot(l.goal.x - stretch.goal.x, l.goal.z - stretch.goal.z) < SAME_GOAL,
      );
      if (level === undefined) {
        level = { goal: stretch.goal, by: new Map() };
        levels.push(level);
      }
      const had = level.by.get(run.player);
      level.by.set(run.player, had === undefined ? { ...stretch } : merge(had, stretch));
    }
  }
  const noRoute = runs.find((r) => r.summary.noRoute !== null)?.summary.noRoute ?? null;
  const assessed: LevelAssessment[] = levels.map((level, i) => {
    const per: Partial<Record<Player, number | null>> = {};
    let best = Number.POSITIVE_INFINITY;
    let attempts = 0;
    let hardest: LevelAssessment['hardest'] = null;
    for (const [player, stretch] of level.by) {
      const ratio = stretch.reached > 0 ? round(stretch.attempts / stretch.reached) : null;
      per[player] = ratio;
      if (ratio !== null) best = Math.min(best, ratio);
      attempts = Math.max(attempts, stretch.attempts);
      const spot = stretch.hardest;
      if (spot !== null && (hardest === null || spot.count > hardest.deaths))
        hardest = { x: spot.x, y: spot.y, z: spot.z, deaths: spot.count, notes: spot.notes };
    }
    const reached = Number.isFinite(best);
    // The route is planned toward the goal said first; a break in it belongs to the first level.
    const blocked = !reached && noRoute !== null && i === 0;
    return {
      goal: level.goal,
      possible: reached ? true : blocked ? false : null,
      difficulty: reached ? rate(best) : attempts >= 8 ? 'very hard' : 'unknown',
      attemptsPerClear: per,
      hardest,
    };
  });

  // The jumps belong to the route to the first level (the route is planned to the goal said first).
  const first = assessed.at(0);
  if (first !== undefined && jumps.length > 0) {
    const outOfReach = jumps.some((j) => j.needs === 'out of reach');
    first.physics = outOfReach ? 'a jump out of reach' : 'every jump within reach';
    if (outOfReach && first.possible !== true) first.possible = false;
  }
  const possible: Assessment['possible'] =
    assessed.length > 0 && assessed.every((l) => l.possible === true)
      ? 'yes'
      : assessed.some((l) => l.possible === false)
        ? 'no'
        : 'unknown';
  const why = reason(possible, assessed, noRoute, runs);
  const fun = funSignals(runs, assessed);
  const findings: string[] = [];
  if (possible === 'no' && noRoute !== null) findings.push(`No route to the goal: ${noRoute}.`);
  assessed.forEach((level, i) => {
    const spot = level.hardest;
    if (level.possible === null && spot !== null)
      findings.push(
        `Level ${String(i + 1)} was never reached; most deaths at (${String(spot.x)}, ${String(spot.y)}, ${String(spot.z)}): ${spot.notes.join(', ')}.`,
      );
  });
  findings.push(...jumpFindings(jumps));
  findings.push(...fun);
  return { possible, why, levels: assessed, fun, findings };
}

/**
 * What the jumps on the route say: those out of reach, tight ones, and those that need a run.
 *
 * @param jumps The jumps.
 * @returns Sentences.
 */
function jumpFindings(jumps: readonly JumpCheck[]): string[] {
  const out: string[] = [];
  const place = (j: JumpCheck): string =>
    `from (${String(j.from.x)}, ${String(j.from.y)}, ${String(j.from.z)}): ${String(j.across)} m across, ${String(j.rise)} m ${j.rise >= 0 ? 'up' : 'down'}`;
  for (const j of jumps) {
    if (j.needs === 'out of reach')
      out.push(
        `Jump out of reach ${place(j)}; a running jump carries ${String(j.runCarry)} m there. Narrow it to ${String(j.acrossForMargin)} m, or raise the jump speed to ${String(j.jumpSpeedForMargin)} m/s, for a 30 % margin.`,
      );
    else if (j.margin < TIGHT)
      out.push(
        `Tight jump ${place(j)}: it uses ${String(Math.round((1 - j.margin) * 100))} % of a ${j.needs === 'walk' ? 'walking' : 'running'} jump's reach. For a 30 % margin: ${String(j.acrossForMargin)} m across, or a jump speed of ${String(j.jumpSpeedForMargin)} m/s.`,
      );
  }
  // A walking jump's reach is known only once the player has been seen to walk.
  const runs = jumps.filter((j) => j.needs === 'run' && j.walkCarry > 0);
  if (runs.length > 0)
    out.push(
      `${String(runs.length)} of ${String(jumps.length)} jump(s) on the route need a running jump (sprint held); a walking jump falls short (${runs.map((j) => `${String(j.walkCarry)} of ${String(j.across)} m`).join(', ')}). Say so in the game, or players who walk will think it impossible.`,
    );
  return out;
}

/**
 * @param possible The verdict.
 * @param levels The levels.
 * @param noRoute The route break, if any.
 * @param runs The runs.
 * @returns Why, in a sentence.
 */
function reason(
  possible: Assessment['possible'],
  levels: readonly LevelAssessment[],
  noRoute: string | null,
  runs: readonly PlayedRun[],
): string {
  if (levels.length === 0)
    return 'The game never said where the goal is (playtest.goal), so nothing can say whether it can be finished.';
  const cleared = levels.filter((l) => l.possible === true).length;
  if (possible === 'yes')
    return `Every level was reached (${String(levels.length)} of ${String(levels.length)}), by ${who(runs)}.`;
  if (possible === 'no')
    return noRoute !== null
      ? `The route planner found no way to the goal: ${noRoute}.`
      : `A jump on the route is out of reach, by the player's own measured movement.`;
  return `${String(cleared)} of ${String(levels.length)} level(s) reached in these runs; the rest are not proven possible or impossible.`;
}

/**
 * @param runs The runs.
 * @returns Who played, in words.
 */
function who(runs: readonly PlayedRun[]): string {
  const players = [...new Set(runs.map((r) => r.player))];
  const name = { pilot: 'the route pilot', agent: 'the learned agent', human: 'a person' } as const;
  return players.map((p) => name[p]).join(', ');
}

/**
 * What the pacing says about fun: each a proxy, said as one.
 *
 * @param runs The runs.
 * @param levels The levels.
 * @returns Sentences.
 */
function funSignals(runs: readonly PlayedRun[], levels: readonly LevelAssessment[]): string[] {
  const out: string[] = [];
  const seconds = runs.reduce((sum, r) => sum + r.summary.seconds, 0);
  const deaths = runs.reduce((sum, r) => sum + r.summary.deaths, 0);
  const worst = runs
    .flatMap((r) => r.summary.deathSpots.slice(0, 1))
    .sort((a, b) => b.count - a.count)
    .at(0);
  if (worst !== undefined && deaths >= 4 && worst.count / deaths >= 0.5)
    out.push(
      `Difficulty spike: ${String(Math.round((worst.count / deaths) * 100))}% of deaths at one spot (${String(worst.x)}, ${String(worst.y)}, ${String(worst.z)}: ${worst.notes.join(', ')}). Players tend to quit at a wall like that; smooth it or teach it earlier.`,
    );
  const minutes = seconds / 60;
  if (minutes >= 0.5) {
    const perMinute = deaths / minutes;
    if (perMinute > 8)
      out.push(
        `Punishing: a death every ${String(Math.round(60 / perMinute))} s. Fine for a precision game, tiring for most; check that a death costs little time.`,
      );
    const rewards = runs.reduce(
      (sum, r) => sum + r.summary.pace.rewardsPerMinute * (r.summary.seconds / 60),
      0,
    );
    const checkpoints = runs.reduce((sum, r) => sum + r.summary.checkpoints, 0);
    if ((rewards + checkpoints) / minutes < 1)
      out.push(
        'Little to collect or reach: under one reward or checkpoint a minute. Players like steady small wins along the way.',
      );
  }
  const stuck = runs.reduce((sum, r) => sum + r.summary.pace.stuckSeconds, 0);
  if (stuck >= 5)
    out.push(
      `Players got stuck for ${String(Math.round(stuck))} s in all (pushing and going nowhere): a lip, a wall or a gap the way looks open.`,
    );
  const pilotFirstTry = levels.filter((l) => l.attemptsPerClear.pilot === 1).length;
  if (levels.length > 0 && pilotFirstTry === levels.length)
    out.push(
      'Maybe too easy: the route pilot, which only follows the route, cleared every level on its first try.',
    );
  const rated = levels.map((l) => order(l.difficulty));
  for (let i = 1; i < rated.length; i += 1) {
    const before = rated[i - 1] ?? 0;
    const now = rated[i] ?? 0;
    if (before > 0 && now > 0 && now + 1 < before)
      out.push(
        `Level ${String(i + 1)} is much easier than level ${String(i)}: a difficulty curve usually rises, with rests.`,
      );
  }
  return out;
}

/**
 * @param a A stretch.
 * @param b Another toward the same goal.
 * @returns Both, added.
 */
function merge(a: GoalStretch, b: GoalStretch): GoalStretch {
  const hardest = (b.hardest?.count ?? 0) > (a.hardest?.count ?? 0) ? b.hardest : a.hardest;
  return {
    goal: a.goal,
    attempts: a.attempts + b.attempts,
    reached: a.reached + b.reached,
    deaths: a.deaths + b.deaths,
    timeouts: a.timeouts + b.timeouts,
    seconds: round(a.seconds + b.seconds),
    firstReachedSeconds: a.firstReachedSeconds ?? b.firstReachedSeconds,
    hardest,
  };
}

/**
 * @param attemptsPerClear Attempts per clear.
 * @returns How hard that is.
 */
function rate(attemptsPerClear: number): Difficulty {
  if (attemptsPerClear <= 1) return 'trivial';
  if (attemptsPerClear <= 2.5) return 'easy';
  if (attemptsPerClear <= 6) return 'fair';
  if (attemptsPerClear <= 12) return 'hard';
  return 'very hard';
}

/**
 * @param difficulty A difficulty.
 * @returns Its rank, 0 for unknown.
 */
function order(difficulty: Difficulty): number {
  return { trivial: 1, easy: 2, fair: 3, hard: 4, 'very hard': 5, unknown: 0 }[difficulty];
}

/**
 * @param value A number.
 * @returns It, to two places.
 */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
