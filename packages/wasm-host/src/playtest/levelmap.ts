/**
 * The level seen from above: a grid of cells over the ground between the run's
 * start and the goal, each the top of what stands there and whether a player
 * can stand on it. One batch of rays straight down makes it; the route to the
 * goal is planned over it (`route.ts`).
 *
 * It sees the top surface only: a floor under another floor is missed, and a
 * moving platform is mapped where it was when the scan ran. Something a cell
 * or two wide standing on the ground (a coin, an enemy, a post, a thin fence)
 * is read as the ground under it. The observation's
 * height map, cast every step, is what sees a platform move.
 */
import type { RayWorld } from './observe';

/** The most cells along a side; a big level gets bigger cells, never more of them. */
export const MAP_SIDE = 128;

/** The smallest cell, metres. */
export const MIN_CELL = 0.5;

/** Metres scanned beyond the start and the goal on every side. */
const MARGIN = 8;

/** Metres above the higher of the start and the goal that the rays start at. */
const ABOVE = 20;

/**
 * A surface this flat can be stood on. Its normal is taken either way up: the
 * rays count a triangle hit from behind, and a floor whose triangles face down
 * holds a character up all the same.
 */
const STANDABLE_NORMAL = 0.7;

/**
 * A cell this much above most of its neighbours is a small thing standing on
 * the ground (a coin, an enemy, a flag pole), not a wall: the scan reads the
 * ground under it instead.
 */
const SMALL_RISE = 0.5;

/** Of a cell's eight neighbours, this many lower ones make it a small thing. */
const SMALL_LOWER = 5;

/** Floats per ray / hit row. */
const RAY_STRIDE = 7;
const HIT_STRIDE = 9;

/** Every layer. */
const ALL_LAYERS = 0xffff;

/** What a cell holds. */
export const CELL = Object.freeze({
  /** Nothing within reach: a gap or the void. */
  void: 0,
  /** Ground a player can stand on. */
  stand: 1,
  /** Something too steep to stand on. */
  wall: 2,
});

/** A point in the world. */
export interface MapPoint {
  /** Position. */
  x: number;
  /** Position. */
  y: number;
  /** Position. */
  z: number;
}

/**
 * The level as a grid of tops.
 *
 * @example
 * ```ts
 * const map = new LevelMap();
 * map.scan(physics, start, goal, start.y - 5, playerBody, start.y);
 * const i = map.cellAt(player.x, player.z);
 * if (i >= 0 && map.kind[i] === CELL.stand) console.log('standing height', map.top[i]);
 * ```
 */
export class LevelMap {
  /** Metres a cell is wide. */
  cell = MIN_CELL;
  /** Cells along x. */
  nx = 0;
  /** Cells along z. */
  nz = 0;
  /** The middle of cell (0, 0). */
  x0 = 0;
  /** The middle of cell (0, 0). */
  z0 = 0;
  /** The top of each cell, `iz * nx + ix`. */
  readonly top = new Float32Array(MAP_SIDE * MAP_SIDE);
  /** What each cell holds, {@link CELL}. */
  readonly kind = new Uint8Array(MAP_SIDE * MAP_SIDE);
  /** 1 where the top is something seen to move (a moving platform): ground for now, not to count on. */
  readonly moving = new Uint8Array(MAP_SIDE * MAP_SIDE);
  /** 1 where a hazard the game said is (`playtest.hazard`): never walked on or landed on, only jumped over. */
  readonly hazard = new Uint8Array(MAP_SIDE * MAP_SIDE);
  /** True once a scan has run. */
  scanned = false;
  private rays: Float32Array | null = null;
  private hits: Float32Array | null = null;
  private readonly before = new Float32Array(MAP_SIDE * MAP_SIDE);

  /** @returns Cells in the grid. */
  get size(): number {
    return this.nx * this.nz;
  }

