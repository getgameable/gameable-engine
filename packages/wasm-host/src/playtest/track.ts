/**
 * Which body is the player, where it is, and how it is moving, step by step.
 *
 * The player is the entity the game said (`playtest.player`, said for it by a
 * declarative `player` block), else the entity the camera follows. Its body
 * is found among the step's body rows by entity, and its row is copied out
 * so the rest of the playtest reads plain numbers. A player with no body (a
 * game that moves it by its transform) is followed through the guest's
 * transform rows instead, its velocity taken from how far it moved.
 */

/** Floats per row in `frame-output.transforms`. */
const TRANSFORM_STRIDE = 12;

/** `TRANSFORM_FLAGS.POSITION`. */
const POSITION = 1;

/** Floats per body row in `frame-input.bodies`. */
export const BODY_STRIDE = 15;

/** Ground states, as `frame-input.bodies` reports them. */
export const GROUND = Object.freeze({
  unknown: 0,
  onGround: 1,
  steep: 2,
  unsupported: 3,
  inAir: 4,
});

/** The player's body, one step. */
export interface PlayerState {
  /** True when a player body was found this step. */
  found: boolean;
  /** The player's entity, or 0. */
  entity: number;
  /** The player's body id, or 0. */
  body: number;
  /** Position. */
  x: number;
  /** Position. */
  y: number;
  /** Position. */
  z: number;
  /** Rotation, xyzw. */
  qx: number;
  /** Rotation. */
  qy: number;
  /** Rotation. */
  qz: number;
  /** Rotation. */
  qw: number;
  /** Linear velocity. */
  vx: number;
  /** Linear velocity. */
  vy: number;
  /** Linear velocity. */
  vz: number;
  /** Ground state, {@link GROUND}. */
  ground: number;
  /** True when standing on something (on ground or on steep ground). */
  grounded: boolean;
  /** Seconds since last grounded. */
  airTime: number;
  /** The height the player last stood at. */
  groundY: number;
  /** The lowest height the player has stood at this run. */
  lowestGroundY: number;
}

/**
 * @returns A player state with nothing found.
 */
export function createPlayerState(): PlayerState {
  return {
    found: false,
    entity: 0,
    body: 0,
    x: 0,
    y: 0,
    z: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    ground: 0,
    grounded: false,
    airTime: 0,
    groundY: 0,
    lowestGroundY: Number.POSITIVE_INFINITY,
  };
}

/**
 * Finds the player's body among the rows and keeps its state.
 *
 * @example
 * ```ts
 * const tracker = new PlayerTracker((body) => adapter.entityOfBody(body));
 * tracker.declare(7);
 * tracker.read(rows, count, 1 / 60);
 * if (tracker.state.found) console.log(tracker.state.y);
 * ```
 */
export class PlayerTracker {
  /** The player, this step. */
  readonly state: PlayerState = createPlayerState();
  /** The entity the game said is the player, or 0. */
  private declared = 0;
  /** The entity the camera follows, or 0. */
  private followed = 0;
  /** The row the player's body was in last step, to look there first. */
  private lastRow = -1;
  /** The entity the transform fallback last placed, or 0. */
  private placed = 0;

  /**
   * @param entityOfBody The entity a body id drives, 0 when unknown.
   */
  constructor(private readonly entityOfBody: (body: number) => number) {}

  /**
   * The game said which entity is the player.
   *
   * @param entity The entity.
   */
  declare(entity: number): void {
    if (entity === this.declared) return;
    this.declared = entity;
    this.lastRow = -1;
  }

  /**
   * The camera follows this entity this step (0 for none).
   *
   * @param entity The entity.
   */
  follow(entity: number): void {
    if (entity === this.followed) return;
    this.followed = entity;
    if (this.declared === 0) this.lastRow = -1;
  }

  /** Forget the run: the lowest ground, the air time. The declared player stays. */
  resetRun(): void {
    const s = this.state;
    s.airTime = 0;
    s.lowestGroundY = Number.POSITIVE_INFINITY;
  }

