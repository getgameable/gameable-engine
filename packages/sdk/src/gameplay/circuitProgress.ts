/**
 * A world-space point.
 *
 * @example const p: CircuitPoint = [0, 0, 0];
 */
export type CircuitPoint = readonly [number, number, number];
/**
 * Gate plane faces local +Z; angles are radians, extents are half sizes.
 *
 * @example const gate: CircuitGate = { position: [0,0,10], yaw: 0, halfExtents: [3,2,1] };
 */
export interface CircuitGate {
  position: CircuitPoint;
  yaw: number;
  halfExtents: CircuitPoint;
  /**
   * Local safe-pose offset; defaults to [0, 1, -1].
   */
  respawnOffset?: CircuitPoint;
  /** Accept reverse crossings too when false; defaults to true. */
  forwardOnly?: boolean;
}
/**
 * Forward swept plane hit fraction, or -1. Starting on the plane is not a crossing.
 *
 * @param gate Gate geometry.
 * @param from Previous position.
 * @param to Current position.
 * @returns Fraction in (0,1], or -1.
 * @example console.log(crossingFraction({position:[0,0,0],yaw:0,halfExtents:[1,1,1]}, [0,0,-2], [0,0,2]));
 */
export function crossingFraction(gate: CircuitGate, from: CircuitPoint, to: CircuitPoint): number {
  const s = Math.sin(gate.yaw),
    c = Math.cos(gate.yaw),
    p = gate.position;
  const a = (from[0] - p[0]) * s + (from[2] - p[2]) * c;
  const b = (to[0] - p[0]) * s + (to[2] - p[2]) * c;
  if (!(a < 0 && b >= 0) && !(gate.forwardOnly === false && a > 0 && b <= 0)) return -1;
  const t = -a / (b - a);
  const x = from[0] + (to[0] - from[0]) * t - p[0];
  const y = from[1] + (to[1] - from[1]) * t - p[1];
  const z = from[2] + (to[2] - from[2]) * t - p[2];
  return Math.abs(x * c - z * s) <= gate.halfExtents[0] && Math.abs(y) <= gate.halfExtents[1]
    ? t
    : -1;
}
/**
 * Clamped arc progress on a section's polyline, never another section of the track.
 *
 * @param point Current position.
 * @param line Ordered section vertices, including both gate centres.
 * @returns Arc distance at the closest section point; equal distances prefer earlier arc.
 * @example console.log(sectionDistance([0,0,3], [[0,0,0],[0,0,10]]));
 */
export function sectionDistance(point: CircuitPoint, line: readonly CircuitPoint[]): number {
  let nearest = Infinity,
    result = 0,
    arc = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2];
    const length2 = x * x + y * y + z * z,
      length = Math.sqrt(length2);
    const t = length2
      ? Math.max(
          0,
          Math.min(
            1,
            ((point[0] - a[0]) * x + (point[1] - a[1]) * y + (point[2] - a[2]) * z) / length2,
          ),
        )
      : 0;
    const dx = point[0] - a[0] - t * x,
      dy = point[1] - a[1] - t * y,
      dz = point[2] - a[2] - t * z;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance < nearest) {
      nearest = distance;
      result = arc + t * length;
    }
    arc += length;
  }
  return result;
}
