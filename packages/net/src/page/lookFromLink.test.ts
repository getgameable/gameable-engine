import { describe, expect, it } from 'vitest';

import { lookFromLink } from './lookFromLink.js';

describe('lookFromLink', () => {
  it('resolves a published page link', () => {
    expect(lookFromLink('https://app.gameable.com/avataros_main/tove-2')).toBe(
      'https://app-origin.gameable.com/companion/public/avataros_main/tove-2/character.json?quality=auto',
    );
  });

  it('keeps a direct character URL including its query', () => {
    const source =
      'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto';
    expect(lookFromLink(source)).toBe(source);
  });

  it.each([
    'http://app.gameable.com/org/slug',
    'https://example.com/org/slug',
    'https://app.gameable.com/org/slug/extra',
    'https://app.gameable.com/Org/slug',
    'https://user@app.gameable.com/org/slug',
    'junk',
  ])('rejects %s', (link) => {
    expect(lookFromLink(link)).toBeUndefined();
  });
});
