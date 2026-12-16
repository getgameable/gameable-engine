import { lookFromLink, type MyCharactersResult } from 'gameable/net/page';
import { describe, expect, it } from 'vitest';
import {
  characterPanelState,
  playingCharacterName,
} from '../src/characterPickerModel';

const character = { name: 'Tove', link: 'https://app.gameable.com/avataros_main/tove' };

describe('character picker panel', () => {
  it('shows a loading state before the first fetch completes', () => {
    expect(characterPanelState(null)).toBe('loading');
  });

  it.each<[MyCharactersResult, string]>([
    [{ state: 'ok', characters: [character] }, 'cards'],
    [{ state: 'ok', characters: [] }, 'empty'],
    [{ state: 'signed-out' }, 'signed-out'],
    [{ state: 'unavailable' }, 'paste'],
  ])('maps %j to %s', (result, panel) => {
    expect(characterPanelState(result)).toBe(panel);
  });

  it('matches the current canonical look to its published page link', () => {
    expect(
      playingCharacterName({ state: 'ok', characters: [character] }, lookFromLink(character.link)),
    ).toBe('Tove');
  });

  it('names pasted and default looks while loading or without a matching card', () => {
    const look = lookFromLink(character.link);
    expect(playingCharacterName(null, look)).toBe('Custom character');
    expect(playingCharacterName({ state: 'ok', characters: [] }, look)).toBe('Custom character');
    expect(playingCharacterName({ state: 'signed-out' }, look)).toBe('Custom character');
    expect(playingCharacterName({ state: 'unavailable' })).toBe('Default character');
  });
});
