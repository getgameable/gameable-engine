/**
 * A run's events turned into what whoever makes the game wants to know: how
 * many tries it took, where and why players died, where they got stuck, which
 * jumps they missed, and whether anyone won.
 *
 * Places are grouped into 3 m cells, so twenty deaths at one gap read as one
 * spot with a count of twenty.
 */
import { ENDS_LIFE, type PlaytestEvent } from './events';

/** One place where something kept happening. */
export interface Hotspot {
  /** Where, the middle of the cell's events. */
  x: number;
  /** Where. */
  y: number;
  /** Where. */
  z: number;
  /** How many times. */
  count: number;
  /** The causes or notes seen there, most common first. */
  notes: string[];
}

/**
 * The play toward one goal: a level, when a game says a new goal for each.
 * Attempts are the tries that ended there: a death, the goal reached, or a
 * life that ran out of time.
 */
export interface GoalStretch {
  /** Where the goal was. */
  goal: { x: number; y: number; z: number };
  /** Tries that ended toward this goal. */
  attempts: number;
  /** Times it was reached (a win, or the player at the goal). */
  reached: number;
  /** Deaths on the way. */
  deaths: number;
  /** Lives that ran out of time. */
  timeouts: number;
  /** Seconds played toward it. */
  seconds: number;
  /** Seconds from first heading for it to first reaching it, or null. */
  firstReachedSeconds: number | null;
  /** Where most of its deaths were, or null. */
  hardest: Hotspot | null;
}

/** How a run moved along: what a player meets per minute. */
export interface Pace {
  /** Deaths a minute. */
  deathsPerMinute: number;
  /** Rewards the game gave (coins, stomps...) a minute, counted, not summed. */
  rewardsPerMinute: number;
  /** Checkpoints a minute. */
  checkpointsPerMinute: number;
  /** Seconds spent stuck, pushing and getting nowhere. */
  stuckSeconds: number;
  /** The share of all deaths at the single worst spot, 0..1: near 1 is a difficulty spike. */
  worstSpotShare: number;
}

/** One run, summed up. */
export interface PlaytestSummary {
  /** Who played. */
  kind: string;
  /** Seconds played. */
  seconds: number;
  /** Tries: lives started. */
  attempts: number;
  /** Wins. */
  wins: number;
  /** Seconds to the first win, or null. */
  firstWinSeconds: number | null;
  /** Times the player got to the goal the game said (a level done counts, with a win or without). */
  goalsReached: number;
  /** Deaths of every kind (the game's, falls, respawns with no death said). */
  deaths: number;
  /** Deaths by cause. */
  deathCauses: Record<string, number>;
  /** Deaths the game said (`playtest.death`), whatever their cause; the rest the engine noticed. */
  gameDeaths: number;
  /** Where players died, most deaths first. */
  deathSpots: Hotspot[];
  /** Where players died again within seconds of coming back to life: an unsafe respawn point. */
  respawnDeaths: Hotspot[];
  /** Where players got stuck. */
  stuckSpots: Hotspot[];
  /** Where jumps were missed, with how far they carried and the gap. */
  missedJumps: Hotspot[];
  /** Checkpoints reached. */
  checkpoints: number;
  /** Rewards, summed. */
  reward: number;
  /** Damage taken, summed. */
  damage: number;
  /** Jump presses with nothing underfoot (a player wishing for a double jump). */
  jumpsInAir: number;
  /** The game's own marks by kind. */
  marks: Record<string, number>;
  /** True when the game said where the goal is, at least once. */
  hadGoal: boolean;
  /** Where the route to the goal breaks, when the planner found none: what it saw. */
  noRoute: string | null;
  /** The play toward each goal the game said, in order: a level each, in a game that says one per level. */
  goals: GoalStretch[];
  /** What a player met per minute. */
  pace: Pace;
  /** Plain-language findings, the most useful first. */
  findings: string[];
}

/** What a summary reads: a trace header, or any run's events. */
export interface RunEvents {
  /** What happened. */
  events: readonly PlaytestEvent[];
  /** Steps played. */
  steps: number;
  /** Steps a second. */
  hz: number;
  /** Who played: `human`, `agent`, `replay`, `session`. */
  kind: string;
}

/** Metres a hotspot cell is wide. */
const CELL = 3;

/** Steps after coming back to life in which a death says the respawn point is unsafe. */
const SPAWN_DEATH = 120;

