import {
  defaultMyCharactersEndpoint,
  lookFromLink,
  type MyCharactersResult,
} from 'gameable/net/page';

/** The studio's list, or the hosting page's own (the sandbox's); change it to host the race against another studio. */
export const MY_CHARACTERS_ENDPOINT = defaultMyCharactersEndpoint();

export type CharacterPanelState = 'loading' | 'cards' | 'empty' | 'signed-out' | 'paste';

/** @param result The first fetch result, or null while loading. @returns The panel to show. */
export function characterPanelState(result: MyCharactersResult | null): CharacterPanelState {
  if (!result) return 'loading';
  if (result.state === 'ok') return result.characters.length ? 'cards' : 'empty';
  return result.state === 'signed-out' ? 'signed-out' : 'paste';
}

/**
 * @param result The studio's response.
 * @param look The canonical source the player joined with.
 * @returns The selected character's name, with a stable fallback for pasted/default looks.
 */
export function playingCharacterName(result: MyCharactersResult | null, look?: string): string {
  if (result?.state === 'ok') {
    const selected = result.characters.find((character) => lookFromLink(character.link) === look);
    if (selected) return selected.name;
  }
  return look ? 'Custom character' : 'Default character';
}
