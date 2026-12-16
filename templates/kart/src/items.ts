import {
  PickupActor,
  VehicleGripVolume,
  Velocity,
  actors,
  applyVehicleImpulse,
  defineActor,
  defineProjectile,
  setVehicleGrip,
  spawnActor,
  vehicleStateOf,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import { items } from './content';
import { boost, cars, held, race, run } from './state';

const kick = { x: 0, y: 0, z: 0 };
/** Straight, swept projectile; no health or damage workarounds. */
export const Bolt = defineProjectile('MintBolt', {
  tags: ['kart-item'],
  props: { speed: 55, gravityScale: 0, damage: 0, hitResponse: 'effect', lifeSpan: 3 },
  onProjectileHit(_self, hit, ctx) {
    const target = actors.of(hit.entity);
    if (!target || !vehicleStateOf(target)) return;
    kick.x = -Velocity.x[target.entity] * 220;
    kick.y = 0;
    kick.z = -Velocity.z[target.entity] * 220;
    applyVehicleImpulse(ctx, target, kick, hit.point);
    setVehicleGrip(ctx, target, 'bolt', 0.3, ctx.elapsed + items.get('bolt')!.seconds);
  },
});

export function awardItem(ctx: GameContext, index: number): boolean {
  if (held[index] || run.phase !== 'racing') return false;
  const place = race.progress(index + 1)?.place ?? 6;
  held[index] = items.pickWeighted(
    ctx.rng,
    place <= 2 ? 'front' : place <= 4 ? 'middle' : 'back',
  ).id;
  return true;
}
/** Pickup sensor/spin/state with vehicle-aware collection and full-slot rejection. */
export const ItemBox = defineActor('MintItemBox', {
  ...PickupActor.spec,
  tags: ['kart-box'],
  props: { ...PickupActor.spec.props!, give: 'custom', respawnSeconds: 6, spin: 90, bob: 0 },
  onBeginOverlap() {
    /* Point collection below treats AI and the player equally. */
  },
  tick(self, ctx) {
    // Base tick collects ctx.player before asking whether a custom reward fits.
    // This extension checks every vehicle's slot before starting its respawn clock.
    const state = self.state.pickup as { cooldown: number };
    if (state.cooldown > 0) state.cooldown--;
    if (state.cooldown !== 0 || run.phase !== 'racing') return;
    for (let i = 0; i < cars.length; i++) {
      const p = cars[i].position;
      if (
        Math.hypot(p.x - self.position.x, p.z - self.position.z) > 3 ||
        Math.abs(p.y - self.position.y) > 3
      )
        continue;
      if (!awardItem(ctx, i)) continue;
      state.cooldown = Math.max(1, Math.round(self.props.respawnSeconds / ctx.dt));
      return;
    }
  },
});
const shot = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  owner: undefined as ActorHandle | undefined,
};
const drop = {
  position: { x: 0, y: 0, z: 0 },
  tags: ['kart-item'],
  props: { radius: 2.5, duration: items.get('slick')!.seconds, gripScale: 0.12, recovery: 1.2 },
};

export function useItem(ctx: GameContext, index: number): void {
  const item = held[index],
    car = cars[index];
  if (!item || run.phase !== 'racing' || race.progress(index + 1)?.status === 'finished') return;
  held[index] = '';
  if (item === 'surge') {
    boost[index] = Math.max(boost[index], items.get('surge')!.seconds);
    return;
  }
  const speed = Math.hypot(Velocity.x[car.entity], Velocity.z[car.entity]);
  const direction = (vehicleStateOf(car)?.speed ?? 0) < 0 ? -1 : 1;
  const forwardX = speed > 0.1 ? (Velocity.x[car.entity] / speed) * direction : 0;
  const forwardZ = speed > 0.1 ? (Velocity.z[car.entity] / speed) * direction : 1;
  if (item === 'bolt') {
    shot.position.x = car.position.x + forwardX * 3;
    shot.position.y = car.position.y;
    shot.position.z = car.position.z + forwardZ * 3;
    shot.rotation.x = car.rotation.x;
    shot.rotation.y = car.rotation.y;
    shot.rotation.z = car.rotation.z;
    shot.rotation.w = car.rotation.w;
    shot.owner = car;
    spawnActor(ctx, Bolt, shot);
  } else {
    drop.position.x = car.position.x - forwardX * 5;
    drop.position.y = car.position.y;
    drop.position.z = car.position.z - forwardZ * 5;
    spawnActor(ctx, VehicleGripVolume, drop);
  }
}
