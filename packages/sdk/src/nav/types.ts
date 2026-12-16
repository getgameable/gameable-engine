/**
 * Navigation contracts shared by the nav grid, flow fields and the crowd.
 *
 * Space is the engine's: Y up, the ground is the XZ plane. Every query writes
 * into caller-owned objects or arrays, so a query per frame allocates nothing.
 */
import type { CollisionLayers } from '../types';

/** A point on the ground plane, written in place by queries. */
export interface NavPoint {
  x: number;
  z: number;
}

/** How a nav grid covers the level. Every field but `min` and `max` has a default. */
export interface NavGridOptions {
  /** World-space corner of the covered area, `[x, z]`. */
  readonly min: readonly [number, number];
  /** Opposite corner, `[x, z]`. */
  readonly max: readonly [number, number];
  /** Cell edge in metres. Default 0.5. */
  readonly cellSize?: number;
  /** Radius of the agents the grid is for; walkable space is shrunk by it. Default 0.4. */
  readonly agentRadius?: number;
  /** Highest step between neighbouring cells an agent can walk up or down. Default 0.4. */
  readonly maxClimb?: number;
  /** Steepest walkable floor, in degrees. Default 45. */
  readonly maxSlope?: number;
  /** Vertical range `[minY, maxY]` probed by {@link NavGrid.buildFromPhysics}. Default `[-10, 50]`. */
  readonly height?: readonly [number, number];
  /** Most points one path can hold; longer paths are cut. Default 256. */
  readonly maxPathPoints?: number;
  /** Most cost areas alive at once. Default 64. */
  readonly maxCostAreas?: number;
  /** Most links alive at once. Default 32. */
  readonly maxLinks?: number;
  /** Most obstacles alive at once. Default 256. */
  readonly maxObstacles?: number;
}

/**
 * The query side every navigation user needs. A nav grid implements it; a
 * baked navmesh may later implement it too.
 */
export interface NavQuery {
  /** Agent radius the walkable space was shrunk by. */
  readonly agentRadius: number;
  /**
   * @param x World x.
   * @param z World z.
   * @returns Whether an agent centre may stand there.
   */
  isWalkable(x: number, z: number): boolean;
  /**
   * @param x World x.
   * @param z World z.
   * @returns Floor height there, or `NaN` outside the grid or where there is no floor.
   */
  heightAt(x: number, z: number): number;
  /**
   * Cheapest walkable path. Uniform grids are string-pulled; weighted routes retain
   * turning cell waypoints so smoothing cannot shortcut through expensive areas.
   *
   * @param fromX Start x; snapped to the nearest walkable cell when blocked.
   * @param fromZ Start z.
   * @param toX Goal x; snapped likewise.
   * @param toZ Goal z.
   * @param out Receives `x, y, z` per point, start first, goal last.
   * @param linkFlags Optional caller-owned flags, cleared and filled per query: 1 at a link start,
   *   followed by its exact end point. Copy flags with the path before another query.
   *   A truncated path never ends with an unmatched link start.
   * @returns How many points were written; 0 when there is no path.
   */
  findPath(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    out: Float32Array,
    linkFlags?: Uint8Array,
  ): number;
  /**
   * @returns Whether a walkable path joins the two points (snapped like {@link findPath}).
   */
  hasPath(fromX: number, fromZ: number, toX: number, toZ: number): boolean;
  /**
   * @returns Whether a straight walk from a to b stays on walkable, connected cells.
   */
  lineOfSight(ax: number, az: number, bx: number, bz: number): boolean;
  /**
   * @param x World x.
   * @param z World z.
   * @param out Receives the nearest walkable cell centre.
   * @returns `false` when nothing walkable is within the search radius.
   */
  nearestWalkable(x: number, z: number, out: NavPoint): boolean;
}

/**
 * One goal for many agents: every cell knows which way to go. After an obstacle or cost area is added or
 * removed the field re-integrates towards its goal on its next query, so it never goes stale.
 */
export interface FlowField {
  /**
   * Recompute the field towards a goal. Cost grows with the grid, not the agents.
   *
   * @returns `false` when the goal is not on walkable ground.
   */
  setGoal(x: number, z: number): boolean;
  /**
   * @param x World x.
   * @param z World z.
   * @param out Receives a unit direction towards the goal.
   * @returns `false` where the goal cannot be reached (or at the goal itself).
   */
  direction(x: number, z: number, out: NavPoint): boolean;
  /** @returns Weighted travel cost to the goal in metres, `Infinity` if unreachable. */
  distance(x: number, z: number): number;
}

