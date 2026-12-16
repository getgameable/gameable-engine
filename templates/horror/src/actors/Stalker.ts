import {
  actors,
  CharacterActor,
  defineActor,
  defineAIController,
  moveTo,
  moveStatus,
  pawnOf,
  scene,
  senses,
  stopMovement,
  Transform,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import { survival } from '../state';

/** The single stalker uses the player's castable character asset. */
export const StalkerPawn = defineActor('StalkerPawn', {
  ...CharacterActor.spec,
  props: { ...CharacterActor.spec.props, character: 'char.enemy' },
});
const patrolNames = ['patrol0', 'patrol1', 'patrol2', 'patrol3'];
interface Hunt {
  memory: number;
  patrol: number;
  hunting: boolean;
  target: { x: number; y: number; z: number };
}
function remember(self: ActorHandle, x: number, y: number, z: number, ctx: GameContext): void {
  const s = self.state.hunt as Hunt;
  s.memory = 6;
  s.target.x = x;
  s.target.y = y;
  s.target.z = z;
  actors.named('huntTarget')?.setPosition(ctx, s.target);
}
function observe(self: ActorHandle, player: number, ctx: GameContext): void {
  if (!ctx.started || survival.outcome) return;
  remember(self, Transform.x[player], Transform.y[player], Transform.z[player], ctx);
}
/** Navigation and last-known-position hunting; senses live on the possessed pawn. */
export const StalkerBrain = defineAIController('StalkerBrain', {
  props: { possessOnSpawn: 'stalker', moveSpeed: 2.4, acceptanceRadius: 0.35, turnRate: 360 },
  components: { root: scene() },
  construct(self) {
    self.state.hunt = {
      memory: 0,
      patrol: 0,
      hunting: false,
      target: { x: 0, y: 0, z: 0 },
    } satisfies Hunt;
  },
  tick(self, ctx) {
    if (!ctx.started || survival.outcome) {
      stopMovement(ctx, self);
      return;
    }
    const s = self.state.hunt as Hunt;
    s.memory = Math.max(0, s.memory - ctx.dt);
    const pawn = actors.of(pawnOf(self));
    if (!pawn) return;
    if (s.memory > 0) {
      // Follow the last-known marker without aborting movement every frame.
      const target = actors.named('huntTarget');
      if (target && (!s.hunting || moveStatus(self) === 'idle')) moveTo(ctx, self, target);
      s.hunting = true;
    } else {
      s.hunting = false;
      if (moveStatus(self) === 'idle') {
        const point = actors.named(patrolNames[s.patrol]);
        s.patrol = (s.patrol + 1) % 4;
        if (point) moveTo(ctx, self, point);
      }
    }
    if (
      Math.hypot(
        pawn.position.x - Transform.x[ctx.player],
        pawn.position.z - Transform.z[ctx.player],
      ) < 0.85
    )
      survival.outcome = 'CAUGHT';
  },
});
// Derive the pawn once so the sensing origin follows AI navigation and facing.
export const SensingStalker = defineActor('SensingStalker', {
  ...StalkerPawn.spec,
  components: {
    ...StalkerPawn.spec.components,
    senses: senses({
      sightRadius: 9,
      peripheralAngle: 50,
      hearingThreshold: 11,
      losHearingThreshold: 14,
      interval: 0,
      onSeePawn(_self, player, ctx) {
        const brain = actors.named('stalkerBrain');
        if (brain) observe(brain, player, ctx);
      },
      onHearNoise(_self, instigator, location, _loudness, ctx) {
        const brain = actors.named('stalkerBrain');
        if (brain && ctx.started && !survival.outcome && instigator === ctx.player)
          remember(brain, location.x, location.y, location.z, ctx);
      },
    }),
  },
});