  /**
   * Find the player among this step's rows and copy its state out.
   *
   * @param rows Stride-15 body rows.
   * @param count Rows to read.
   * @param dt The step, seconds.
   * @param transforms The guest's stride-12 transform rows this step, for a player with no body.
   */
  read(rows: ArrayLike<number>, count: number, dt: number, transforms?: ArrayLike<number>): void {
    const s = this.state;
    const entity = this.declared !== 0 ? this.declared : this.followed;
    s.entity = entity;
    const row = entity === 0 ? -1 : this.findRow(rows, count, entity);
    if (row < 0) {
      this.readTransform(entity, transforms, dt);
      return;
    }
    this.placed = 0;
    this.lastRow = row;
    const o = row * BODY_STRIDE;
    s.found = true;
    s.body = rows[o] ?? 0;
    s.x = rows[o + 1] ?? 0;
    s.y = rows[o + 2] ?? 0;
    s.z = rows[o + 3] ?? 0;
    s.qx = rows[o + 4] ?? 0;
    s.qy = rows[o + 5] ?? 0;
    s.qz = rows[o + 6] ?? 0;
    s.qw = rows[o + 7] ?? 1;
    s.vx = rows[o + 8] ?? 0;
    s.vy = rows[o + 9] ?? 0;
    s.vz = rows[o + 10] ?? 0;
    s.ground = rows[o + 14] ?? 0;
    // A body that is not a character reports "unknown": call it grounded when
    // it is barely moving up or down, which is the best there is.
    s.grounded =
      s.ground === GROUND.onGround ||
      s.ground === GROUND.steep ||
      (s.ground === GROUND.unknown && Math.abs(s.vy) < 0.05);
    if (s.grounded) {
      s.airTime = 0;
      s.groundY = s.y;
      if (s.y < s.lowestGroundY) s.lowestGroundY = s.y;
    } else {
      s.airTime += dt;
    }
  }

  /**
   * Follow a player with no body through the transform rows. A step without
   * its row leaves it where it was, standing still.
   *
   * @param entity The player's entity, or 0.
   * @param transforms Stride-12 transform rows, or none.
   * @param dt The step, seconds.
   */
  private readTransform(
    entity: number,
    transforms: ArrayLike<number> | undefined,
    dt: number,
  ): void {
    const s = this.state;
    if (entity === 0) {
      s.found = false;
      return;
    }
    const known = this.placed === entity;
    let at = -1;
    if (transforms !== undefined) {
      for (let o = 0; o + TRANSFORM_STRIDE <= transforms.length; o += TRANSFORM_STRIDE) {
        if (transforms[o] === entity && ((transforms[o + 1] ?? 0) & POSITION) !== 0) {
          at = o;
          break;
        }
      }
    }
    if (at < 0) {
      s.found = known;
      s.vx = s.vy = s.vz = 0;
      if (known) this.settle(dt);
      return;
    }
    const x = transforms?.[at + 2] ?? 0;
    const y = transforms?.[at + 3] ?? 0;
    const z = transforms?.[at + 4] ?? 0;
    const step = dt > 0 ? dt : 1 / 60;
    s.vx = known ? (x - s.x) / step : 0;
    s.vy = known ? (y - s.y) / step : 0;
    s.vz = known ? (z - s.z) / step : 0;
    s.x = x;
    s.y = y;
    s.z = z;
    s.qx = transforms?.[at + 5] ?? 0;
    s.qy = transforms?.[at + 6] ?? 0;
    s.qz = transforms?.[at + 7] ?? 0;
    s.qw = transforms?.[at + 8] ?? 1;
    s.body = 0;
    s.ground = GROUND.unknown;
    s.found = true;
    this.placed = entity;
    this.settle(dt);
  }

  /**
   * Grounded or not, from how fast the player moves up or down.
   *
   * @param dt The step, seconds.
   */
  private settle(dt: number): void {
    const s = this.state;
    s.grounded = Math.abs(s.vy) < 0.05;
    if (s.grounded) {
      s.airTime = 0;
      s.groundY = s.y;
      if (s.y < s.lowestGroundY) s.lowestGroundY = s.y;
    } else {
      s.airTime += dt;
    }
  }

  /**
   * @param rows Body rows.
   * @param count Rows.
   * @param entity The entity to find.
   * @returns The row whose body drives it, or -1.
   */
  private findRow(rows: ArrayLike<number>, count: number, entity: number): number {
    const last = this.lastRow;
    if (last >= 0 && last < count && this.entityOfBody(rows[last * BODY_STRIDE] ?? 0) === entity)
      return last;
    for (let row = 0; row < count; row += 1) {
      if (this.entityOfBody(rows[row * BODY_STRIDE] ?? 0) === entity) return row;
    }
    return -1;
  }
}
