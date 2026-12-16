import { fetchMyCharacters, lookFromLink, type MyCharactersResult } from '@gameable/net/page';
import { characterName, characterPanel, characterSelection } from './characterModel.js';
import type { UISettings } from './settings.js';
export type CharacterChoice =
  { kind: 'use'; look: string | undefined; name: string } | { kind: 'cancel' };
/**
 * Replaceable character drawing; abort settles the choice and ignores late catalogs.
 *
 * @param options Validated configuration and caller-owned host callbacks.
 * @param options.mount Caller-owned screen container.
 * @param options.settings Validated presentation settings.
 * @param options.previous Previously selected canonical character source.
 * @param options.signal Cancel the picker and settle its pending choice.
 * @param options.overlay Allow cancel and Escape while retaining the previous choice.
 * @param options.openStudio Delegate studio navigation to the embedding page.
 * @param options.load Open a replaceable catalog or room-list transport.
 * @returns The confirmed choice, or cancellation after dismissal or abort.
 */
export function openCharacterScreen(options: {
  mount: HTMLElement;
  settings: NonNullable<UISettings['characters']>;
  previous?: string;
  signal?: AbortSignal;
  overlay?: boolean;
  load?: () => Promise<MyCharactersResult>;
  openStudio?: () => void;
}): Promise<CharacterChoice> {
  return new Promise((resolve) => {
    const requests = new AbortController();
    const doc = options.mount.ownerDocument;
    const focus = doc.activeElement as HTMLElement | null;
    const backdrop = doc.createElement('div');
    backdrop.className = 'gm-character-backdrop';
    const screen = doc.createElement('section');
    screen.className = 'gm-card gm-menu gm-character-screen';
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', 'Choose your character');
    const title = doc.createElement('h1');
    title.textContent = 'Choose your character';
    const body = doc.createElement('div');
    body.setAttribute('aria-live', 'polite');
    body.textContent = 'Loading your characters…';
    const selected = doc.createElement('p');
    const lock = doc.createElement('button');
    lock.textContent = options.overlay ? 'Use' : 'LOCK IN';
    // A host chooser may still be asking a different player on this device.
    let selection = characterSelection(options.load ? undefined : options.previous);
    let catalog: MyCharactersResult | null = null;
    let closed = false;
    /**
     * Refresh selection text and confirmation eligibility.
     */
    function refresh() {
      lock.disabled = !selection.selected;
      selected.textContent = selection.selected
        ? `Selected: ${characterName(catalog, selection.look)}`
        : 'Select a character to continue';
    }
    /**
     * Settle the picker once and release its request and listeners.
     *
     * @param choice Confirmed selection or cancellation.
     */
    function finish(choice: CharacterChoice) {
      if (closed) return;
      closed = true;
      requests.abort();
      options.signal?.removeEventListener('abort', cancel);
      backdrop.remove();
      focus?.focus();
      resolve(choice);
    }
    /**
     * Dismiss the picker without changing the source.
     */
    function cancel() {
      finish({ kind: 'cancel' });
    }
    /**
     * Record an explicit character choice.
     *
     * @param look Canonical character source, or undefined for the default character.
     */
    function select(look: string | undefined) {
      selection = { selected: true, look };
      refresh();
    }
    lock.onclick = () => {
      if (selection.selected)
        finish({ kind: 'use', look: selection.look, name: characterName(catalog, selection.look) });
    };
    screen.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === 'Escape' && options.overlay) {
        event.preventDefault();
        cancel();
      }
    };
    screen.append(title, body);
    if (options.settings.allowPaste) {
      // Hosted Play frames disable form submission.
      const group = doc.createElement('div');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Choose by link');
      const input = doc.createElement('input');
      input.className = 'gm-input';
      input.setAttribute('aria-label', 'Published character link');
      const use = doc.createElement('button');
      use.type = 'button';
      use.textContent = 'Use link';
      use.onclick = () => {
        const look = lookFromLink(input.value.trim());
        input.setCustomValidity(look ? '' : 'Use a published character link');
        if (look) select(look);
        else input.reportValidity();
      };
      input.oninput = () => {
        input.setCustomValidity('');
      };
      input.onkeydown = (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        if (!event.repeat) use.click();
      };
      group.append(input, use);
      screen.append(group);
    }
    if (options.settings.allowDefault) {
      const fallback = doc.createElement('button');
      fallback.textContent = 'Play as the default character';
      fallback.onclick = () => {
        select(undefined);
      };
      screen.append(fallback);
    }
    screen.append(selected, lock);
    if (options.overlay) {
      const back = doc.createElement('button');
      back.textContent = 'Cancel';
      back.onclick = cancel;
      screen.append(back);
    }
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) {
      cancel();
      return;
    }
    backdrop.append(screen);
    options.mount.append(backdrop);
    refresh();
    if (lock.disabled) screen.querySelector<HTMLElement>('input, button:not(:disabled)')?.focus();
    else lock.focus();
    void (
      options.load?.() ??
      fetchMyCharacters(options.settings.endpoint, (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.any([requests.signal, ...(init?.signal ? [init.signal] : [])]),
        }),
      )
    )
      .then((result) => {
        if (closed) return;
        catalog = result;
        body.replaceChildren();
        if (result.state === 'ok' && result.choice === 'guest') {
          selection = characterSelection();
          if (options.settings.allowDefault) {
            body.textContent = 'Playing as guest';
            select(undefined);
            return;
          }
        }
        if (characterPanel(result) === 'cards' && result.state === 'ok') {
          for (const character of result.characters) {
            const source = lookFromLink(character.link);
            if (!source) continue;
            if (result.choice === 'character') select(source);
            const button = doc.createElement('button');
            button.textContent = character.name;
            if (character.image) {
              const image = doc.createElement('img');
              image.src = character.image;
              image.alt = '';
              image.onerror = () => {
                image.replaceWith(
                  doc.createTextNode(character.name.trim().slice(0, 1).toUpperCase() || '?'),
                );
              };
              button.prepend(image);
            }
            button.onclick = () => {
              select(source);
              for (const card of body.querySelectorAll('button'))
                card.setAttribute('aria-pressed', String(card === button));
            };
            body.append(button);
          }
        } else {
          body.textContent =
            result.state === 'signed-out'
              ? 'Sign in to pick one of your characters'
              : result.state === 'ok'
                ? 'You have no published characters yet.'
                : 'Your characters could not be loaded.';
          const studio = doc.createElement('a');
          if (result.state === 'signed-out') {
            const login = new URL('/login', options.settings.studio);
            login.searchParams.set('return_to', doc.location.href);
            studio.href = login.href;
            studio.textContent = 'Sign in to the studio';
          } else {
            studio.href = options.settings.studio;
            studio.textContent = 'Open the studio';
            studio.target = '_blank';
          }
          const openStudio = options.openStudio;
          if (openStudio) {
            studio.href = options.settings.studio;
            studio.onclick = (event) => {
              event.preventDefault();
              openStudio();
            };
          }
          studio.rel = 'noopener noreferrer';
          body.append(studio);
        }
        refresh();
      })
      .catch(() => {
        if (!closed) body.textContent = 'Your characters could not be loaded.';
      });
  });
}
