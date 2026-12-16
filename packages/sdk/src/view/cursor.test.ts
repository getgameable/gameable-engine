import { expect, it, vi } from 'vitest';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { createStubHost, stubConfig, stubFrame, STUB_HIT } from '../testing';
import { hitUnderCursor, screenRay, viewport, worldToScreen } from './index';
import type { CursorHit, ScreenRay } from './types';

it('keeps viewport through missed reads, resets on init and updates before user code', () => {
  const host = createStubHost();
  const seen: number[] = [];
  const guest = createGuest(
    host,
    defineGame({
      init() {
        seen.push(viewport().width);
      },
      update(ctx) {
        if (ctx.frame > 0) seen.push(viewport().width, viewport().height);
      },
    }),
  );
  guest.init(stubConfig());
  const frame = {
    ...stubFrame(0),
    events: [{ tag: 'resized', val: { width: 800, height: 400, devicePixelRatio: 2 } } as const],
  };
  guest.tick(frame);
  guest.tick(stubFrame(1));
  guest.init(stubConfig({ viewportWidth: 640 }));
  expect(seen).toEqual([1280, 800, 400, 640]);
  expect(host.lines).toEqual([]);
});

it('uses CSS dimensions before the first update after a hi-DPI init', () => {
  const host = createStubHost();
  const seen: number[] = [];
  const guest = createGuest(
    host,
    defineGame({
      init() {
        seen.push(viewport().width, viewport().height);
      },
      update() {
        seen.push(viewport().width, viewport().height);
      },
    }),
  );
  guest.init(stubConfig({ viewportWidth: 1600, viewportHeight: 800 }));
  const frame = stubFrame(0);
  frame.events = [{ tag: 'resized', val: { width: 800, height: 400, devicePixelRatio: 2 } }];
  guest.tick(frame);
  expect(seen).toEqual([1600, 800, 800, 400]);
  expect(host.lines).toEqual([]);
});

it('wraps projection, copies cursor hits and passes raycast options; miss leaves output alone', () => {
  const host = createStubHost();
  host.hit = STUB_HIT;
  const cast = vi.spyOn(host, 'raycast');
  const out: CursorHit = {
    point: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 0, z: 0 },
    entity: 0,
    distance: 0,
  };
  const ray: ScreenRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  const screen = { x: 0, y: 0, depth: 0, visible: false };
  let calls = 0;
  const query = { staticGeometry: true };
  const guest = createGuest(
    host,
    defineGame({
      update(ctx) {
        calls++;
        expect(screenRay(ctx, 400, 200, ray)).toBe(true);
        expect(
          worldToScreen(ctx, { x: ray.origin.x, y: ray.origin.y, z: ray.origin.z - 10 }, screen),
        ).toBe(true);
        expect(screen.x).toBe(400);
        expect(screen.y).toBe(200);
        expect(hitUnderCursor(ctx, out)).toBe(true);
        expect(cast.mock.calls[0][2]).toBe(500);
        expect(hitUnderCursor(ctx, out, { maxDistance: 30, query })).toBe(true);
        expect(cast.mock.calls[1][2]).toBe(30);
        expect(cast.mock.calls[1][3].layers).toBe(query);
        expect(out.entity).toBe(9);
        expect(out.distance).toBe(5);
        expect(out.point).toEqual(STUB_HIT.point);
        expect(out.point).not.toBe(STUB_HIT.point);
        expect(out.normal).toEqual(STUB_HIT.normal);
        host.hit = null;
        expect(hitUnderCursor(ctx, out)).toBe(false);
        expect(out.entity).toBe(9);
        ctx.camera.state.fovYDeg = 0;
        expect(hitUnderCursor(ctx, out)).toBe(false);
        expect(cast).toHaveBeenCalledTimes(3);
      },
    }),
  );
  guest.init(stubConfig({ viewportWidth: 800, viewportHeight: 400 }));
  const frame = stubFrame(0);
  frame.input.mouse.x = 400;
  frame.input.mouse.y = 200;
  guest.tick(frame);
  expect(calls).toBe(1);
  expect(host.lines).toEqual([]);
});
