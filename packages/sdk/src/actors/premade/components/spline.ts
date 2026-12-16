import { Transform as T } from '../../../ecs';
import type { Vec3 } from '../../../types';
import type { ActorHandle } from '../../types';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';

/**
 * World-space distance queries over an authored local path.
 *
 * @example const path: SplinePath = splineOf(actor, 'path');
 */
export interface SplinePath {
  readonly length: number;
  pointAt(distance: number, out: Vec3): Vec3;
  directionAt(distance: number, out: Vec3): Vec3;
  closestDistance(point: Readonly<Vec3>): number;
}
const factories = new WeakMap<ActorComponent, (entity: number) => SplinePath>();

/**
 * Author a local linear or uniformly sampled Catmull-Rom path.
 *
 * @param points
 * @param opts
 * @example const path = spline([[0, 0, 0], [0, 0, 5]]);
 */
export function spline(
  points: readonly (readonly [number, number, number])[],
  opts: ComponentOptions & { closed?: boolean; curve?: 'linear' | 'catmullRom' } = {},
): ActorComponent {
  if (
    points.length < 2 ||
    points.some((p) => (p as readonly number[]).length !== 3 || p.some((v) => !Number.isFinite(v)))
  )
    throw new Error('Spline needs at least two finite points');
  const closed = opts.closed ?? false;
  const segments = points.length - (closed ? 0 : 1);
  const samples = opts.curve === 'linear' ? 1 : 64;
  const vertices = new Float64Array((segments * samples + 1) * 3);
  for (let i = 0; i <= segments * samples; i++) {
    const segment = Math.min(segments - 1, Math.floor(i / samples));
    const t = i / samples - segment;
    for (let axis = 0; axis < 3; axis++) {
      const at = (index: number): number =>
        points[
          closed
            ? (index + points.length) % points.length
            : Math.max(0, Math.min(points.length - 1, index))
        ][axis];
      const a = at(segment - 1),
        b = at(segment),
        c = at(segment + 1),
        d = at(segment + 2);
      vertices[i * 3 + axis] =
        samples === 1
          ? b + (c - b) * t
          : 0.5 *
            (2 * b +
              (c - a) * t +
              (2 * a - 5 * b + 4 * c - d) * t * t +
              (-a + 3 * b - 3 * c + d) * t * t * t);
    }
  }
  const paths = new Map<number, SplinePath>();
  const get = (entity: number): SplinePath => {
    let path = paths.get(entity);
    if (!path) {
      path = new SampledPath(entity, vertices, closed);
      paths.set(entity, path);
    }
    return path;
  };
  const component: ActorComponent = {
    ...opts,
    kind: 'scene',
    create(self, _ctx, name) {
      get(self.component(name));
    },
  };
  factories.set(component, get);
  return component;
}

/**
 * Get a component's world-space spline queries; rejects other component types.
 *
 * @param actor
 * @param component
 * @example splineOf(actor, 'path').pointAt(2, position);
 */
export function splineOf(actor: ActorHandle, component: string): SplinePath {
  const factory = factories.get(actor.class.spec.components[component]);
  if (!factory) throw new Error(`Not a spline component: ${component}`);
  return factory(actor.component(component));
}

