import { activeRuntime } from '../../../runtime';
import { defineActor, markPremadeActor } from '../../registry';
import { sphere } from '../../components';
import { rotatingMovement } from './movement/rotatingMovement';
import { score, seatOf, services } from './services';
import { actorAsset, showActor } from './visual';
import type { ActorHandle, ActorOther } from '../../types';
import type { GameContext } from '../../../defineGame';
import { Transform } from '../../../ecs';

/**
 * JSON pickup reward; inventory owners are player seats, with seat 0 in solo.
 *
 * @example const reward: PickupGive = { item: 'key', count: 1 };
 */
export type PickupGive =
  { heal: number } | { item: string; count: number } | { score: number } | 'custom';
/**
 * Pickup tuning in level data.
 *
 * @example const props: PickupProps = { give: {heal: 25}, respawnSeconds: 10, spin: 90, bob: 0.1, asset: '' };
 */
export interface PickupProps {
  give: PickupGive;
  respawnSeconds: number;
  spin: number;
  bob: number;
  asset: string;
}
interface State {
  home: { x: number; y: number; z: number };
  cooldown: number;
  phase: number;
}
const position = { x: 0, y: 0, z: 0 };
const spinOptions = { degreesPerSecond: [0, 0, 0] as [number, number, number] };
const spin = rotatingMovement((self) => {
  spinOptions.degreesPerSecond[1] = (self as ActorHandle<PickupProps>).props.spin;
  return spinOptions;
});
/**
 * Collect a player reward, keeping full-health pickups available.
 *
 * @param self Actor instance.
 * @param other Overlap participant.
 * @param ctx Current guest context.
 */
function collect(self: ActorHandle<PickupProps>, other: ActorOther, ctx: GameContext): void {
  const who = typeof other === 'number' ? other : other.entity,
    seat = seatOf(ctx, who),
    s = self.state.pickup as State;
  if (seat < 0 || s.cooldown !== 0) return;
  const reward = self.props.give,
    shared = services(ctx);
  if (reward !== 'custom') {
    if ('heal' in reward && shared.damage.heal(ctx, who, reward.heal) <= 0) return;
    if ('item' in reward) {
      if (!shared.inventory)
        throw new Error(
          'Item pickup requires configureGameplayActors inventory; owners are player seats',
        );
      // Preserve the pickup when the entire reward cannot fit.
      const overflow = shared.inventory.add(seat, reward.item, reward.count);
      if (overflow > 0) {
        shared.inventory.remove(seat, reward.item, reward.count - overflow);
        return;
      }
    }
    if ('score' in reward) score.add(seat, reward.score);
  }
  self.class.spec.onPickedUp?.(self, who, ctx);
  s.cooldown =
    self.props.respawnSeconds > 0
      ? Math.max(1, Math.round(self.props.respawnSeconds / ctx.dt))
      : -1;
  showActor(self, false);
}
/**
 * Player reward volume with optional spinning/bobbing mesh. Customize by spreading its spec and overriding onPickedUp.
 *
 * The ECS marker is exported separately as {@link Pickup}.
 *
 * @example spawnActor(ctx, PickupActor, { position: {x: 0,y: 1,z: 0}, props: {give: {score: 10}} });
 */
export const PickupActor = defineActor<PickupProps>('Pickup', {
  description: 'Player reward with optional spinning and bobbing mesh.',
  category: 'Gameplay',

  propsMeta: {
    give: {
      description: 'Reward; item rewards require a shared inventory.',
      oneOf: [
        {
          description: 'Healing reward.',
          type: 'object',
          fields: {
            heal: { description: 'Health restored.', type: 'number', unit: 'health points' },
          },
        },
        {
          description: 'Inventory reward.',
          type: 'object',
          fields: {
            item: { description: 'Inventory item id.', type: 'string' },
            count: { description: 'Number of items.', type: 'number', unit: 'items' },
          },
        },
        {
          description: 'Score reward.',
          type: 'object',
          fields: {
            score: { description: 'Score added.', type: 'number', unit: 'points' },
          },
        },
        { description: 'Invoke onPickedUp for a custom reward.', type: 'enum', values: ['custom'] },
      ],
    },
    respawnSeconds: {
      description: 'Delay before becoming collectible again; zero or negative means never.',
      unit: 'seconds',
    },
    spin: {
      description: 'Rotation about +Y, degrees/second.',
      unit: 'degrees/second',
    },
    bob: {
      description: 'Vertical amplitude in metres; one cycle per second.',
      unit: 'metres',
      min: 0,
    },
    asset: {
      description: 'Manifest mesh id; empty means no mesh.',
    },
  },
  events: [
    { name: 'onPickedUp', description: 'Called when a player successfully collects the reward.' },
  ],
  components: { root: sphere([0.8], { collision: 'overlap' }), spin },
  props: { give: { heal: 25 }, respawnSeconds: 0, spin: 90, bob: 0.1, asset: '' },
  restoreState() {
    services(activeRuntime());
  },
  construct(self, ctx) {
    services(ctx);
    actorAsset(self, ctx, self.props.asset);
    self.state.pickup = {
      home: { ...self.position },
      cooldown: 0,
      phase: 0,
    } satisfies State;
  },
  tick(self, ctx) {
    const s = self.state.pickup as State;
    if (s.cooldown > 0 && --s.cooldown === 0) showActor(self, true);
    if (s.cooldown !== 0) return;
    s.phase += ctx.dt;
    position.x = s.home.x;
    position.y = s.home.y + Math.sin(s.phase * 2 * Math.PI) * self.props.bob;
    position.z = s.home.z;
    self.setPosition(ctx, position);
    // Recheck players already inside, so becoming hurt or respawning can collect without exiting.
    const list = ctx.players.list;
    if (ctx.player) tryPlayer(self, ctx.player, ctx);
    for (let i = 0; i < list.length; i++) tryPlayer(self, list[i].entity, ctx);
  },
  onBeginOverlap: collect,
});
/**
 * Check the pickup radius for a standing player.
 *
 * @param self Actor instance.
 * @param who Player entity id.
 * @param ctx Current guest context.
 */
function tryPlayer(self: ActorHandle<PickupProps>, who: number, ctx: GameContext): void {
  if (!who) return;
  const dx = Transform.x[who] - self.position.x,
    dy = Transform.y[who] - self.position.y,
    dz = Transform.z[who] - self.position.z;
  if (dx * dx + dy * dy + dz * dz <= 0.64) collect(self, who, ctx);
}

markPremadeActor(PickupActor);
