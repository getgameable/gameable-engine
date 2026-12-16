import { describe, expect, it } from 'vitest';

import { thingOrder } from './order';

/**
 * A record's things as the order reads them: an id, loose or fixed, drawn or not.
 *
 * @param things Each thing: its id, its state and whether it is drawn.
 * @returns The record's part the order reads.
 */
function record(things: [string, 'loose' | 'fixed', boolean][]): Parameters<typeof thingOrder>[0] {
  return {
    things: things.map(([id, state, drawn]) => ({ id, state, use: drawn ? 'mesh' : null })),
  } as unknown as Parameters<typeof thingOrder>[0];
}

describe('thingOrder', () => {
  const four = record([
    ['pink-menace', 'loose', true],
    ['lightcycle', 'loose', true],
    ['monowheel', 'loose', true],
    ['juggernaut', 'loose', true],
  ]);

  it('loads every drawn loose thing before playable when nothing is named first', () => {
    expect(thingOrder(four)).toEqual({ now: [0, 1, 2, 3], later: [] });
  });

  it('loads the named thing before playable and the others after it, in the record order', () => {
    expect(thingOrder(four, ['monowheel'])).toEqual({ now: [2], later: [0, 1, 3] });
  });

  it('takes several named things first, in the record order', () => {
    expect(thingOrder(four, ['juggernaut', 'pink-menace'])).toEqual({ now: [0, 3], later: [1, 2] });
  });

  it('keeps the old order when no named thing is in the record', () => {
    expect(thingOrder(four, ['a-boat'])).toEqual({ now: [0, 1, 2, 3], later: [] });
  });

  it('never loads a fixed thing or one that is not drawn', () => {
    const mixed = record([
      ['bench', 'fixed', true],
      ['bike', 'loose', true],
      ['ghost', 'loose', false],
      ['cart', 'loose', true],
    ]);
    expect(thingOrder(mixed, ['cart'])).toEqual({ now: [3], later: [1] });
    expect(thingOrder(mixed)).toEqual({ now: [1, 3], later: [] });
  });
});
