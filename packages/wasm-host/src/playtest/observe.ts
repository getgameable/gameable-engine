/**
 * The observation: the player and the world around it, from the camera's
 * heading. See `schema.ts` for the layout.
 */
import {
  HEIGHT_BLOCKED,
  HEIGHT_COLS,
  HEIGHT_ROWS,
  HEIGHT_SCALE,
  HEIGHT_UP,
  HEIGHT_VOID,
  heightCell,
  OBS,
  OBS_SIZE,
  PROBE_DEPTH,
  RAY_COUNT,
  RAY_HEIGHTS,
  RAY_RANGE,
} from './schema';
import { GROUND, type PlayerState } from './track';

/** The physics queries an observation needs: the page's Jolt world has it. */
export interface RayWorld {
  /**
   * Cast many rays.
   *
   * @param rays Stride 7: `ox, oy, oz, dx, dy, dz, maxDistance`.
   * @param mask Body layers the rays may hit.
   * @param out Stride 9: `hit, body, px, py, pz, nx, ny, nz, distance`.
   * @param backFaces Count a mesh triangle hit from behind: a character stands on either side.
   * @returns Rays cast.
   */
  raycastBatch(rays: Float32Array, mask: number, out: Float32Array, backFaces?: boolean): number;
}

/** Where the game said the player should go. */
export interface Goal {
  /** True when there is one. */
  set: boolean;
  /** Position. */
  x: number;
  /** Position. */
  y: number;
  /** Position. */
  z: number;
  /** An entity whose body to follow, or 0. */
  entity: number;
}

/** Where a run began and which way it faced then, for the observation. */
export interface Start {
  /** True once the run has had a footing. */
  set: boolean;
  /** Position. */
  x: number;
  /** Position. */
  y: number;
  /** Position. */
  z: number;
  /** The heading then, x. */
  fx: number;
  /** The heading then, z. */
  fz: number;
}

/** The next waypoint of the route to the goal, for the observation. */
export interface Waypoint {
  /** True when there is a route and the player is on it. */
  set: boolean;
  /** Position. */
  x: number;
  /** Position. */
  y: number;
  /** Position. */
  z: number;
  /** True when getting there takes a jump. */
  jump: boolean;
}

/** The heading the observation is taken from: a unit vector on the ground. */
export interface Heading {
  /** Forward, x. */
  fx: number;
  /** Forward, z. */
  fz: number;
}

/**
 * How far from the player's middle a horizontal ray starts, so it never
 * starts inside the player's own capsule.
 */
const RAY_START = 0.6;

/** How far around the player the feet probes stand, to find the ground under it. */
const FEET = 0.45;

/** A height ray that hits this close to where it starts began inside something. */
const INSIDE = 0.05;

/** Floats per ray / hit row. */
const RAY_STRIDE = 7;
const HIT_STRIDE = 9;

/** Every layer. */
const ALL_LAYERS = 0xffff;

const FAN = RAY_HEIGHTS.length * RAY_COUNT;
/** Cells in the height map. */
const CELLS = HEIGHT_ROWS * HEIGHT_COLS;
/** Rays a step casts: the fans, the height map, and four under the feet. */
const RAYS = FAN + CELLS + 4;

/**
 * Builds observations. Allocates nothing per step.
 *
 * @example
 * ```ts
 * const observer = new Observer();
 * observer.build(tracker.state, heading, goal, engine.get('physics'));
 * policy.act(observer.obs);
 * ```
 */
export class Observer {
  /** The last observation built. */
  readonly obs = new Float32Array(OBS_SIZE);
  /** Distance from the player's middle to the ground under it, learned while grounded. */
  footOffset = 0.9;
  private readonly rays = new Float32Array(RAYS * RAY_STRIDE);
  private readonly hits = new Float32Array(RAYS * HIT_STRIDE);

