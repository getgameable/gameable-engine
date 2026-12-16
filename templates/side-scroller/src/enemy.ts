import {
  Transform,
  CharacterPawn,
  addMovementInput,
  defineActor,
  destroyActor,
  launchCharacter,
  movementOf,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import { round } from './state';
import { hurt } from './rules';
const direction = { x: 1, y: 0, z: 0 };
const bounce = { x: 0, y: 6, z: 0 };
type SentryProps = NonNullable<typeof CharacterPawn.spec.props> & { minX: number; maxX: number };

/** Walking sentry derived from the engine character pawn.
 * @example spawnActor(ctx, Sentry, { props: { minX: 12, maxX: 16 } });
 */
export const Sentry = defineActor<SentryProps>('Sentry', {
  ...CharacterPawn.spec,
  props: {
    ...CharacterPawn.spec.props!,
    character: 'char.guide',
    maxWalkSpeed: 1.3,
    minX: 12,
    maxX: 16,
  },
  construct(self, ctx) {
    CharacterPawn.spec.construct?.(self, ctx);
    self.state.direction = 1;
  },
  tick(self, ctx) {
    CharacterPawn.spec.tick?.(self, ctx);
    if (!ctx.started || round.won || round.lives <= 0) return;
    const x = self.position.x;
    if (x >= self.props.maxX) self.state.direction = -1;
    if (x <= self.props.minX) self.state.direction = 1;
    direction.x = self.state.direction as number;
    addMovementInput(self.entity, direction);
    touchSentry(self, ctx);
  },
});
/** Resolve top stomps and harmful side contact.
 * @example touchSentry(enemy, ctx);
 */
export function touchSentry(self: ActorHandle, ctx: GameContext): void {
  const hero = Transform,
    e = ctx.player;
  if (
    !e ||
    Math.abs(hero.x[e] - self.position.x) > 0.7 ||
    Math.abs(hero.z[e] - self.position.z) > 0.7
  )
    return;
  const dy = hero.y[e] - self.position.y;
  if (Math.abs(dy) > 1.8) return;
  const v = movementOf(e)?.velocity;
  if (dy > 1 && v && v.y < -0.2) {
    destroyActor(ctx, self);
    launchCharacter(e, bounce, false, true);
    round.jumps = 1;
  } else if (Math.abs(dy) < 1.3) hurt(ctx);
}
