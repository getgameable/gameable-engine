import { activeRuntime } from '../../../runtime';
import { defineActor, markPremadeActor } from '../../registry';
import { sphere } from '../../components';
import { projectileMovement } from './movement/projectileMovement';
import { applyDamage, destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { actorAsset } from './visual';
import { services } from './services';
import type { ActorClass, ActorHandle, ActorSpec } from '../../types';
import type { GameContext } from '../../../defineGame';
import type { RayHit } from '../../../types';

/**
 * Projectile level data. Launch is along local +Z; lifeSpan zero means forever.
 *
 * @example const props: Partial<ProjectileProps> = {speed: 30, damage: 20, gravityScale: 0, lifeSpan: 3};
 */
export interface ProjectileProps {
  speed: number;
  /** Target ECS entity id, resolved each step; zero disables homing. */
  homingTarget: number;
  damage: number;
  hitResponse: 'damage' | 'effect' | 'both';
  gravityScale: number;
  bounces: number;
  bounciness: number;
  lifeSpan: number;
  asset: string;
}
/**
 * Projectile defaults and definition-only impact callback. Hit coordinates are borrowed.
 *
 * @example const spec: ProjectileSpec = { props: { hitResponse: 'effect' }, onProjectileHit(self, hit, ctx, stopped) {} };
 */
export type ProjectileSpec<P extends object = object> = Omit<
  ActorSpec<ProjectileProps & P>,
  'components' | 'props'
> & {
  components?: ActorSpec<ProjectileProps & P>['components'];
  props?: Partial<ProjectileProps> & P;
  /** Runs once per accepted sweep hit, after damage and before terminal destruction. */
  onProjectileHit?(
    self: ActorHandle<ProjectileProps & P>,
    hit: RayHit,
    ctx: GameContext,
    stopped: boolean,
  ): void;
};

/**
 * Define a projectile with shared flight, lifespan and optional impact effects.
 * Effect-only defaults require a hook at definition; instance overrides are checked at spawn.
 *
 * @param name Unique actor class name.
 * @param spec Projectile defaults and actor hooks.
 * @returns The registered projectile class.
 * @example const Spark = defineProjectile('Spark', { props: { hitResponse: 'effect' }, onProjectileHit(self, hit, ctx) { ctx.physics.applyImpulse(hit.entity, 0, 10, 0, hit.point.x, hit.point.y, hit.point.z); } });
 */
export function defineProjectile<P extends object = object>(
  name: string,
  spec: ProjectileSpec<P> = {},
): ActorClass<ProjectileProps & P> {
  /**
   * Validate definition defaults and serialised instance overrides.
   *
   * @param response Selected impact handling.
   */
  function validate(response: ProjectileProps['hitResponse']): void {
    if (!['damage', 'effect', 'both'].includes(response))
      throw new Error('Invalid projectile hitResponse');
    if (response === 'effect' && !spec.onProjectileHit)
      throw new Error('Projectile hitResponse effect requires onProjectileHit');
  }
  validate(spec.props?.hitResponse ?? 'damage');
  // Reused per definition, including attribution; never retained across a callback.
  const hitInfo: { instigator?: ActorHandle; causer?: ActorHandle } = {};
  const movement = projectileMovement(
    (self) => (self as ActorHandle<ProjectileProps>).props,
    (actor, hit, ctx, stopped) => {
      const self = actor as ActorHandle<ProjectileProps & P>;
      const p = self.props;
      if (p.hitResponse !== 'effect') {
        const target = actors.of(hit.entity);
        hitInfo.instigator = self.owner;
        hitInfo.causer = self;
        if (target) applyDamage(ctx, target, p.damage, hitInfo);
        else services(ctx).damage.damage(ctx, hit.entity, p.damage, self.owner?.entity);
      }
      if (p.hitResponse !== 'damage') spec.onProjectileHit?.(self, hit, ctx, stopped);
      if (stopped) destroyActor(ctx, self);
    },
  );
  return defineActor<ProjectileProps & P>(name, {
    ...spec,
    propsMeta: {
      speed: {
        description: 'Launch speed along local +Z, metres/second.',
        unit: 'metres/second',
        min: 0,
      },
      homingTarget: { description: 'Target ECS entity id; zero disables homing.', min: 0 },
      damage: {
        description: 'Damage applied on a swept hit.',
        min: 0,
      },
      hitResponse: {
        type: 'enum',
        description: 'Hit handling: damage, effect hook only, or damage then effect hook.',
        values: ['damage', 'effect', 'both'],
      },
      gravityScale: {
        description: 'Multiplier on world gravity for swept motion.',
      },
      bounces: {
        description: 'Number of allowed bounces before stopping.',
        min: 0,
      },
      bounciness: {
        description: 'Reflected velocity multiplier.',
        min: 0,
        max: 1,
      },
      lifeSpan: {
        description: 'Seconds before destruction; zero means forever.',
        unit: 'seconds',
        min: 0,
      },
      asset: {
        description: 'Manifest mesh id; empty means no mesh.',
      },
      ...spec.propsMeta,
    },
    events: [
      {
        name: 'onProjectileHit',
        description:
          'Definition hook (self, hit, ctx, stopped); once per effect/both sweep hit before terminal destroy. Hit coordinates are borrowed; bounces report stopped=false.',
      },
      ...(spec.events ?? []),
    ],
    components: { root: sphere([0.1], { collision: 'none' }), ...spec.components, movement },
    props: {
      speed: 20,
      homingTarget: 0,
      damage: 10,
      hitResponse: 'damage',
      gravityScale: 0,
      bounces: 0,
      bounciness: 0.6,
      lifeSpan: 5,
      asset: '',
      ...spec.props,
    } as ProjectileProps & P,
    restoreState(self) {
      services(activeRuntime());
      spec.restoreState?.(self);
    },
    construct(self, ctx) {
      validate(self.props.hitResponse);
      services(ctx);
      actorAsset(self, ctx, self.props.asset);
      self.state.life =
        self.props.lifeSpan > 0 ? Math.max(1, Math.round(self.props.lifeSpan / ctx.dt)) : 0;
      spec.construct?.(self, ctx);
    },
    tick(self, ctx) {
      if ((self.state.life as number) > 0 && --(self.state.life as number) === 0)
        destroyActor(ctx, self, 'lifeSpan');
      else spec.tick?.(self, ctx);
    },
  });
}

/**
 * Swept projectile with owner-attributed damage and a finite bounce budget.
 *
 * @example spawnActor(ctx, Projectile, {position: muzzle, owner: shooter, props: {damage: 25}});
 */
export const Projectile = defineProjectile('Projectile', {
  description:
    'Swept projectile that damages actors or players, attributes hits to its owner and stops after its bounce budget.',
  category: 'Gameplay',
});
markPremadeActor(Projectile);
