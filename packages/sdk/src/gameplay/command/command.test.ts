import { describe, expect, it } from 'vitest';
import { pathLength, pointAlongPath, previewPath, type PathPreview } from './path';
import { formationSlot, orderMove } from './formation';
import { createSelection } from './selection';
import { simpleMoveTo, stopMove, moveState, stepMoves } from './moves';
import { runWorld } from '../../actors/premade/world/testHelpers';
import { NavigationBounds } from '../../actors/premade/world/NavigationBounds';
import { navigationOf } from '../../actors/premade/framework/navigation';
import { defineActor } from '../../actors/registry';
import { characterMovement } from '../../actors/premade/components/characterMovement';
import { spawnActor } from '../../actors/spawn';
import type { ActorHandle } from '../../actors/types';

const point = { x: 0, y: 0, z: 0 };
function result(): PathPreview {
  return {
    count: 0,
    length: 0,
    reachable: false,
    endX: 0,
    endZ: 0,
    budgetX: 0,
    budgetZ: 0,
    withinBudget: false,
  };
}
describe('path measurements', () => {
  const path = new Float32Array([0, 0, 0, 3, 0, 4, 3, 2, 4]);
  it('measures every segment including elevation and zero-length segments', () => {
    expect(pathLength(path, 3)).toBe(7);
    expect(pathLength(path, 0)).toBe(0);
    expect(pathLength(new Float32Array(9), 3)).toBe(0);
  });
  it('clamps distances and interpolates into the supplied vector', () => {
    expect(pointAlongPath(path, 3, 2.5, point)).toBe(point);
    expect(point).toEqual({ x: 1.5, y: 0, z: 2 });
    expect(pointAlongPath(path, 3, -1, point)).toEqual({ x: 0, y: 0, z: 0 });
    expect(pointAlongPath(path, 3, Infinity, point)).toEqual({ x: 3, y: 2, z: 4 });
    expect(pointAlongPath(path, 0, 1, point)).toEqual({ x: 0, y: 0, z: 0 });
  });
});
it('writes distinct grid slots with front row first and rotates yaw', () => {
  const points = new Set<string>();
  for (let i = 0; i < 7; i++) {
    formationSlot(i, 7, 2, 0, point);
    points.add(`${String(point.x)},${String(point.z)}`);
  }
  expect(points.size).toBe(7);
  expect(formationSlot(0, 4, 2, 0, point)).toEqual({ x: -1, y: 0, z: 1 });
  formationSlot(0, 4, 2, Math.PI / 2, point);
  expect(point.x).toBeCloseTo(1);
  expect(point.z).toBeCloseTo(1);
  expect(formationSlot(0, 1, 2, 0, point)).toEqual({ x: 0, y: 0, z: 0 });
});
it('selects by replace, add, toggle, reversed inclusive box, and prune', () => {
  const s = createSelection(3),
    view = s.entities;
  s.set(1);
  s.add(2);
  s.add(2);
  expect(view).toEqual([1, 2]);
  s.toggle(1);
  s.toggle(3);
  expect(view).toEqual([2, 3]);
  const project = (e: number, out: { x: number; y: number; visible: boolean }) => {
    out.x = e;
    out.y = e;
    out.visible = e !== 2;
    return e !== 4;
  };
  s.box([1, 2, 3, 4], 3, 3, 1, 1, project);
  expect(view).toEqual([1, 3]);
  s.box([0], 0, 0, 0, 0, project, true);
  expect(view).toEqual([1, 3, 0]);
  s.add(9);
  expect(view).toEqual([1, 3, 0]);
  s.prune((e) => e > 0);
  expect(view).toEqual([1, 3]);
  s.clear();
  expect(view).toEqual([]);
  s.set(9);
  expect(view).toEqual([9]);
});
it('previews budget distance along an obstructed path and rejects unreachable targets', () => {
  const out = new Float32Array(768),
    r = result();
  const from = { x: -4, y: 0, z: 0 },
    to = { x: 4, y: 0, z: 0 };
  runWorld(
    {
      init(ctx) {
        spawnActor(ctx, NavigationBounds, {
          position: point,
          props: { halfExtents: [8, 2, 8], build: 'flat', agentRadius: 0, cellSize: 0.5 },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame) return;
          const grid = navigationOf()!;
          grid.addObstacle(0, 0, 1, 2);
          expect(previewPath(ctx, from, to, out, r, { budget: 2 })).toBe(r);
          expect(r.reachable).toBe(true);
          expect(r.withinBudget).toBe(false);
          expect(r.length).toBeGreaterThan(8);
          pointAlongPath(out, r.count, 2, point);
          expect(r.budgetX).toBe(point.x);
          expect(r.budgetZ).toBe(point.z);
          expect(Math.hypot(point.x - out[0], point.z - out[2])).toBeCloseTo(2);
          previewPath(ctx, from, to, out, r);
          expect(r.withinBudget).toBe(true);
          expect(r.budgetX).toBe(r.endX);
          previewPath(ctx, from, { x: 0, y: 0, z: 0 }, out, r);
          expect(r.reachable).toBe(false);
          expect(r.withinBudget).toBe(false);
          grid.addObstacle(0, 0, 1, 8);
          expect(previewPath(ctx, from, to, out, r).reachable).toBe(false);
        },
      ],
    },
    1,
  );
});
it('orders distinct destinations and cancels previous movement input', () => {
  const Pawn = defineActor('OrderTestPawn', { components: { root: characterMovement() } });
  let pawns: ActorHandle[];
  runWorld(
    {
      init(ctx) {
        pawns = [0, 1, 2].map((x) => spawnActor(ctx, Pawn, { position: { x, y: 5, z: 0 } }));
        orderMove(
          ctx,
          pawns.map((p) => p.entity),
          { x: 8, y: 0, z: 8 },
        );
        const targets = pawns.map((p) =>
          JSON.stringify((p.state.commandMove as { target: unknown }).target),
        );
        expect(new Set(targets).size).toBe(3);
        simpleMoveTo(ctx, pawns[0].entity, { x: 9, y: 0, z: 9 });
        expect(moveState(pawns[0].entity)).toBe('moving');
        stopMove(ctx, pawns[0].entity);
        expect(moveState(pawns[0].entity)).toBe('idle');
      },
      systems: [stepMoves],
    },
    1,
  );
});

it('fails an unreachable walking order and previews a straight path without bounds', () => {
  const Pawn = defineActor('UnreachableOrderPawn', { components: { root: characterMovement() } });
  const from = { x: -4, y: 0, z: 0 },
    to = { x: 4, y: 0, z: 0 };
  const out = new Float32Array(6),
    r = result();
  let pawn = 0;
  runWorld(
    {
      init(ctx) {
        previewPath(ctx, from, to, out, r, { budget: 2 });
        expect(r).toMatchObject({
          count: 2,
          length: 8,
          reachable: true,
          budgetX: -2,
          budgetZ: 0,
          withinBudget: false,
        });
        pawn = spawnActor(ctx, Pawn, { position: from }).entity;
        spawnActor(ctx, NavigationBounds, {
          position: { x: 0, y: 0, z: 0 },
          props: { halfExtents: [8, 2, 8], build: 'flat', agentRadius: 0, cellSize: 0.5 },
        });
      },
      systems: [
        (ctx) => {
          navigationOf()!.addObstacle(0, 0, 1, 8);
          simpleMoveTo(ctx, pawn, to);
          stepMoves(ctx);
          expect(moveState(pawn)).toBe('failed');
        },
      ],
    },
    1,
  );
});