/** Steps after a death in which a respawn is that death's, not another. */
const RESPAWN_GRACE = 180;

/**
 * Sum a run up.
 *
 * @param header The trace's header (its events, steps and rate).
 * @returns The summary.
 * @example
 * ```ts
 * const summary = summarise(trace.header);
 * console.log(summary.findings.join('\n'));
 * ```
 */
export function summarise(header: RunEvents): PlaytestSummary {
  return summariseTimed(header, (step) => step);
}

/**
 * @param header The run.
 * @param played Steps played up to an event, excluding gaps between runs.
 * @returns The summary.
 */
function summariseTimed(header: RunEvents, played: (step: number) => number): PlaytestSummary {
  const hz = header.hz > 0 ? header.hz : 60;
  const deaths: PlaytestEvent[] = [];
  const stuck: PlaytestEvent[] = [];
  const missed: PlaytestEvent[] = [];
  const deathCauses: Record<string, number> = {};
  const marks: Record<string, number> = {};
  let attempts = 1;
  let wins = 0;
  let firstWin: number | null = null;
  let checkpoints = 0;
  let reward = 0;
  let damage = 0;
  let jumpsInAir = 0;
  let hadGoal = false;
  let goalsReached = 0;
  let gameDeaths = 0;
  let noRoute: string | null = null;
  let lastDeath = Number.NEGATIVE_INFINITY;
  // When the player last came back to life: a respawn, a restart, or the death just before.
  let lifeBegan = Number.NEGATIVE_INFINITY;
  const spawnDeaths: PlaytestEvent[] = [];
  let lastReached = Number.NEGATIVE_INFINITY;
  let rewards = 0;
  let stuckSeconds = 0;
  // The play toward each goal, and the one under way.
  const goals: { stretch: GoalStretch; deaths: PlaytestEvent[] }[] = [];
  let toward: { stretch: GoalStretch; deaths: PlaytestEvent[] } | null = null;
  let since = 0;
  const leave = (step: number): void => {
    if (toward !== null) toward.stretch.seconds += (played(step) - played(since)) / hz;
    since = step;
  };
  // A respawn is a death of its own only when nothing died since the last one.
  let diedSinceRespawn = false;
  for (const event of header.events) {
    switch (event.kind) {
      case 'death':
      case 'fell': {
        // A fall the game also called a death is one death, not two.
        if (event.step - lastDeath < 30) break;
        if (event.step - lifeBegan < SPAWN_DEATH) spawnDeaths.push(event);
        lifeBegan = event.step;
        lastDeath = event.step;
        diedSinceRespawn = true;
        deaths.push(event);
        if (toward !== null) {
          toward.stretch.deaths += 1;
          toward.stretch.attempts += 1;
          toward.deaths.push(event);
        }
        if (event.kind === 'death') gameDeaths += 1;
        const cause = event.kind === 'fell' ? 'fell' : event.note === '' ? 'unknown' : event.note;
        deathCauses[cause] = (deathCauses[cause] ?? 0) + 1;
        break;
      }
      case 'restarted':
        lifeBegan = event.step;
        break;
      case 'respawn':
        lifeBegan = event.step;
        if (!diedSinceRespawn) {
          lastDeath = event.step;
          deaths.push({ ...event, note: 'respawned (no death said)' });
          if (toward !== null) {
            toward.stretch.deaths += 1;
            toward.stretch.attempts += 1;
            toward.deaths.push({ ...event, note: 'respawned (no death said)' });
          }
          deathCauses['respawned'] = (deathCauses['respawned'] ?? 0) + 1;
        }
        diedSinceRespawn = false;
        break;
      case 'win':
      case 'reached-goal':
        if (event.kind === 'win') {
          wins += 1;
          firstWin ??= played(event.step) / hz;
        } else {
          goalsReached += 1;
        }
        // A game that wins at its goal says both: one arrival.
        if (toward !== null && event.step - lastReached >= 30) {
          toward.stretch.reached += 1;
          toward.stretch.attempts += 1;
          leave(event.step);
          const stretch = toward.stretch;
          stretch.firstReachedSeconds ??= round(stretch.seconds);
        }
        lastReached = event.step;
        break;
      case 'timeout':
        if (toward !== null) {
          toward.stretch.timeouts += 1;
          toward.stretch.attempts += 1;
        }
        break;
      case 'checkpoint':
        checkpoints += 1;
        break;
      case 'reward':
        reward += event.value;
        rewards += 1;
        break;
      case 'damage':
        damage += event.value;
        break;
      case 'stuck':
        stuck.push(event);
        stuckSeconds += event.value;
        break;
      case 'missed-jump':
        missed.push(event);
        break;
      case 'jump-in-air':
        jumpsInAir += 1;
        break;
      case 'goal': {
        hadGoal = true;
        // A goal said again where it was is the same goal (a level restarted); elsewhere, a new stretch.
        const near = goals.find(
          (g) => Math.hypot(g.stretch.goal.x - event.x, g.stretch.goal.z - event.z) < 2,
        );
        leave(event.step);
        if (near !== undefined) {
          toward = near;
        } else {
          toward = {
            stretch: {
              goal: { x: round(event.x), y: round(event.y), z: round(event.z) },
              attempts: 0,
              reached: 0,
              deaths: 0,
              timeouts: 0,
              seconds: 0,
              firstReachedSeconds: null,
              hardest: null,
            },
            deaths: [],
          };
          goals.push(toward);
        }
        break;
      }
      case 'no-route':
        noRoute = `${event.note}, near (${String(round(event.x))}, ${String(round(event.y))}, ${String(round(event.z))})`;
        break;
      case 'player':
        break;
      default:
        if (event.game) marks[event.kind] = (marks[event.kind] ?? 0) + 1;
    }
    if (ENDS_LIFE.has(event.kind)) attempts += 1;
  }
  // The last life ends with the run, not with an event: it is not another try.
  if (
    header.events.length > 0 &&
    ENDS_LIFE.has(header.events[header.events.length - 1]?.kind ?? '')
  )
    attempts -= 1;
  leave(header.steps);
  for (const g of goals) {
    g.stretch.seconds = round(g.stretch.seconds);
    g.stretch.hardest = hotspots(g.deaths).at(0) ?? null;
  }
  const seconds = played(header.steps) / hz;
  const minutes = Math.max(1 / 60, seconds / 60);
  const spots = hotspots(deaths);
  const summary: PlaytestSummary = {
    kind: header.kind,
    seconds: round(seconds),
    attempts: Math.max(1, attempts),
    wins,
    firstWinSeconds: firstWin === null ? null : round(firstWin),
    deaths: deaths.length,
    deathCauses,
    gameDeaths,
    deathSpots: spots,
    respawnDeaths: hotspots(spawnDeaths),
    stuckSpots: hotspots(stuck),
    missedJumps: hotspots(missed),
    checkpoints,
    reward: round(reward),
    damage: round(damage),
    jumpsInAir,
    marks,
    hadGoal,
    goalsReached,
    noRoute,
    goals: goals.map((g) => g.stretch),
    pace: {
      deathsPerMinute: round(deaths.length / minutes),
      rewardsPerMinute: round(rewards / minutes),
      checkpointsPerMinute: round(checkpoints / minutes),
      stuckSeconds: round(stuckSeconds),
      worstSpotShare: deaths.length === 0 ? 0 : round((spots.at(0)?.count ?? 0) / deaths.length),
    },
    findings: [],
  };
  summary.findings = findings(summary);
  return summary;
}

