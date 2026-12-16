import { describe, expect, it } from 'vitest';
import { resolveEmptyWorldUrl } from '../src/worldSelection';

describe('Empty Canvas world selection', () => {
  const fallback = 'worlds/previous/';

  it('uses a saved world over the private environment in development', () => {
    expect(resolveEmptyWorldUrl(fallback, '{"worldUrl":"worlds/tunnel-01/"}')).toBe(
      'worlds/tunnel-01/',
    );
  });

  it('keeps the build or legacy workspace’s environment fallback without a selection', () => {
    expect(resolveEmptyWorldUrl(fallback)).toBe(fallback);
    expect(resolveEmptyWorldUrl(undefined)).toBeUndefined();
  });

  it.each([
    'unfinished',
    'null',
    '{"worldUrl":"worlds/tunnel/","extra":true}',
    '{"worldUrl":"https://other.invalid/worlds/tunnel/"}',
    '{"worldUrl":"worlds/../tunnel/"}',
    '{"worldUrl":"worlds/Tunnel/"}',
    JSON.stringify({ worldUrl: 'worlds/tunnel/\n' }),
    JSON.stringify({ worldUrl: `worlds/${'x'.repeat(41)}/` }),
  ])('uses the fallback for an invalid file %s', (selection) => {
    expect(resolveEmptyWorldUrl(fallback, selection)).toBe(fallback);
  });
});
