import type { MyCharacter, MyCharactersResult } from 'gameable/net/page';

/**
 * Request consent in Play's own document. The embedded site cannot inspect
 * account state, open the dialog itself, or receive the unselected list.
 * @param doc The trusted Play document.
 * @param studio The configured Studio home page.
 * @param load Fetches only after the player chooses to use Studio.
 * @param choosing Tells newer clients the player is choosing.
 * @param signal Cancel on frame replacement or disposal.
 * @returns One approved public character or guest mode.
 */
export function chooseSiteCharacter(
  doc: Document,
  studio: string,
  load: () => Promise<MyCharactersResult>,
  choosing: () => void,
  signal: AbortSignal,
): Promise<MyCharactersResult> {
  return new Promise((resolve) => {
    const win = doc.defaultView!;
    const button = (text: string, click: () => void) => {
      const node = doc.createElement('button');
      node.type = 'button';
      node.textContent = text;
      node.onclick = click;
      return node;
    };
    const prompt = doc.createElement('div');
    prompt.className = 'gm-site-choice';
    prompt.setAttribute('role', 'group');
    prompt.setAttribute('aria-label', 'Gameable character sharing');
    const dialog = doc.createElement('dialog');
    dialog.className = 'gm-site-characters';
    dialog.setAttribute('aria-label', 'Play as yourself');
    let finished = false;
    const finish = (character?: MyCharacter | 'guest') => {
      if (finished) return;
      finished = true;
      win.clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (dialog.open) dialog.close();
      prompt.remove();
      dialog.remove();
      if (character === 'guest') resolve({ state: 'ok', characters: [], choice: 'guest' });
      else if (character) resolve({ state: 'ok', characters: [character], choice: 'character' });
      else resolve({ state: 'ok', characters: [] });
    };
    const cancel = () => finish();
    const guest = () => finish('guest');
    const timer = win.setTimeout(cancel, 7000);
    const open = async () => {
      if (finished || signal.aborted || typeof dialog.showModal !== 'function') return cancel();
      prompt.remove();
      win.clearTimeout(timer);
      choosing();
      const headline = doc.createElement('h2');
      headline.textContent = 'Play as yourself';
      const message = doc.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'Loading your published characters…';
      const list = doc.createElement('div');
      const leave = button('Continue as guest', guest);
      dialog.append(headline, message, list, leave);
      doc.body.append(dialog);
      dialog.oncancel = cancel;
      dialog.onclose = cancel;
      dialog.showModal();
      const result = await load();
      if (finished || signal.aborted) return;
      if (result.state !== 'ok' || !result.characters.length) {
        message.textContent =
          result.state === 'signed-out'
            ? 'Sign in to Studio to choose a character.'
            : result.state === 'ok'
              ? 'Publish a character in Studio to use it here.'
              : 'Studio could not load your characters. You can play as a guest.';
        list.append(button('Open Studio', () => win.open(studio, '_blank', 'noopener,noreferrer')));
        return;
      }
      message.textContent =
        'Choose one character to share its name and public link with this game.';
      for (const { name, link } of result.characters) {
        const choice = button(name, () => finish({ name, link }));
        const detail = doc.createElement('small');
        detail.textContent = new URL(link).pathname;
        choice.append(detail);
        list.append(choice);
      }
    };
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    prompt.append(
      button('Play as yourself', () => {
        void open().catch(cancel);
      }),
      button('Play as guest', guest),
    );
    doc.body.append(prompt);
  });
}
