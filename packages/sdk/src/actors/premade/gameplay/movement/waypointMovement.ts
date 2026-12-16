import { describeComponent } from '../../../componentCatalog';
import { carryRiders } from './carry';
import type { ActorComponent } from '../../../components';
import type { ActorHandle } from '../../../types';
import type { Vec3 } from '../../../../types';

/**
 * Relative path configuration. Seconds covers the complete path, including spawn to point zero.
 *
 * @example const path: WaypointMovementOptions = { points: [{ x: 0, y: 2, z: 0 }], seconds: 2, mode: 'pingPong' };
 */
export interface WaypointMovementOptions {
  points: readonly (Vec3 | readonly [number, number, number])[];
  seconds?: number;
  speed?: number;
  mode: 'once' | 'loop' | 'pingPong';
  startPaused?: boolean;
  waitSeconds?: number;
}
interface PathState {
  options: WaypointMovementOptions;
  points: Vec3[];
  lengths: number[];
  total: number;
  speed: number;
  origin: Vec3;
  distance: number;
  direction: number;
  paused: boolean;
  wait: number;
}
/**
 * Controls one actor's interpolation, including after snapshot restore.
 *
 * @example movement.handle(platform).pause();
 */
export interface WaypointMovementHandle {
  play(): void;
  pause(): void;
  reverse(): void;
}
/**
 * Reusable path component with per-actor controls.
 *
 * @example const movement: WaypointMovementComponent = waypointMovement({ points: [{x: 2,y: 0,z: 0}], speed: 1, mode: 'once' });
 */
export interface WaypointMovementComponent extends ActorComponent {
  handle(actor: ActorHandle): WaypointMovementHandle;
}
/**
 * Move the root using the actor API, which teleports kinematic bodies like race movers.
 *
 * @param source Static options or an allocation-free per-actor selector.
 * @example const movement = waypointMovement({ points: [{x: 3,y: 0,z: 0}], seconds: 2, mode: 'pingPong' });
 * @returns The component and its per-actor control factory.
 */
export function waypointMovement(
  source: WaypointMovementOptions | ((actor: ActorHandle) => WaypointMovementOptions),
): WaypointMovementComponent {
  const position = { x: 0, y: 0, z: 0 };
  const component: WaypointMovementComponent = {
    kind: 'scene',
    create(self, _ctx, name) {
      const options = typeof source === 'function' ? source(self) : source;
      const points: Vec3[] = [
        { x: 0, y: 0, z: 0 },
        ...options.points.map((p) => ('x' in p ? { ...p } : { x: p[0], y: p[1], z: p[2] })),
      ];
      const lengths = new Array<number>(points.length).fill(0);
      let total = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i];
        if (![b.x, b.y, b.z].every(Number.isFinite)) throw new Error('Invalid path point');
        total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        lengths[i] = total;
      }
      const speed = options.speed ?? total / (options.seconds ?? 1);
      if (
        !(speed >= 0) ||
        !Number.isFinite(speed) ||
        (options.seconds !== undefined && !(options.seconds > 0)) ||
        !Number.isFinite(options.waitSeconds ?? 0) ||
        (options.waitSeconds ?? 0) < 0
      )
        throw new Error('Invalid path duration');

      self.state[name] = {
        options,
        points,
        lengths,
        total,
        speed,
        origin: { ...self.position },
        distance: 0,
        direction: 1,
        paused: options.startPaused ?? false,
        wait: 0,
      } satisfies PathState;
    },
    step(self, ctx, name) {
      const s = self.state[name] as PathState;
      const { options, points, lengths, total, speed } = s;
      if (s.paused || total === 0) return;
      if (s.wait > 0) {
        s.wait--;
        return;
      }
      let d = s.distance + speed * ctx.dt * s.direction;
      if (d >= total || d <= 0) {
        if (options.mode === 'once') {
          d = Math.max(0, Math.min(total, d));
          s.paused = true;
        } else if (options.mode === 'loop') d = ((d % total) + total) % total;
        else {
          const phase = ((d % (2 * total)) + 2 * total) % (2 * total);
          d = phase <= total ? phase : 2 * total - phase;
          s.direction = d === 0 ? 1 : d === total ? -1 : s.direction * (phase < total ? 1 : -1);
        }
        s.wait = Math.round((options.waitSeconds ?? 0) / ctx.dt);
      }
      s.distance = d;
      let i = 1;
      while (i < points.length - 1 && lengths[i] < d) i++;
      const a = points[i - 1],
        b = points[i];
      const t =
        lengths[i] === lengths[i - 1] ? 0 : (d - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
      position.x = s.origin.x + a.x + (b.x - a.x) * t;
      position.y = s.origin.y + a.y + (b.y - a.y) * t;
      position.z = s.origin.z + a.z + (b.z - a.z) * t;
      const previous = self.position,
        oldX = previous.x,
        oldY = previous.y,
        oldZ = previous.z;
      self.setPosition(ctx, position);
      carryRiders(self, ctx, oldX, oldY, oldZ);
    },
    handle(actor) {
      const name = actor.class.order.find((key) => actor.class.spec.components[key] === component);
      if (!name) throw new Error('Movement does not belong to actor');
      return {
        play() {
          (actor.state[name] as PathState).paused = false;
        },
        pause() {
          (actor.state[name] as PathState).paused = true;
        },
        reverse() {
          const s = actor.state[name] as PathState;
          s.direction *= -1;
          s.paused = false;
        },
      };
    },
  };
  return component;
}

describeComponent({
  name: 'waypointMovement',
  description: 'Move the root along a relative polyline with per-actor controls.',

  options: {
    points: {
      description:
        'Path offsets [x,y,z] relative to spawn; legacy {x,y,z} objects are also accepted.',
      items: { description: 'Relative path point.', type: 'vec3', unit: 'metres' },
      type: 'array',
      unit: 'metres',
    },
    seconds: {
      description: 'Whole-path duration; must be positive; defaults to one.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
    speed: {
      description: 'Override path speed derived from duration.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    mode: {
      description: 'Path traversal mode.',
      type: 'enum',
      values: ['once', 'loop', 'pingPong'],
    },
    startPaused: {
      description: 'Start paused; defaults to false.',
      type: 'boolean',
    },
    waitSeconds: {
      description: 'Pause at path endpoints; defaults to zero.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
  },
});
