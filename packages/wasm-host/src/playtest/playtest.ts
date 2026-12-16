/**
 * The playtest controller: the host loop's tap, and the page's playtest API.
 *
 * Each fixed step the host loop calls {@link PlaytestController.input} after
 * reading input and before encoding it, then {@link PlaytestController.stepped}
 * with what the guest sent back. In between, the controller:
 *
 * - **play** (the default): watches. It follows the player's body, notices
 *   falls, respawns and stuck players, and keeps the game's marks.
 * - **record**: also keeps every step (observation, action, raw input) as a
 *   {@link Trace} to learn from or replay.
 * - **agent**: the policy plays: it chooses an action from the last
 *   observation and writes it over the person's input. Or the route pilot
 *   plays (`pilot.ts`), which needs no policy.
 * - **replay**: a trace's recorded input is played back, step for step.
 *
 * While it keeps a run (recording, the agent, a replay) and the game has said
 * where the goal is, it scans the level once from above and plans a route to
 * the goal (`levelmap.ts`, `route.ts`); the route's next waypoint is in every
 * observation. {@link PlaytestController.practice} lets the agent get better
 * by playing (`practice.ts`).
 *
 * It allocates nothing per step in the steady state; an event is the only
 * thing made, and only when something happens.
 */
import type { FrameOutput, PlaytestCmd, Quat, Vec3 } from '@gameable/sdk';
import { KEY_WORDS } from '@gameable/sdk/keycodes';

import { foldInput, InputWriter, type PlaytestInput } from './actions';
import { assess, type Assessment, type PlayedRun } from './assess';
import { AutoEvents, ENDS_LIFE, type PlaytestEvent } from './events';
import { LevelMap } from './levelmap';
import {
  Observer,
  type Goal,
  type Heading,
  type RayWorld,
  type Start,
  type Waypoint,
} from './observe';
import { apex, carry, jumpSpeedFor, MoveStats, type Movement } from './jumps';
import { RoutePilot } from './pilot';
import { Policy, Rng, type PolicyJson } from './policy';
import { advantageWeights, stepRewards } from './practice';
import { Route, type Reach } from './route';
import {
  ACTION_SIZE,
  HEAD,
  HEIGHT_FIRST_ROW,
  HEIGHT_ROWS,
  HEIGHT_SPACING,
  OBS_VERSION,
  TURN_HOLD,
} from './schema';
import { summarise, summariseAll, type PlaytestSummary } from './summary';
import {
  decodeTrace,
  encodeTrace,
  gunzip,
  gzip,
  TraceRecorder,
  type Trace,
  type TraceKind,
} from './trace';
import { PlayerTracker, type PlayerState } from './track';
import {
  buildDataset,
  trainBehaviourCloning,
  trainDataset,
  type TrainOptions,
  type TrainProgress,
  type TrainResult,
} from './train';

/** What the controller is doing. */
export type PlaytestMode = 'play' | 'record' | 'agent' | 'replay';

/** What the host loop gives the controller. */
export interface PlaytestHost {
  /** The physics queries, or null without a physics world. */
  physics: RayWorld | null;
  /**
   * @param body A body id.
   * @returns The entity it drives, or 0.
   */
  entityOfBody(body: number): number;
  /**
   * Scale simulated time: 0 pauses the game while the agent trains.
   *
   * @param scale The scale; 1 is real time.
   */
  setTimeScale?(scale: number): void;
  /** Shared ownership when the page pauses playtesting. */
  pause?: { push(reason: string): void; pop(reason: string): void };
  /** The run's seed. */
  seed: number;
  /** Fixed steps a second. */
  hz: number;
  /**
   * Put the player's body somewhere, as a teleport: the agent starts its next
   * life at the run's start or the last checkpoint. Without it a life that
   * ends leaves the player where it ended.
   *
   * @param body The player's body id.
   * @param position Where.
   * @param rotation Facing.
   */
  placePlayer?(body: number, position: Vec3, rotation: Quat): void;
}

/** A hazard the game said: where it is, how far it reaches, and when it was last seen and said. */
interface Hazard {
  entity: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  /** True when the game said where it is: its body is not followed. */
  placed: boolean;
  /** The session step its body was last seen, or -Infinity. */
  seenAt: number;
  /** The session step the game said it. */
  saidAt: number;
  /** Where it was when the route last took it in. */
  plannedX: number;
  plannedZ: number;
}

