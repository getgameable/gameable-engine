import type { GameContext } from '../../../defineGame';
import { RigidBody, Transform as T, entityExists, hasComponent } from '../../../ecs';
import type { Vec3 } from '../../../types';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { pawnOf } from '../../framework/possession';
import { actors } from '../../query';
import { stepActorAttachments } from '../../attachment';
import type { ActorHandle } from '../../types';
import type { NoiseInbox } from './noise';

/** Sensing settings and callbacks retained by derived actor specs. @example const options: SensesOptions = { sightRadius: 20, onSeePawn(self, pawn, ctx) {} }; */
export interface SensesOptions extends ComponentOptions {
  sightRadius?: number;
  peripheralAngle?: number;
  hearingThreshold?: number;
  losHearingThreshold?: number;
  interval?: number;
  onlySensePlayers?: boolean;
  onSeePawn?(self: ActorHandle, pawn: number, ctx: GameContext): void;
  onHearNoise?(
    self: ActorHandle,
    instigator: number,
    location: Readonly<Vec3>,
    loudness: number,
    ctx: GameContext,
  ): void;
}
interface SensingState extends NoiseInbox {
  remaining: number;
}
const candidates: number[] = [];
const origin = { x: 0, y: 0, z: 0 };
const direction = { x: 0, y: 0, z: 0 };
const location = { x: 0, y: 0, z: 0 };
const settings = new WeakMap<
  ActorComponent,
  Required<
    Pick<
      SensesOptions,
      | 'sightRadius'
      | 'peripheralAngle'
      | 'hearingThreshold'
      | 'losHearingThreshold'
      | 'interval'
      | 'onlySensePlayers'
    >
  > &
    SensesOptions
>();

/**
 * Sense player pawns, optionally all possessed pawns, from component-local +Z.
 * Callbacks live on the component so replacing actor hooks preserves sensing.
 * Timers and noise inboxes are JSON-safe actor state. No external handles are owned.
 *
 * @param opts Transform, metre/degree/second tuning and callbacks.
 * @example const eyes = senses({ onSeePawn(self, pawn, ctx) { self.state.target = pawn; } });
 */
export function senses(opts: SensesOptions = {}): ActorComponent {
  const config = {
    ...opts,
    sightRadius: opts.sightRadius ?? 15,
    peripheralAngle: opts.peripheralAngle ?? 60,
    hearingThreshold: opts.hearingThreshold ?? 14,
    losHearingThreshold: opts.losHearingThreshold ?? 28,
    interval: opts.interval ?? 0.25,
    onlySensePlayers: opts.onlySensePlayers ?? true,
  };
  for (const value of [
    config.sightRadius,
    config.peripheralAngle,
    config.hearingThreshold,
    config.losHearingThreshold,
    config.interval,
  ])
    if (!Number.isFinite(value) || value < 0) throw new Error('Invalid pawn sensing setting');
  if (config.peripheralAngle > 180) throw new Error('Peripheral angle must be at most 180');
  const component: ActorComponent = {
    ...opts,
    kind: 'scene',
    create(self, ctx, name) {
      // Spawn order distributes initial updates over the available fixed steps.
      const ordinal = actors.all().length - 1;
      self.state[name] = {
        senses: true,
        sequence: 0,
        noises: [],
        remaining: (1 + (ordinal % Math.max(1, Math.ceil(config.interval / ctx.dt)))) * ctx.dt,
      } satisfies SensingState;
    },
    step(self, ctx, name) {
      const state = self.state[name] as SensingState;
      state.remaining -= ctx.dt;
      if (state.remaining > 1e-9) return;
      // Quantize upward to fixed steps: no two updates are closer than interval.
      state.remaining = Math.max(ctx.dt, config.interval);
      stepActorAttachments();
      collectCandidates(ctx, config.onlySensePlayers);
      for (let i = 0; i < candidates.length && self.alive; i++)
        if (canSee(ctx, self, candidates[i], name)) config.onSeePawn?.(self, candidates[i], ctx);
      const limit = state.sequence;
      const e = self.component(name);
      for (let i = 0; i < state.noises.length && self.alive; i++) {
        const event = state.noises[i];
        if (!event.active || event.sequence > limit) continue;
        event.active = false;
        if (ctx.frame - event.frame > 1 || ctx.frame < event.frame) continue;
        const distance = Math.hypot(
          event.location.x - T.x[e],
          event.location.y - T.y[e],
          event.location.z - T.z[e],
        );
        if (
          distance <= event.loudness * config.hearingThreshold ||
          (distance <= event.loudness * config.losHearingThreshold &&
            clearLine(ctx, self, e, event.location))
        ) {
          // Borrow a scratch copy so callbacks may report another noise safely.
          location.x = event.location.x;
          location.y = event.location.y;
          location.z = event.location.z;
          config.onHearNoise?.(self, event.instigator, location, event.loudness, ctx);
        }
      }
    },
  };
  settings.set(component, config);
  return component;
}

/**
 * Test sight immediately without advancing timers or firing callbacks.
 *
 * @param ctx Current context.
 * @param actor Sensing actor.
 * @param pawn Target pawn entity.
 * @param component Named sensor, or the first sensing component.
 * @example if (canSee(ctx, guard, ctx.player)) guard.state.alert = true;
 */
