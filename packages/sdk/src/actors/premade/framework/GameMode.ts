import type { GameContext } from '../../../defineGame';
import { scene } from '../../components';
import { defineActor, actorClass, markPremadeActor } from '../../registry';
import { destroyActor } from '../../lifecycle';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import type { ActorClass, ActorHandle, ActorSpec } from '../../types';
import { gameMode, hooksByClass, modeData, type ModeData } from './data';
import { initializeMatchSummary } from './hud';
import { logout } from './login';
import { seatOf } from '../../framework/possession';
import { assignTeam } from './rules';
import { stepGameMode } from './step';
import './GameState';
import './PlayerController';
import './PlayerState';
import type { GameModeHooks, GameModeProps } from './types';

const defaults: GameModeProps = {
  phases: [],
  rounds: 1,
  roundsToWin: 0,
  teams: [],
  autoAssign: 'none',
  friendlyFire: false,
  allowLateJoin: true,
  lastTeamStanding: false,
  tieBreak: 'draw',
  minPlayers: 1,
  startDelay: 0,
  matchTime: 0,
  scoreToWin: 0,
  killScore: 1,
  respawnDelay: 3,
  restartAfter: 0,
  playerControllerClass: 'PlayerController',
  playerStateClass: 'PlayerState',
  gameStateClass: 'GameState',
};
const propsMeta = {
  phases: {
    description:
      'Ordered phases repeated each round; zero/null duration waits for endPhase. Optional respawn overrides the phase death policy.',
    type: 'array' as const,
    items: {
      description: 'Phase name, duration in seconds and optional respawn flag.',
      type: 'object' as const,
    },
  },
  rounds: { description: 'Maximum rounds per match.', type: 'number' as const, min: 1 },
  roundsToWin: {
    description: 'Round victories needed to win early; zero disables.',
    type: 'number' as const,
    min: 0,
  },
  teams: {
    description: 'Teams in id order, starting at one; zero means unassigned.',
    type: 'array' as const,
    items: { description: 'Team name and positive maximum size.', type: 'object' as const },
  },
  autoAssign: {
    description: 'Assign joining players to the smallest available team, ties in definition order.',
    type: 'enum' as const,
    values: ['balanced', 'none'],
  },
  friendlyFire: {
    description: 'Whether damage code should allow damage between teammates.',
    type: 'boolean' as const,
  },
  allowLateJoin: {
    description: 'Allow new seats after the match starts.',
    type: 'boolean' as const,
  },
  lastTeamStanding: {
    description:
      'End a round when only one of at least two teams remains alive; use with respawn disabled.',
    type: 'boolean' as const,
  },
  tieBreak: {
    description: 'Finish tied rounds as draws or wait for a unique score leader.',
    type: 'enum' as const,
    values: ['draw', 'suddenDeath'],
  },
  minPlayers: {
    description: 'Logged-in seats required to start.',
    type: 'number' as const,
    min: 0,
    unit: 'players',
  },
  startDelay: {
    description: 'Continuous readiness time before starting.',
    type: 'number' as const,
    min: 0,
    unit: 'seconds',
  },
  matchTime: {
    description: 'Match duration; zero disables the time limit.',
    type: 'number' as const,
    min: 0,
    unit: 'seconds',
  },
  scoreToWin: {
    description: 'Winning score; zero disables the score limit.',
    type: 'number' as const,
    min: 0,
    unit: 'points',
  },
  killScore: {
    description: 'Points awarded for killing another player.',
    type: 'number' as const,
    unit: 'points',
  },
  respawnDelay: {
    description: 'Death-to-respawn delay; negative disables respawn.',
    type: 'number' as const,
    unit: 'seconds',
  },
  restartAfter: {
    description: 'Post-match delay; zero leaves the match ended.',
    type: 'number' as const,
    min: 0,
    unit: 'seconds',
  },
  playerControllerClass: {
    description: 'Registered controller class spawned at login.',
    type: 'string' as const,
  },
  playerStateClass: {
    description: 'Registered player statistics class spawned at login.',
    type: 'string' as const,
  },
  gameStateClass: {
    description: 'Registered match state class spawned with the mode.',
    type: 'string' as const,
  },
};

/**
 * Define match rules without replacing the framework state machine.
 *
 * @param name
 * @param spec
 * @example const Duel = defineGameMode('Duel', { ...GameMode.spec, props: { ...GameMode.spec.props!, minPlayers: 2 } });
 */
