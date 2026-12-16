import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { FIGHT_MOTION_URL } from './index';

describe('the fight pack', () => {
  it('is fetched from the engine site, and no package carries it', () => {
    expect(FIGHT_MOTION_URL).toBe('https://engine.gameable.com/sets/fight-v1.motion.bin');
    expect(existsSync(new URL('../assets/fight-v1.motion.bin', import.meta.url))).toBe(false);
  });
});
