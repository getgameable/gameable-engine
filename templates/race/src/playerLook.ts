/** The page's character choice, kept across visits. Host code only. */
import { STUDIO_URL, lookFromLink } from 'gameable/net/page';

/**
 * @param query The page's URL parameters.
 * @returns The chosen character source, if the link is published.
 */
export function readLook(query: URLSearchParams): string | undefined {
  let link = query.get('look');
  if (link === null) {
    try {
      link = localStorage.getItem('gameable.look');
    } catch {
      // Storage can be unavailable; the URL still works.
    }
  }
  return link === null ? undefined : lookFromLink(link);
}

/** @param look Resolved source. @returns Whether a character or the default was chosen. */
export function hasPlayerLookChoice(look: string | undefined): boolean {
  if (look !== undefined) return true;
  try {
    return localStorage.getItem('gameable.look.choice') === 'default';
  } catch {
    return false;
  }
}

/**
 * Remember the locked choice without navigating.
 * @param source The validated source, or undefined for the default character.
 */
export function usePlayerLook(source: string | undefined): void {
  try {
    if (source === undefined) {
      localStorage.removeItem('gameable.look');
      localStorage.setItem('gameable.look.choice', 'default');
    } else {
      localStorage.setItem('gameable.look', source);
      localStorage.removeItem('gameable.look.choice');
    }
  } catch {
    // The choice still applies to this visit when storage is unavailable.
  }
  const url = new URL(location.href);
  url.searchParams.delete('look');
  url.searchParams.delete('pick');
  history.replaceState(history.state, '', url.href);
}

/** @param look The current source. @param select Select a valid pasted source. @returns The form. */
export function createPlayerLookForm(
  look: string | undefined,
  select: (source: string) => void,
): HTMLDivElement {
  // Hosted Play frames disable form submission.
  const group = document.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Choose by link');
  group.className = 'player-look-form';
  const label = document.createElement('label');
  label.textContent = 'Your character';
  const input = document.createElement('input');
  input.className = 'gm-input';
  input.type = 'text';
  input.placeholder = 'Paste a published character link';
  input.value = look ?? '';
  label.append(input);
  const button = document.createElement('button');
  button.textContent = 'Use';
  button.type = 'button';
  group.append(label, button);
  button.addEventListener('click', () => {
    const source = lookFromLink(input.value.trim());
    input.setCustomValidity(
      source ? '' : `Use a published ${new URL(STUDIO_URL).host} character link.`,
    );
    if (!source) {
      input.reportValidity();
      return;
    }
    select(source);
  });
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat) button.click();
  };
  return group;
}
