import { describe, expect, it } from 'vitest';
import { gnmMouthKinds } from './mouthKinds.js';

describe('canonical GNM mouth semantics', () => {
  it('keeps the bag and nasal pockets out of skin motion and separates both lip sides', () => {
    const kind = gnmMouthKinds(17821)!;
    expect([...kind].filter((k) => k & 4)).toHaveLength(343);
    expect([...kind].filter((k) => k & 8)).toHaveLength(496);
    expect(kind[4648]).toBe(5);
    expect(kind[4578]).toBe(9);
    expect(kind[10183]).toBe(1);
    expect(kind[5670]).toBe(0);
    expect(gnmMouthKinds(32)).toBeUndefined();
  });
});
