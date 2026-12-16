import { describe, expect, it } from 'vitest';

import { DEFAULT_LOOK_ORIGINS, lookSource } from './playerLooks.js';

describe('lookSource', () => {
  const look = 'https://app-origin.gameable.com/character.json';
  it('maps exact player asset ids and falls back for other assets', () => {
    const srcOf = lookSource({ players: [{ id: 2, look }, { id: 3 }] });
    expect(srcOf('char.p2')).toBe(look);
    for (const id of [
      'char.p1',
      'char.p3',
      'char.hero',
      'other2',
      'char.p',
      'char.p2x',
      'char.p02',
    ]) {
      expect(srcOf(id)).toBeUndefined();
    }
  });

  it('reads the current list and accepts a custom prefix', () => {
    const net: { players: { id: number; look?: string }[] } = { players: [] };
    const srcOf = lookSource(net, { prefix: 'avatar.' });
    expect(srcOf('avatar.2')).toBeUndefined();
    net.players = [{ id: 2, look }];
    expect(srcOf('avatar.2')).toBe(look);
    expect(srcOf('char.p2')).toBeUndefined();
    net.players = [{ id: 2, look }];
    expect(srcOf('avatar.2')).toBe(look);
    net.players = [{ id: 2, look }];
    expect(srcOf('avatar.2')).toBe(look);
    net.players = [{ id: 2 }];
    expect(srcOf('avatar.2')).toBeUndefined();
  });

  it('exports the default trusted origins', () => {
    expect(DEFAULT_LOOK_ORIGINS).toEqual(['https://app-origin.gameable.com', 'https://app.gameable.com']);
  });

  it.each([
    'https://example.com/character.json',
    'https://app-origin.gameable.com.example.com/character.json',
    'http://app.gameable.com/character.json',
    'https://app-origin.gameable.com:8443/character.json',
    '/character.json',
    'invalid URL',
  ])('falls back for an unlisted origin or invalid URL: %s', (look) => {
    expect(lookSource({ players: [{ id: 2, look }] })('char.p2')).toBeUndefined();
  });

  it('uses a custom origins list in place of the defaults', () => {
    const customLook = 'https://example.com/character.json';
    const srcOf = lookSource(
      {
        players: [
          { id: 2, look: customLook },
          { id: 3, look },
        ],
      },
      { origins: ['https://example.com'] },
    );
    expect(srcOf('char.p2')).toBe(customLook);
    expect(srcOf('char.p3')).toBeUndefined();
  });

  it('falls back for every look when no origins are trusted', () => {
    expect(lookSource({ players: [{ id: 2, look }] }, { origins: [] })('char.p2')).toBeUndefined();
  });
});
