// k-DOP half-space intersection. Ten-plane mode bevels the bounds with diagonals perpendicular to X.
// No inflation: coplanar inputs retain zero thickness; duplicate points collapse.

/**
 * Fit 10X, 18 or 26 outward support planes and return convex-hull xyz points.
 * No decomposition or padding is applied. Pre-bake build scale into the vertices.
 *
 * @param vertices Nonempty finite mesh-local xyz points.
 * @param count Number of support directions; 10 means the 10X variant.
 * @returns Packed convex hull vertices for engine convex geometry.
 * @example const points = fitKDop(new Float32Array([-1,-1,-1,1,1,1]), 26);
 */
export function fitKDop(vertices: Float32Array, count: 10 | 18 | 26): Float32Array {
  if (!vertices.length || vertices.length % 3 || vertices.some((v) => !Number.isFinite(v)))
    throw new Error('Expected nonempty finite xyz vertices');
  if (![10, 18, 26].includes(count)) throw new Error('Expected 10, 18 or 26 planes');
  const normals: number[][] = [];
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) {
        const n = [x, y, z],
          size = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (!size || (size === 3 && count !== 26) || (size === 2 && count === 10 && x !== 0))
          continue;
        const length = Math.sqrt(size);
        normals.push(n.map((v) => v / length));
      }
  const supports = normals.map((n) => {
    let d = -Infinity;
    for (let i = 0; i < vertices.length; i += 3)
      d = Math.max(d, n[0] * vertices[i] + n[1] * vertices[i + 1] + n[2] * vertices[i + 2]);
    return d;
  });
  const cross = (a: number[], b: number[]): number[] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const epsilon = 1e-7 * Math.max(1, ...supports.map(Math.abs));
  const points: number[][] = [];
  for (let a = 0; a < normals.length; a++)
    for (let b = a + 1; b < normals.length; b++)
      for (let c = b + 1; c < normals.length; c++) {
        const bc = cross(normals[b], normals[c]),
          ca = cross(normals[c], normals[a]),
          ab = cross(normals[a], normals[b]);
        const det = dot(normals[a], bc);
        if (Math.abs(det) < 1e-10) continue;
        const p = [0, 1, 2].map(
          (i) => (supports[a] * bc[i] + supports[b] * ca[i] + supports[c] * ab[i]) / det,
        );
        if (normals.some((n, i) => dot(n, p) > supports[i] + epsilon)) continue;
        if (!points.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < epsilon))
          points.push(p);
      }
  return new Float32Array(points.flat());
}