export function canSee(
  ctx: GameContext,
  actor: ActorHandle,
  pawn: number,
  component?: string,
): boolean {
  if (
    !actor.alive ||
    !pawn ||
    pawn === actor.entity ||
    !entityExists(ctx.world, pawn) ||
    !hasComponent(ctx.world, pawn, T)
  )
    return false;
  let name = component;
  if (name === undefined)
    for (let i = 0; i < actor.class.order.length; i++) {
      const key = actor.class.order[i];
      if (settings.has(actor.class.spec.components[key])) {
        name = key;
        break;
      }
    }
  if (name === undefined) return false;
  const config = settings.get(actor.class.spec.components[name]);
  if (!config) return false;
  const e = actor.component(name);
  const x = T.x[pawn] - T.x[e],
    y = T.y[pawn] - T.y[e],
    z = T.z[pawn] - T.z[e];
  const distance = Math.hypot(x, y, z);
  if (distance > config.sightRadius) return false;
  const fx = 2 * (T.qx[e] * T.qz[e] + T.qw[e] * T.qy[e]);
  const fy = 2 * (T.qy[e] * T.qz[e] - T.qw[e] * T.qx[e]);
  const fz = 1 - 2 * (T.qx[e] * T.qx[e] + T.qy[e] * T.qy[e]);
  if (
    distance > 0 &&
    (x * fx + y * fy + z * fz) / distance + 1e-9 <
      Math.cos((config.peripheralAngle * Math.PI) / 180)
  )
    return false;
  origin.x = T.x[pawn];
  origin.y = T.y[pawn];
  origin.z = T.z[pawn];
  return clearLine(ctx, actor, e, origin, pawn);
}

/**
 * Populate reusable, duplicate-free candidates in deterministic player/spawn order.
 *
 * @param ctx
 * @param onlyPlayers
 */
function collectCandidates(ctx: GameContext, onlyPlayers: boolean): void {
  candidates.length = 0;
  if (ctx.net.role === 'solo') {
    if (ctx.player) candidates.push(ctx.player);
  } else
    for (let i = 0; i < ctx.players.list.length; i++) {
      const e = ctx.players.list[i].entity;
      if (e && !candidates.includes(e)) candidates.push(e);
    }
  if (onlyPlayers) return;
  const list = actors.all();
  for (let i = 0; i < list.length; i++) {
    const e = pawnOf(list[i]);
    if (e && !candidates.includes(e)) candidates.push(e);
  }
}

/**
 * Skip moving bodies and owned bodies; default-layer static geometry still occludes.
 *
 * @param ctx
 * @param self
 * @param e
 * @param target
 * @param targetEntity
 */
function clearLine(
  ctx: GameContext,
  self: ActorHandle,
  e: number,
  target: Readonly<Vec3>,
  targetEntity = 0,
): boolean {
  const x = target.x - T.x[e],
    y = target.y - T.y[e],
    z = target.z - T.z[e];
  const distance = Math.hypot(x, y, z);
  if (distance === 0) return true;
  direction.x = x / distance;
  direction.y = y / distance;
  direction.z = z / distance;
  let travelled = 0,
    ignore = self.entity;
  while (travelled < distance) {
    origin.x = T.x[e] + direction.x * travelled;
    origin.y = T.y[e] + direction.y * travelled;
    origin.z = T.z[e] + direction.z * travelled;
    const hit = ctx.physics.raycast(origin, direction, distance - travelled, undefined, ignore);
    if (!hit || hit.distance >= distance - travelled) return true;
    const owner = actors.of(hit.entity);
    if (hit.entity === targetEntity || (owner && owner === actors.of(targetEntity))) return true;
    if (
      owner !== self &&
      (!hasComponent(ctx.world, hit.entity, RigidBody) || RigidBody.kind[hit.entity] === 0)
    )
      return false;
    travelled += Math.max(0, hit.distance) + 0.0001;
    ignore = hit.entity;
  }
  return true;
}

describeComponent({
  name: 'senses',
  description: 'Interval-based pawn sight and short-lived noise hearing.',

  options: {
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local sensor origin.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local orientation; +Z is forward.', type: 'object' },
    scale: { description: 'Local scale.', type: 'vec3' },
    sightRadius: {
      description: 'Maximum sight distance; default 15.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    peripheralAngle: {
      description: 'Vision half-angle; default 60.',
      type: 'number',
      min: 0,
      max: 180,
      unit: 'degrees',
    },
    hearingThreshold: {
      description: 'Through-wall hearing distance at loudness one; default 14.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    losHearingThreshold: {
      description: 'LOS hearing distance at loudness one; default 28.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    interval: {
      description: 'Seconds between updates; zero updates every step; default 0.25.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
    onlySensePlayers: {
      description: 'Limit sight candidates to players; default true.',
      type: 'boolean',
    },
  },
  events: [
    { name: 'onSeePawn', description: 'Called each sensing update for every visible pawn.' },
    {
      name: 'onHearNoise',
      description: 'Called once per audible noise with source, position and loudness.',
    },
  ],
});
