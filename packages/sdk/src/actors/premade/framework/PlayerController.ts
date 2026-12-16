import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
import { inputFor, pawnOf, type PawnInput } from '../../framework/possession';
import type { ActorClass, ActorHandle, ActorSpec } from '../../types';
import type { GameContext } from '../../../defineGame';

/**
 * Define a seated controller whose playerTick survives ordinary actor hook overrides.
 *
 * @param name
 * @param spec
 * @example const Controller = definePlayerController('MyController', { components: { root: scene() }, playerTick(self, input, ctx) {} });
 */
export function definePlayerController<P extends object>(
  name: string,
  spec: Omit<ActorSpec<P>, 'components'> &
    Partial<Pick<ActorSpec<P>, 'components'>> & {
      playerTick?(self: ActorHandle<P>, input: PawnInput, ctx: GameContext): void;
    },
): ActorClass<P> {
  return defineActor(name, {
    ...spec,
    components: {
      // A derived controller that declares no components gets a plain root.
      ...(spec.components ?? { root: scene() }),
      frameworkPlayerTick: {
        kind: 'scene',
        step(self, ctx) {
          const input = inputFor(ctx, pawnOf(self));
          if (input) spec.playerTick?.(self as ActorHandle<P>, input, ctx);
        },
      },
    },
  });
}

/**
 * A seated controller for an existing player body.
 *
 * @example const controller = playerControllerOf(0);
 */
export const PlayerController: ActorClass = definePlayerController('PlayerController', {
  description: 'Player controller possessing the body provided by definition.player.',
  category: 'Framework',

  components: { root: scene() },
  props: {},
  propsMeta: {},
});
markPremadeActor(PlayerController);
