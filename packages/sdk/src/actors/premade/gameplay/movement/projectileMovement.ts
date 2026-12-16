import { describeComponent } from '../../../componentCatalog';
import type { ActorComponent } from '../../../components';
import type { ActorHandle } from '../../../types';
import type { GameContext } from '../../../../defineGame';
import type { RayHit, Vec3 } from '../../../../types';
import { Transform, RigidBody, entityExists } from '../../../../ecs';

/**
 * Guest projectile integration; homing target is an ECS entity id, resolved each step.
 *
 * @example const options: ProjectileOptions = { speed: 20, gravityScale: 1, bounces: 2, bounciness: 0.7 };
 */
export interface ProjectileOptions {
  speed: number;
  gravityScale?: number;
  bounces?: number;
  bounciness?: number;
  homingTarget?: number;
  onHit?: (self: ActorHandle, hit: RayHit, ctx: GameContext, stopped: boolean) => void;
}
interface Flight {
  settings: Omit<ProjectileOptions, 'onHit'>;
  velocity: Vec3;
  remaining: number;
  stopped: boolean;
}
/**
 * Sweep a ray along each fixed-step displacement; ignores its own body and the owner entity (or itself when unowned). Ray results allocate in the host API.
 *
 * @param source Static options or an allocation-free per-actor selector.
 * @param onHit Optional reusable hit callback.
 * @example const flight = projectileMovement({ speed: 30, gravityScale: 0, bounces: 0 });
 * @returns The projectile integration component.
 */
export function projectileMovement(
  source: ProjectileOptions | ((actor: ActorHandle) => ProjectileOptions),
  onHit?: ProjectileOptions['onHit'],
): ActorComponent {
  const origin = { x: 0, y: 0, z: 0 },
    direction = { x: 0, y: 0, z: 0 },
    position = { x: 0, y: 0, z: 0 };
  return {
    kind: 'scene',
    create(self, _ctx, name) {
      const options = typeof source === 'function' ? source(self) : source;
      if (
        !(options.speed >= 0) ||
        !Number.isFinite(options.speed) ||
        !Number.isFinite(options.gravityScale ?? 1) ||
        !Number.isInteger(options.bounces ?? 0) ||
        (options.bounces ?? 0) < 0 ||
        (options.bounciness ?? 0.6) < 0 ||
        (options.bounciness ?? 0.6) > 1
      )
        throw new Error('Invalid projectile settings');
      const q = self.rotation;
      self.state[name] = {
        settings: {
          speed: options.speed,
          gravityScale: options.gravityScale,
          bounces: options.bounces,
          bounciness: options.bounciness,
          homingTarget: options.homingTarget,
        },
        velocity: {
          x: 2 * (q.x * q.z + q.w * q.y) * options.speed,
          y: 2 * (q.y * q.z - q.w * q.x) * options.speed,
          z: (1 - 2 * (q.x * q.x + q.y * q.y)) * options.speed,
        },
        remaining: options.bounces ?? 0,
        stopped: false,
      } satisfies Flight;
    },
    step(self, ctx, name) {
      const s = self.state[name] as Flight;
      const options = s.settings;
      if (s.stopped) return;
      const v = s.velocity,
        p = self.position,
        target = options.homingTarget ?? 0;
      if (target && entityExists(ctx.world, target)) {
        const dx = Transform.x[target] - p.x,
          dy = Transform.y[target] - p.y,
          dz = Transform.z[target] - p.z;
        const length = Math.hypot(dx, dy, dz);
        if (length > 0) {
          v.x = (dx / length) * options.speed;
          v.y = (dy / length) * options.speed;
          v.z = (dz / length) * options.speed;
        }
      }
      v.y -= 9.81 * (options.gravityScale ?? 1) * ctx.dt;
      const distance = Math.hypot(v.x, v.y, v.z) * ctx.dt;
      if (distance === 0) return;
      origin.x = p.x;
      origin.y = p.y;
      origin.z = p.z;
      direction.x = (v.x * ctx.dt) / distance;
      direction.y = (v.y * ctx.dt) / distance;
      direction.z = (v.z * ctx.dt) / distance;
      const hit = ctx.physics.raycast(
        origin,
        direction,
        distance,
        undefined,
        self.owner?.entity ?? self.entity,
        RigidBody.handle[self.entity] || undefined,
      );
      if (hit) {
        const bounce = s.remaining > 0;
        position.x = hit.point.x + hit.normal.x * 0.001;
        position.y = hit.point.y + hit.normal.y * 0.001;
        position.z = hit.point.z + hit.normal.z * 0.001;
        self.setPosition(ctx, position);
        if (bounce) {
          const dot = v.x * hit.normal.x + v.y * hit.normal.y + v.z * hit.normal.z,
            restitution = options.bounciness ?? 0.6;
          v.x = (v.x - 2 * dot * hit.normal.x) * restitution;
          v.y = (v.y - 2 * dot * hit.normal.y) * restitution;
          v.z = (v.z - 2 * dot * hit.normal.z) * restitution;
          s.remaining--;
        } else s.stopped = true;
        const callbacks = typeof source === 'function' ? source(self) : source;
        (onHit ?? callbacks.onHit)?.(self, hit, ctx, !bounce);
      } else {
        position.x = p.x + v.x * ctx.dt;
        position.y = p.y + v.y * ctx.dt;
        position.z = p.z + v.z * ctx.dt;
        self.setPosition(ctx, position);
      }
    },
  };
}

describeComponent({
  name: 'projectileMovement',
  description:
    'Ray-sweep each displacement with gravity, homing and bouncing; excludes owner entity and own body. Attached owner children are not filtered.',

  options: {
    speed: {
      description: 'Launch speed along local +Z.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    gravityScale: {
      description: 'World gravity multiplier; defaults to one.',
      type: 'number',
    },
    bounces: {
      description: 'Allowed bounce count; defaults to zero.',
      type: 'number',
      min: 0,
    },
    bounciness: {
      description: 'Reflected velocity multiplier; defaults to 0.6.',
      type: 'number',
      min: 0,
      max: 1,
    },
    homingTarget: {
      description: 'Target ECS entity id, resolved each step.',
      type: 'number',
      min: 0,
    },
  },
  events: [
    {
      name: 'onHit',
      description: 'Called on a swept hit with stopped status.',
    },
  ],
});