  /**
   * Build one observation.
   *
   * @param player The player's body this step; nothing is built without one.
   * @param heading Which way is forward.
   * @param goal Where the goal is.
   * @param world The physics queries, or null to leave the rays empty.
   * @param start Where the run began, or null before it has had a footing.
   * @param waypoint The route's next waypoint, or null without a route.
   * @returns True when an observation was built.
   */
  build(
    player: PlayerState,
    heading: Heading,
    goal: Goal,
    world: RayWorld | null,
    start: Start | null = null,
    waypoint: Waypoint | null = null,
  ): boolean {
    const obs = this.obs;
    obs.fill(0);
    if (!player.found) return false;
    const fx = heading.fx;
    const fz = heading.fz;
    // Right of forward, on the ground plane (forward -Z gives right +X).
    const rx = -fz;
    const rz = fx;

    obs[OBS.velocity] = (player.vx * rx + player.vz * rz) / 10;
    obs[OBS.velocity + 1] = player.vy / 10;
    obs[OBS.velocity + 2] = (player.vx * fx + player.vz * fz) / 10;
    const ground =
      player.ground >= GROUND.unknown && player.ground <= GROUND.inAir ? player.ground : 0;
    obs[OBS.ground + ground] = 1;
    obs[OBS.airTime] = Math.min(1, player.airTime / 2);
    obs[OBS.height] = clamp((player.y - player.groundY) / 5, -2, 2);

    if (goal.set) {
      const dx = goal.x - player.x;
      const dz = goal.z - player.z;
      const flat = Math.hypot(dx, dz);
      if (flat > 1e-4) {
        // sin and cos of the angle from forward to the goal, right positive.
        obs[OBS.goalBearing] = (dx * rx + dz * rz) / flat;
        obs[OBS.goalBearing + 1] = (dx * fx + dz * fz) / flat;
      } else {
        obs[OBS.goalBearing + 1] = 1;
      }
      obs[OBS.goalDistance] = Math.log1p(Math.hypot(flat, goal.y - player.y)) / 5;
      obs[OBS.goalHeight] = clamp((goal.y - player.y) / 10, -2, 2);
      obs[OBS.hasGoal] = 1;
    }
    if (start !== null && start.set) {
      // The way the run first faced, seen from the heading now: sin and cos, right positive.
      obs[OBS.start] = start.fx * rx + start.fz * rz;
      obs[OBS.start + 1] = start.fx * fx + start.fz * fz;
      obs[OBS.start + 2] =
        Math.log1p(Math.hypot(start.x - player.x, start.y - player.y, start.z - player.z)) / 5;
    }
    if (waypoint !== null && waypoint.set) {
      const dx = waypoint.x - player.x;
      const dz = waypoint.z - player.z;
      const flat = Math.hypot(dx, dz);
      if (flat > 1e-4) {
        obs[OBS.waypoint] = (dx * rx + dz * rz) / flat;
        obs[OBS.waypoint + 1] = (dx * fx + dz * fz) / flat;
      } else {
        obs[OBS.waypoint + 1] = 1;
      }
      const feet = player.y - this.footOffset;
      obs[OBS.waypoint + 2] = Math.log1p(flat) / 5;
      obs[OBS.waypoint + 3] = clamp((waypoint.y - feet) / 5, -2, 2);
      obs[OBS.waypoint + 4] = waypoint.jump ? 1 : 0;
    }

    if (world === null) {
      obs.fill(1, OBS.rays, OBS.rays + FAN);
      obs.fill(HEIGHT_VOID, OBS.heights, OBS.heights + CELLS);
      return true;
    }
    this.cast(player, fx, fz, rx, rz, world);
    return true;
  }

