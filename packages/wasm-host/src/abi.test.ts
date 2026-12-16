import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { quantizeInput, quantizeSeed } from './abi';

it('returns the same input while rounding every world event float', () => {
  const val = {
    kind: 'moved' as const,
    thing: 1,
    text: '',
    position: { x: 0.1, y: 0.2, z: 0.3 },
    rotation: { x: 0.4, y: 0.5, z: 0.6, w: 0.7 },
    strength: 0.8,
  };
  const input = { ...createFrameInput(), events: [{ tag: 'world-event' as const, val }] };
  expect(quantizeInput(input)).toBe(input);
  expect(val).toMatchObject({
    position: { x: Math.fround(0.1), y: Math.fround(0.2), z: Math.fround(0.3) },
    rotation: {
      x: Math.fround(0.4),
      y: Math.fround(0.5),
      z: Math.fround(0.6),
      w: Math.fround(0.7),
    },
    strength: Math.fround(0.8),
  });
});

it('quantizeSeed returns integer seeds as bigint', () => {
  expect(quantizeSeed(42)).toBe(42n);
  expect(quantizeSeed(42n)).toBe(42n);
  expect(quantizeSeed(0)).toBe(0n);
});
