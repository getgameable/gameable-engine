import { expect, it } from 'vitest';
import { crossingFraction, sectionDistance, type CircuitGate } from './circuitProgress';
const gate: CircuitGate = { position: [0, 0, 0], yaw: 0, halfExtents: [2, 2, 1] };
it('sweeps high speed movement and rejects reverse, duplicates and bounds misses', () => {
  expect(crossingFraction(gate, [0, 0, -100], [0, 0, 100])).toBe(0.5);
  expect(crossingFraction(gate, [0, 0, 1], [0, 0, -1])).toBe(-1);
  expect(crossingFraction(gate, [0, 0, 0], [0, 0, 1])).toBe(-1);
  expect(crossingFraction(gate, [3, 0, -1], [3, 0, 1])).toBe(-1);
  expect(crossingFraction(gate, [0, 3, -1], [0, 3, 1])).toBe(-1);
  expect(crossingFraction({ ...gate, yaw: Math.PI / 2 }, [-5, 0, 0], [5, 0, 0])).toBeCloseTo(0.5);
});
it('clamps fallback section distance in 3D and allows regression', () => {
  const line = [
    [0, 0, 0],
    [0, 0, 10],
  ] as const;
  expect(sectionDistance([0, 0, -5], line)).toBe(0);
  expect(sectionDistance([0, 0, 20], line)).toBe(10);
  expect(sectionDistance([0, 0, 3], line)).toBe(3);
  expect(sectionDistance([0, 0, 2], line)).toBe(2);
});
it('restricts hairpin proximity to the current section', () => {
  const section = [
    [0, 0, 0],
    [0, 0, 10],
    [1, 0, 10],
    [1, 0, 0],
  ] as const;
  expect(sectionDistance([1, 0, 2], section)).toBe(19);
  expect(
    sectionDistance(
      [1, 0, 2],
      [
        [0, 0, 0],
        [1, 0, 0],
      ],
    ),
  ).toBe(1);
});
