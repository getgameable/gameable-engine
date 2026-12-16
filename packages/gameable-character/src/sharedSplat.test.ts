/**
 * Characters sharing one cloud each hold a slice of it: separate slots, given back blank, blanked
 * while hidden, the cloud's own sphere and colour left alone. Two characters that overlap on screen
 * are then one sort and one draw, every point in its depth order.
 */
import type { AnimatedSplat, SlotRange } from '@gameable/splat';
import { Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { shownInTree, sliceOf } from './sharedSplat.js';

/**
 * A cloud that records what is done to it, its slots handed out one after the other.
 *
 * @returns The cloud, its object and the record.
 */
function cloudLog() {
  const log = {
    aa: [] as { on: boolean; range: SlotRange }[],
    cleared: [] as SlotRange[],
    freed: [] as SlotRange[],
    changed: 0,
    sphere: 0,
    colour: 0,
  };
  let next = 0;
  // one free run from `next` to the end: room is what has not been handed out, plus what came back last
  const cloud = {
    get largestFree() {
      return 1000 - next;
    },
    capacity: 1000,
    storageCapacity: 1024,
    buffers: {},
    nodes: {},
    object3D: new Object3D(),
    restPoints: () => ({}),
    allocate(count: number): SlotRange {
      if (count > 1000 - next) throw new RangeError(`no room for ${String(count)}`);
      const range = { offset: next, count };
      next += count;
      return range;
    },
    free(range: SlotRange) {
      log.freed.push(range);
      if (range.offset + range.count === next) next = range.offset;
    },
    setAntialiased(on: boolean, range: SlotRange) {
      log.aa.push({ on, range });
    },
    clearSlots(range: SlotRange) {
      log.cleared.push(range);
    },
    markGaussiansChanged() {
      log.changed++;
    },
    setBoundingSphere() {
      log.sphere++;
    },
    setColorScale() {
      log.colour++;
    },
  };
  return { cloud: cloud as unknown as AnimatedSplat, object3D: cloud.object3D, log };
}

describe('a slice of a shared cloud', () => {
  it('gives two characters separate slots of the one cloud, drawn by the cloud', () => {
    const { cloud, object3D } = cloudLog();
    const a = sliceOf(cloud),
      b = sliceOf(cloud);
    const ra = a.allocate(300),
      rb = b.allocate(200);
    expect(ra).toEqual({ offset: 0, count: 300 });
    expect(rb).toEqual({ offset: 300, count: 200 });
    expect(a.object3D).toBe(object3D);
    expect(b.object3D).toBe(object3D);
  });

  it('gives back only its own slots, blank, and blanks them all while hidden', () => {
    const { cloud, log } = cloudLog();
    const a = sliceOf(cloud),
      b = sliceOf(cloud);
    const ra = a.allocate(300),
      rb = b.allocate(200);
    a.free(rb); // not its own: nothing happens
    expect(log.freed).toEqual([]);
    a.hide?.();
    expect(log.cleared).toEqual([ra]);
    expect(log.changed).toBe(1);
    a.free(ra);
    expect(log.cleared).toEqual([ra, ra]);
    expect(log.freed).toEqual([ra]);
    b.dispose();
    expect(log.freed).toEqual([ra, rb]);
    expect(log.cleared.at(-1)).toBe(rb);
  });

  it("leaves the cloud's sphere and colour as the cloud has them", () => {
    const { cloud, log } = cloudLog();
    const a = sliceOf(cloud);
    a.setBoundingSphere([1, 2, 3], 0.9);
    a.setColorScale(2, 2, 2);
    expect(log.sphere).toBe(0);
    expect(log.colour).toBe(0);
  });

  it('holds the room taken when the cloud was chosen, so a second load sees it gone', () => {
    const { cloud, log } = cloudLog();
    // two loads check for 600 points before either builds: the first takes its room at the check
    const first = sliceOf(cloud, cloud.allocate(600));
    expect(cloud.largestFree).toBe(400);
    // the second sees 400 and would draw in a cloud of its own; the first's build then allocates in its room
    const range = first.allocate(600);
    expect(range).toEqual({ offset: 0, count: 600 });
    expect(log.freed).toEqual([{ offset: 0, count: 600 }]);
  });

  it('gives back the room it took when it never built', () => {
    const { cloud, log } = cloudLog();
    const slice = sliceOf(cloud, cloud.allocate(300));
    slice.dispose();
    slice.dispose();
    expect(log.freed).toEqual([{ offset: 0, count: 300 }]);
    expect(cloud.largestFree).toBe(1000);
  });
});

describe('shownInTree', () => {
  it('is false when the character or any parent is hidden', () => {
    const team = new Object3D(),
      character = new Object3D();
    team.add(character);
    expect(shownInTree(character)).toBe(true);
    team.visible = false;
    expect(shownInTree(character)).toBe(false);
    team.visible = true;
    character.visible = false;
    expect(shownInTree(character)).toBe(false);
  });
});

it('changes AA only in the requesting character slice', () => {
  const { cloud, log } = cloudLog();
  const a = sliceOf(cloud),
    b = sliceOf(cloud);
  const ra = a.allocate(3),
    rb = b.allocate(2);
  a.setAntialiased!(true, ra);
  a.setAntialiased!(true, rb);
  expect(log.aa).toEqual([{ on: true, range: ra }]);
  b.setAntialiased!(true);
  a.setAntialiased!(false, ra);
  expect(log.aa).toEqual([
    { on: true, range: ra },
    { on: true, range: rb },
    { on: false, range: ra },
  ]);
});
