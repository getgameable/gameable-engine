import { describe, expect, it } from 'vitest';

import { normaliseLook } from './look.js';
import { TextFrames } from './TextFrames.js';
import { PROTOCOL_VERSION } from './constants.js';

describe('normaliseLook', () => {
  it('keeps HTTPS URLs unchanged, including the length limit', () => {
    const url = 'https://example.com/character.json';
    expect(normaliseLook(url)).toBe(url);
    const limit = 'https://x/' + 'a'.repeat(502);
    expect(limit).toHaveLength(512);
    expect(normaliseLook(limit)).toBe(limit);
  });

  it.each([
    'http://x',
    'javascript:alert(1)',
    '/character.json',
    'character.json',
    undefined,
    null,
    5,
    {},
    'https://x/' + 'a'.repeat(503),
    'https://x/a b',
    'https://x/a\nb',
    'https://x/a\tb',
    'https://x/a\u0000b',
    'https://x/a\u007fb',
    'https://x/a\u0085b',
    'https://',
    'https:relative',
  ])('drops invalid looks: %j', (value) => {
    expect(normaliseLook(value)).toBeUndefined();
  });

  it('keeps hello looks and drops invalid ones without refusing the hello', () => {
    const frames = new TextFrames();
    const hello = { t: 'hello', v: PROTOCOL_VERSION, room: 'ABCD', name: 'A' };
    const look = 'https://example.com/character.json';
    expect(frames.parseClient(JSON.stringify({ ...hello, look }))).toEqual({ ...hello, look });
    for (const invalid of ['http://x', 5]) {
      expect(frames.parseClient(JSON.stringify({ ...hello, look: invalid }))).toEqual(hello);
    }
  });
});