/** Where a life starts: the run's start, or the last checkpoint the game marked. */
interface Spot extends Start {
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

/** Something the controller tells a listener. */
export type PlaytestNotice =
  | { type: 'event'; event: PlaytestEvent }
  | { type: 'mode'; mode: PlaytestMode }
  | { type: 'train'; progress: TrainProgress }
  | { type: 'episode'; episode: number; outcome: string; steps: number }
  | { type: 'practice'; round: PracticeRound; rounds: number; best: number };

/** Options for the agent. */
export interface AgentOptions {
  /** The policy; the last trained or loaded one by default. */
  policy?: Policy;
  /** 0 always picks the likeliest action; higher explores. Default 0.6. */
  temperature?: number;
  /** Keep the agent's run as a trace. Default true. */
  record?: boolean;
}

/** Options for {@link PlaytestController.run}. */
export interface RunOptions extends AgentOptions {
  /** Lives to play. Default 5. */
  episodes?: number;
  /** Seconds a life may last before it counts as timed out. Default 60. */
  maxSeconds?: number;
  /** How much faster than real time the game runs while the agent plays, 1 to 4. Default 1. */
  speed?: number;
}

/** What a run of the agent found. */
export interface RunResult {
  /** The summary. */
  summary: PlaytestSummary;
  /** The run, step by step. */
  trace: Trace;
  /** How each life ended: `win`, `death`, `fell`, `respawn`, `timeout`. */
  outcomes: string[];
  /** Route metres to the goal at each step of the trace; NaN where there was no route. */
  route: Float32Array;
}

/** One jump on the route to the goal, and what the player's movement makes of it. */
export interface PlannedJump {
  /** Where it takes off. */
  from: { x: number; y: number; z: number };
  /** Where it lands. */
  to: { x: number; y: number; z: number };
  /** Metres across. */
  across: number;
  /** Metres up (negative: down). */
  rise: number;
  /** Metres a walking jump carries onto that ledge; 0 when walking was not seen or cannot reach its height. */
  walkCarry: number;
  /** Metres a running jump carries onto it; 0 when running was not seen or cannot reach its height. */
  runCarry: number;
  /** What it takes: a walking jump, a running one, or more than the player can do. */
  needs: 'walk' | 'run' | 'out of reach';
  /** The share of that reach left over, 0..1 (0 when out of reach): small is a tight jump. */
  margin: number;
  /** The jump speed that would leave this jump a 30 % margin at the speed it needs (a run when out of reach). */
  jumpSpeedForMargin: number;
  /** The gap that would leave a 30 % margin at that speed, metres across. */
  acrossForMargin: number;
}

/** Options for {@link PlaytestController.practice}. */
export interface PracticeOptions {
  /** Rounds of play-then-learn. Default 6, at most 20. */
  rounds?: number;
  /** Lives a round. Default 12: a game whose lives last seconds gives little to learn from in a few. */
  episodes?: number;
  /** Seconds a life may last. Default 30. */
  maxSeconds?: number;
  /** How much faster than real time the game runs, 1 to 4. Default 4. */
  speed?: number;
  /** How freely the agent explores while it practises. Default 1. */
  temperature?: number;
  /** Passes over a round's steps. Default 4. */
  epochs?: number;
  /** Adam's step size. Default 0.0005. */
  learningRate?: number;
  /** The person's runs, taught alongside so the agent keeps what it copied; this session's human runs by default. */
  traces?: readonly Trace[];
  /** How much the person's runs count against the agent's, in all. Default 0.5. */
  anchor?: number;
  /** Weigh rare choices up, as behaviour cloning does (`TrainOptions.balanceClasses`). Default false. */
  balanceClasses?: boolean;
  /** Stops after the round under way; the best policy so far is kept. */
  signal?: AbortSignal;
}

/** One round of practice. */
export interface PracticeRound {
  /** From 1. */
  round: number;
  /** The round's score per life. */
  meanReturn: number;
  /** Lives won. */
  wins: number;
  /** Lives played. */
  lives: number;
  /** How each life ended. */
  outcomes: string[];
}

/** What practice did. */
export interface PracticeResult {
  /** The best policy it played with, now the agent's. */
  policy: Policy;
  /** Every round, the first played with the policy practice started from. */
  rounds: PracticeRound[];
  /** The first round's score per life. */
  before: number;
  /** The best round's score per life. */
  best: number;
}

/** The status the page shows. */
export interface PlaytestStatus {
  /** What the controller is doing. */
  mode: PlaytestMode;
  /** True when a player body is being followed. */
  playerFound: boolean;
  /** Steps in the current recording, agent run or replay. */
  steps: number;
  /** Traces kept this session. */
  traces: number;
  /** The policy's training record, or null when there is none. */
  policy: Record<string, string | number> | null;
  /** True while training. */
  training: boolean;
  /** The route to the goal, or null before a scan: cells the goal can be reached from, and whether the run's start is one. */
  route: { cells: number; reachable: boolean } | null;
}

/** The farthest and highest a route plans a jump before the player has shown one, metres. */
const REACH_FLOOR: Reach = Object.freeze({ carry: 3, rise: 1.2 });

/** The share of a jump's ballistic reach the route plans with. */
const JUMP_SAFETY = 0.9;

/** The margin a jump is tuned to by `PlannedJump.jumpSpeedForMargin` and `acrossForMargin`. */
const TUNED_MARGIN = 0.3;

/** Metres the goal moves before the level is scanned again. */
const GOAL_MOVED = 2;

/** Metres below the lowest ground stood on, the start and the goal that are still ground; below is the void. */
const FLOOR_BELOW = 4;

/** Metres across from the goal that count as reaching it. */
const GOAL_NEAR = 1.5;

/** Metres up or down from the goal that count as reaching it. */
const GOAL_RISE = 2.5;

/** The least a practised policy's score per life must beat the starting one's by to replace it. */
const PRACTICE_MARGIN = 10;

/** Metres a hazard reaches when the game says no radius. */
const HAZARD_RADIUS = 0.5;

/** Metres added around a hazard: the player's half-width. */
const HAZARD_PAD = 0.35;

/** Metres a hazard moves before the route is planned again around it. */
const HAZARD_MOVED = 0.75;

/** Steps at least between plans for hazards that moved. */
const HAZARD_REPLAN = 60;

/** Steps a hazard's body may go unseen before it is taken as gone. */
const HAZARD_GONE = 30;

/** Steps around a new level's goal in which a hazard said again is the new level's. */
const HAZARD_SAY_AGAIN = 60;

/** Steps after the goal moves before the level is scanned: the game builds the next level and puts the player there. */
const RESCAN_DELAY = 30;

/** Steps between scans while there is no route to the goal. */
const RESCAN_EVERY = 120;

/** Steps a move of ours may take to show before it is taken as done. */
const PLACING_STEPS = 10;

/** How many events of the whole session are kept. */
const SESSION_EVENTS = 2000;

/**
 * The playtest controller.
 *
 * @example
 * ```ts
 * import { createPlaytest } from 'gameable/host';
 *
 * const playtest = createPlaytest();
 * // The host loop attaches it and calls `input` and `stepped` each step.
 * playtest.record();
 * // ... a person plays ...
 * const trace = playtest.stop();
 * await playtest.train();
 * const { summary } = await playtest.run({ episodes: 3 });
 * ```
 */
export class PlaytestController {
  private host: PlaytestHost | null = null;
  private mode_: PlaytestMode = 'play';
  private readonly tracker: PlayerTracker;
  private readonly observer = new Observer();
  private readonly writer = new InputWriter();
  private readonly auto: AutoEvents;
  private readonly action = new Uint8Array(ACTION_SIZE);
  private readonly goal: Goal = { set: false, x: 0, y: 0, z: 0, entity: 0 };
  private readonly heading: Heading = { fx: 0, fz: -1 };
  private recorder: TraceRecorder | null = null;
  private replaying: Trace | null = null;
  private replayStep = 0;
  /** True once a replay's last step has been written: it stops after that step. */
  private replayEnding = false;
  private runStep = 0;
  private sessionStep = 0;
  private policy_: Policy | null = null;
  private temperature = 0.6;
  private explore = 0;
  /** The agent's turn decision in force, and the steps it is kept for. */
  private turnClass = 2;
  private turnHold = 0;
  private readonly rng = new Rng(0x9e3779b9);
  private readonly listeners = new Set<(notice: PlaytestNotice) => void>();
  private readonly sessionEvents: PlaytestEvent[] = [];
  private readonly kept: Trace[] = [];
  private training = false;
  private haveObs = false;
  private lifeStart = 0;
  /** Where the run (a recording, the agent's) began: in every observation, and where the agent's lives start again. */
  private origin: Spot | null = null;
  /** The last checkpoint the game marked this run: where lives start instead. */
  private checkpoint: Spot | null = null;
  private episode: {
    left: number;
    maxSteps: number;
    outcomes: string[];
    resolve: (result: RunResult) => void;
  } | null = null;
  private replayDone: (() => void) | null = null;
  /** True while a run has the game faster than real time. */
  private sped = false;
  private meta: Record<string, string> = {};
  private readonly levelMap = new LevelMap();
  private readonly route = new Route();
  private readonly waypoint: Waypoint = { set: false, x: 0, y: 0, z: 0, jump: false };
  /** True once this run's level has been scanned. */
  private mapped = false;
  /** The run step to scan the level at, or -1. */
  private scanDue = -1;
  /** The run step of the last scan. */
  private lastScan = Number.NEGATIVE_INFINITY;
  /** True when the goal moved on (a new level) and the scan for it is still to come. */
  private newLevel = false;
  /** Every body's last position (x, y, z), to see which move. */
  private readonly bodyAt = new Map<number, Float32Array>();
  /** Bodies seen to move (not the player's): moving platforms, enemies. */
  private readonly movers = new Set<number>();
  /** The hazards the game said (`playtest.hazard`), by entity, and the same as a list for the per-step loops. */
  private readonly hazards = new Map<number, Hazard>();
  private hazardList: Hazard[] = [];
  /** True when a hazard came, went or moved since the route was planned. */
  private hazardsChanged = false;
  /** The session step the route last took the hazards in. */
  private hazardsPlanned = Number.NEGATIVE_INFINITY;
  /** The session step the goal last moved on to a new place. */
  private goalMovedAt = Number.NEGATIVE_INFINITY;
  /** Where the goal was at the scan. */
  private readonly mappedGoal = { x: 0, y: 0, z: 0 };
  /** True when the run's start can reach the goal. */
  private reachable = false;
  /** Route metres to the goal from where the player last stood, or NaN. */
  private routeDistance = Number.NaN;
  /** The lowest the player has stood this session. */
  private lowestStood = Number.POSITIVE_INFINITY;
  /** Route metres each step of the run being kept. */
  private trail = new Float32Array(4096);
  private trailLength = 0;
  /** How the player has been seen to move: what a jump can do (`jumps.ts`). */
  private readonly moves = new MoveStats();
  /** The route pilot, and true while it plays instead of the policy. */
  private readonly pilot_ = new RoutePilot();
  private piloting = false;
  /** False while practising: its runs are not kept. */
  private keepRuns = true;
  /** Where the next run begins, when it was put there: the player's first footing may not show the move yet. */
  private nextOrigin: Spot | null = null;
  /** Where the player was just put, until it is seen there: the move is ours, not a respawn. */
  private placing: Spot | null = null;
  /** Steps left to wait for the move to show. */
  private placingSteps = 0;
  /** True once the player has reached the goal where it is now. */
  private goalReached = false;

