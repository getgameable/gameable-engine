/** Load-time nearest-vertex lookups for the mouth's passes, by cells instead of a scan of every vertex. */

/**
 * Take vertex `v` at squared distance `d` into the nearest list (`distances` ascending, `closest` its
 * vertices). Ordered by distance, then by vertex id: the order a scan in ascending ids with a strict
 * `d < distances[k]` leaves them in, where an equal distance never displaces an earlier vertex. So the
 * list is the same whatever order the vertices are read in.
 *
 * @param v Vertex id.
 * @param d Its squared distance.
 * @param closest The list's vertices, nearest first.
 * @param distances Their squared distances (Infinity in an empty slot).
 * @param cut A vertex at this squared distance or more is never taken.
 * @example
 * take(v, d, closest, distances, Infinity);
 */
export function take(
  v: number,
  d: number,
  closest: Uint32Array,
  distances: Float64Array,
  cut: number,
): void {
  const last = closest.length - 1;
  if (d >= cut || !(d < distances[last] || (d === distances[last] && v < closest[last]))) return;
  let at = last;
  while (at > 0 && (d < distances[at - 1] || (d === distances[at - 1] && v < closest[at - 1]))) {
    distances[at] = distances[at - 1];
    closest[at] = closest[at - 1];
    at--;
  }
  distances[at] = d;
  closest[at] = v;
}

/** Some vertices of a head by cell; `nearest` reads them in rings of cells around a point. */
export interface NearestVertices {
  /**
   * Fill `closest` / `distances` (their length is how many) with the nearest of the indexed vertices,
   * exactly as a scan of them in ascending ids with `take` would, then stop reading once no unread vertex
   * can be nearer than the last one kept, or than `cut`.
   *
   * @param point Centre, xyz.
   * @param closest Vertex ids, nearest first (filled).
   * @param distances Their squared distances; Infinity in a slot left empty (filled).
   * @param cut Squared distance at which a vertex is never taken (Infinity for none).
   */
  nearest(
    point: ArrayLike<number>,
    closest: Uint32Array,
    distances: Float64Array,
    cut: number,
  ): void;
}

/**
 * Index the vertices `ids` of `rest` by cells of `cell` metres.
 *
 * @param rest Vertices, xyz.
 * @param ids The vertices to index, each once.
 * @param cell Cell size in metres: about the distance at which a point's nearest usually lie.
 * @returns The index.
 * @example
 * const index = nearestVertices(rest, candidates, 0.004);
 * closest.fill(0); distances.fill(Infinity);
 * index.nearest(p, closest, distances, Infinity);
 */
export function nearestVertices(
  rest: ArrayLike<number>,
  ids: ArrayLike<number>,
  cell: number,
): NearestVertices {
  if (!ids.length) return { nearest() {} };
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ids.length; i++)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], rest[ids[i] * 3 + a]);
      hi[a] = Math.max(hi[a], rest[ids[i] * 3 + a]);
    }
  const size = [0, 1, 2].map((a) => Math.floor((hi[a] - lo[a]) / cell) + 1);
  const cellOf = (x: number, a: number) => Math.floor((x - lo[a]) / cell);
  const start = new Uint32Array(size[0] * size[1] * size[2] + 1);
  const cells = new Uint32Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    const v = ids[i];
    cells[i] =
      cellOf(rest[v * 3], 0) +
      size[0] * (cellOf(rest[v * 3 + 1], 1) + size[1] * cellOf(rest[v * 3 + 2], 2));
    start[cells[i] + 1]++;
  }
  for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c];
  const sorted = new Uint32Array(ids.length),
    fill = start.slice(0, -1);
  for (let i = 0; i < ids.length; i++) sorted[fill[cells[i]]++] = ids[i];
  return {
    nearest(point, closest, distances, cut) {
      const px = cellOf(point[0], 0),
        py = cellOf(point[1], 1),
        pz = cellOf(point[2], 2);
      if (!Number.isFinite(px + py + pz)) return;
      // The ring past which no cell of the grid is left.
      const last = Math.max(px, size[0] - 1 - px, py, size[1] - 1 - py, pz, size[2] - 1 - pz);
      const kept = closest.length - 1;
      const read = (c: number) => {
        for (let i = start[c]; i < start[c + 1]; i++) {
          const v = sorted[i];
          take(
            v,
            (point[0] - rest[v * 3]) ** 2 +
              (point[1] - rest[v * 3 + 1]) ** 2 +
              (point[2] - rest[v * 3 + 2]) ** 2,
            closest,
            distances,
            cut,
          );
        }
      };
      for (let r = 0; r <= last; r++) {
        // A vertex in ring r (r cells away on some axis) is more than r - 1 cells away on that axis;
        // a thousandth less, so rounding never decides it.
        const bound = Math.max(0, (r - 1) * cell * 0.999) ** 2;
        if (r > 1 && (bound >= cut || bound > distances[kept])) return;
        for (let z = Math.max(0, pz - r); z <= Math.min(size[2] - 1, pz + r); z++)
          for (let y = Math.max(0, py - r); y <= Math.min(size[1] - 1, py + r); y++) {
            const row = size[0] * (y + size[1] * z);
            if (Math.abs(z - pz) === r || Math.abs(y - py) === r)
              for (let x = Math.max(0, px - r); x <= Math.min(size[0] - 1, px + r); x++)
                read(row + x);
            else {
              // inside the ring's faces in y and z, only its two ends along x are r cells away
              if (px - r >= 0 && px - r < size[0]) read(row + px - r);
              if (r > 0 && px + r >= 0 && px + r < size[0]) read(row + px + r);
            }
          }
      }
    },
  };
}
