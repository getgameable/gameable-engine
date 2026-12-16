import type { GameTest } from 'gameable/test';

export function test_smoke(t: GameTest): void {
  t.step(60);
  t.expect(t.log.some((line) => line.level === 'error')).toBe(false);
}