  /**
   * @param meta What every trace says about the game (its name, the engine commit).
   */
  constructor(meta: Record<string, string> = {}) {
    this.meta = { ...meta };
    this.tracker = new PlayerTracker((body) => this.host?.entityOfBody(body) ?? 0);
    this.auto = new AutoEvents((event) => {
      this.event(event);
    });
  }

  /** @returns What the controller is doing. */
  get mode(): PlaytestMode {
    return this.mode_;
  }

  /** @returns The policy the agent plays with, or null. */
  get policy(): Policy | null {
    return this.policy_;
  }

  /** @returns The observation layout this engine records and plays: a trace or policy of another is refused. */
  get obsVersion(): number {
    return OBS_VERSION;
  }

  /** @returns Traces kept this session, oldest first. */
  get traces(): readonly Trace[] {
    return this.kept;
  }

  /**
   * Called by the host loop once, when the guest starts.
   *
   * @param host What the loop gives.
   */
  attach(host: PlaytestHost): void {
    this.host = host;
  }

  /**
   * Add to what every trace says about the game.
   *
   * @param meta Keys and values.
   */
  describe(meta: Record<string, string>): void {
    Object.assign(this.meta, meta);
  }

  /**
   * Listen to events, mode changes, training and episodes.
   *
   * @param listener The listener.
   * @returns A function that stops listening.
   */
  on(listener: (notice: PlaytestNotice) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * What the agent sees this step (`schema.ts` says what each float is). The
   * array is reused: copy it to keep it.
   *
   * @returns The observation built on the last step.
   * @example
   * ```ts
   * const obs = playtestOf()?.observation();
   * console.log('goal ahead?', obs?.[OBS.goalBearing + 1]);
   * ```
   */
  observation(): Float32Array {
    return this.observer.obs;
  }

  /** @returns The status, for a page to show. */
  status(): PlaytestStatus {
    return {
      mode: this.mode_,
      playerFound: this.tracker.state.found,
      steps: this.recorder?.steps ?? 0,
      traces: this.kept.length,
      policy: this.policy_ === null ? null : { ...this.policy_.meta },
      training: this.training,
      route: this.levelMap.scanned
        ? { cells: this.route.reached, reachable: this.reachable }
        : null,
    };
  }

  /**
   * Start recording a person playing. Recording already going on is finished first.
   *
   * @param meta What this trace says about itself, on top of the game's.
   */
  record(meta: Record<string, string> = {}): void {
    this.stop();
    this.recorder = this.newRecorder('human', meta);
    this.noteGoal();
    this.setMode('record');
  }

  /**
   * Stop recording, the agent or a replay, and go back to watching.
   *
   * @returns The trace of what stopped, or null when nothing was being kept.
   */
  stop(): Trace | null {
    const trace = this.finishRecording();
    if (this.mode_ === 'agent' || this.mode_ === 'replay') this.writer.reset();
    if (this.sped) {
      this.sped = false;
      this.host?.setTimeScale?.(1);
    }
    this.replaying = null;
    const done = this.replayDone;
    this.replayDone = null;
    done?.();
    if (this.episode !== null && trace !== null) {
      const episode = this.episode;
      this.episode = null;
      episode.resolve({
        summary: summarise(trace.header),
        trace,
        outcomes: episode.outcomes,
        route: this.trail.slice(0, Math.min(this.trailLength, trace.header.steps)),
      });
    }
    if (this.mode_ !== 'play') this.setMode('play');
    return trace;
  }

  /**
   * Let the agent play until {@link PlaytestController.stop}.
   *
   * @param options The policy and how freely it explores.
   * @throws {Error} When there is no policy.
   */
  play(options: AgentOptions = {}): void {
    const policy = options.policy ?? this.policy_;
    if (policy === null && !this.piloting)
      throw new Error(
        'playtest: no policy yet; record a run and train first (or let the route pilot play)',
      );
    this.stop();
    if (policy !== null) this.policy_ = policy;
    this.temperature = options.temperature ?? 0.6;
    this.writer.reset();
    this.pilot_.reset();
    this.turnClass = 2;
    this.turnHold = 0;
    this.recorder =
      options.record === false ? null : this.newRecorder(this.piloting ? 'pilot' : 'agent', {});
    this.noteGoal();
    this.setMode('agent');
  }

  /**
   * Let the agent play a number of lives and sum them up.
   *
   * @param options Lives, their length, the policy.
   * @returns What the run found.
   */
  run(options: RunOptions = {}): Promise<RunResult> {
    this.play({ ...options, record: true });
    const speed = Math.max(1, Math.min(4, options.speed ?? 1));
    if (speed !== 1 && this.host?.setTimeScale !== undefined) {
      this.host.setTimeScale(speed);
      this.sped = true;
    }
    const hz = this.host?.hz ?? 60;
    return new Promise((resolve) => {
      this.episode = {
        left: Math.max(1, options.episodes ?? 5),
        maxSteps: Math.max(1, Math.round((options.maxSeconds ?? 60) * hz)),
        outcomes: [],
        resolve,
      };
      this.lifeStart = 0;
    });
  }

  /**
   * Let the route pilot play a number of lives and sum them up: a player that
   * follows the route to the goal (`pilot.ts`), with no recording and no
   * policy. Its runs are kept, as kind `pilot`, and are what {@link
   * PlaytestController.train} learns from when no person has recorded a run.
   * The route needs the game to have said where the goal is.
   *
   * @param options Lives, their length, the speed (`policy` and `temperature` are not used).
   * @returns What the run found.
   * @example
   * ```ts
   * const { summary } = await playtestOf()!.pilot({ episodes: 5, speed: 4 });
   * console.log(summary.findings);
   * ```
   */
  async pilot(options: RunOptions = {}): Promise<RunResult> {
    this.piloting = true;
    try {
      return await this.run(options);
    } finally {
      this.piloting = false;
    }
  }

  /**
   * Play a trace's input back from here. For the same run again, reload the
   * page with the trace's seed first.
   *
   * @param trace The trace.
   * @returns Resolves when it has played out (or was stopped).
   */
  replay(trace: Trace): Promise<void> {
    this.stop();
    this.replaying = trace;
    this.replayStep = 0;
    this.replayEnding = false;
    this.writer.reset();
    this.recorder = this.newRecorder('replay', { of: trace.header.startedAt });
    this.noteGoal();
    this.setMode('replay');
    return new Promise((resolve) => {
      this.replayDone = resolve;
    });
  }

  /**
   * Teach the agent from traces: this session's people's runs by default, or the route pilot's when there are none. The
   * game is paused while it learns.
   *
   * @param traces What to learn from.
   * @param options How to train.
   * @returns The policy, now the agent's, and how well it learned.
   */
  async train(traces?: readonly Trace[], options: TrainOptions = {}): Promise<TrainResult> {
    const from = traces ?? this.teachers();
    this.stop();
    this.training = true;
    this.host?.pause?.push('playtest');
    try {
      const result = await trainBehaviourCloning(from, {
        ...options,
        onProgress: (progress) => {
          options.onProgress?.(progress);
          this.notify({ type: 'train', progress });
        },
      });
      this.policy_ = result.policy;
      return result;
    } finally {
      this.training = false;
      this.host?.pause?.pop('playtest');
    }
  }

  /**
   * Let the agent practise: rounds of playing with room to explore, each
   * followed by learning from its own steps, weighted by how well they went
   * (see `practice.ts`). The person's runs are learned alongside. Every round
   * begins where the first began. The best policy any round played with
   * becomes the agent's, a practised one only when it scored clearly better
   * than the one practice began with. Practice runs are not kept as traces.
   *
   * @param options Rounds, lives, speed.
   * @returns Every round, and the best policy.
   * @throws {Error} When there is no policy.
   */
  async practice(options: PracticeOptions = {}): Promise<PracticeResult> {
    const start = this.policy_;
    if (start === null) throw new Error('playtest: no policy yet; record a run and train first');
    const rounds = Math.max(1, Math.min(20, Math.round(options.rounds ?? 6)));
    const anchors = options.traces ?? this.teachers();
    let anchorSteps = 0;
    for (const trace of anchors) anchorSteps += trace.header.steps;
    const history: PracticeRound[] = [];
    let current = start.clone();
    let best = start;
    let bestReturn = Number.NEGATIVE_INFINITY;
    this.keepRuns = false;
    // Where the first round began: every round begins there, or each would start where the last one stopped (in a
    // corner, at the goal) and the rounds would not be comparable.
    let home: Spot | null = null;
    try {
      // Each round plays; every round but the last then learns. The last only scores.
      for (let round = 0; round <= rounds; round += 1) {
        if (home !== null && this.placeAt(home)) this.nextOrigin = home;
        const result = await this.run({
          policy: current,
          episodes: options.episodes ?? 12,
          maxSeconds: options.maxSeconds ?? 30,
          speed: options.speed ?? 4,
          temperature: options.temperature ?? 1,
        });
        if (home === null && this.origin !== null) home = { ...this.origin };
        const rewards = stepRewards(result.trace, result.route);
        let total = 0;
        for (const r of rewards) total += r;
        const played: PracticeRound = {
          round: round + 1,
          meanReturn: Math.round((total / Math.max(1, result.outcomes.length)) * 100) / 100,
          wins: result.outcomes.filter((o) => o === 'win').length,
          lives: result.outcomes.length,
          outcomes: result.outcomes,
        };
        history.push(played);
        // A few lives are a noisy score: a practised policy replaces the one practice began with only when it
        // does clearly better, never by luck.
        const margin =
          round === 0 ? 0 : Math.max(PRACTICE_MARGIN, Math.abs(history[0]?.meanReturn ?? 0) * 0.2);
        if (played.meanReturn > bestReturn + margin) {
          bestReturn = played.meanReturn;
          best = current;
        }
        this.notify({ type: 'practice', round: played, rounds: rounds + 1, best: bestReturn });
        if (round === rounds || options.signal?.aborted === true) break;
        const weights = advantageWeights(result.trace, rewards, result.route);
        const agentSteps = result.trace.header.steps;
        const anchorWeight =
          anchorSteps > 0 ? ((options.anchor ?? 0.5) * agentSteps) / anchorSteps : 0;
        const data = buildDataset([result.trace, ...anchors], true, (trace, step) =>
          trace === 0 ? (weights[step] ?? 0) : anchorWeight,
        );
        if (data.n < 32) continue;
        const next = current.clone();
        this.training = true;
        this.host?.pause?.push('playtest');
        try {
          await trainDataset(data, {
            from: next,
            epochs: options.epochs ?? 4,
            learningRate: options.learningRate ?? 5e-4,
            // The weights already say what mattered; a rare jump must not count more for being rare.
            balanceClasses: options.balanceClasses ?? false,
            signal: options.signal,
          });
        } finally {
          this.training = false;
          this.host?.pause?.pop('playtest');
        }
        current = next;
      }
    } finally {
      this.keepRuns = true;
      this.stop();
      // Back where practice began, for whatever plays next, which begins there.
      if (home !== null && this.placeAt(home)) this.nextOrigin = home;
      best.meta = {
        ...best.meta,
        practisedAt: new Date().toISOString(),
        practiceRounds: history.length,
        bestReturn,
      };
      this.policy_ = best;
    }
    return {
      policy: best,
      rounds: history,
      before: history[0]?.meanReturn ?? 0,
      best: bestReturn,
    };
  }

  /**
   * Use a saved policy.
   *
   * @param policy The policy, or its JSON.
   */
  setPolicy(policy: Policy | PolicyJson): void {
    this.policy_ = policy instanceof Policy ? policy : Policy.fromJSON(policy);
  }

  /**
   * A trace as gzipped bytes, for an upload.
   *
   * @param trace The trace.
   * @returns Its bytes, gzipped.
   */
  async exportTrace(trace: Trace): Promise<Uint8Array> {
    return gzip(encodeTrace(trace));
  }

  /**
   * Bytes from {@link PlaytestController.exportTrace} (or not gzipped) back into a trace.
   *
   * @param bytes The bytes.
   * @returns The trace.
   */
  async importTrace(bytes: Uint8Array): Promise<Trace> {
    const zipped = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    return decodeTrace(zipped ? await gunzip(bytes) : bytes);
  }

  /**
   * Keep a trace from elsewhere (an upload, another session) to train on.
   *
   * @param trace The trace.
   */
  keep(trace: Trace): void {
    this.kept.push(trace);
  }

  /**
   * Assess the game from runs summed up by who played them: can it be
   * finished, how hard is each level, what in its pacing tends to spoil the
   * fun (`assess.ts`).
   *
   * @param runs Summaries, each with who played: `pilot`, `agent` or `human`.
   * @returns The assessment.
   * @example
   * ```ts
   * const pilot = await playtest.pilot({ episodes: 8, speed: 4 });
   * const { possible, levels, fun } = playtest.assess([{ player: 'pilot', summary: pilot.summary }]);
   * ```
   */
  assess(runs: readonly PlayedRun[]): Assessment {
    return assess(runs, this.jumps());
  }

  /** @returns How the player has been seen to move: walk and run speed, jump speed, gravity. */
  movement(): Movement {
    return { ...this.moves.movement };
  }

  /**
   * The jumps on the route from where the run began to the goal, each with
   * what the player's measured movement makes of it: whether a walk or a run
   * reaches it, how much reach is left over, and the jump speed or gap that
   * would leave a 30 % margin, to tune a level to what the player can do.
   * Empty before the level is scanned (a kept run with a footing and a goal).
   *
   * @returns The jumps, in order.
   * @example
   * ```ts
   * for (const j of playtest.jumps()) console.log(j.across, j.rise, j.needs, j.margin);
   * ```
   */
  jumps(): PlannedJump[] {
    const map = this.levelMap;
    const from = this.origin;
    if (!map.scanned || from === null || this.route.goal < 0) return [];
    const m = this.moves.movement;
    if ((m.walkSpeed <= 0 && m.runSpeed <= 0) || m.jumpSpeed <= 0 || m.gravity <= 0) return [];
    return this.route.jumpsFrom(map, from.x, from.z).map(({ from: a, to: b }) => {
      const across = Math.hypot(map.cx(b) - map.cx(a), map.cz(b) - map.cz(a));
      const rise = (map.top[b] ?? 0) - (map.top[a] ?? 0);
      const walkCarry = m.walkSpeed > 0 ? carry(rise, m.walkSpeed, m.jumpSpeed, m.gravity) : 0;
      const runCarry = m.runSpeed > 0 ? carry(rise, m.runSpeed, m.jumpSpeed, m.gravity) : 0;
      const needs = walkCarry >= across ? 'walk' : runCarry >= across ? 'run' : 'out of reach';
      const reach = needs === 'walk' ? walkCarry : runCarry;
      const speed = needs === 'walk' ? m.walkSpeed : Math.max(m.runSpeed, m.walkSpeed);
      const round = (v: number): number => Math.round(v * 100) / 100;
      return {
        from: { x: round(map.cx(a)), y: round(map.top[a] ?? 0), z: round(map.cz(a)) },
        to: { x: round(map.cx(b)), y: round(map.top[b] ?? 0), z: round(map.cz(b)) },
        across: round(across),
        rise: round(rise),
        walkCarry: round(walkCarry),
        runCarry: round(runCarry),
        needs,
        margin: needs === 'out of reach' || reach <= 0 ? 0 : round(1 - across / reach),
        jumpSpeedForMargin: round(jumpSpeedFor(across, rise, speed, m.gravity, TUNED_MARGIN)),
        acrossForMargin: round(carry(rise, speed, m.jumpSpeed, m.gravity) * (1 - TUNED_MARGIN)),
      };
    });
  }

  /**
   * Sum up the session so far, or some traces.
   *
   * @param traces Traces to sum up; the whole session's events when omitted.
   * @returns The summary.
   */
  summary(traces?: readonly Trace[]): PlaytestSummary {
    if (traces !== undefined) return summariseAll(traces.map((t) => t.header));
    return summarise({
      events: this.sessionEvents,
      steps: this.sessionStep,
      hz: this.host?.hz ?? 60,
      kind: 'session',
    });
  }

  /**
   * The host loop's first call each step, after input is read: the agent or a
   * replay writes its input here, and a person's is folded into an action.
   *
   * @param input The input block the guest is about to receive.
   */
  input(input: PlaytestInput): void {
    const action = this.action;
    switch (this.mode_) {
      case 'agent': {
        const policy = this.policy_;
        if (this.piloting) {
          if (this.haveObs && this.tracker.state.found)
            this.pilot_.act(
              this.observer.obs,
              this.tracker.state.grounded,
              action,
              this.hazards.size > 0 ? this.hazardAhead() : Number.POSITIVE_INFINITY,
            );
          else {
            action.fill(0);
            action[HEAD.move] = 4;
            action[HEAD.turn] = 2;
          }
        } else if (policy !== null && this.haveObs && this.tracker.state.found) {
          const temperature = this.explore > 0 ? Math.max(1.2, this.temperature) : this.temperature;
          policy.act(this.observer.obs, action, temperature, this.rng);
          if (this.explore > 0) this.explore -= 1;
          // A turn is decided a few times a second, not every step: the camera
          // would jitter with a fresh sample sixty times a second.
          if (this.turnHold > 0) {
            this.turnHold -= 1;
            action[HEAD.turn] = this.turnClass;
          } else {
            this.turnClass = action[HEAD.turn];
            this.turnHold = TURN_HOLD - 1;
          }
        } else {
          action.fill(0);
          action[HEAD.move] = 4;
          action[HEAD.turn] = 2;
        }
        this.writer.write(action, input);
        break;
      }
      case 'replay': {
        const trace = this.replaying;
        const i = this.replayStep;
        if (trace === null || i >= trace.header.steps) {
          this.stop();
          foldInput(input, action);
          break;
        }
        this.writer.replay(
          trace.keys.subarray(i * KEY_WORDS, (i + 1) * KEY_WORDS),
          trace.mouse[i * 2] ?? 0,
          trace.mouse[i * 2 + 1] ?? 0,
          trace.buttons[i] ?? 0,
          input,
        );
        action.set(trace.actions.subarray(i * ACTION_SIZE, (i + 1) * ACTION_SIZE));
        this.replayStep = i + 1;
        this.replayEnding = this.replayStep >= trace.header.steps;
        break;
      }
      default:
        foldInput(input, action);
    }
    const recorder = this.recorder;
    if (recorder !== null)
      recorder.push(
        this.observer.obs,
        action,
        input.down,
        input.mouse.dx,
        input.mouse.dy,
        input.mouse.buttons,
      );
  }

  /**
   * The host loop's second call each step, with what the guest sent back and
   * the bodies it saw.
   *
   * @param bodies Stride-15 body rows the guest received this step.
   * @param bodyCount Rows.
   * @param out The guest's output.
   * @param dt The step, seconds.
   */
  stepped(bodies: ArrayLike<number>, bodyCount: number, out: FrameOutput, dt: number): void {
    const tracker = this.tracker;
    const follow = out.camera.follow;
    if (follow !== undefined) tracker.follow(follow);
    tracker.read(bodies, bodyCount, dt, out.transforms);
    const player = tracker.state;
    // The run's first footing: in every observation from here, and where the agent's lives start again.
    if (this.placing !== null) this.awaitPlacement(player);
    if (
      this.origin === null &&
      this.placing === null &&
      this.recorder !== null &&
      player.found &&
      player.grounded
    )
      this.origin = spotOf(player, this.heading);
    for (const command of out.commands) if (command.tag === 'playtest') this.mark(command.val);
    for (const command of out.localCommands) if (command.tag === 'playtest') this.mark(command.val);

    // The heading: the camera's look when the game has one, else the body's facing.
    const look = out.look;
    if (look !== undefined) {
      this.heading.fx = -Math.sin(look.yaw);
      this.heading.fz = -Math.cos(look.yaw);
    } else if (player.found) {
      // The body's +Z, turned by its rotation, flattened.
      const { qx, qy, qz, qw } = player;
      const fx = 2 * (qx * qz + qw * qy);
      const fz = 1 - 2 * (qx * qx + qy * qy);
      const length = Math.hypot(fx, fz);
      if (length > 1e-4) {
        this.heading.fx = fx / length;
        this.heading.fz = fz / length;
      }
    }
    if (this.goal.entity !== 0) this.followGoal(bodies, bodyCount);
    this.watchMovers(bodies, bodyCount, player.body);
    if (this.hazards.size > 0) this.followHazards(bodies, bodyCount);
    if (this.recorder !== null && this.goal.set && !this.goalReached && this.nearGoal(player))
      this.reachedGoal(player);

    const observing = this.mode_ !== 'play';
    if (player.found && player.grounded)
      this.lowestStood = Math.min(this.lowestStood, player.groundY);
    if (observing) this.followRoute(player);
    // Rays every step while keeping or playing; while only watching, just
    // when a jump might be taking off, for the missed-jump report.
    const needRays = observing || (player.grounded && this.action[HEAD.jump] === 1);
    this.haveObs = this.observer.build(
      player,
      this.heading,
      this.goal,
      needRays ? (this.host?.physics ?? null) : null,
      this.origin,
      this.waypoint,
    );
    if (this.recorder !== null) this.keepTrail();
    // While a move of ours has not shown yet, its jump is not a respawn to notice.
    if (this.placing === null)
      this.auto.step(this.runStep, player, this.action, dt, needRays ? this.gapAhead() : 0);
    if (this.placing === null) this.moves.step(player, this.action, dt);
    this.runStep += 1;
    this.sessionStep += 1;
    this.checkEpisode();
    if (this.replayEnding) {
      this.replayEnding = false;
      this.stop();
    }
  }

  /** Stop listening and forget the host. */
  detach(): void {
    this.stop();
    this.host = null;
    this.listeners.clear();
  }

  /**
   * A mark from the game.
   *
   * @param mark The command's payload (pooled: read it, never keep it).
   */
  private mark(mark: PlaytestCmd): void {
    const player = this.tracker.state;
    switch (mark.kind) {
      case 'player':
        this.tracker.declare(mark.entity);
        return;
      case 'checkpoint':
        // The agent's next life starts here, facing as the player does now.
        if (this.episode !== null && player.found) {
          this.checkpoint = spotOf(player, this.heading);
          if (mark.position !== undefined) {
            this.checkpoint.x = mark.position.x;
            this.checkpoint.y = mark.position.y;
            this.checkpoint.z = mark.position.z;
          }
        }
        break;
      case 'hazard': {
        if (mark.entity === 0 && mark.position === undefined) return;
        const radius = mark.value > 0 ? mark.value : HAZARD_RADIUS;
        const known = this.hazards.get(mark.entity);
        const at = mark.position;
        this.hazards.set(mark.entity, {
          entity: mark.entity,
          x: at?.x ?? known?.x ?? Number.NaN,
          y: at?.y ?? known?.y ?? Number.NaN,
          z: at?.z ?? known?.z ?? Number.NaN,
          radius,
          placed: at !== undefined,
          seenAt: known?.seenAt ?? Number.NEGATIVE_INFINITY,
          saidAt: this.sessionStep,
          plannedX: Number.NaN,
          plannedZ: Number.NaN,
        });
        this.hazardList = [...this.hazards.values()];
        this.hazardsChanged = true;
        // Not a moment of play: it is not an event in the run.
        return;
      }
      case 'goal':
        // The goal moved on with the player at the old one: a level done that the game marks with no win.
        if (
          mark.position !== undefined &&
          this.goal.set &&
          this.nearGoal(player) &&
          !this.goalReached
        )
          this.reachedGoal(player);
        if (
          mark.position === undefined ||
          Math.hypot(mark.position.x - this.goal.x, mark.position.z - this.goal.z) > GOAL_NEAR
        )
          this.goalReached = false;
        if (mark.position === undefined && mark.entity === 0) {
          this.goal.set = false;
        } else {
          this.goal.set = mark.position !== undefined;
          this.goal.entity = mark.entity;
          if (mark.position !== undefined) {
            this.goal.x = mark.position.x;
            this.goal.y = mark.position.y;
            this.goal.z = mark.position.z;
          }
        }
        break;
      default:
        break;
    }
    const at = mark.position;
    this.event({
      step: this.runStep,
      kind: mark.kind,
      value: mark.value,
      x: at?.x ?? player.x,
      y: at?.y ?? player.y,
      z: at?.z ?? player.z,
      note: mark.note,
      game: true,
    });
    if (mark.kind === 'death' || mark.kind === 'restart') this.auto.died(this.runStep, player);
    if (mark.kind === 'restart') this.tracker.resetRun();
  }

  /**
   * Keep an event, tell the listeners, and end a life when it ends one.
   *
   * @param event The event.
   */
  private event(event: PlaytestEvent): void {
    this.recorder?.events.push(event);
    const session = this.sessionEvents;
    session.push({ ...event, step: this.sessionStep });
    if (session.length > SESSION_EVENTS) session.splice(0, session.length - SESSION_EVENTS);
    this.notify({ type: 'event', event });
    // An agent that is stuck explores for a second.
    if (event.kind === 'stuck' && this.mode_ === 'agent') this.explore = this.host?.hz ?? 60;
    if (this.episode !== null && ENDS_LIFE.has(event.kind)) this.endLife(event.kind);
  }

  /** Time a life out. */
  private checkEpisode(): void {
    const episode = this.episode;
    if (episode === null) return;
    if (this.runStep - this.lifeStart >= episode.maxSteps) {
      this.event({
        step: this.runStep,
        kind: 'timeout',
        value: 0,
        x: this.tracker.state.x,
        y: this.tracker.state.y,
        z: this.tracker.state.z,
        note: 'ran out of time',
        game: false,
      });
      this.endLife('timeout');
    }
  }

  /**
   * One life of an agent run is over.
   *
   * @param outcome How it ended.
   */
  private endLife(outcome: string): void {
    const episode = this.episode;
    if (episode === null) return;
    // A death and the respawn after it are one life's end.
    if (this.runStep - this.lifeStart < 30 && episode.outcomes.length > 0) return;
    episode.outcomes.push(outcome);
    this.notify({
      type: 'episode',
      episode: episode.outcomes.length,
      outcome,
      steps: this.runStep - this.lifeStart,
    });
    this.lifeStart = this.runStep;
    episode.left -= 1;
    if (episode.left <= 0) this.stop();
    else this.restartLife();
  }

  /**
   * Start the next life where the run began, or at the last checkpoint the
   * game marked: a player left where it died (in the lava, off the edge, stuck
   * against a wall) would only die there again, or wait out the clock.
   */
  private restartLife(): void {
    const spot = this.checkpoint ?? this.origin;
    if (spot === null || !this.placeAt(spot)) return;
    this.event({
      step: this.runStep,
      kind: 'restarted',
      value: 0,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      note: this.checkpoint === null ? 'at the start' : 'at the last checkpoint',
      game: false,
    });
  }

  /**
   * Put the player at a spot, as our own move: not a respawn to notice, and
   * the agent starts there with nothing held.
   *
   * @param spot Where, facing how.
   * @returns False when the host cannot move the player.
   */
  private placeAt(spot: Spot): boolean {
    const host = this.host;
    const player = this.tracker.state;
    if (host === null || host.placePlayer === undefined || !player.found) return false;
    host.placePlayer(
      player.body,
      { x: spot.x, y: spot.y, z: spot.z },
      { x: spot.qx, y: spot.qy, z: spot.qz, w: spot.qw },
    );
    this.writer.reset();
    this.pilot_.reset();
    this.routeDistance = Number.NaN;
    this.auto.reset();
    this.tracker.resetRun();
    this.placing = spot;
    this.placingSteps = PLACING_STEPS;
    return true;
  }

  /**
   * @param player The player.
   * @returns True when it stands at the goal.
   */
  private nearGoal(player: PlayerState): boolean {
    const goal = this.goal;
    return (
      player.found &&
      Math.hypot(player.x - goal.x, player.z - goal.z) < GOAL_NEAR &&
      Math.abs(player.y - goal.y) < GOAL_RISE
    );
  }

  /**
   * The player got to the goal: say so once, whether or not the game calls it a win.
   *
   * @param player The player.
   */
  private reachedGoal(player: PlayerState): void {
    this.goalReached = true;
    this.event({
      step: this.runStep,
      kind: 'reached-goal',
      value: 0,
      x: player.x,
      y: player.y,
      z: player.z,
      note: 'at the goal the game said',
      game: false,
    });
  }

  /**
   * Wait for a move of ours to show: the host moves the body a step or two later.
   *
   * @param player The player this step.
   */
  private awaitPlacement(player: PlayerState): void {
    const spot = this.placing;
    if (spot === null) return;
    this.placingSteps -= 1;
    const there = player.found && Math.hypot(player.x - spot.x, player.z - spot.z) < 1;
    if (!there && this.placingSteps > 0) return;
    this.placing = null;
    this.auto.reset();
    this.tracker.resetRun();
  }

  /**
   * Notice which bodies move: a moving platform is ground the route does not count on.
   *
   * @param bodies Body rows.
   * @param count Rows.
   * @param player The player's body, which is not one.
   */
  private watchMovers(bodies: ArrayLike<number>, count: number, player: number): void {
    for (let row = 0; row < count; row += 1) {
      const o = row * 15;
      const body = bodies[o] ?? 0;
      if (body === player || body === 0) continue;
      const x = bodies[o + 1] ?? 0;
      const y = bodies[o + 2] ?? 0;
      const z = bodies[o + 3] ?? 0;
      let at = this.bodyAt.get(body);
      if (at === undefined) {
        at = Float32Array.of(x, y, z);
        this.bodyAt.set(body, at);
        continue;
      }
      const step = Math.hypot(x - at[0], y - at[1], z - at[2]);
      // Moving, not teleported (a respawned enemy, a rebuilt level).
      if (step > 0.002 && step < 1) this.movers.add(body);
      at[0] = x;
      at[1] = y;
      at[2] = z;
    }
  }

  /** @returns The hazards whose place is known. */
  private placedHazards(): Hazard[] {
    return this.hazardList.filter((h) => Number.isFinite(h.x) && Number.isFinite(h.z));
  }

  /**
   * Follow the hazards' bodies: where each is now, and which are gone (an enemy stomped).
   *
   * @param bodies Body rows.
   * @param count Rows.
   */
  private followHazards(bodies: ArrayLike<number>, count: number): void {
    const host = this.host;
    if (host === null) return;
    for (let row = 0; row < count; row += 1) {
      const o = row * 15;
      const h = this.hazards.get(host.entityOfBody(bodies[o] ?? 0));
      if (h === undefined || h.placed) continue;
      h.x = bodies[o + 1] ?? h.x;
      h.y = bodies[o + 2] ?? h.y;
      h.z = bodies[o + 3] ?? h.z;
      h.seenAt = this.sessionStep;
      if (!(Math.hypot(h.x - h.plannedX, h.z - h.plannedZ) < HAZARD_MOVED))
        this.hazardsChanged = true;
    }
    // A hazard whose body was seen and is seen no more is gone.
    const list = this.hazardList;
    for (let i = 0; i < list.length; i += 1) {
      const h = list[i];
      if (!h.placed && Number.isFinite(h.seenAt) && this.sessionStep - h.seenAt > HAZARD_GONE) {
        this.hazards.delete(h.entity);
        this.hazardsChanged = true;
      }
    }
    if (this.hazards.size !== list.length) this.hazardList = [...this.hazards.values()];
  }

  /**
   * Metres to the nearest hazard in the player's way ahead, for the route pilot.
   *
   * @returns Metres from the player to the hazard's edge, or Infinity.
   */
  private hazardAhead(): number {
    const player = this.tracker.state;
    const { fx, fz } = this.heading;
    let nearest = Number.POSITIVE_INFINITY;
    const list = this.hazardList;
    for (let i = 0; i < list.length; i += 1) {
      const h = list[i];
      if (!Number.isFinite(h.x)) continue;
      const dx = h.x - player.x;
      const dz = h.z - player.z;
      const ahead = dx * fx + dz * fz;
      const aside = Math.abs(dx * -fz + dz * fx);
      if (ahead <= 0 || aside > h.radius + HAZARD_PAD || Math.abs(h.y - player.y) > 2) continue;
      nearest = Math.min(nearest, ahead - h.radius);
    }
    return nearest;
  }

  /**
   * Follow a goal entity's body, when it has one.
   *
   * @param bodies Body rows.
   * @param count Rows.
   */
  private followGoal(bodies: ArrayLike<number>, count: number): void {
    const host = this.host;
    if (host === null) return;
    for (let row = 0; row < count; row += 1) {
      const o = row * 15;
      if (host.entityOfBody(bodies[o] ?? 0) !== this.goal.entity) continue;
      this.goal.x = bodies[o + 1] ?? 0;
      this.goal.y = bodies[o + 2] ?? 0;
      this.goal.z = bodies[o + 3] ?? 0;
      this.goal.set = true;
      return;
    }
  }

  /**
   * How wide the gap straight ahead looks, from the last observation's height map.
   *
   * @returns Metres; 0 when there is none, Infinity when the ground never comes back.
   */
  private gapAhead(): number {
    let start = -1;
    for (let row = 0; row < HEIGHT_ROWS; row += 1) {
      if (HEIGHT_FIRST_ROW + row * HEIGHT_SPACING <= 0) continue;
      const gap = this.observer.dropAhead(row) > 1;
      if (gap && start < 0) start = row;
      if (!gap && start >= 0) return (row - start) * HEIGHT_SPACING;
    }
    return start < 0 ? 0 : Number.POSITIVE_INFINITY;
  }

  /**
   * Keep the route up to date and find the next waypoint: scan the level at
   * the run's first footing (and again when the goal moves), plan again when
   * the player shows a longer jump.
   *
   * @param player The player.
   */
  private followRoute(player: PlayerState): void {
    const world = this.host?.physics ?? null;
    const origin = this.origin;
    const goal = this.goal;
    if (world === null || origin === null || !goal.set || !player.found) {
      this.waypoint.set = false;
      return;
    }
    const map = this.levelMap;
    const reach = this.reach();
    // A new goal (the next level): scan a moment later, once the game has built it and put the player there.
    const moved =
      this.mapped &&
      Math.hypot(
        goal.x - this.mappedGoal.x,
        goal.y - this.mappedGoal.y,
        goal.z - this.mappedGoal.z,
      ) > GOAL_MOVED;
    if (moved) {
      this.goalMovedAt = this.sessionStep;
      this.mappedGoal.x = goal.x;
      this.mappedGoal.y = goal.y;
      this.mappedGoal.z = goal.z;
      this.scanDue = this.runStep + RESCAN_DELAY;
      this.newLevel = true;
      this.waypoint.set = false;
    }
    if (!this.mapped && this.scanDue < 0) this.scanDue = this.runStep;
    // No route yet (the level may still be being built): look again now and then.
    if (
      this.mapped &&
      this.route.goal < 0 &&
      this.scanDue < 0 &&
      this.runStep - this.lastScan > RESCAN_EVERY
    )
      this.scanDue = this.runStep;
    if (this.scanDue >= 0 && this.runStep >= this.scanDue) {
      // On a new level the run goes on from where the player now stands.
      if (this.newLevel && player.grounded) this.origin = spotOf(player, this.heading);
      const from = this.origin ?? origin;
      const feet = this.observer.footOffset;
      const floor = Math.min(from.y, goal.y, this.lowestStood) - feet - FLOOR_BELOW;
      map.scan(world, from, goal, floor, player.body, player.y - feet, player, (body) =>
        this.movers.has(body),
      );
      this.mapped = true;
      this.newLevel = false;
      this.scanDue = -1;
      this.lastScan = this.runStep;
      this.mappedGoal.x = goal.x;
      this.mappedGoal.y = goal.y;
      this.mappedGoal.z = goal.z;
      this.planRoute(reach, from);
    } else if (!this.mapped) {
      this.waypoint.set = false;
      return;
    } else if (
      reach.carry > this.route.reach.carry + 0.25 ||
      reach.rise > this.route.reach.rise + 0.2 ||
      (this.hazardsChanged && this.sessionStep - this.hazardsPlanned >= HAZARD_REPLAN)
    ) {
      this.planRoute(reach, this.origin ?? origin);
    }
    if (player.grounded || !this.waypoint.set) {
      this.route.waypoint(map, player.x, player.z, this.waypoint);
      const distance = this.route.distanceAt(map, player.x, player.z);
      this.routeDistance = Number.isFinite(distance) ? distance : Number.NaN;
    }
  }

  /**
   * Plan the route, and say so when the run's start cannot reach the goal.
   *
   * @param reach The player's reach.
   * @param from Where the run began.
   */
  private planRoute(reach: Reach, from: Start): void {
    const map = this.levelMap;
    const goal = this.goal;
    // The hazards the game said, where they are now; on a new level, those of the old one that were not said again are gone.
    for (const h of this.hazardList)
      if (
        h.saidAt < this.goalMovedAt - HAZARD_SAY_AGAIN &&
        this.sessionStep - h.seenAt > HAZARD_GONE
      )
        this.hazards.delete(h.entity);
    this.hazardList = [...this.hazards.values()];
    map.markHazards(this.placedHazards(), HAZARD_PAD);
    for (const h of this.hazardList) {
      h.plannedX = h.x;
      h.plannedZ = h.z;
    }
    this.hazardsChanged = false;
    this.hazardsPlanned = this.sessionStep;
    this.reachable = false;
    if (!this.route.build(map, goal.x, goal.z, reach)) return;
    this.reachable = Number.isFinite(this.route.distanceAt(map, from.x, from.z));
    if (this.reachable) return;
    const gap = this.route.gapFrom(map, from.x, from.z);
    if (gap === null) return;
    const up = gap.rise > 0.3 ? ` and ${gap.rise.toFixed(1)} m up` : '';
    this.event({
      step: this.runStep,
      kind: 'no-route',
      value: gap.gap,
      x: gap.x,
      y: gap.y,
      z: gap.z,
      note: `with jumps of ${reach.carry.toFixed(1)} m across and ${reach.rise.toFixed(1)} m up, the nearest ground the goal can be reached from is ${gap.gap.toFixed(1)} m away${up}`,
      game: false,
    });
  }

  /** @returns How far and high the player has shown it jumps, never less than the floor. */
  private reach(): Reach {
    const m = this.moves.movement;
    if (this.moves.known) {
      // From the player's own movement: the farthest a jump carries at each height, at the fastest it moved,
      // with a margin for air control and a less than perfect take-off.
      const speed = Math.max(m.runSpeed, m.walkSpeed);
      const carryAt = (rise: number): number =>
        carry(rise, speed, m.jumpSpeed, m.gravity) * JUMP_SAFETY;
      return {
        carry: carryAt(-FLOOR_BELOW),
        rise: apex(m.jumpSpeed, m.gravity) * JUMP_SAFETY,
        carryAt,
      };
    }
    return {
      carry: Math.max(REACH_FLOOR.carry, this.auto.longestCarry + 0.3),
      rise: Math.max(REACH_FLOOR.rise, this.auto.highestRise + 0.2),
    };
  }

  /** Keep this step's route distance with the run. */
  private keepTrail(): void {
    if (this.trailLength >= this.trail.length) {
      const grown = new Float32Array(this.trail.length * 2);
      grown.set(this.trail);
      this.trail = grown;
    }
    this.trail[this.trailLength] = this.routeDistance;
    this.trailLength += 1;
  }

  /** @returns What the agent learns from by default: this session's people's runs, else the route pilot's. */
  private teachers(): Trace[] {
    const human = this.kept.filter((t) => t.header.kind === 'human');
    return human.length > 0 ? human : this.kept.filter((t) => t.header.kind === 'pilot');
  }

  /** A goal the game said before the run began is in the run too. */
  private noteGoal(): void {
    const goal = this.goal;
    if (this.recorder === null || !goal.set) return;
    this.recorder.events.push({
      step: 0,
      kind: 'goal',
      value: 0,
      x: goal.x,
      y: goal.y,
      z: goal.z,
      note: 'said before the run',
      game: true,
    });
  }

  /**
   * @param kind Who is playing.
   * @param meta What this trace adds.
   * @returns A recorder for a new run.
   */
  private newRecorder(kind: TraceKind, meta: Record<string, string>): TraceRecorder {
    this.runStep = 0;
    this.lifeStart = 0;
    this.origin = this.nextOrigin;
    this.nextOrigin = null;
    this.goalReached = false;
    this.checkpoint = null;
    this.mapped = false;
    this.scanDue = -1;
    this.lastScan = Number.NEGATIVE_INFINITY;
    this.newLevel = false;
    this.waypoint.set = false;
    this.routeDistance = Number.NaN;
    this.trailLength = 0;
    this.auto.reset();
    this.tracker.resetRun();
    return new TraceRecorder(
      kind,
      { ...this.meta, ...meta },
      this.host?.seed ?? 0,
      this.host?.hz ?? 60,
    );
  }

  /** @returns The finished recording, kept; null when none was going on. */
  private finishRecording(): Trace | null {
    const recorder = this.recorder;
    if (recorder === null) return null;
    this.recorder = null;
    const trace = recorder.finish();
    if (trace.header.steps > 0 && this.keepRuns) this.kept.push(trace);
    return trace;
  }

  /**
   * @param mode The new mode.
   */
  private setMode(mode: PlaytestMode): void {
    this.mode_ = mode;
    this.notify({ type: 'mode', mode });
  }

  /**
   * @param notice What to tell the listeners.
   */
  private notify(notice: PlaytestNotice): void {
    for (const listener of this.listeners) {
      try {
        listener(notice);
      } catch (error) {
        console.error('playtest: a listener threw', error);
      }
    }
  }
}

/**
 * @param player The player's body this step.
 * @param heading The heading this step.
 * @returns Where it is, how it faces and the heading, kept.
 */
function spotOf(player: PlayerState, heading: Heading): Spot {
  return {
    set: true,
    x: player.x,
    y: player.y,
    z: player.z,
    fx: heading.fx,
    fz: heading.fz,
    qx: player.qx,
    qy: player.qy,
    qz: player.qz,
    qw: player.qw,
  };
}

/**
 * Make a playtest controller. The page's host loop makes one for itself;
 * make your own only to hand it to `createHostLoop({ playtest })`.
 *
 * @param meta What every trace says about the game.
 * @returns The controller.
 * @example
 * ```ts
 * import { createPlaytest } from 'gameable/host';
 *
 * const playtest = createPlaytest({ game: 'stomp-to-the-top' });
 * playtest.on((notice) => {
 *   if (notice.type === 'event') console.log(notice.event.kind, notice.event.note);
 * });
 * ```
 */
export function createPlaytest(meta: Record<string, string> = {}): PlaytestController {
  return new PlaytestController(meta);
}
