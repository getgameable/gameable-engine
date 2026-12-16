import { describe, expect, it } from 'vitest';

import { moveClass } from './actions';
import { RoutePilot } from './pilot';
import { ACTION_SIZE, HEAD, HEIGHT_COLS, HEIGHT_VOID, MOVE_NONE, OBS, OBS_SIZE } from './schema';

/**
 * An observation on flat ground, with a waypoint at a bearing.
 *
 * @param sin The waypoint's bearing, sine (right positive); NaN for no route.
 * @param jump True when the way on is a jump.
 * @returns The observation.
 */
function seen(sin: number, jump = false): Float32Array {
  const obs = new Float32Array(OBS_SIZE);
  obs[OBS.ground + 1] = 1;
  obs.fill(1, OBS.rays, OBS.heights);
  if (!Number.isNaN(sin)) {
    obs[OBS.waypoint] = sin;
    obs[OBS.waypoint + 1] = Math.sqrt(1 - sin * sin);
    obs[OBS.waypoint + 2] = 0.3;
    obs[OBS.waypoint + 4] = jump ? 1 : 0;
  }
  return obs;
}

/**
 * @param col A column of the height map, 0 on the left.
 * @returns The offset of its cell half a metre ahead.
 */
const ahead = (col: number): number => OBS.heights + HEIGHT_COLS + col;
const MID = (HEIGHT_COLS - 1) / 2;

describe('RoutePilot', () => {
  it('walks on, stepping sideways toward the waypoint', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    pilot.act(seen(0), true, action);
    expect(action[HEAD.move]).toBe(moveClass(0, 1));
    pilot.act(seen(0.6), true, action);
    expect(action[HEAD.move]).toBe(moveClass(1, 1));
    pilot.act(seen(-0.6), true, action);
    expect(action[HEAD.move]).toBe(moveClass(-1, 1));
    expect(action[HEAD.jump]).toBe(0);
    // It runs: a running jump carries furthest.
    expect(action[HEAD.sprint]).toBe(1);
  });

  it('jumps at the edge when the route says the way on is a jump, and holds it', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    // A jump ahead on the route, but the ground goes on for now: walk.
    pilot.act(seen(0, true), true, action);
    expect(action[HEAD.jump]).toBe(0);
    // At the edge.
    const edge = seen(0, true);
    edge[ahead(MID)] = HEIGHT_VOID;
    pilot.act(edge, true, action);
    expect(action[HEAD.jump]).toBe(1);
    // Still held in the air, then let go.
    let held = 1;
    for (let i = 0; i < 20; i += 1) {
      pilot.act(seen(0, true), false, action);
      held += action[HEAD.jump];
    }
    expect(held).toBe(9);
  });

  it('jumps onto something close ahead at its feet, and onto a step up', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    const enemy = seen(0);
    enemy[OBS.rays] = 0.1;
    pilot.act(enemy, true, action);
    expect(action[HEAD.jump]).toBe(1);
    pilot.reset();
    const step = seen(0, true);
    step[ahead(MID)] = 0.25;
    pilot.act(step, true, action);
    expect(action[HEAD.jump]).toBe(1);
  });

  it('jumps an edge where the ground drops a metre or more, not only into the void', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    const drop = seen(0, true);
    drop[ahead(MID)] = -0.6;
    pilot.act(drop, true, action);
    expect(action[HEAD.jump]).toBe(1);
  });

  it('waits at an edge the route walks over for a moving platform, then jumps', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    const away = seen(0);
    away[ahead(MID)] = HEIGHT_VOID;
    pilot.act(away, true, action);
    expect(action[HEAD.move]).toBe(MOVE_NONE);
    expect(action[HEAD.jump]).toBe(0);
    // The platform comes back: on it goes.
    pilot.act(seen(0), true, action);
    expect(action[HEAD.move]).toBe(moveClass(0, 1));
    // It never comes back: after two seconds, jump.
    let jumped = false;
    for (let i = 0; i < 200 && !jumped; i += 1) {
      pilot.act(away, true, action);
      jumped = action[HEAD.jump] === 1;
    }
    expect(jumped).toBe(true);
  });

  it('steps down a ledge the route walks down without waiting', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    // The waypoint is 1.5 m down, and so is the ground ahead.
    const ledge = seen(0);
    ledge[OBS.waypoint + 3] = -1.5 / 5;
    ledge[ahead(MID)] = -1.5 / 4;
    pilot.act(ledge, true, action);
    expect(action[HEAD.move]).toBe(moveClass(0, 1));
    expect(action[HEAD.jump]).toBe(0);
  });

  it('lines up with a landing off to one side along the edge, then jumps straight', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    // At the edge, the landing well to the right, ground along the edge to the right.
    const edge = seen(0.7, true);
    edge[ahead(MID)] = HEIGHT_VOID;
    pilot.act(edge, true, action);
    expect(action[HEAD.move]).toBe(moveClass(1, 0));
    expect(action[HEAD.jump]).toBe(0);
    // Lined up: jump.
    const lined = seen(0.1, true);
    lined[ahead(MID)] = HEIGHT_VOID;
    pilot.act(lined, true, action);
    expect(action[HEAD.jump]).toBe(1);
    // No ground along the edge to the right: jump as it is.
    pilot.reset();
    const corner = seen(0.7, true);
    corner[ahead(MID)] = HEIGHT_VOID;
    corner[ahead(MID + 1)] = HEIGHT_VOID;
    pilot.act(corner, true, action);
    expect(action[HEAD.jump]).toBe(1);
  });

  it('jumps a hazard in its way where a running jump comes down on ground, and waits when it would not', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    pilot.act(seen(0), true, action, 0.8);
    expect(action[HEAD.jump]).toBe(1);
    // The ground ends 3 m on: no landing, so it waits for the hazard to move.
    pilot.reset();
    const short = seen(0);
    short[OBS.heights + 4 * HEIGHT_COLS + MID] = HEIGHT_VOID;
    pilot.act(short, true, action, 0.8);
    expect(action[HEAD.jump]).toBe(0);
    expect(action[HEAD.move]).toBe(MOVE_NONE);
    // Far off, nothing.
    pilot.reset();
    pilot.act(seen(0), true, action, 3);
    expect(action[HEAD.jump]).toBe(0);
  });

  it('jumps after waiting two seconds for a static hazard with no landing', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    const obs = seen(0);
    obs[OBS.heights + 4 * HEIGHT_COLS + MID] = HEIGHT_VOID;
    let jumped = false;
    for (let i = 0; i < 122 && !jumped; i += 1) {
      pilot.act(obs, true, action, 0.8);
      jumped = action[HEAD.jump] === 1;
    }
    expect(jumped).toBe(true);
  });

  it('without a route walks straight on, and jumps only a gap', () => {
    const pilot = new RoutePilot();
    const action = new Uint8Array(ACTION_SIZE);
    pilot.act(seen(Number.NaN), true, action);
    expect(action[HEAD.move]).toBe(moveClass(0, 1));
    expect(action[HEAD.jump]).toBe(0);
    const gap = seen(Number.NaN);
    gap[ahead(MID)] = HEIGHT_VOID;
    pilot.act(gap, true, action);
    expect(action[HEAD.jump]).toBe(1);
  });
});
