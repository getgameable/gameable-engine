/**
 * The shape of what the agent sees and does.
 *
 * An observation is one `Float32Array` of {@link OBS_SIZE} floats, the same
 * layout for every game, so a policy trained on one platformer starts out
 * knowing something about the next. It is what the player's body and the world
 * around it look like from the camera's heading: the body's velocity and
 * footing, a fan of rays for walls, a height map of the ground around it (gaps,
 * drops, and ledges above it), where the goal is when the game has said, the
 * next waypoint of a route to it, and where the run began and which way it
 * faced then (so a player put back at the start, or facing the wrong way after
 * a respawn, knows which way the course runs). Nothing is pixels.
 *
 * An action is one class per head ({@link HEADS}): which way to walk, how to
 * turn the camera, and whether jump, the primary button and sprint are held.
 * A person's input is folded into the same classes when they record, and the
 * agent's classes are written back as keys and a mouse, so a game never knows
 * which of the two is playing.
 *
 * Bump {@link OBS_VERSION} on any change to the layout: a trace or policy of
 * another version is refused, never misread.
 */

/** The observation layout's version, stored in every trace and policy. */
export const OBS_VERSION = 3;

/** Horizontal rays around the player, evenly spaced, starting dead ahead. */
export const RAY_COUNT = 16;

/** Heights above the player's middle the horizontal fans are cast at, metres. */
export const RAY_HEIGHTS: readonly number[] = Object.freeze([-0.6, 0.4]);

/** How far a horizontal ray looks, metres. */
export const RAY_RANGE = 12;

/**
 * The height map: a grid of cells around the player in the heading frame,
 * `HEIGHT_ROWS` rows from just behind it to well ahead, `HEIGHT_COLS` columns
 * from its left to its right. Each cell casts straight down from above the
 * player's head and reports the top of what stands there, so the agent sees a
 * gap before it walks in and a ledge above it before it bumps into one.
 */
export const HEIGHT_COLS = 5;

/** Rows of the height map. */
export const HEIGHT_ROWS = 9;

/** Metres between the height map's cells. */
export const HEIGHT_SPACING = 1;

/** How far ahead the first row stands, metres: just behind the player, clear of its own body. */
export const HEIGHT_FIRST_ROW = -0.5;

/** How far above the player's middle a height ray starts, metres. */
export const HEIGHT_UP = 3;

/** Metres of height one unit of a height cell stands for. */
export const HEIGHT_SCALE = 4;

/** A height cell with no ground within reach: a gap. */
export const HEIGHT_VOID = -2;

/** A height cell whose ray started inside something: a wall or a ceiling. */
export const HEIGHT_BLOCKED = 1.5;

/** How far down a height ray looks below the player's feet, metres. */
export const PROBE_DEPTH = 8;

/**
 * Where height cell `index` stands, in the heading frame.
 *
 * @param index The cell, `row * HEIGHT_COLS + col`.
 * @returns `[right, forward]` metres from the player.
 */
export function heightCell(index: number): [number, number] {
  const row = Math.floor(index / HEIGHT_COLS);
  const col = index % HEIGHT_COLS;
  return [(col - (HEIGHT_COLS - 1) / 2) * HEIGHT_SPACING, HEIGHT_FIRST_ROW + row * HEIGHT_SPACING];
}

