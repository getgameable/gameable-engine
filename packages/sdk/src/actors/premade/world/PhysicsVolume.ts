import { physicsModifiers, characterSpeedModifiers } from '../../../physicsModifiers';
import type { GameContext } from '../../../defineGame';
import { box } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { actorContains } from '../../overlaps';
import { actors } from '../../query';
import type { ActorHandle } from '../../types';
/**
 * Highest-priority overlapping volume controls bodyless gravity and falling speed.
 * Equal priorities use spawn order. Water halves requested character horizontal speed.
 * Character gravity/buoyancy cannot be changed by the current guest-host protocol:
 * Jolt owns airborne Y velocity and ignores requested Y until grounded. Gravity scale
 * and terminal velocity therefore apply only to non-body Velocity entities.
 *
 * @example spawnActor(ctx, PhysicsVolume, { position: { x: 0, y: 0, z: 0 }, props: { gravityScale: 0.2, priority: 1 } });
 */
export const PhysicsVolume = defineActor('PhysicsVolume', {
  description: 'Highest-priority overlapping volume controls bodyless gravity and falling speed.',
  category: 'Volumes',

  propsMeta: {
    halfExtents: {
      type: 'vec3',
      description: 'Box half sizes [x,y,z], metres, read at spawn.',
      unit: 'metres',
    },
    gravityScale: {
      description: 'Gravity multiplier.',
    },
    terminalVelocity: {
      description: 'Maximum falling speed in metres/second for bodyless Velocity entities.',
      unit: 'metres/second',
      min: 0,
    },
    water: {
      description: 'Halves requested horizontal character speed; no character buoyancy.',
    },
    priority: {
      description: 'Highest overlapping priority wins; earlier spawn breaks ties.',
    },
  },
  events: [],
  components: { root: box([1, 1, 1], { collision: 'overlap', dimensions: ['halfExtents'] }) },
  props: {
    halfExtents: [1, 1, 1],
    gravityScale: 1,
    terminalVelocity: 55,
    water: false,
    priority: 0,
  },
});
/**
 * Find the highest-priority volume containing an entity's root point.
 *
 * @param _ctx Current context.
 * @param entity Entity to test; need not be an overlap watcher.
 * @returns Volume handle or null. Results use current transforms, not last frame's events.
 * @example const water = physicsVolumeAt(ctx, ctx.player)?.props.water ?? false;
 */
export function physicsVolumeAt(
  _ctx: GameContext,
  entity: number,
): ActorHandle<typeof PhysicsVolume.spec.props & object> | null {
  return entityPhysicsVolume(entity);
}
/**
 * Query for host-command integration using the active guest.
 *
 * @param entity Entity to test.
 * @returns Highest priority volume.
 * @example const volume = entityPhysicsVolume(ctx.player);
 */
export function entityPhysicsVolume(
  entity: number,
): ActorHandle<NonNullable<typeof PhysicsVolume.spec.props>> | null {
  const volumes = actors.ofClass(PhysicsVolume);
  let chosen: (typeof volumes)[number] | null = null;
  for (let i = 0; i < volumes.length; i++) {
    const v = volumes[i];
    if ((!chosen || v.props.priority > chosen.props.priority) && actorContains(v, entity))
      chosen = v;
  }
  return chosen;
}

physicsModifiers.push((entity) => entityPhysicsVolume(entity)?.props ?? null);
characterSpeedModifiers.push((entity) => (entityPhysicsVolume(entity)?.props.water ? 0.5 : 1));

markPremadeActor(PhysicsVolume);