/**
 * Several runs' summaries as one: the counts added, the spots merged.
 *
 * @param headers The runs.
 * @returns One summary.
 */
export function summariseAll(headers: readonly RunEvents[]): PlaytestSummary {
  let offset = 0;
  const gaps: { start: number; end: number }[] = [];
  const events: PlaytestEvent[] = [];
  let attempts = 0;
  let firstWin: number | null = null;
  for (const header of headers) {
    for (const event of header.events) events.push({ ...event, step: event.step + offset });
    // A gap between runs, so one run's death never swallows the next's.
    gaps.push({ start: offset + header.steps, end: offset + header.steps + RESPAWN_GRACE + 1 });
    offset += header.steps + RESPAWN_GRACE + 1;
    const one = summarise(header);
    attempts += one.attempts;
    if (one.firstWinSeconds !== null)
      firstWin = Math.min(firstWin ?? Number.POSITIVE_INFINITY, one.firstWinSeconds);
  }
  const kinds = [...new Set(headers.map((h) => h.kind))].join('+');
  const played = (step: number): number =>
    step - gaps.reduce((total, gap) => total + Math.max(0, Math.min(step, gap.end) - gap.start), 0);
  const merged = summariseTimed(
    { events, steps: offset, hz: headers[0]?.hz ?? 60, kind: kinds || 'none' },
    played,
  );
  merged.attempts = Math.max(1, attempts);
  merged.firstWinSeconds = firstWin;
  merged.findings = findings(merged);
  return merged;
}

