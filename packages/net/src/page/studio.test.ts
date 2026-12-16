import { describe, expect, it } from 'vitest';
import { lookFromLink } from './lookFromLink.js';
import { STUDIO_MY_CHARACTERS_ENDPOINT } from './myCharacters.js';
import { DEFAULT_LOOK_ORIGINS } from './playerLooks.js';
import { STUDIO_API_URL, STUDIO_URL, studioAddresses } from './studio.js';

describe('studio addresses', () => {
  it('are production unless the build names another studio', () => {
    expect(studioAddresses({})).toEqual({
      url: 'https://app.gameable.com',
      apiUrl: 'https://app-origin.gameable.com',
    });
    expect(studioAddresses({ VITE_GAMEABLE_STUDIO_URL: ' ' }).url).toBe('https://app.gameable.com');
  });

  it('serve both from a studio the build names, without a trailing slash', () => {
    expect(studioAddresses({ VITE_GAMEABLE_STUDIO_URL: ' https://studio.test/ ' })).toEqual({
      url: 'https://studio.test',
      apiUrl: 'https://studio.test',
    });
  });

  it('take a separate data address when the build names one', () => {
    expect(
      studioAddresses({
        VITE_GAMEABLE_STUDIO_URL: 'https://studio.test',
        VITE_GAMEABLE_STUDIO_API_URL: 'https://data.studio.test/',
      }),
    ).toEqual({ url: 'https://studio.test', apiUrl: 'https://data.studio.test' });
  });

  it('are what links, the trusted look origins and the list use (this build: production)', () => {
    expect([STUDIO_URL, STUDIO_API_URL]).toEqual([
      'https://app.gameable.com',
      'https://app-origin.gameable.com',
    ]);
    expect(lookFromLink('https://app.gameable.com/org/slug')).toBe(
      'https://app-origin.gameable.com/companion/public/org/slug/character.json?quality=auto',
    );
    expect(
      lookFromLink(
        'https://app.gameable.com/companion/public/org/slug/character.json?quality=auto',
      ),
    ).toBe('https://app-origin.gameable.com/companion/public/org/slug/character.json?quality=auto');
    expect(lookFromLink('https://cc.studio.test/org/slug')).toBeUndefined();
    expect(DEFAULT_LOOK_ORIGINS).toEqual([
      'https://app-origin.gameable.com',
      'https://app.gameable.com',
    ]);
    expect(STUDIO_MY_CHARACTERS_ENDPOINT).toBe(
      'https://app-origin.gameable.com/companion/play/characters',
    );
  });
});
