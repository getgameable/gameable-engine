/**
 * The route to the goal over a {@link LevelMap}: how far every cell is from
 * the goal, walking and jumping, and which cell to head for next.
 *
 * A cell steps to a neighbour whose top is within a step of its own, or drops
 * down to one. It jumps to a cell up to the player's reach away (no higher than
 * a jump rises, nothing in between standing in the way) from the edge of
 * where it stands. It never steps or lands on a hazard the game said
 * (`playtest.hazard`), and jumps over one it cannot go around. A jump costs more than walking the same distance, so a
 * route jumps only where walking does not get there.
 */
import { CELL, MAP_SIDE, type LevelMap } from './levelmap';
import type { Waypoint } from './observe';

/** How far and how high a jump gets the player. */
export interface Reach {
  /** Metres a jump carries across, at most (onto a ledge level with the take-off, or below). */
  carry: number;
  /** Metres a jump rises onto. */
  rise: number;
  /**
   * Metres a jump carries onto a ledge `rise` metres up (negative below), when the player's movement is known
   * (`jumps.ts`); without it, `carry` and `rise` bound every jump.
   */
  carryAt?: (rise: number) => number;
}

/** Metres a walk steps up or down from one cell to the next. */
export const STEP = 0.5;

/** The deepest drop a route plans, metres. */
const DROP_MAX = 6;

/** A jump's cost for each metre, against a walk's 1. */
const JUMP_COST = 1.5;

/** How much more a step onto something seen to move costs: a moving platform is ridden only when nothing else gets there. */
const MOVING_COST = 3;

/** A jump's cost on top: one more jump is never free. */
const JUMP_PENALTY = 0.5;

/** How far along the route the next waypoint is, metres. */
const LOOKAHEAD = 3;

/** How far from the player a cell on the route may be and still be where it stands, metres. */
const NEAR = 2;

/** Where the route could not cross, for the reports. */
export interface RouteGap {
  /** Metres between the last ground the player can reach and the nearest ground the goal can be reached from. */
  gap: number;
  /** Height of the far side above the near side, metres. */
  rise: number;
  /** The near side. */
  x: number;
  /** The near side. */
  y: number;
  /** The near side. */
  z: number;
}

/**
 * The route.
 *
 * @example
 * ```ts
 * const route = new Route();
 * if (route.build(map, goal.x, goal.z, { carry: 3, rise: 1.2 })) {
 *   route.waypoint(map, player.x, player.z, waypoint);
 * }
 * ```
 */
export class Route {
  /** Metres of route from each cell to the goal; Infinity where the goal cannot be reached. */
  readonly dist = new Float32Array(MAP_SIDE * MAP_SIDE);
  /** The next cell toward the goal, or -1. */
  readonly next = new Int32Array(MAP_SIDE * MAP_SIDE);
  /** 1 where getting to the next cell takes a jump. */
  readonly jumps = new Uint8Array(MAP_SIDE * MAP_SIDE);
  /** The goal's cell, or -1 with no route. */
  goal = -1;
  /** The reach the route was planned with. */
  readonly reach: Reach = { carry: 0, rise: 0 };
  /** 1 where a cell is the edge of the ground it stands on: a jump may start there. */
  private readonly edge = new Uint8Array(MAP_SIDE * MAP_SIDE);
  private readonly heap = new Int32Array(MAP_SIDE * MAP_SIDE);
  private readonly slot = new Int32Array(MAP_SIDE * MAP_SIDE);
  private heapSize = 0;
  private readonly queue = new Int32Array(MAP_SIDE * MAP_SIDE);
  private readonly seen = new Uint8Array(MAP_SIDE * MAP_SIDE);

  /** @returns Cells the goal can be reached from. */
  get reached(): number {
    if (this.goal < 0) return 0;
    let n = 0;
    for (let i = 0; i < this.dist.length; i += 1)
      if (Number.isFinite(this.dist[i] ?? Infinity)) n += 1;
    return n;
  }

