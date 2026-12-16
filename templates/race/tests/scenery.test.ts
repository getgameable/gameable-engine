import { describe, expect, it } from 'vitest';
import { FALL_Y, FLOORS } from '../src/course';
import { ARCHES, ARROW, SEA, arrowPositions, slabSpecs } from '../src/scenery/layout';

describe('render-only course layout', () => {
  it('preserves every walkable collision box including the overlapping sweeper slabs', () => {
    const expected = FLOORS.flatMap((box, index) => box[4] === 0.5 ? [{ index, box }] : []);
    const slabs = slabSpecs();
    expect(slabs).toEqual(expected);
    expect(slabs).toHaveLength(9);
    for (const slab of slabs) expect(slab.box).toBe(FLOORS[slab.index]);
  });

  it('keeps complete arrow footprints inset within each platform', () => {
    for (const slab of slabSpecs()) {
      const [x, , z, halfWidth, , halfLength] = slab.box;
      const arrows = arrowPositions(slab);
      expect(arrows.length).toBeGreaterThan(0);
      expect(ARROW.halfWidth + ARROW.margin).toBeLessThan(halfWidth);
      for (const arrowZ of arrows) {
        expect(Math.abs(arrowZ - z) + ARROW.halfLength + ARROW.margin)
          .toBeLessThanOrEqual(halfLength);
        expect(x - ARROW.halfWidth).toBeGreaterThan(x - halfWidth);
        expect(x + ARROW.halfWidth).toBeLessThan(x + halfWidth);
      }
    }
  });

  it('puts slime above the fall threshold and below every collision floor', () => {
    expect(SEA.size).toBeGreaterThanOrEqual(400);
    expect(SEA.y).toBeGreaterThan(FALL_Y);
    expect(SEA.y).toBeLessThan(Math.min(...FLOORS.map((box) => box[1] - box[4])));
  });

  it('places readable gates at the start edge and past the finish strip', () => {
    expect(ARCHES.start.z).toBe(FLOORS[0][2] - FLOORS[0][5]);
    expect(ARCHES.start.pillarX).toBe(5.2);
    expect(ARCHES.finish.pillarX).toBe(5.4);
    expect(ARCHES.finish.top).toBe(9);
    expect(ARCHES.finish.z).toBe(-69);
  });
});