/** Feature offsets into an observation. */
export const OBS = Object.freeze({
  /** Velocity in the heading frame (right, up, forward), metres a second / 10. */
  velocity: 0,
  /** Footing, one-hot over the five ground states (unknown, on ground, steep, unsupported, in air). */
  ground: 3,
  /** Seconds in the air, / 2, at most 1. */
  airTime: 8,
  /** Height above the last ground stood on, metres / 5, clamped to ±2. */
  height: 9,
  /** The goal's bearing from the heading: sin, cos. Zero without a goal. */
  goalBearing: 10,
  /** The goal's distance, log1p(metres) / 5. */
  goalDistance: 12,
  /** The goal's height above the player, metres / 10, clamped to ±2. */
  goalHeight: 13,
  /** 1 when the game has said where the goal is. */
  hasGoal: 14,
  /** Horizontal ray distances / range, 1 for nothing hit: `RAY_HEIGHTS.length × RAY_COUNT`. */
  rays: 15,
  /**
   * The height map, `HEIGHT_ROWS × HEIGHT_COLS`, row by row from behind:
   * the ground's top above the player's feet / `HEIGHT_SCALE`, clamped to
   * ±`HEIGHT_BLOCKED`; `HEIGHT_VOID` where there is no ground in reach.
   */
  heights: 15 + RAY_HEIGHTS.length * RAY_COUNT,
  /**
   * Where the run began: the bearing from the heading of the way the player
   * faced then (sin, cos), and the distance back to that spot, log1p(metres) / 5.
   * Zero until the run has had a footing.
   */
  start: 15 + RAY_HEIGHTS.length * RAY_COUNT + HEIGHT_ROWS * HEIGHT_COLS,
  /**
   * The next waypoint of the route to the goal: its bearing from the heading
   * (sin, cos), its distance log1p(metres) / 5, its height above the player
   * metres / 5 (clamped to ±2), and 1 when getting there takes a jump. Zero
   * without a route.
   */
  waypoint: 15 + RAY_HEIGHTS.length * RAY_COUNT + HEIGHT_ROWS * HEIGHT_COLS + 3,
});

/** Floats in one observation. */
export const OBS_SIZE = OBS.waypoint + 5;

/** One action head: a name and how many classes it chooses between. */
export interface Head {
  /** The head's name. */
  readonly name: string;
  /** How many classes. */
  readonly classes: number;
}

/**
 * The action heads, in order.
 *
 * - `move`: nine classes, `(x + 1) * 3 + (y + 1)` for x right and y forward in `-1..1`.
 * - `turn`: five classes, the camera turned hard left, left, not at all, right, hard right.
 * - `jump`, `primary`, `sprint`, `use`: held or not. `use` is `E`, the
 *   templates' interact key.
 */
export const HEADS: readonly Head[] = Object.freeze([
  { name: 'move', classes: 9 },
  { name: 'turn', classes: 5 },
  { name: 'jump', classes: 2 },
  { name: 'primary', classes: 2 },
  { name: 'sprint', classes: 2 },
  { name: 'use', classes: 2 },
]);

/** Head indexes. */
export const HEAD = Object.freeze({ move: 0, turn: 1, jump: 2, primary: 3, sprint: 4, use: 5 });

/** Bytes per recorded action: one class per head. */
export const ACTION_SIZE = HEADS.length;

/** Every head's classes, summed: the policy's output width. */
export const LOGITS = HEADS.reduce((sum, head) => sum + head.classes, 0);

/** The `move` class that stands still. */
export const MOVE_NONE = 4;

/** The `turn` class that does not turn. */
export const TURN_NONE = 2;

/**
 * Mouse pixels a step that the `turn` classes stand for, and the edges a
 * person's mouse is folded at. A step is 1/60 s.
 */
export const TURN_PIXELS: readonly number[] = Object.freeze([-18, -5, 0, 5, 18]);

/** The edges between the `turn` classes, in mouse pixels a step. */
export const TURN_EDGES: readonly number[] = Object.freeze([-10, -2, 2, 10]);

/**
 * How much of the way to a turn class's pixels the agent's mouse moves each
 * step: a turn eases in over a few steps and a class that flips for one step
 * barely moves the camera, so the agent's camera does not jitter. A person's
 * mouse is never eased.
 */
export const TURN_EASE = 0.25;

/**
 * Steps the agent keeps a turn decision before it may change it: one decision
 * every tenth of a second, not sixty a second.
 */
export const TURN_HOLD = 6;
