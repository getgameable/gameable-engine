import { expect, it } from 'vitest';
import { createCharacterMovement, stepCharacterMovement, type MoveQuery } from './index.js';
import { safeMove, resolvePenetration } from './safeMove.js';
import { makeHit, vector } from './work.js';
import { slideVector, twoWallAdjust } from './slide.js';
import { isWalkable, withinEdge } from './floor.js';
import { limitAirControl } from './airControl.js';
it('retries the original complete delta once after an initial-overlap MTD', () => {
  const cm = createCharacterMovement(),
    p = vector(),
    d = { x: 1, y: 0, z: 0 },
    h = makeHit();
  h.startPenetrating = true;
  h.normal.x = -1;
  h.depth = 0.1;
  let casts = 0;
  const q: MoveQuery = {
    sweep(_p, delta) {
      expect(delta).toBe(d);
      return casts++ === 0 ? h : null;
    },
    overlap: () => [],
  };
  expect(safeMove(cm, q, p, d, cm.work.hits[0])).toBeNull();
  expect(casts).toBe(2);
  expect(p.x).toBeCloseTo(1 - 0.10125, 8);
  expect(cm.justTeleported).toBe(true);
});
it.each([false, true])('uses geometry/pawn MTD limits with pawn=%s', (pawn) => {
  const cm = createCharacterMovement(),
    p = vector(),
    d = vector(),
    h = makeHit();
  h.normal.x = 1;
  h.startPenetrating = true;
  h.depth = 10;
  h.isPawn = pawn;
  expect(resolvePenetration(cm, { sweep: () => null, overlap: () => [] }, p, d, h)).toBe(true);
  expect(p.x).toBe(pawn ? 1 : 5);
});
it('keeps falling slope slides from adding altitude, including aliased storage', () => {
  const cm = createCharacterMovement();
  cm.mode = 'falling';
  const d = { x: 1, y: -0.1, z: 1 },
    out = vector(),
    n = { x: -Math.SQRT1_2, y: Math.SQRT1_2, z: 0 };
  slideVector(cm, out, d, 0.5, n);
  expect(out.y).toBeLessThanOrEqual(0);
  expect(out.z).toBeCloseTo(0.5);
  slideVector(cm, d, d, 0.5, n);
  expect(d).toEqual(out);
});
it('stabilizes an inside corner without reversing horizontal motion', () => {
  const cm = createCharacterMovement(),
    d = { x: 1, y: 0, z: 0 },
    h = makeHit();
  h.normal.x = -1;
  h.time = 0;
  twoWallAdjust(cm, d, { x: 0, y: 0, z: -1 }, h);
  expect(Math.hypot(d.x, d.y, d.z)).toBe(0);
});
it('honours the surface slope override and strict outer-rim rejection', () => {
  const cm = createCharacterMovement(),
    h = makeHit();
  h.normal.y = 0.6;
  h.impactNormal = h.normal;
  expect(isWalkable(cm, h)).toBe(false);
  h.walkableFloorZ = 0.5;
  expect(isWalkable(cm, h)).toBe(true);
  h.startPenetrating = true;
  expect(isWalkable(cm, h)).toBe(false);
  const r = 0.35 - cm.settings.sweepEdgeRejectDistance;
  expect(withinEdge(cm, vector(), { x: r, y: 0, z: 0 }, 0.35)).toBe(false);
  expect(withinEdge(cm, vector(), { x: r - 1e-6, y: 0, z: 0 }, 0.35)).toBe(true);
});
it('consumes all long-frame falling time on the last permitted iteration', () => {
  const cm = createCharacterMovement({
      maxSimulationIterations: 2,
      gravity: -10,
      terminalVelocity: 1000,
    }),
    p = { x: 0, y: 20, z: 0 };
  let casts = 0;
  stepCharacterMovement(
    cm,
    {
      sweep: () => {
        casts++;
        return null;
      },
      overlap: () => [],
    },
    { radius: 0.35, halfHeight: 0.55 },
    p,
    { acceleration: vector() },
    1,
  );
  expect(cm.velocity.y).toBeCloseTo(-10);
  expect(p.y).toBeCloseTo(15);
  expect(casts).toBeLessThanOrEqual(3);
});

it('limits air control into unlandable slopes and permits only outward penetration escape', () => {
  const cm = createCharacterMovement(),
    h = makeHit(),
    out = vector();
  h.normal.x = -Math.SQRT1_2;
  h.normal.y = Math.SQRT1_2;
  limitAirControl(cm, out, { x: 1, y: 0, z: 1 }, h);
  expect(out.x).toBeCloseTo(0);
  expect(out.z).toBe(1);
  h.startPenetrating = true;
  limitAirControl(cm, out, { x: 0, y: 0, z: 1 }, h);
  expect(out).toEqual(vector());
  limitAirControl(cm, out, { x: -1, y: 0, z: 0 }, h);
  expect(out.x).toBe(-1);
});

it('applies a surface walkability override during grounded sliding too', () => {
  const cm = createCharacterMovement(),
    out = vector(),
    normal = { x: -0.6, y: 0.8, z: 0 };
  slideVector(cm, out, { x: 1, y: 0, z: 0 }, 1, normal, false);
  expect(out.y).toBe(0);
  expect(out.x).toBeCloseTo(0);
});
