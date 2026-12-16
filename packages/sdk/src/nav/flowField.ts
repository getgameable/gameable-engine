import type { FlowField, NavGrid, NavPoint } from './types';

/** Grid access shared by navigation's preallocated searches. */
interface FieldGrid extends NavGrid {
  /**
   * @param x World x.
   * @param z World z.
   * @returns Cell index, or -1 outside the grid.
   */
  readonly cell: (x: number, z: number) => number;
  /**
   * @param cell Cell index.
   * @returns Whether an agent may occupy the cell.
   */
  walkable(cell: number): boolean;
  /** Allowed row-major moves, one bit per neighbour. */
  readonly neighbours: Uint8Array;
  /** Cell index offsets in the same order as the neighbour bits. */
  readonly offsets: Int32Array;
  /** Immutable world x centres shared by all fields on this grid. */
  readonly centersX: Float64Array;
  /** Immutable world z centres shared by all fields on this grid. */
  readonly centersZ: Float64Array;
  /**
   * @param goal Goal cell index.
   * @param distances Receives integration costs.
   * @param targets Receives the lowest-cost neighbour per cell.
   * @returns Nothing.
   */
  integrate(goal: number, distances: Float64Array, targets: Int32Array): void;
  revision: number;
}

/**
 * Construct an integration field with storage owned by this field.
 *
 * @param grid Internal grid access and shared search scratch.
 * @returns An initially unset field. After a grid edit the field recomputes towards its goal on its
 *   next query, so a field never goes stale; call `setGoal` again only to move the goal.
 * @example
 * ```ts
 * import { createNavGrid } from 'gameable';
 * const grid = createNavGrid({ min: [0, 0], max: [20, 20] });
 * grid.buildFlat();
 * const field = grid.createFlowField();
 * field.setGoal(10, 10);
 * ```
 */
export function createFlowField(grid: FieldGrid): FlowField {
  const distances = new Float64Array(grid.cols * grid.rows);
  distances.fill(Infinity);
  // Shared centres preserve off-centre aiming without fractional helper returns.
  const centersX = grid.centersX,
    centersZ = grid.centersZ;
  const targets = new Int32Array(distances.length);
  targets.fill(-1);
  const cellAt = grid.cell;
  const scale = grid.cellSize / 5;
  let goal = -1;
  let revision = -1;
  // The goal as asked for, so an edit can re-integrate towards it.
  let wanted = false;
  let goalX = 0;
  let goalZ = 0;

  /**
   * Integrate towards the asked-for goal.
   *
   * @returns Whether the goal cell is walkable.
   */
  function integrate(): boolean {
    goal = cellAt(goalX, goalZ);
    revision = grid.revision;
    distances.fill(Infinity);
    targets.fill(-1);
    if (!grid.walkable(goal)) {
      goal = -1;
      return false;
    }
    grid.integrate(goal, distances, targets);
    return true;
  }

  /** Re-integrate once after the grid changed (an obstacle added or removed). */
  function refresh(): void {
    if (wanted && revision !== grid.revision) integrate();
  }

  return {
    /**
     * Integrate all connected cells from the goal.
     *
     * @param x Goal x.
     * @param z Goal z.
     * @returns Whether the goal is walkable.
     */
    setGoal(x: number, z: number): boolean {
      const nextGoal = cellAt(x, z);
      // Integration is a pure function of the goal cell and connectivity revision.
      if (wanted && nextGoal === cellAt(goalX, goalZ) && revision === grid.revision) {
        return goal >= 0;
      }
      wanted = true;
      goalX = x;
      goalZ = z;
      return integrate();
    },
    /**
     * Aim at the lowest-cost connected neighbour.
     *
     * @param x Query x.
     * @param z Query z.
     * @param out Receives a unit XZ vector.
     * @returns Whether a direction is available.
     */
    direction(x: number, z: number, out: NavPoint): boolean {
      refresh();
      const cell = cellAt(x, z);
      if (cell < 0) return false;
      const best = targets[cell];
      if (best < 0) return false;
      const dx = centersX[best] - x;
      const dz = centersZ[best] - z;
      const length = Math.sqrt(dx * dx + dz * dz);
      if (length === 0) return false;
      out.x = dx / length;
      out.z = dz / length;
      return true;
    },
    /**
     * Read the integration cost in metres.
     *
     * @param x Query x.
     * @param z Query z.
     * @returns Distance, or Infinity for invalid/unreachable cells.
     */
    distance(x: number, z: number): number {
      refresh();
      const cell = grid.cell(x, z);
      return grid.walkable(cell) && distances[cell] !== Infinity
        ? distances[cell] * scale
        : Infinity;
    },
  };
}