/**
 * @param events Events with places.
 * @returns Them grouped into cells, most first.
 */
function hotspots(events: readonly PlaytestEvent[]): Hotspot[] {
  const cells = new Map<
    string,
    { x: number; y: number; z: number; count: number; notes: Map<string, number> }
  >();
  for (const e of events) {
    const key = `${String(Math.round(e.x / CELL))},${String(Math.round(e.y / CELL))},${String(Math.round(e.z / CELL))}`;
    let cell = cells.get(key);
    if (cell === undefined) {
      cell = { x: 0, y: 0, z: 0, count: 0, notes: new Map() };
      cells.set(key, cell);
    }
    cell.x += e.x;
    cell.y += e.y;
    cell.z += e.z;
    cell.count += 1;
    const note = e.note === '' ? e.kind : e.note;
    cell.notes.set(note, (cell.notes.get(note) ?? 0) + 1);
  }
  return [...cells.values()]
    .map((c) => ({
      x: round(c.x / c.count),
      y: round(c.y / c.count),
      z: round(c.z / c.count),
      count: c.count,
      notes: [...c.notes.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([note]) => note)
        .slice(0, 4),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
}

/**
 * @param s A summary.
 * @returns What it means, in a few sentences.
 */
function findings(s: PlaytestSummary): string[] {
  const out: string[] = [];
  const at = (h: Hotspot): string => `(${String(h.x)}, ${String(h.y)}, ${String(h.z)})`;
  if (s.wins > 0)
    out.push(
      `Won ${String(s.wins)} time(s) in ${String(s.attempts)} attempt(s); first win after ${String(s.firstWinSeconds)} s.`,
    );
  else if (s.seconds > 0)
    out.push(`No win in ${String(s.attempts)} attempt(s) over ${String(s.seconds)} s.`);
  if (s.goalsReached > s.wins)
    out.push(
      `Got to the goal ${String(s.goalsReached)} time(s)${s.wins === 0 ? ', though the game said no win there (a level done)' : ''}.`,
    );
  if (s.noRoute !== null)
    out.push(
      `No route to the goal: ${s.noRoute}. Narrow that gap or add a step, unless players jump farther than any jump seen yet.`,
    );
  const worst = s.deathSpots.at(0);
  if (worst !== undefined && worst.count >= 2)
    out.push(
      `${String(worst.count)} of ${String(s.deaths)} deaths at ${at(worst)}: ${worst.notes.join(', ')}. That spot is the hardest part.`,
    );
  const jump = s.missedJumps.at(0);
  if (jump !== undefined)
    out.push(
      `${String(jump.count)} missed jump(s) taking off near ${at(jump)}: ${jump.notes[0] ?? ''}. If the gap is wider than a jump carries, narrow it or raise the jump.`,
    );
  const respawn = s.respawnDeaths.at(0);
  if (respawn !== undefined && respawn.count >= 2)
    out.push(
      `${String(respawn.count)} death(s) within 2 s of coming back to life near ${at(respawn)}: ${respawn.notes.join(', ')}. The respawn point is not safe there (an enemy's path, a hazard, an edge); move it.`,
    );
  const stuck = s.stuckSpots.at(0);
  if (stuck !== undefined)
    out.push(
      `Stuck ${String(stuck.count)} time(s) near ${at(stuck)}: something blocks the way there (a lip, a wall, a step too high).`,
    );
  if (s.jumpsInAir >= 5)
    out.push(
      `Jump was pressed in the air ${String(s.jumpsInAir)} times: players expect a double jump or a later jump.`,
    );
  // Falls the engine noticed, with no death the game said: a game that calls its own falls 'fell' is not this.
  if (
    s.deaths >= 2 &&
    s.gameDeaths === 0 &&
    (Object.hasOwn(s.deathCauses, 'fell') ? s.deathCauses.fell : 0) === s.deaths
  )
    out.push(
      'Every death was a fall out of the world: the game never says `playtest.death`, or there is no floor below.',
    );
  if (!s.hadGoal)
    out.push(
      'The game never said where the goal is (`playtest.goal`): the agent can only copy, not seek it.',
    );
  return out;
}

/**
 * @param value A number.
 * @returns It, to two places.
 */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
