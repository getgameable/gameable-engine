/** Medkit zones, optional timed respawning, and a bobbing visible marker. */
import {
  actors,
  destroyActor,
  createTimers,
  createTriggers,
  createTweens,
  Health,
  markMoved,
  Pickup,
  query,
  Transform,
  type GameContext,
} from 'gameable';

import { damage } from './combat';

/** Query and pool sizes are hoisted; no per-frame arrays or options. */
const PICKUPS = [Pickup, Transform];
const CAPACITY = 512;
const entities = new Uint32Array(CAPACITY);
const heights = new Float32Array(CAPACITY);
const registered = new Uint8Array(CAPACITY);
const bob = { loop: 'yoyo' as const, from: 0 };
const sound = { entity: 0, volume: 0.9 };
let watching = false;
let collectedFrame = -1;

/** Collected this run, for the HUD and the tests. */
export const pickupState = { collected: 0 };

const tweens = createTweens({ capacity: CAPACITY });
const timers = createTimers({
  capacity: CAPACITY,
  onFire(ctx, volume) {
    const entity = entities[volume];
    Transform.y[entity] = heights[volume];
    markMoved(entity);
    bob.from = heights[volume];
    tweens.start(ctx, Transform.y, entity, heights[volume] + 0.1, 0.8, 'sineInOut', bob);
    zones.enable(volume, true);
  },
});
const zones = createTriggers({
  capacity: CAPACITY,
  watchCapacity: 1,
  onEnter(ctx, volume, player) {
    // Preserve the original limit of one medkit collected per fixed step.
    if (collectedFrame === ctx.frame) return;
    if (damage.heal(ctx, player, Number(ctx.rules.medkitHeal ?? 35)) <= 0) return;
    collectedFrame = ctx.frame;
    pickupState.collected += 1;
    sound.entity = player;
    ctx.audio.play('sfx.pickup', sound);
    zones.enable(volume, false);
    const entity = entities[volume];
    tweens.stopAll(Transform.y, entity);
    // Keep the sensor body and stable entity id; hide only its visible marker.
    Transform.y[entity] = -1000;
    markMoved(entity);
    const respawn = Number(ctx.rules.medkitRespawnTime);
    if (Number.isFinite(respawn) && respawn > 0) {
      timers.start(ctx, volume, respawn);
    } else {
      // The existing template has no respawn tuning: retain one-use medkits.
      const actor = actors.of(entity);
      if (actor) destroyActor(ctx, actor);
    }
  },
});

/** Forget collected medkits and reset every part from game init. */
export function resetPickups(): void {
  pickupState.collected = 0;
  collectedFrame = -1;
  watching = false;
  registered.fill(0);
  entities.fill(0);
  heights.fill(0);
  timers.reset();
  tweens.reset();
  zones.reset();
}

/** Register spawned medkits once, then advance timers, animation and zones. */
export function pickups(ctx: GameContext): void {
  if (ctx.player === 0) return;
  const hp = Health.current[ctx.player] ?? 0;
  const canHeal = hp > 0 && hp < (Health.max[ctx.player] ?? 100);
  // Full-health players leave the watch list. Becoming hurt while standing
  // over a medkit then produces a fresh enter, as in the original template.
  if (canHeal && !watching) {
    zones.watch(ctx.player);
    watching = true;
  } else if (!canHeal && watching) {
    zones.unwatch(ctx.player);
    watching = false;
  }
  const pickups = query(ctx.world, PICKUPS);
  for (let i = 0; i < pickups.length; i += 1) {
    const entity = pickups[i];
    if (entity === 0 || registered[entity]) continue;
    const y = Transform.y[entity];
    const volume = zones.addSphere(
      Transform.x[entity],
      y,
      Transform.z[entity],
      Number(ctx.rules.pickupRadius ?? 1.2),
    );
    registered[entity] = 1;
    entities[volume] = entity;
    heights[volume] = y;
    bob.from = y;
    tweens.start(ctx, Transform.y, entity, y + 0.1, 0.8, 'sineInOut', bob);
  }
  timers.step(ctx);
  tweens.step(ctx);
  // A disabled volume must get its exit step before it can re-enter on respawn.
  zones.step(ctx);
  // Host body rows overwrite Transform each frame, so keep cooling markers hidden.
  for (let volume = 0; volume < CAPACITY; volume += 1) {
    if (!timers.active(volume)) continue;
    const entity = entities[volume];
    Transform.y[entity] = -1000;
    markMoved(entity);
  }
}
