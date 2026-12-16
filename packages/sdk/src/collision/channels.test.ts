import { describe, expect, it } from 'vitest';
import { responseBetween, type CollisionResponse, type CollisionSetup } from './channels';

describe('minimum pair response', () => {
  const values: CollisionResponse[] = ['ignore', 'overlap', 'block'];
  for (const a of values)
    for (const b of values)
      it(`${a} / ${b} is symmetric`, () => {
        const left: CollisionSetup = {
          objectType: 'pawn',
          enabled: 'queryAndPhysics',
          responses: { default: a },
        };
        const right: CollisionSetup = {
          objectType: 'worldStatic',
          enabled: 'queryAndPhysics',
          responses: { default: b },
        };
        expect(responseBetween(left, right)).toBe(
          values[Math.min(values.indexOf(a), values.indexOf(b))],
        );
        expect(responseBetween(left, right)).toBe(responseBetween(right, left));
      });
  it('uses object overrides and disables either side', () => {
    const a: CollisionSetup = {
      objectType: 'pawn',
      enabled: 'query',
      responses: { default: 'ignore', worldStatic: 'block' },
    };
    const b: CollisionSetup = {
      objectType: 'worldStatic',
      enabled: 'physics',
      responses: { default: 'ignore', pawn: 'block' },
    };
    expect(responseBetween(a, b)).toBe('block');
    expect(responseBetween({ ...a, enabled: 'none' }, b)).toBe('ignore');
    expect(responseBetween(a, { ...b, enabled: 'none' })).toBe('ignore');
  });
});
