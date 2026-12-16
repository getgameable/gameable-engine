import { describe, expect, it } from 'vitest';

import { canJump } from './thirdPersonDrive';

describe('canJump', () => {
  it('jumps by default, and with a positive jumpSpeed', () => {
    expect(canJump({})).toBe(true);
    expect(canJump({ jumpSpeed: 4.2 })).toBe(true);
    expect(canJump({ canJump: true })).toBe(true);
  });

  it('is off with canJump: false or a jumpSpeed of 0, so the host default never lifts the body', () => {
    expect(canJump({ canJump: false })).toBe(false);
    expect(canJump({ jumpSpeed: 0 })).toBe(false);
    expect(canJump({ jumpSpeed: -1 })).toBe(false);
    expect(canJump({ canJump: false, jumpSpeed: 6 })).toBe(false);
  });
});