  /**
   * Plan from every cell to the goal.
   *
   * @param map The level.
   * @param goalX The goal.
   * @param goalZ The goal.
   * @param reach How far and high the player jumps.
   * @returns True when the goal stands on ground in the map.
   */
  build(map: LevelMap, goalX: number, goalZ: number, reach: Reach): boolean {
    const n = map.size;
    this.reach.carry = reach.carry;
    this.reach.rise = reach.rise;
    this.reach.carryAt = reach.carryAt;
    this.dist.fill(Number.POSITIVE_INFINITY);
    this.next.fill(-1);
    this.jumps.fill(0);
    this.goal = this.nearest(map, goalX, goalZ, 3, false, true);
    if (this.goal < 0) this.goal = this.nearestGround(map, goalX, goalZ, 3);
    if (this.goal < 0) return false;
    this.findEdges(map);
    this.slot.fill(-1, 0, n);
    this.heapSize = 0;
    this.dist[this.goal] = 0;
    this.push(this.goal);
    const radius = Math.ceil(reach.carry / map.cell);
    while (this.heapSize > 0) {
      const b = this.pop();
      const db = this.dist[b] ?? 0;
      const bx = b % map.nx;
      const bz = Math.floor(b / map.nx);
      // Every cell that can get to b: its neighbours, and the edges within a jump.
      for (let dz = -radius; dz <= radius; dz += 1) {
        const z = bz + dz;
        if (z < 0 || z >= map.nz) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const x = bx + dx;
          if (x < 0 || x >= map.nx || (dx === 0 && dz === 0)) continue;
          const a = z * map.nx + x;
          const cost = this.cost(map, a, b);
          if (cost < 0) continue;
          const da = db + cost;
          if (da < (this.dist[a] ?? Infinity)) {
            this.dist[a] = da;
            this.next[a] = b;
            const hop = (map.top[b] ?? 0) - (map.top[a] ?? 0) > STEP;
            this.jumps[a] = hop || Math.abs(dx) > 1 || Math.abs(dz) > 1 ? 1 : 0;
            this.push(a);
          }
        }
      }
    }
    return true;
  }

  /**
   * Route metres from a place to the goal.
   *
   * @param map The level.
   * @param x Where.
   * @param z Where.
   * @returns Metres, or Infinity off the route.
   */
  distanceAt(map: LevelMap, x: number, z: number): number {
    const i = this.nearestReached(map, x, z, 1);
    return i < 0 ? Number.POSITIVE_INFINITY : (this.dist[i] ?? Infinity);
  }

  /**
   * The next waypoint from a place: a few metres along the route, or the far
   * side of the next jump.
   *
   * @param map The level.
   * @param x Where the player is.
   * @param z Where the player is.
   * @param out Where the waypoint goes.
   * @returns True when the player is on the route.
   */
  waypoint(map: LevelMap, x: number, z: number, out: Waypoint): boolean {
    out.set = false;
    out.jump = false;
    let at = this.nearestReached(map, x, z, NEAR);
    if (at < 0) return false;
    let travelled = 0;
    for (let k = 0; k < 64 && travelled < LOOKAHEAD; k += 1) {
      const next = this.next[at] ?? -1;
      if (next < 0) break;
      if (this.jumps[at] === 1) {
        at = next;
        out.jump = true;
        break;
      }
      travelled += Math.hypot(map.cx(next) - map.cx(at), map.cz(next) - map.cz(at));
      at = next;
    }
    out.set = true;
    out.x = map.cx(at);
    out.y = map.top[at] ?? 0;
    out.z = map.cz(at);
    return true;
  }

  /**
   * The jumps on the way from a place to the goal, in order: each from the
   * cell it takes off from to the cell it lands on.
   *
   * @param map The level.
   * @param x Where the player is.
   * @param z Where the player is.
   * @returns The jumps, as pairs of cells; empty off the route.
   */
  jumpsFrom(map: LevelMap, x: number, z: number): { from: number; to: number }[] {
    const out: { from: number; to: number }[] = [];
    let at = this.nearestReached(map, x, z, NEAR);
    for (let k = 0; at >= 0 && k < map.size; k += 1) {
      const next = this.next[at] ?? -1;
      if (next < 0) break;
      if (this.jumps[at] === 1) out.push({ from: at, to: next });
      at = next;
    }
    return out;
  }

  /**
   * Where the route breaks: from where the player stands, everything it can
   * reach, and the nearest ground the goal can be reached from.
   *
   * @param map The level.
   * @param x Where the player is.
   * @param z Where the player is.
   * @returns The gap, or null when the goal is reachable (or the player is off the map).
   */
  gapFrom(map: LevelMap, x: number, z: number): RouteGap | null {
    const start = this.nearestGround(map, x, z, NEAR);
    if (start < 0 || this.goal < 0 || Number.isFinite(this.dist[start] ?? Infinity)) return null;
    // Everything the player can get to from where it stands.
    const seen = this.seen;
    seen.fill(0, 0, map.size);
    const queue = this.queue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    const radius = Math.ceil(this.reach.carry / map.cell);
    while (head < tail) {
      const a = queue[head++] ?? 0;
      const ax = a % map.nx;
      const az = Math.floor(a / map.nx);
      for (let dz = -radius; dz <= radius; dz += 1) {
        const z2 = az + dz;
        if (z2 < 0 || z2 >= map.nz) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const x2 = ax + dx;
          if (x2 < 0 || x2 >= map.nx) continue;
          const b = z2 * map.nx + x2;
          if (seen[b] === 1 || this.cost(map, a, b) < 0) continue;
          seen[b] = 1;
          queue[tail++] = b;
        }
      }
    }
    // The goal's side of the break: the edges the goal can be reached from.
    const far = this.heap;
    let farCount = 0;
    for (let b = 0; b < map.size; b += 1)
      if (this.edge[b] === 1 && Number.isFinite(this.dist[b] ?? Infinity)) far[farCount++] = b;
    // The closest pair across it.
    let best: RouteGap | null = null;
    for (let k = 0; k < tail; k += 1) {
      const a = queue[k] ?? 0;
      if (this.edge[a] !== 1) continue;
      for (let f = 0; f < farCount; f += 1) {
        const b = far[f] ?? 0;
        const gap = Math.hypot(map.cx(b) - map.cx(a), map.cz(b) - map.cz(a));
        if (best === null || gap < best.gap)
          best = {
            gap,
            rise: (map.top[b] ?? 0) - (map.top[a] ?? 0),
            x: map.cx(a),
            y: map.top[a] ?? 0,
            z: map.cz(a),
          };
      }
    }
    return best;
  }

  /**
   * What it costs to get from cell a to cell b, or -1 when it cannot be done.
   *
   * @param map The level.
   * @param a From.
   * @param b To.
   * @returns Metres of route.
   */
  private cost(map: LevelMap, a: number, b: number): number {
    const { kind, top, nx, cell } = map;
    if (kind[a] !== CELL.stand || kind[b] !== CELL.stand) return -1;
    // A hazard is never stepped or landed on; a jump may pass over it.
    if (map.hazard[b] === 1) return -1;
    const dx = (b % nx) - (a % nx);
    const dz = Math.floor(b / nx) - Math.floor(a / nx);
    const metres = Math.hypot(dx, dz) * cell;
    const rise = (top[b] ?? 0) - (top[a] ?? 0);
    if (rise < -DROP_MAX) return -1;
    const onMover = map.moving[b] === 1 ? MOVING_COST : 1;
    if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
      if (rise <= STEP) return metres * onMover;
    } else if (this.edge[a] !== 1 || metres > this.reach.carry) {
      return -1;
    }
    const carryAt = this.reach.carryAt;
    if (carryAt !== undefined ? metres > carryAt(rise) : rise > this.reach.rise) return -1;
    if (!this.clear(map, a, b)) return -1;
    return (metres * JUMP_COST + JUMP_PENALTY) * onMover;
  }

  /**
   * True when nothing between two cells stands higher than a jump between them clears.
   *
   * @param map The level.
   * @param a From.
   * @param b To.
   * @returns Whether the way is clear.
   */
  private clear(map: LevelMap, a: number, b: number): boolean {
    const { kind, top, nx } = map;
    const ax = a % nx;
    const az = Math.floor(a / nx);
    const steps = Math.max(Math.abs((b % nx) - ax), Math.abs(Math.floor(b / nx) - az));
    const ceiling = Math.max(top[a] ?? 0, top[b] ?? 0) + STEP;
    for (let s = 1; s < steps; s += 1) {
      const t = s / steps;
      const x = Math.round(ax + ((b % nx) - ax) * t);
      const z = Math.round(az + (Math.floor(b / nx) - az) * t);
      const i = z * nx + x;
      if (kind[i] === CELL.wall || (kind[i] === CELL.stand && (top[i] ?? 0) > ceiling))
        return false;
    }
    return true;
  }

  /**
   * Mark the cells at the edge of the ground they stand on: a neighbour cannot be walked to.
   *
   * @param map The level.
   */
  private findEdges(map: LevelMap): void {
    const { nx, nz, kind, top } = map;
    for (let iz = 0; iz < nz; iz += 1) {
      for (let ix = 0; ix < nx; ix += 1) {
        const i = iz * nx + ix;
        let edge = 0;
        if (kind[i] === CELL.stand) {
          for (let dz = -1; dz <= 1 && edge === 0; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const x = ix + dx;
              const z = iz + dz;
              if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
              const j = z * nx + x;
              if (
                kind[j] !== CELL.stand ||
                map.hazard[j] === 1 ||
                Math.abs((top[j] ?? 0) - (top[i] ?? 0)) > STEP
              ) {
                edge = 1;
                break;
              }
            }
          }
        }
        this.edge[i] = edge;
      }
    }
  }

  /**
   * @param map The level.
   * @param x Where.
   * @param z Where.
   * @param metres How far to look.
   * @returns The nearest cell of ground, or -1.
   */
  private nearestGround(map: LevelMap, x: number, z: number, metres: number): number {
    return this.nearest(map, x, z, metres, false);
  }

  /**
   * @param map The level.
   * @param x Where.
   * @param z Where.
   * @param metres How far to look.
   * @returns The nearest cell the goal can be reached from, or -1.
   */
  private nearestReached(map: LevelMap, x: number, z: number, metres: number): number {
    if (this.goal < 0) return -1;
    return this.nearest(map, x, z, metres, true);
  }

  /**
   * @param map The level.
   * @param x Where.
   * @param z Where.
   * @param metres How far to look.
   * @param reached Only cells the goal can be reached from.
   * @param safe Only cells without a hazard.
   * @returns The nearest such cell, or -1.
   */
  private nearest(
    map: LevelMap,
    x: number,
    z: number,
    metres: number,
    reached: boolean,
    safe = false,
  ): number {
    const fx = (x - map.x0) / map.cell;
    const fz = (z - map.z0) / map.cell;
    const radius = Math.ceil(metres / map.cell);
    const cx = Math.round(fx);
    const cz = Math.round(fz);
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let dz = -radius; dz <= radius; dz += 1) {
      const iz = cz + dz;
      if (iz < 0 || iz >= map.nz) continue;
      for (let dx = -radius; dx <= radius; dx += 1) {
        const ix = cx + dx;
        if (ix < 0 || ix >= map.nx) continue;
        const i = iz * map.nx + ix;
        if (map.kind[i] !== CELL.stand) continue;
        if (safe && map.hazard[i] === 1) continue;
        if (reached && !Number.isFinite(this.dist[i] ?? Infinity)) continue;
        const d = (ix - fx) ** 2 + (iz - fz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return bestD <= radius * radius ? best : -1;
  }

  /**
   * Add a cell to the heap, or move it up after its distance fell.
   *
   * @param i The cell.
   */
  private push(i: number): void {
    let at = this.slot[i] ?? -1;
    if (at < 0) {
      at = this.heapSize;
      this.heapSize += 1;
      this.heap[at] = i;
      this.slot[i] = at;
    }
    this.up(at);
  }

  /** @returns The nearest cell left, taken off the heap. */
  private pop(): number {
    const heap = this.heap;
    const top = heap[0];
    this.heapSize -= 1;
    this.slot[top] = -2;
    if (this.heapSize > 0) {
      const last = heap[this.heapSize] ?? 0;
      heap[0] = last;
      this.slot[last] = 0;
      this.down(0);
    }
    return top;
  }

  /**
   * @param at A heap slot.
   */
  private up(at: number): void {
    const { heap, slot, dist } = this;
    const i = heap[at] ?? 0;
    const d = dist[i] ?? 0;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      const p = heap[parent] ?? 0;
      if ((dist[p] ?? 0) <= d) break;
      heap[at] = p;
      slot[p] = at;
      at = parent;
    }
    heap[at] = i;
    slot[i] = at;
  }

  /**
   * @param at A heap slot.
   */
  private down(at: number): void {
    const { heap, slot, dist } = this;
    const size = this.heapSize;
    const i = heap[at] ?? 0;
    const d = dist[i] ?? 0;
    for (;;) {
      const left = at * 2 + 1;
      if (left >= size) break;
      const right = left + 1;
      const child =
        right < size && (dist[heap[right] ?? 0] ?? 0) < (dist[heap[left] ?? 0] ?? 0) ? right : left;
      const c = heap[child] ?? 0;
      if ((dist[c] ?? 0) >= d) break;
      heap[at] = c;
      slot[c] = at;
      at = child;
    }
    heap[at] = i;
    slot[i] = at;
  }
}