  /**
   * Scan the ground around a start and a goal.
   *
   * @param world The physics queries.
   * @param from Where the run began.
   * @param to The goal.
   * @param floor The lowest a surface may be and still count as ground; below it is the void.
   * @param skipBody The player's own body: its cell reads as ground at `skipTop`.
   * @param skipTop The player's feet.
   * @param also Another place the map must cover (where the player is now, when the run began elsewhere).
   * @param moves True for a body seen to move: its cells are marked `moving`.
   */
  scan(
    world: RayWorld,
    from: MapPoint,
    to: MapPoint,
    floor: number,
    skipBody: number,
    skipTop: number,
    also: MapPoint = from,
    moves: (body: number) => boolean = () => false,
  ): void {
    const minX = Math.min(from.x, to.x, also.x) - MARGIN;
    const maxX = Math.max(from.x, to.x, also.x) + MARGIN;
    const minZ = Math.min(from.z, to.z, also.z) - MARGIN;
    const maxZ = Math.max(from.z, to.z, also.z) + MARGIN;
    const cell = Math.max(MIN_CELL, Math.max(maxX - minX, maxZ - minZ) / MAP_SIDE);
    this.cell = cell;
    this.nx = Math.min(MAP_SIDE, Math.ceil((maxX - minX) / cell));
    this.nz = Math.min(MAP_SIDE, Math.ceil((maxZ - minZ) / cell));
    this.x0 = minX + cell / 2;
    this.z0 = minZ + cell / 2;
    const n = this.size;
    this.rays ??= new Float32Array(MAP_SIDE * MAP_SIDE * RAY_STRIDE);
    this.hits ??= new Float32Array(MAP_SIDE * MAP_SIDE * HIT_STRIDE);
    const rays = this.rays;
    const hits = this.hits;
    const topY = Math.max(from.y, to.y) + ABOVE;
    const length = Math.max(1, topY - floor);
    for (let i = 0; i < n; i += 1) {
      const o = i * RAY_STRIDE;
      rays[o] = this.cx(i);
      rays[o + 1] = topY;
      rays[o + 2] = this.cz(i);
      rays[o + 3] = 0;
      rays[o + 4] = -1;
      rays[o + 5] = 0;
      rays[o + 6] = length;
    }
    world.raycastBatch(
      rays.subarray(0, n * RAY_STRIDE),
      ALL_LAYERS,
      hits.subarray(0, n * HIT_STRIDE),
      true,
    );
    this.moving.fill(0, 0, n);
    for (let i = 0; i < n; i += 1) {
      const o = i * HIT_STRIDE;
      if (hits[o] === 1 && moves(hits[o + 1] ?? 0)) this.moving[i] = 1;
      if (hits[o] !== 1) {
        this.kind[i] = CELL.void;
        this.top[i] = floor;
      } else if (hits[o + 1] === skipBody && skipBody !== 0) {
        this.kind[i] = CELL.stand;
        this.top[i] = skipTop;
      } else {
        const y = hits[o + 3] ?? floor;
        this.top[i] = y;
        this.kind[i] =
          y < floor
            ? CELL.void
            : Math.abs(hits[o + 6] ?? 0) >= STANDABLE_NORMAL
              ? CELL.stand
              : CELL.wall;
      }
    }
    this.flattenSmall();
    this.scanned = true;
  }

  /** Read small things standing on the ground as the ground under them. */
  private flattenSmall(): void {
    const { nx, nz, top, kind, before } = this;
    before.set(top.subarray(0, this.size));
    for (let iz = 0; iz < nz; iz += 1) {
      for (let ix = 0; ix < nx; ix += 1) {
        const i = iz * nx + ix;
        if (kind[i] === CELL.void) continue;
        const height = before[i] ?? 0;
        let lower = 0;
        let ground = Number.NEGATIVE_INFINITY;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dz === 0) continue;
            const x = ix + dx;
            const z = iz + dz;
            if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
            const j = z * nx + x;
            if (kind[j] !== CELL.stand) continue;
            const below = before[j] ?? 0;
            if (height - below > SMALL_RISE) {
              lower += 1;
              ground = Math.max(ground, below);
            }
          }
        }
        if (lower >= SMALL_LOWER) {
          top[i] = ground;
          kind[i] = CELL.stand;
        }
      }
    }
  }

  /**
   * Mark the cells hazards cover: within each one's radius, and the player's own width.
   *
   * @param hazards Where each is and how far it reaches, metres.
   * @param pad Metres more around each: the player's half-width.
   */
  markHazards(hazards: Iterable<{ x: number; z: number; radius: number }>, pad: number): void {
    this.hazard.fill(0, 0, this.size);
    for (const h of hazards) {
      const reach = h.radius + pad;
      const span = Math.ceil(reach / this.cell);
      const cx = Math.round((h.x - this.x0) / this.cell);
      const cz = Math.round((h.z - this.z0) / this.cell);
      for (let dz = -span; dz <= span; dz += 1) {
        const iz = cz + dz;
        if (iz < 0 || iz >= this.nz) continue;
        for (let dx = -span; dx <= span; dx += 1) {
          const ix = cx + dx;
          if (ix < 0 || ix >= this.nx) continue;
          if (Math.hypot(this.x0 + ix * this.cell - h.x, this.z0 + iz * this.cell - h.z) <= reach)
            this.hazard[iz * this.nx + ix] = 1;
        }
      }
    }
  }

  /**
   * @param x Position.
   * @param z Position.
   * @returns The cell there, or -1 outside the map.
   */
  cellAt(x: number, z: number): number {
    const ix = Math.round((x - this.x0) / this.cell);
    const iz = Math.round((z - this.z0) / this.cell);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return -1;
    return iz * this.nx + ix;
  }

  /**
   * @param i A cell.
   * @returns Its middle, x.
   */
  cx(i: number): number {
    return this.x0 + (i % this.nx) * this.cell;
  }

  /**
   * @param i A cell.
   * @returns Its middle, z.
   */
  cz(i: number): number {
    return this.z0 + Math.floor(i / this.nx) * this.cell;
  }
}
