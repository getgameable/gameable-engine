/** Logical cells are the collision authority; static bodies mirror these walls. */
export function parseGrid(rows: readonly string[], wraps: readonly number[]) {
  const width = rows[0]?.length ?? 0;
  if (!width || rows.some((r) => r.length !== width || /[^#.o ]/.test(r)))
    throw new Error('Expected equal, nonempty rows using # . o or space');
  if (
    wraps.some((z) => z < 0 || z >= rows.length || rows[z][0] === '#' || rows[z][width - 1] === '#')
  )
    throw new Error('Tunnel endpoints must be open');
  return { width, height: rows.length, rows, wraps };
}
export type Grid = ReturnType<typeof parseGrid>;
// north, east, south, west. Facing always uses the SDK setYaw helper.
export const DX = [0, 1, 0, -1];
export const DZ = [-1, 0, 1, 0];
export function neighbor(grid: Grid, cell: number, direction: number): number {
  if (direction < 0) return -1;
  let x = (cell % grid.width) + DX[direction];
  const z = Math.floor(cell / grid.width) + DZ[direction];
  if (z < 0 || z >= grid.height) return -1;
  if (x < 0 || x >= grid.width) {
    if (!grid.wraps.includes(z)) return -1;
    x = (x + grid.width) % grid.width;
  }
  return grid.rows[z][x] === '#' ? -1 : z * grid.width + x;
}
/** Preallocated breadth-first search, including tunnel edges. */
export function createNavigator(grid: Grid) {
  const queue = new Int32Array(grid.width * grid.height);
  const distance = new Int32Array(queue.length);
  return function next(from: number, target: number): number {
    if (from === target) return from;
    distance.fill(-1);
    let head = 0,
      tail = 1;
    queue[0] = target;
    distance[target] = 0;
    while (head < tail) {
      const cell = queue[head++];
      for (let d = 0; d < 4; d++) {
        const n = neighbor(grid, cell, d);
        if (n < 0 || distance[n] >= 0) continue;
        distance[n] = distance[cell] + 1;
        queue[tail++] = n;
      }
    }
    let best = from,
      cost = Infinity;
    for (let d = 0; d < 4; d++) {
      const n = neighbor(grid, from, d);
      if (n >= 0 && distance[n] >= 0 && distance[n] < cost) {
        best = n;
        cost = distance[n];
      }
    }
    return best;
  };
}
