import type { Vec3 } from '../../../types';
import { actors } from '../../query';
import { splineOf } from '../components/spline';
import type { DriveRequest } from './aiDriveState';

type Line = Extract<DriveRequest, { kind: 'line' }>;
const a = { x: 0, y: 0, z: 0 };
const b = { x: 0, y: 0, z: 0 };
/**
 * Resolve and sample a spline or explicitly ordered TargetPoint names once, outside tick.
 *
 * @param line Named spline component or ordered TargetPoint names.
 * @param loop Close the line.
 * @returns Flat world coordinates.
 * @example const line = sampleLine(['start', 'bend'], true);
 */
export function sampleLine(
  line: { actor: string; component: string } | readonly string[],
  loop: boolean,
) {
  const points: number[] = [],
    names: number[] = [];
  let source = 0;
  if (Array.isArray(line)) {
    if (line.length < 2) throw new Error('Racing line needs at least two TargetPoints');
    for (const name of line as readonly string[]) {
      const actor = actors.named(name);
      if (!actor || actor.class.name !== 'TargetPoint')
        throw new Error(`Missing TargetPoint: ${name}`);
      names.push(actor.entity);
      const p = actor.position;
      points.push(p.x, p.y, p.z);
    }
    if (loop) points.push(points[0], points[1], points[2]);
  } else {
    const ref = line as { actor: string; component: string };
    const actor = actors.named(ref.actor);
    if (!actor) throw new Error(`Missing racing line actor: ${ref.actor}`);
    source = actor.entity;
    const path = splineOf(actor, ref.component);
    if (path.length <= 0) throw new Error('Racing line has zero length');
    const count = Math.max(2, Math.ceil(path.length / 2));
    for (let i = 0; i <= count; i++) {
      path.pointAt((path.length * i) / count, a);
      points.push(a.x, a.y, a.z);
    }
    if (loop && Math.hypot(points[0] - a.x, points[2] - a.z) > 0.01)
      points.push(points[0], points[1], points[2]);
  }
  const sampled: number[] = [];
  let total = 0;
  for (let j = 3; j < points.length; j += 3) {
    const dx = points[j] - points[j - 3],
      dy = points[j + 1] - points[j - 2],
      dz = points[j + 2] - points[j - 1];
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const steps = Math.max(1, Math.ceil(length / 2));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      sampled.push(points[j - 3] + dx * t, points[j - 2] + dy * t, points[j - 1] + dz * t);
    }
    total += length;
  }
  if (total < 0.01) throw new Error('Racing line has zero horizontal length');
  sampled.push(points[points.length - 3], points[points.length - 2], points[points.length - 1]);
  return { points: sampled, source, names };
}
/**
 * Read a clamped or wrapped sample into borrowed storage.
 *
 * @param line Saved line.
 * @param index Sample index.
 * @param out Borrowed point.
 */
function point(line: Line, index: number, out: Vec3): void {
  const n = line.points.length / 3 - 1;
  const i = line.loop ? ((index % n) + n) % n : Math.max(0, Math.min(n, index));
  out.x = line.points[i * 3];
  out.y = line.points[i * 3 + 1];
  out.z = line.points[i * 3 + 2];
}
/**
 * Bounded segment projection then distance lookahead. Only initial acquisition searches the whole line.
 *
 * @param line Saved progress.
 * @param position Chassis position.
 * @param lookAhead Desired distance ahead.
 * @param out Borrowed target.
 * @param tangent Borrowed direction.
 * @returns Preview curvature in radians/metre.
 * @example racingTarget(line, car.position, 8, target, tangent);
 */
export function racingTarget(
  line: Line,
  position: Vec3,
  lookAhead: number,
  out: Vec3,
  tangent: Vec3,
): number {
  const n = line.points.length / 3 - 1;
  let best = Infinity,
    segment = line.segment,
    fraction = 0;
  const start = segment < 0 ? 0 : segment - 3;
  const end = segment < 0 ? n - 1 : segment + 6;
  for (let j = start; j <= end; j++) {
    if (!line.loop && (j < 0 || j >= n)) continue;
    point(line, j, a);
    point(line, j + 1, b);
    const dx = b.x - a.x,
      dz = b.z - a.z,
      span = dx * dx + dz * dz;
    const t = span
      ? Math.max(0, Math.min(1, ((position.x - a.x) * dx + (position.z - a.z) * dz) / span))
      : 0;
    const squared = (position.x - a.x - t * dx) ** 2 + (position.z - a.z - t * dz) ** 2;
    if (squared < best) {
      best = squared;
      segment = j;
      fraction = t;
    }
  }
  line.segment = line.loop ? ((segment % n) + n) % n : segment;
  point(line, segment, a);
  point(line, segment + 1, b);
  let remaining = lookAhead + fraction * Math.hypot(b.x - a.x, b.z - a.z);
  let curvature = 0,
    previousX = 0,
    previousZ = 0;
  // Even on a tiny loop or an exceptionally long lookahead, initialize output
  // from this car's own line; never reuse the preceding controller's scratch.
  out.x = b.x;
  out.y = b.y;
  out.z = b.z;
  tangent.x = b.x - a.x;
  tangent.y = 0;
  tangent.z = b.z - a.z;
  let selected = false;
  for (let k = 0; k <= n && k < 64; k++) {
    point(line, segment + k, a);
    point(line, segment + k + 1, b);
    const dx = b.x - a.x,
      dz = b.z - a.z,
      length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const ux = dx / length,
      uz = dz / length;
    if (previousX !== 0 || previousZ !== 0)
      curvature = Math.max(
        curvature,
        Math.acos(Math.max(-1, Math.min(1, ux * previousX + uz * previousZ))) / Math.max(2, length),
      );
    previousX = ux;
    previousZ = uz;
    if (!selected && (remaining <= length || (!line.loop && segment + k === n - 1))) {
      const t = Math.min(1, remaining / length);
      out.x = a.x + dx * t + uz * line.lateralOffset;
      out.y = a.y + (b.y - a.y) * t;
      out.z = a.z + dz * t - ux * line.lateralOffset;
      tangent.x = ux;
      tangent.y = 0;
      tangent.z = uz;
      selected = true;
    }
    remaining -= length;
    if (remaining < -lookAhead) break;
  }
  line.distance = best;
  return curvature;
}