class SampledPath implements SplinePath {
  private readonly distances: Float64Array;
  private sx = NaN;
  private sy = NaN;
  private sz = NaN;
  private readonly a = { x: 0, y: 0, z: 0 };
  private readonly b = { x: 0, y: 0, z: 0 };
  constructor(
    private readonly entity: number,
    private readonly vertices: Float64Array,
    private readonly closed: boolean,
  ) {
    this.distances = new Float64Array(vertices.length / 3);
  }
  private measure(): void {
    const e = this.entity;
    if (this.sx === T.sx[e] && this.sy === T.sy[e] && this.sz === T.sz[e]) return;
    this.sx = T.sx[e];
    this.sy = T.sy[e];
    this.sz = T.sz[e];
    for (let i = 1; i < this.distances.length; i++) {
      const j = i * 3,
        v = this.vertices;
      this.distances[i] =
        this.distances[i - 1] +
        Math.hypot(
          (v[j] - v[j - 3]) * this.sx,
          (v[j + 1] - v[j - 2]) * this.sy,
          (v[j + 2] - v[j - 1]) * this.sz,
        );
    }
  }
  get length(): number {
    this.measure();
    return this.distances[this.distances.length - 1];
  }
  private world(index: number, out: Vec3): Vec3 {
    const e = this.entity,
      v = this.vertices,
      j = index * 3;
    const x = v[j] * this.sx,
      y = v[j + 1] * this.sy,
      z = v[j + 2] * this.sz;
    const qx = T.qx[e],
      qy = T.qy[e],
      qz = T.qz[e],
      qw = T.qw[e];
    const tx = 2 * (qy * z - qz * y),
      ty = 2 * (qz * x - qx * z),
      tz = 2 * (qx * y - qy * x);
    out.x = T.x[e] + x + qw * tx + qy * tz - qz * ty;
    out.y = T.y[e] + y + qw * ty + qz * tx - qx * tz;
    out.z = T.z[e] + z + qw * tz + qx * ty - qy * tx;
    return out;
  }
  private segment(distance: number): number {
    const length = this.length;
    const d =
      this.closed && length > 0
        ? ((distance % length) + length) % length
        : Math.max(0, Math.min(length, distance));
    let lo = 1,
      hi = this.distances.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.distances[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    this.world(lo - 1, this.a);
    this.world(lo, this.b);
    return lo;
  }
  pointAt(distance: number, out: Vec3): Vec3 {
    const i = this.segment(distance),
      length = this.length;
    const d =
      this.closed && length > 0
        ? ((distance % length) + length) % length
        : Math.max(0, Math.min(length, distance));
    const span = this.distances[i] - this.distances[i - 1];
    const t = span > 0 ? (d - this.distances[i - 1]) / span : 0;
    out.x = this.a.x + (this.b.x - this.a.x) * t;
    out.y = this.a.y + (this.b.y - this.a.y) * t;
    out.z = this.a.z + (this.b.z - this.a.z) * t;
    return out;
  }
  directionAt(distance: number, out: Vec3): Vec3 {
    const index = this.segment(distance);
    let dx = this.b.x - this.a.x,
      dy = this.b.y - this.a.y,
      dz = this.b.z - this.a.z;
    let length = Math.hypot(dx, dy, dz);
    for (let j = 1; length === 0 && j < this.distances.length; j++) {
      const i = (index - 1 + j) % (this.distances.length - 1);
      this.world(i, this.a);
      this.world(i + 1, this.b);
      dx = this.b.x - this.a.x;
      dy = this.b.y - this.a.y;
      dz = this.b.z - this.a.z;
      length = Math.hypot(dx, dy, dz);
    }
    out.x = length ? dx / length : 0;
    out.y = length ? dy / length : 0;
    out.z = length ? dz / length : 1;
    return out;
  }
  closestDistance(point: Readonly<Vec3>): number {
    this.measure();
    let best = Infinity,
      distance = 0;
    for (let i = 1; i < this.distances.length; i++) {
      this.world(i - 1, this.a);
      this.world(i, this.b);
      const dx = this.b.x - this.a.x,
        dy = this.b.y - this.a.y,
        dz = this.b.z - this.a.z;
      const span = dx * dx + dy * dy + dz * dz;
      const t = span
        ? Math.max(
            0,
            Math.min(
              1,
              ((point.x - this.a.x) * dx + (point.y - this.a.y) * dy + (point.z - this.a.z) * dz) /
                span,
            ),
          )
        : 0;
      const squared =
        (point.x - this.a.x - dx * t) ** 2 +
        (point.y - this.a.y - dy * t) ** 2 +
        (point.z - this.a.z - dz * t) ** 2;
      if (squared < best) {
        best = squared;
        distance = this.distances[i - 1] + (this.distances[i] - this.distances[i - 1]) * t;
      }
    }
    return distance;
  }
}

describeComponent({
  name: 'spline',
  description: 'World-space distance queries over a local path.',

  options: {
    points: {
      description: 'Local control points.',
      type: 'array',
      items: { description: 'Control point.', type: 'vec3', unit: 'metres' },
    },
    closed: { description: 'Wrap distances around a closed path.', type: 'boolean' },
    curve: {
      description: 'Interpolation between control points.',
      type: 'enum',
      values: ['linear', 'catmullRom'],
    },
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local translation.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
    scale: { description: 'Local per-axis scale.', type: 'vec3' },
  },
});
