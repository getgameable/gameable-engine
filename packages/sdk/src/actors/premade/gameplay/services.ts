import { getMaxEntities } from '../../../ecs';
import type { GameContext } from '../../../defineGame';
import { createDamage, type Damage } from '../../../gameplay/damage';
import type { Inventory } from '../../../gameplay/inventory';
import { registerActorPart } from '../../state';
import { activeRuntime } from '../../../runtime';

interface Services {
  damage: Damage;
  inventory?: Inventory;
  scores: number[];
  checkpoints: Partial<
    Record<
      number,
      { position: { x: number; y: number; z: number }; yaw: number; order: number; active: boolean }
    >
  >;
}
const worlds = new WeakMap<object, Services>();
/**
 * Configure shared actor services in init. Inventory owner indices are player seats (solo = 0).
 * Parts and scores are automatically included in actor snapshots. Call again from each game init.
 *
 * @param ctx Current guest context.
 * @param options Component or service configuration.
 * @param options.inventory Shared inventory whose owners are player seats.
 * @param options.damage Shared gameplay health bookkeeping.
 * @example configureGameplayActors(ctx, { inventory: createInventory({owners: 2, slots: 8, items: [{id: 'key'}]}) });
 */
export function configureGameplayActors(
  ctx: Pick<GameContext, 'world'>,
  options: { inventory?: Inventory; damage?: Damage } = {},
): void {
  const existing = worlds.get(ctx.world);
  if (existing) {
    existing.damage = options.damage ?? existing.damage;
    existing.inventory = options.inventory ?? existing.inventory;
    existing.damage.reset();
    existing.inventory?.reset();
    existing.scores.fill(0);
    for (const point of Object.values(existing.checkpoints))
      if (point) {
        point.active = false;
        point.order = -Number.MAX_VALUE;
      }
    return;
  }
  const state: Services = {
    damage: options.damage ?? createDamage(),
    inventory: options.inventory,
    scores: new Array<number>(activeRuntime().net.maxPlayers + 1).fill(0),
    checkpoints: Object.fromEntries(
      Array.from({ length: getMaxEntities() }, (_, e) => [
        e,
        { position: { x: 0, y: 0, z: 0 }, yaw: 0, order: -Number.MAX_VALUE, active: false },
      ]),
    ),
  };
  state.damage.reset();
  state.inventory?.reset();
  worlds.set(ctx.world, state);
  registerActorPart('gameplay-actors', {
    reset() {
      state.damage.reset();
      state.inventory?.reset();
      state.scores.fill(0);
      for (const point of Object.values(state.checkpoints)) {
        if (point) {
          point.active = false;
          point.order = -Number.MAX_VALUE;
        }
      }
    },
    snapshot() {
      return {
        damage: state.damage.snapshot(),
        inventory: state.inventory?.snapshot(),
        scores: state.scores,
        checkpoints: state.checkpoints,
      };
    },
    restore(value) {
      const saved = value as {
        damage: unknown;
        inventory?: unknown;
        scores: number[];
        checkpoints: Services['checkpoints'];
      };
      state.damage.restore(saved.damage);
      if (state.inventory && saved.inventory !== undefined)
        state.inventory.restore(saved.inventory);
      state.scores = [...saved.scores];
      state.checkpoints = saved.checkpoints;
    },
  });
}
/**
 * Resolve guest-local configured services.
 *
 * @param ctx Current guest context.
 * @returns Guest-local gameplay bookkeeping.
 * @example services(ctx).damage.heal(ctx, ctx.player, 10);
 */
export function services(ctx: Pick<GameContext, 'world'>): Services {
  let result = worlds.get(ctx.world);
  if (!result) {
    configureGameplayActors(ctx);
    result = worlds.get(ctx.world);
  }
  if (!result) throw new Error('Gameplay services unavailable');
  return result;
}
/**
 * Per-player score counter; owner is a seat index, never an entity id.
 *
 * @example console.log(score.get(0));
 */
export const score = {
  get(seat: number): number {
    return worlds.get(activeRuntime().world)?.scores[seat] ?? 0;
  },
  add(seat: number, amount: number): void {
    const s = worlds.get(activeRuntime().world);
    if (!s) throw new Error('Configure gameplay actors before adding score');
    if (!Number.isInteger(seat) || seat < 0 || seat >= s.scores.length || !Number.isFinite(amount))
      throw new Error('Invalid score seat or amount');
    s.scores[seat] += amount;
  },
};
/**
 * Resolve an overlapping entity to its player seat, or -1.
 *
 * @param ctx Current guest context.
 * @param entity Player entity id.
 * @returns The seat index, or -1 for a non-player.
 * @example const seat = seatOf(ctx, ctx.player);
 */
export function seatOf(ctx: GameContext, entity: number): number {
  if (entity !== 0 && entity === ctx.player) return 0;
  for (let i = 0; i < ctx.players.list.length; i++)
    if (ctx.players.list[i].entity === entity) return ctx.players.list[i].id;
  return -1;
}