  /**
   * Cast the fans, the height map and the feet, and write what they found.
   *
   * @param player The player.
   * @param fx Forward x.
   * @param fz Forward z.
   * @param rx Right x.
   * @param rz Right z.
   * @param world The physics queries.
   */
  private cast(
    player: PlayerState,
    fx: number,
    fz: number,
    rx: number,
    rz: number,
    world: RayWorld,
  ): void {
    const rays = this.rays;
    const hits = this.hits;
    let r = 0;
    for (const height of RAY_HEIGHTS) {
      for (let i = 0; i < RAY_COUNT; i += 1) {
        const angle = (i / RAY_COUNT) * Math.PI * 2;
        const s = Math.sin(angle);
        const c = Math.cos(angle);
        const dx = fx * c + rx * s;
        const dz = fz * c + rz * s;
        r = writeRay(
          rays,
          r,
          player.x + dx * RAY_START,
          player.y + height,
          player.z + dz * RAY_START,
          dx,
          0,
          dz,
          RAY_RANGE,
        );
      }
    }
    // The height map: each cell straight down from above the head to well below the feet.
    const reach = HEIGHT_UP + this.footOffset + PROBE_DEPTH;
    for (let c = 0; c < CELLS; c += 1) {
      const [right, ahead] = heightCell(c);
      r = writeRay(
        rays,
        r,
        player.x + rx * right + fx * ahead,
        player.y + HEIGHT_UP,
        player.z + rz * right + fz * ahead,
        0,
        -1,
        0,
        reach,
      );
    }
    const feetReach = this.footOffset + PROBE_DEPTH;
    for (let i = 0; i < 4; i += 1) {
      const dx = i === 0 ? FEET : i === 1 ? -FEET : 0;
      const dz = i === 2 ? FEET : i === 3 ? -FEET : 0;
      r = writeRay(rays, r, player.x + dx, player.y, player.z + dz, 0, -1, 0, feetReach);
    }
    // Back faces count: a floor whose triangles face down still holds a character up.
    world.raycastBatch(rays, ALL_LAYERS, hits, true);

    const obs = this.obs;
    const self = player.body;
    for (let i = 0; i < FAN; i += 1) {
      const o = i * HIT_STRIDE;
      const hit = hits[o] === 1 && hits[o + 1] !== self;
      obs[OBS.rays + i] = hit ? ((hits[o + 8] ?? 0) + RAY_START) / (RAY_RANGE + RAY_START) : 1;
    }
    // The ground under the feet: the nearest of the four, kept while standing.
    if (player.grounded) {
      let nearest = Number.POSITIVE_INFINITY;
      for (let i = 0; i < 4; i += 1) {
        const o = (FAN + CELLS + i) * HIT_STRIDE;
        if (hits[o] === 1 && hits[o + 1] !== self) nearest = Math.min(nearest, hits[o + 8] ?? 0);
      }
      if (nearest < 3) this.footOffset += (nearest - this.footOffset) * 0.2;
    }
    for (let c = 0; c < CELLS; c += 1) {
      const o = (FAN + c) * HIT_STRIDE;
      let value = HEIGHT_VOID;
      if (hits[o] === 1) {
        const distance = hits[o + 8] ?? 0;
        if (hits[o + 1] === self) value = 0;
        else if (distance < INSIDE) value = HEIGHT_BLOCKED;
        // The top above the feet: the ray started HEIGHT_UP above the middle.
        else
          value = clamp(
            (HEIGHT_UP + this.footOffset - distance) / HEIGHT_SCALE,
            -HEIGHT_BLOCKED,
            HEIGHT_BLOCKED,
          );
      }
      obs[OBS.heights + c] = value;
    }
  }

  /**
   * How far the ground drops at one row of the height map straight ahead,
   * metres, from the last cast; for the reports. Infinity where there was no
   * ground within reach.
   *
   * @param row The row, from 0 (just behind the player).
   * @returns The drop; negative where the ground rises.
   */
  dropAhead(row: number): number {
    const value = this.obs[OBS.heights + row * HEIGHT_COLS + (HEIGHT_COLS - 1) / 2] ?? HEIGHT_VOID;
    return value <= HEIGHT_VOID ? Number.POSITIVE_INFINITY : -value * HEIGHT_SCALE;
  }
}

/**
 * @param rays The ray buffer.
 * @param row The row to write.
 * @param ox Origin.
 * @param oy Origin.
 * @param oz Origin.
 * @param dx Direction.
 * @param dy Direction.
 * @param dz Direction.
 * @param max Range.
 * @returns The next row.
 */
function writeRay(
  rays: Float32Array,
  row: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  max: number,
): number {
  const o = row * RAY_STRIDE;
  rays[o] = ox;
  rays[o + 1] = oy;
  rays[o + 2] = oz;
  rays[o + 3] = dx;
  rays[o + 4] = dy;
  rays[o + 5] = dz;
  rays[o + 6] = max;
  return row + 1;
}

/**
 * @param value A value.
 * @param lo The least.
 * @param hi The most.
 * @returns The value, clamped.
 */
function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}
