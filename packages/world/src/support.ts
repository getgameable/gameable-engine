/**
 * Sample the top of static ground, in metres; null means a hole.
 *
 * @example const floor: FloorAt = () => 0;
 */
export type FloorAt = (x: number, z: number) => number | null;

/**
 * Ground support measured at load time.
 *
 * @example const result: Support = checkSupport(() => 0, { x: 0, y: 1, z: 0 }, { centre: [0, 0, 0], radius: 2 });
 */
export interface Support {
  spawn: { x: number; y: number; z: number };
  moved: boolean;
  coverage: number;
  radius: number;
  messages: string[];
}

/**
 * Check spawn and walk support without changing the supplied records.
 *
 * @param floorAt Static ground sampler.
 * @param spawn Requested feet position.
 * @param spawn.x Horizontal x coordinate in metres.
 * @param spawn.y Feet height in metres.
 * @param spawn.z Horizontal z coordinate in metres.
 * @param walk Requested walk circle.
 * @param walk.centre Centre of the walk circle in metres.
 * @param walk.radius Walk radius in metres.
 * @param opts Sampling distance and minimum supported share.
 * @param opts.step Sample spacing in metres; defaults to 0.5.
 * @param opts.minCoverage Minimum supported share; defaults to 0.95.
 * @returns Corrected spawn, supported radius and diagnostics.
 * @example const support = checkSupport(() => 0, { x: 0, y: 2, z: 0 }, { centre: [0, 0, 0], radius: 4 });
 */
export function checkSupport(
  floorAt: FloorAt,
  spawn: { x: number; y: number; z: number },
  walk: { centre: [number, number, number]; radius: number },
  opts: { step?: number; minCoverage?: number } = {},
): Support {
  const step = opts.step ?? 0.5;
  const minCoverage = opts.minCoverage ?? 0.95;
  if (
    !Number.isFinite(step) ||
    step <= 0 ||
    !Number.isFinite(walk.radius) ||
    walk.radius < 0 ||
    !Number.isFinite(minCoverage) ||
    minCoverage < 0 ||
    minCoverage > 1
  )
    throw new Error('Invalid floor support sampling options');
  const result: Support = {
    spawn: { ...spawn },
    moved: false,
    coverage: 0,
    radius: Math.min(step, walk.radius),
    messages: [],
  };
  const height = floorAt(spawn.x, spawn.z);
  if (height !== null) result.spawn.y = height;
  else {
    // Grid candidates sorted into Euclidean rings: the first supported point is the nearest
    // sampled point, with stable x/z order for ties (square perimeters alone are not nearest).
    const candidates: { x: number; z: number; distance: number }[] = [];
    const count = Math.floor(walk.radius / step);
    for (let x = -count; x <= count; x++) {
      for (let z = -count; z <= count; z++) {
        const distance = Math.hypot(x * step, z * step);
        if (distance > 0 && distance <= walk.radius)
          candidates.push({ x: spawn.x + x * step, z: spawn.z + z * step, distance });
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    for (const point of candidates) {
      const y = floorAt(point.x, point.z);
      if (y === null) continue;
      result.spawn = { x: point.x, y, z: point.z };
      result.moved = true;
      result.messages.push(
        `the spawn at (${String(spawn.x)}, ${String(spawn.z)}) has no floor under it; moved it to (${String(point.x)}, ${String(point.z)})`,
      );
      break;
    }
    if (!result.moved) {
      result.messages.push(
        `the spawn at (${String(spawn.x)}, ${String(spawn.z)}) has no floor under it; no floor found within ${String(walk.radius)} m`,
      );
      return result;
    }
  }
  const rings = Math.ceil(walk.radius / step);
  const total = new Uint32Array(rings + 1);
  const supported = new Uint32Array(rings + 1);
  const count = Math.floor(walk.radius / step);
  let all = 0,
    good = 0;
  for (let x = -count; x <= count; x++) {
    for (let z = -count; z <= count; z++) {
      const distance = Math.hypot(x * step, z * step);
      if (distance > walk.radius) continue;
      const ring = Math.ceil(distance / step);
      total[ring]++;
      all++;
      if (floorAt(walk.centre[0] + x * step, walk.centre[2] + z * step) !== null) {
        supported[ring]++;
        good++;
      }
    }
  }
  result.coverage = all > 0 ? good / all : 0;
  let seen = 0,
    covered = 0;
  for (let ring = 0; ring <= rings; ring++) {
    seen += total[ring];
    covered += supported[ring];
    const radius = Math.min(ring * step, walk.radius);
    if (radius >= step && seen > 0 && covered / seen >= minCoverage) result.radius = radius;
  }
  if (result.radius < walk.radius)
    result.messages.push(
      `only ${String(Math.round(result.coverage * 100))}% of the walk area has floor under it; the walk limit is now ${String(result.radius)} m instead of ${String(walk.radius)} m`,
    );
  return result;
}

/**
 * Stand feet on the floor only when they are inside it.
 *
 * @param floorAt Static ground sampler.
 * @param pos Actor feet.
 * @param pos.x Horizontal x coordinate in metres.
 * @param pos.y Feet height in metres.
 * @param pos.z Horizontal z coordinate in metres.
 * @returns Corrected height and whether support is missing.
 * @example const grounded = groundActor(() => 0, { x: 0, y: -0.2, z: 0 });
 */
export function groundActor(
  floorAt: FloorAt,
  pos: { x: number; y: number; z: number },
): { y: number; lifted: number | null; unsupported: boolean } {
  const floor = floorAt(pos.x, pos.z);
  return {
    y: floor === null ? pos.y : Math.max(pos.y, floor),
    lifted: floor !== null && floor > pos.y ? floor - pos.y : null,
    unsupported: floor === null,
  };
}
