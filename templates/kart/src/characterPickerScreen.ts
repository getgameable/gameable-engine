import {
  STUDIO_URL,
  fetchMyCharacters,
  lookFromLink,
  type MyCharactersResult,
} from 'gameable/net/page';
import { characterCard } from './characterPicker';
import {
  MY_CHARACTERS_ENDPOINT,
  characterPanelState,
  playingCharacterName,
} from './characterPickerModel';
import { initialSelection, lockSelection } from './characterSelectModel';
import { createPlayerLookForm, hasPlayerLookChoice } from './playerLook';
import './characterPicker.css';

let catalog: MyCharactersResult | null = null;

/** @param look The locked source. @returns Its studio name, or a stable fallback. */
export function selectedCharacterName(look: string | undefined): string {
  return playingCharacterName(catalog, look);
}

/** A confirmed character or an overlay dismissed without changing it. */
export type CharacterChoice = { kind: 'use'; look: string | undefined } | { kind: 'cancel' };

/** @param previous Current look. @param options Overlay and lifetime. @returns The picker choice. */
export function openCharacterPicker(
  previous: string | undefined,
  options: { overlay?: boolean; signal?: AbortSignal } = {},
): Promise<CharacterChoice> {
  return new Promise((resolve) => {
    let selection = initialSelection(previous, hasPlayerLookChoice(previous));
    const screen = document.createElement('section');
    screen.className = `character-select player-look${options.overlay ? ' character-overlay' : ''}`;
    screen.setAttribute('aria-labelledby', 'character-select-title');
    const title = document.createElement('h1');
    title.id = 'character-select-title';
    title.textContent = 'Choose your character';
    const body = document.createElement('div');
    body.setAttribute('aria-live', 'polite');
    body.textContent = 'Loading your characters…';
    const selected = document.createElement('p');
    const lock = document.createElement('button');
    lock.type = 'button';
    lock.className = 'gm-cta';
    lock.textContent = options.overlay ? 'Use' : 'LOCK IN';
    const cards: { button: HTMLButtonElement; source: string }[] = [];
    let closed = false;
    function cancel(): void {
      finishChoice({ kind: 'cancel' });
    }
    function key(event: KeyboardEvent): void {
      if (options.overlay && event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
      }
    }
    function finishChoice(choice: CharacterChoice): void {
      if (closed) return;
      closed = true;
      options.signal?.removeEventListener('abort', cancel);
      screen.removeEventListener('keydown', key);
      screen.remove();
      resolve(choice);
    }
    options.signal?.addEventListener('abort', cancel, { once: true });
    screen.addEventListener('keydown', key);

    function refresh(): void {
      lock.disabled = !selection.selected;
      selected.textContent = selection.selected
        ? `Selected: ${selectedCharacterName(selection.look)}`
        : 'Select a character to continue';
      for (const card of cards)
        card.button.setAttribute('aria-pressed', String(card.source === selection.look));
    }
    function finish(): void {
      const choice = lockSelection(selection);
      if (!choice.locked) return;
      finishChoice({ kind: 'use', look: choice.look });
    }
    function select(look: string): void {
      selection = { selected: true, look };
      refresh();
    }
    const form = createPlayerLookForm(previous, select);
    lock.addEventListener('click', finish);
    screen.append(title, body, form, selected, lock);
    if (options.overlay) {
      const back = document.createElement('button');
      back.type = 'button';
      back.textContent = 'Cancel';
      back.addEventListener('click', cancel);
      screen.append(back);
    }
    if (options.signal?.aborted) {
      cancel();
      return;
    }
    document.body.append(screen);
    refresh();
    if (lock.disabled) form.querySelector('input')?.focus();
    else lock.focus();
    void fetchMyCharacters(MY_CHARACTERS_ENDPOINT).then((result) => {
      if (closed) return;
      catalog = result;
      body.replaceChildren();
      if (characterPanelState(result) === 'cards' && result.state === 'ok') {
        const grid = document.createElement('div');
        grid.className = 'character-grid';
        grid.setAttribute('aria-label', 'Your published characters');
        for (const character of result.characters) {
          const source = lookFromLink(character.link)!;
          const button = characterCard(character, select);
          button.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.repeat && selection.look === source) {
              event.preventDefault();
              finish();
            }
          });
          cards.push({ button, source });
          grid.append(button);
        }
        body.append(grid);
      } else {
        const message = document.createElement('p');
        message.textContent =
          result.state === 'signed-out'
            ? 'Sign in to pick one of your characters'
            : result.state === 'ok'
              ? 'You have no published characters yet. In the studio, open a character, Publish, and choose Anyone with the link.'
              : 'Your characters could not be loaded. Paste a published link or play as the default character.';
        const studio = document.createElement('a');
        if (result.state === 'signed-out') {
          // Same tab, and back here afterwards: the player lands in this room signed in.
          studio.href = `${STUDIO_URL}/login?return_to=${encodeURIComponent(location.href)}`;
          studio.textContent = 'Sign in to the studio';
        } else {
          studio.href = `${STUDIO_URL}/`;
          studio.target = '_blank';
          studio.rel = 'noopener noreferrer';
          studio.textContent = 'Open the studio';
        }
        const fallback = document.createElement('button');
        fallback.type = 'button';
        fallback.textContent = 'Play as the default character';
        fallback.addEventListener('click', () => {
          selection = { selected: true, look: undefined };
          finish();
        });
        body.append(message, studio, fallback);
      }
      refresh();
    });
  });
}
