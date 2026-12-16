/**
 * The person's characters for a game page the play site frames (a published site game): the play page holds the
 * person's studio session, the game's origin never does, so the page asks its parent with the play page's
 * versioned frame protocol (`gameable:frame:v1:characters`) instead of fetching the studio itself.
 */

/** The frame protocol's characters answer, before the page checks its entries. */
export type ParentAnswer =
  | { state: 'ok'; characters: unknown; choice?: unknown }
  | { state: 'signed-out' }
  | { state: 'unavailable' };

/**
 * The play page that frames this one, from `#gameable-parent=<origin>` (the loader adds it to a site game's URL).
 *
 * @returns Its origin, or null when the page is not framed by a different origin that named itself.
 */
export function parentOrigin(): string | null {
  const g = globalThis as { location?: Location; window?: Window & typeof globalThis };
  const win = g.window;
  if (!g.location || !win || win.parent === win) return null;
  const named = new URLSearchParams(g.location.hash.slice(1)).get('gameable-parent');
  if (!named) return null;
  try {
    const origin = new URL(named).origin;
    return origin !== 'null' && origin !== g.location.origin ? origin : null;
  } catch {
    return null;
  }
}

let next = 0;

/**
 * Ask the framing play page for the person's characters.
 *
 * @param origin The parent's exact origin, from {@link parentOrigin}.
 * @param timeoutMs How long to wait for the answer.
 * @returns The parent's answer; `unavailable` when it does not answer in time.
 */
export function askParent(origin: string, timeoutMs: number): Promise<ParentAnswer> {
  const win = (globalThis as { window: Window }).window;
  const id = 1_000_000 + next++;
  return new Promise((resolve) => {
    const done = (answer: ParentAnswer) => {
      clearTimeout(timer);
      win.removeEventListener('message', receive);
      resolve(answer);
    };
    let choosing = false;
    const receive = (event: MessageEvent<unknown>) => {
      if (event.source !== win.parent || event.origin !== origin) return;
      const data = event.data as { type?: unknown; id?: unknown; result?: ParentAnswer } | null;
      if (data?.id !== id) return;
      if (data.type === 'gameable:parent:v1:choosing' && !choosing) {
        choosing = true;
        clearTimeout(timer);
        // Bound even a broken host, while allowing time for a human decision.
        timer = setTimeout(() => {
          done({ state: 'unavailable' });
        }, 300_000);
        return;
      }
      if (data.type !== 'gameable:parent:v1:characters') return;
      done(data.result && typeof data.result === 'object' ? data.result : { state: 'unavailable' });
    };
    let timer = setTimeout(() => {
      done({ state: 'unavailable' });
    }, timeoutMs);
    win.addEventListener('message', receive);
    win.parent.postMessage({ type: 'gameable:frame:v1:characters', id }, origin);
  });
}
