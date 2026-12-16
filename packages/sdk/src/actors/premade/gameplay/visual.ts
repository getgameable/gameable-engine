import { assetId } from '../../../assets';
import { activeRuntime } from '../../../runtime';
import { Renderable, addComponent } from '../../../ecs';
import type { ActorHandle } from '../../types';
import type { GameContext } from '../../../defineGame';

/**
 * Attach an optional manifest mesh to the root, keeping ECS and commands consistent.
 *
 * @param self Actor instance.
 * @param ctx Current guest context.
 * @param asset Manifest asset id.
 * @example actorAsset(actor, ctx, 'coin');
 */
export function actorAsset(self: ActorHandle, ctx: GameContext, asset: string): void {
  if (!asset) return;
  addComponent(ctx.world, self.entity, Renderable);
  self.state.assetHandle = assetId(asset);
  Renderable.asset[self.entity] = self.state.assetHandle as number;
  activeRuntime().commands.setAsset(self.entity, Renderable.asset[self.entity]);
}
/**
 * Hide or reveal an actor mesh without changing its sensor or identity.
 *
 * @param self Actor instance.
 * @param visible Whether to attach the saved mesh.
 * @example showActor(actor, false);
 */
export function showActor(self: ActorHandle, visible: boolean): void {
  Renderable.asset[self.entity] = visible
    ? ((self.state.assetHandle as number | undefined) ?? 0)
    : 0;
  activeRuntime().commands.setAsset(self.entity, Renderable.asset[self.entity]);
}