/** A grid over the level: built once, queried every frame, edited by obstacles. */
export interface NavGrid extends NavQuery {
  /** Topology/area revision; edits invalidate cached paths and integration fields. */
  readonly revision: number;
  /**
   * Add a rectangular cell-centre area. Entry costs multiply by cost (finite, >= 1).
   * Overlapping areas take the maximum multiplier. Returns -1 at capacity/invalid input.
   *
   * @example const mud = grid.addCostArea(3, 4, 2, 1, 3);
   */
  addCostArea(x: number, z: number, halfX: number, halfZ: number, cost: number): number;
  /**
   * Remove an area; unknown ids are ignored.
   *
   * @example grid.removeCostArea(mud);
   */
  removeCostArea(id: number): void;
  /**
   * Add an extra edge only when both endpoint cells are walkable. Exact XZ endpoints
   * appear consecutively in findPath. Endpoint heights default to their cells;
   * optional startY/endY override the sampled heights for authored jump/ladder points.
   * radius limits endpoint-to-cell-centre distance (default cellSize); cost is an
   * absolute traversal cost in metres (default endpoint distance, minimum 0).
   * Flow fields integrate areas only; link traversal requires a flagged path follower.
   *
   * @example const jump = grid.addLink(1, 2, 5, 2, { bidirectional: false });
   */
  addLink(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    options?: {
      bidirectional?: boolean;
      cost?: number;
      radius?: number;
      startY?: number;
      endY?: number;
    },
  ): number;
  /**
   * Remove a link; unknown ids are ignored.
   *
   * @example grid.removeLink(jump);
   */
  removeLink(id: number): void;
  readonly cols: number;
  readonly rows: number;
  readonly cellSize: number;
  /**
   * Build from the level's static colliders: one downward ray per cell, one
   * `raycastBatch` per row. Call from `init`, never per frame.
   *
   * @param mask Layers that count as floor and walls. Default `{ staticGeometry: true }`.
   * @returns How many cells an agent may stand on. 0 means no floor was found: the level's
   *   colliders are not loaded yet, or a headless test's mock host has no physics.
   */
  buildFromPhysics(mask?: CollisionLayers): number;
  /** Make every cell walkable floor at height `y` (default 0). For 2D, tests and box-built levels. */
  buildFlat(y?: number): void;
  /**
   * Block a rectangle (inflated by the agent radius) until removed.
   *
   * @returns An obstacle id, or -1 when `maxObstacles` are alive.
   */
  addObstacle(x: number, z: number, halfX: number, halfZ: number): number;
  /** Unblock what {@link addObstacle} blocked. Unknown ids are ignored. */
  removeObstacle(id: number): void;
  /** A flow field over this grid. Allocates: make it in `init`. */
  createFlowField(): FlowField;
}

/** Per-agent tuning. */
export interface CrowdAgentOptions {
  /** Default: the nav's `agentRadius`. */
  readonly radius?: number;
  /** Metres per second. Default 3.5. */
  readonly maxSpeed?: number;
  /** Metres per second squared. Default 20. */
  readonly maxAccel?: number;
  /** Distance at which the goal counts as reached. Default 0.3. */
  readonly arriveDistance?: number;
}

/** How {@link Crowd.update} hands each agent's velocity to the world. */
export type CrowdMove = 'character' | 'velocity';

/** Crowd-wide tuning. */
export interface CrowdOptions {
  /** Most agents at once. Default 128. */
  readonly maxAgents?: number;
  /** How far an agent looks for others to avoid. Default 3. */
  readonly neighbourRadius?: number;
  /** Seconds ahead an agent predicts collisions. Default 2. */
  readonly timeHorizon?: number;
  /** `character`: `physics.moveCharacter`. `velocity`: the guest-integrated `Velocity`. Default `character`. */
  readonly move?: CrowdMove;
  /** Turn each moving agent to face where it walks (`faceToward`). Default true. */
  readonly face?: boolean;
  /** Most points one agent's path holds. Default 64. */
  readonly maxPathPoints?: number;
}

/** Where an agent is in its errand. */
export const AgentState = {
  Idle: 0,
  Moving: 1,
  Arrived: 2,
  NoPath: 3,
} as const;
/** One of {@link AgentState}. */
export type AgentState = (typeof AgentState)[keyof typeof AgentState];
