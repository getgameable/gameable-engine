/**
 * The route pilot: a player that needs no recording and no learning. It reads
 * the same observation the agent does and steers by the route to the goal:
 * forward, sideways toward the next waypoint, and a jump at the edge when the
 * route says the way on is a jump (or onto something close ahead at its feet,
 * as a player stomps an enemy, and over a hazard the game said that is in
 * its way). A landing well off to one side is lined up with first, by
 * stepping along the edge, so the jump goes straight at it. Where the route
 * walks on but the ground ahead has gone (a moving platform the scan saw
 * there), it waits at the edge for the ground to come back, and jumps when it
 * does not.
 *
 * It is a playtest agent of its own (`PlaytestController.pilot`), whose runs
 * say where a player who follows the route falls short, and its runs are what
 * the policy learns from when no person has recorded one.
 *
 * It runs (sprint held): a running jump carries furthest, and many games need it.
 *
 * It turns no camera: it walks in the heading's frame, so it suits a course
 * the camera already faces along, and it knows nothing of enemies beyond
 * jumping onto what is close ahead.
 */
import { moveClass } from './actions';
import { HEAD, HEIGHT_COLS, HEIGHT_SCALE, MOVE_NONE, OBS, RAY_RANGE, TURN_NONE } from './schema';

/** Steps a jump is held: a tenth of a second and a half. */
const JUMP_HOLD = 9;

/** A waypoint this far to a side (the sine of its bearing) is worth stepping sideways for. */
const SIDE = 0.25;

/** A landing this far to a side (the sine of its bearing) is lined up with along the edge before the jump. */
const ALIGN = 0.35;

/** A waypoint this nearly straight ahead (the cosine of its bearing) is one the ground ahead should lead to. */
const STRAIGHT = 0.85;

/** A waypoint this far behind (the cosine of its bearing) is walked back to. */
const BEHIND = -0.2;

/** A height cell this low is an edge: the ground drops a metre or more (or there is none). */
const GAP = -0.25;

/** Steps the pilot waits at an edge the route walks over, for a moving platform to come back: two seconds. */
const WAIT = 120;

/** A height cell this high is a step up worth jumping onto. */
const STEP_UP = 0.15;

/** A height cell this close to level is flat ground. */
const FLAT = 0.1;

/** Something this near, metres, dead ahead at the feet is jumped onto. */
const CLOSE = 1.5;

/** Distance from the player's middle a ray starts at (`observe.ts`). */
const RAY_START = 0.6;

/** Metres to a hazard in the way at which the pilot jumps it. */
const HAZARD_JUMP = 1;

/** The middle column of the height map. */
const MID = (HEIGHT_COLS - 1) / 2;

/**
 * The route pilot.
 *
 * @example
 * ```ts
 * const pilot = new RoutePilot();
 * pilot.act(controller.observation(), player.grounded, action);
 * ```
 */
export class RoutePilot {
  private jumpSteps = 0;
  private waited = 0;

  /** Forget a jump under way and a wait: a new life. */
  reset(): void {
    this.jumpSteps = 0;
    this.waited = 0;
  }

  /**
   * Choose this step's action.
   *
   * @param obs The observation (layout 3).
   * @param grounded True when the player stands on something.
   * @param action Where the classes go, one per head.
   * @param hazardAhead Metres to the nearest hazard the game said in the pilot's way ahead (`playtest.hazard`), or Infinity.
   */
  act(
    obs: Float32Array,
    grounded: boolean,
    action: Uint8Array,
    hazardAhead = Number.POSITIVE_INFINITY,
  ): void {
    action.fill(0);
    action[HEAD.turn] = TURN_NONE;
    const routed = (obs[OBS.waypoint + 2] ?? 0) > 0;
    const sin = obs[OBS.waypoint] ?? 0;
    const cos = obs[OBS.waypoint + 1] ?? 1;
    const jumpNext = (obs[OBS.waypoint + 4] ?? 0) > 0.5;
    const x = routed && sin > SIDE ? 1 : routed && sin < -SIDE ? -1 : 0;
    const y = routed && cos <= BEHIND ? -1 : 1;
    action[HEAD.move] = moveClass(x, y);
    action[HEAD.sprint] = 1;

    // The ground half a metre ahead, straight on and the way the pilot is stepping.
    const col = MID + x;
    const ahead = cell(obs, 1, MID);
    const aside = cell(obs, 1, col);
    const edge = ahead <= GAP || aside <= GAP || aside >= STEP_UP;
    // Something close dead ahead at the feet, on flat ground: jump onto it.
    const near = (CLOSE + RAY_START) / (RAY_RANGE + RAY_START);
    const close =
      [0, 1, 15].some((i) => (obs[OBS.rays + i] ?? 1) < near) &&
      Math.abs(ahead) < FLAT &&
      Math.abs(cell(obs, 2, MID)) < FLAT;
    // The route walks on, but the ground ahead drops well below where it walks to (a step down
    // matches the waypoint): a moving platform is away. Wait for it, then jump.
    // Running, the player needs most of a metre to stop: look a row further on too.
    const drop = -Math.min(ahead, aside, cell(obs, 2, MID)) * HEIGHT_SCALE;
    const waypointDrop = -(obs[OBS.waypoint + 3] ?? 0) * 5;
    const gone =
      routed &&
      !jumpNext &&
      grounded &&
      this.jumpSteps === 0 &&
      cos > STRAIGHT &&
      drop >= -GAP * HEIGHT_SCALE &&
      drop > waypointDrop + 1;
    if (gone && this.waited < WAIT) {
      this.waited += 1;
      action[HEAD.move] = MOVE_NONE;
      return;
    }
    const waitedOut = gone;
    const hazard = hazardAhead < HAZARD_JUMP;
    const landing = cell(obs, 4, MID) > GAP && cell(obs, 5, MID) > GAP;
    if (!gone && !(hazard && grounded && this.jumpSteps === 0 && !landing)) this.waited = 0;
    // At the edge of a jump whose landing is well off to one side: step along the edge until it is ahead.
    const side = Math.sign(sin);
    const along = cell(obs, 0, MID + side) > GAP && cell(obs, 1, MID + side) > GAP;
    if (
      routed &&
      jumpNext &&
      grounded &&
      this.jumpSteps === 0 &&
      edge &&
      Math.abs(sin) > ALIGN &&
      along
    ) {
      action[HEAD.move] = moveClass(side, 0);
      return;
    }
    // Without a route, a gap ahead is still jumped.
    const jump = routed ? (jumpNext && edge) || waitedOut : ahead <= GAP;
    // A hazard just ahead in the way: jump it (a running jump clears a row of spikes or an enemy), when there is
    // ground where a running jump comes down; with none, wait for it to move on (an enemy paces), then jump.
    if (hazard && grounded && this.jumpSteps === 0 && !landing && this.waited < WAIT) {
      this.waited += 1;
      action[HEAD.move] = MOVE_NONE;
      return;
    }
    if (grounded && this.jumpSteps === 0 && (jump || close || hazard)) {
      this.jumpSteps = JUMP_HOLD;
      this.waited = 0;
    }
    if (this.jumpSteps > 0) {
      action[HEAD.jump] = 1;
      this.jumpSteps -= 1;
    }
  }
}

/**
 * @param obs The observation.
 * @param row A height map row, 0 just behind the player.
 * @param col A column, 0 on the left.
 * @returns The cell's height.
 */
function cell(obs: Float32Array, row: number, col: number): number {
  return obs[OBS.heights + row * HEIGHT_COLS + col] ?? 0;
}
