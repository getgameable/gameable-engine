import type { GameContext } from '../../../defineGame';
import { Transform as T } from '../../../ecs';
import { sphere } from '../../components';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { defineActor, markPremadeActor } from '../../registry';
import { beforeActorSteps } from '../../stepHooks';
import { actorState } from '../../state';
import type { ActorHandle } from '../../types';
import { vehicleMovementOf } from '../components/vehicleMovement';
import { setVehicleGrip } from './vehicleEffects';

/**
 * Spherical oil area lifetime and tyre recovery, in seconds.
 *
 * @example const props: VehicleGripVolumeProps = { radius: 3, duration: 8, gripScale: 0.15, recovery: 1 };
 */
export interface VehicleGripVolumeProps {
  radius: number;
  duration: number;
  gripScale: number;
  recovery: number;
}
/**
 * Sphere against the vehicle's oriented chassis box, using physical chassis dimensions.
 *
 * @param volume Oil area.
 * @param pawn Vehicle.
 * @returns Whether the chassis overlaps the sphere.
 */
function overlaps(volume: ActorHandle<VehicleGripVolumeProps>, pawn: ActorHandle): boolean {
  const e = pawn.entity,
    v = volume.entity;
  const dx = T.x[v] - T.x[e],
    dy = T.y[v] - T.y[e],
    dz = T.z[v] - T.z[e];
  const qx = -T.qx[e],
    qy = -T.qy[e],
    qz = -T.qz[e],
    qw = T.qw[e];
  const tx = 2 * (qy * dz - qz * dy),
    ty = 2 * (qz * dx - qx * dz),
    tz = 2 * (qx * dy - qy * dx);
  const movement = vehicleMovementOf(pawn);
  if (!movement) return false;
  const half = movement.settings.halfExtents;
  const x = Math.max(0, Math.abs(dx + qw * tx + qy * tz - qz * ty) - half[0]);
  const y = Math.max(0, Math.abs(dy + qw * ty + qz * tx - qx * tz) - half[1]);
  const z = Math.max(0, Math.abs(dz + qw * tz + qx * ty - qy * tx) - half[2]);
  const radius =
    volume.props.radius * Math.max(Math.abs(T.sx[v]), Math.abs(T.sy[v]), Math.abs(T.sz[v]));
  return x * x + y * y + z * z <= radius * radius;
}
/**
 * Timed oil sphere. Overlapping registered vehicle chassis refresh one source until
 * recovery seconds after last contact; multiple areas combine by minimum grip.
 * Duration zero expires immediately. Recovery zero lasts through the current step.
 * Scale uses the largest world scale axis. Visuals can be supplied by a separate actor.
 *
 * @example spawnActor(ctx, VehicleGripVolume, { position: hit.point, props: { radius: 3, duration: 8, gripScale: 0.15, recovery: 1 } });
 */
export const VehicleGripVolume = defineActor<VehicleGripVolumeProps>('VehicleGripVolume', {
  description:
    'Timed spherical oil area; overlapping vehicle chassis refresh minimum-combined tyre grip, with recovery after exit. No damage.',
  category: 'Volumes',
  components: { root: sphere([1], { collision: 'none', dimensions: ['radius'] }) },
  props: { radius: 3, duration: 8, gripScale: 0.15, recovery: 1 },
  propsMeta: {
    radius: { description: 'Sphere radius at unit scale.', min: 0, unit: 'metres' },
    duration: {
      description: 'Area lifetime from spawn; zero expires immediately.',
      min: 0,
      unit: 'seconds',
    },
    gripScale: {
      description: 'Tyre grip while affected; overlapping sources combine by minimum.',
      min: 0,
      max: 1,
    },
    recovery: {
      description: 'Grip drop retained after last contact; zero means current step only.',
      min: 0,
      unit: 'seconds',
    },
  },
  construct(self, ctx) {
    const p = self.props;
    if (
      !Number.isFinite(p.radius) ||
      p.radius < 0 ||
      !Number.isFinite(p.duration) ||
      p.duration < 0 ||
      !Number.isFinite(p.gripScale) ||
      p.gripScale < 0 ||
      p.gripScale > 1 ||
      !Number.isFinite(p.recovery) ||
      p.recovery < 0
    )
      throw new Error('Invalid VehicleGripVolume props');
    self.state.until = ctx.elapsed + p.duration;
    self.state.source = `oil:${String(actorState().byEntity.get(self.entity)?.id)}`;
  },
});
markPremadeActor(VehicleGripVolume);

/**
 * Refresh before every pawn step, independent of spawn order.
 *
 * @param ctx Frame context.
 */
function refreshOil(ctx: GameContext): void {
  const volumes = actors.ofClass(VehicleGripVolume);
  const pawns = actors.all();
  for (let i = 0; i < volumes.length; i++) {
    const volume = volumes[i];
    if (ctx.elapsed >= (volume.state.until as number)) {
      destroyActor(ctx, volume, 'lifeSpan');
      continue;
    }
    for (let j = 0; j < pawns.length; j++) {
      const pawn = pawns[j];
      if (!pawn.alive || !vehicleMovementOf(pawn) || !overlaps(volume, pawn)) continue;
      setVehicleGrip(
        ctx,
        pawn,
        volume.state.source as string,
        volume.props.gripScale,
        ctx.elapsed + Math.max(ctx.dt, volume.props.recovery),
      );
    }
  }
}
beforeActorSteps.push(refreshOil);
