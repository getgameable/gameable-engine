import { box } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { applyDamage } from '../../lifecycle';
import { actorContains } from '../../overlaps';
import { actors } from '../../query';
import { Transform, hasComponent } from '../../../ecs';
import { prepareTimers, worldState } from './state';
/**
 * Interval damage: one interval's damage on entry, then every interval seconds.
 * Disabled volumes pause damage; enabling starts a fresh interval with an immediate hit.
 *
 * @example spawnActor(ctx, DamageVolume, { position: { x: 0, y: 0, z: 0 }, props: { damagePerSecond: 10, type: 'fire' } });
 */
export const DamageVolume = defineActor('DamageVolume', {
  description: "Interval damage: one interval's damage on entry, then every interval seconds.",
  category: 'Volumes',

  propsMeta: {
    halfExtents: {
      type: 'vec3',
      description: 'Box half sizes [x,y,z], metres, read at spawn.',
      unit: 'metres',
    },
    damagePerSecond: {
      description: 'Damage rate; each hit deals rate \u00d7 interval.',
      unit: 'damage/second',
      min: 0,
    },
    interval: {
      description: 'Seconds between hits, clamped to at least one fixed step.',
      unit: 'seconds',
      min: 0,
    },
    type: {
      description: 'Game-defined damage category.',
    },
    enabled: {
      description: 'Whether the actor can apply its behaviour.',
    },
  },
  events: [],
  components: { root: box([1, 1, 1], { collision: 'overlap', dimensions: ['halfExtents'] }) },
  props: { halfExtents: [1, 1, 1], damagePerSecond: 10, interval: 1, type: '', enabled: true },
  construct(self, ctx) {
    prepareTimers(ctx, self);
  },
  tick(self, ctx) {
    const timers = worldState(ctx).timers.get(self.entity);
    if (!timers) return;
    const info = worldState(ctx).damageInfo.get(self.entity);
    if (!info) return;
    info.type = self.props.type;
    const interval = Math.max(ctx.dt, self.props.interval);
    const steps = Math.max(1, Math.ceil(interval / ctx.dt - 1e-9));
    for (let e = 1; e < timers.length; e++) {
      if (timers[e] < 0) continue;
      if (!hasComponent(ctx.world, e, Transform) || !actorContains(self, e)) {
        timers[e] = -1;
        continue;
      }
      if (!self.props.enabled) {
        timers[e] = 0;
        continue;
      }
      if (--timers[e] <= 0) {
        applyDamage(ctx, actors.of(e) ?? e, self.props.damagePerSecond * interval, info);
        timers[e] = steps;
      }
    }
  },
  onBeginOverlap(self, other, ctx) {
    const e = typeof other === 'number' ? other : other.entity;
    const timers = worldState(ctx).timers.get(self.entity);
    if (!timers) return;
    const info = worldState(ctx).damageInfo.get(self.entity);
    if (!info) return;
    info.type = self.props.type;
    const interval = Math.max(ctx.dt, self.props.interval);
    if (self.props.enabled) applyDamage(ctx, other, self.props.damagePerSecond * interval, info);
    timers[e] = self.props.enabled ? Math.max(1, Math.ceil(interval / ctx.dt - 1e-9)) : 0;
  },
  onEndOverlap(self, other, ctx) {
    const timers = worldState(ctx).timers.get(self.entity);
    if (timers) timers[typeof other === 'number' ? other : other.entity] = -1;
  },
  endPlay(self, ctx) {
    worldState(ctx).timers.delete(self.entity);
    worldState(ctx).damageInfo.delete(self.entity);
  },
});

markPremadeActor(DamageVolume);