export function defineGameMode<P extends object>(
  name: string,
  spec: Omit<ActorSpec<GameModeProps & P>, 'components'> &
    Partial<Pick<ActorSpec<GameModeProps & P>, 'components'>> &
    GameModeHooks<GameModeProps & P>,
): ActorClass<GameModeProps & P> {
  const cls = defineActor(name, {
    ...spec,
    props: { ...defaults, ...spec.props } as GameModeProps & P,
    propsMeta: { ...propsMeta, ...spec.propsMeta },
    events: [
      {
        name: 'onPhaseStarted',
        description: 'Phase begins; borrowed payload contains phase, round and winner.',
      },
      { name: 'onPhaseEnded', description: 'Phase ends before the next begins.' },
      { name: 'onRoundStarted', description: 'Round begins before its first phase.' },
      {
        name: 'onRoundEnded',
        description: 'Round finishes with winner (team id or seat), null for draw.',
      },
      {
        name: 'onMatchEnded',
        description: 'Match finishes with winner (team id or seat), null for draw.',
      },
      ...(spec.events ?? []).filter(
        (event) =>
          ![
            'onPhaseStarted',
            'onPhaseEnded',
            'onRoundStarted',
            'onRoundEnded',
            'onMatchEnded',
          ].includes(event.name),
      ),
    ],
    components: {
      // A derived mode that declares no components gets the base's plain root.
      ...(spec.components ?? { root: scene() }),
      frameworkMatch: {
        kind: 'scene',
        create(self, ctx) {
          initialize(self as ActorHandle<GameModeProps>, ctx);
        },
        step(self, ctx) {
          stepGameMode(self as ActorHandle<GameModeProps>, ctx);
        },
        destroy(self, ctx) {
          if (!self.state.frameworkMode) return;
          const mode = self as ActorHandle<GameModeProps>,
            data = modeData(mode);
          while (data.seats.length) logout(mode, ctx, data.seats.length - 1);
          const state = actors.of(data.gameState);
          if (state) destroyActor(ctx, state);
        },
      },
    },
    restoreState(self) {
      initializeMatchSummary(self);
      spec.restoreState?.(self);
    },
  });
  hooksByClass.set(cls, {
    ...spec,
    onPostLogin(self, controller, ctx) {
      assignTeam(ctx, seatOf(controller));
      spec.onPostLogin?.(self as ActorHandle<GameModeProps & P>, controller, ctx);
    },
  });
  return cls;
}

/**
 * Enforce one mode and spawn its mirror before user construct runs.
 *
 * @param self Mode being spawned.
 * @param ctx Current context.
 */
function initialize(self: ActorHandle<GameModeProps>, ctx: GameContext): void {
  if (gameMode()) {
    destroyActor(ctx, self);
    throw new Error('Only one live GameMode is allowed');
  }
  const cls = actorClass(self.props.gameStateClass);
  if (!cls) {
    destroyActor(ctx, self);
    throw new Error('Unknown GameMode gameStateClass');
  }
  const data: ModeData = {
    phaseIndex: -1,
    phaseSteps: 0,
    phaseDt: 0,
    round: 0,
    suddenDeath: false,
    roundClosed: false,
    teamScoreStarts: new Array<number>(self.props.teams.length + 1).fill(0),
    teamScores: new Array<number>(self.props.teams.length + 1).fill(0),
    teamPresent: new Array<boolean>(self.props.teams.length + 1).fill(false),
    teamWins: new Array<number>(self.props.teams.length + 1).fill(0),
    event: { phase: '', round: 0, winner: null },
    gameState: 0,
    state: 'waitingToStart',
    elapsed: 0,
    ready: 0,
    post: 0,
    winners: [],
    seats: [],
  };
  self.state.frameworkMode = data;
  initializeMatchSummary(self);
  const state = spawnActor(ctx, cls, {
    position: self.position,
    owner: self,
    props: {
      matchState: data.state,
      elapsed: 0,
      remaining: Math.max(0, self.props.matchTime),
      winners: data.winners,
    },
  });
  data.gameState = state.entity;
}

/**
 * Authority match rules, login, scoring and respawning for existing player bodies.
 *
 * @example spawnActor(ctx, GameMode, { position, props: { matchTime: 120 } });
 */
export const GameMode: ActorClass<GameModeProps> = defineGameMode('GameMode', {
  description: 'Authority match rules, player login, death scoring and respawning.',
  category: 'Framework',

  components: { root: scene() },
  props: defaults,
});
markPremadeActor(GameMode);
