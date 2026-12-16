import { lookFromLink, type MyCharacter } from 'gameable/net/page';

/** @param character A validated studio entry. @param select Select this source. @returns A choice button. */
export function characterCard(
  character: MyCharacter,
  select: (source: string) => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'character-card';
  const source = lookFromLink(character.link)!;
  button.setAttribute('aria-pressed', 'false');
  const initial = document.createElement('span');
  initial.className = 'character-initial';
  initial.textContent = character.name.trim().slice(0, 1).toUpperCase() || '?';
  initial.setAttribute('aria-hidden', 'true');
  if (character.image) {
    const image = document.createElement('img');
    image.src = character.image;
    image.alt = '';
    image.addEventListener('error', () => image.replaceWith(initial), { once: true });
    button.append(image);
  } else button.append(initial);
  const name = document.createElement('span');
  name.textContent = character.name;
  button.append(name);
  button.addEventListener('click', () => select(source));
  return button;
}
