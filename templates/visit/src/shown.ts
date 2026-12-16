/**
 * The page says its character stands, to the page that frames it (the studio's card player: the card's own
 * picture is the player's face until the character stands, never a dark box saying "Loading…"). The studio's published
 * page passes it on to the card's player (the studio's `lib/pageShown.ts` is the other end). Said when the character
 * is on screen: its first copy, drawn still, and again when the character (or the thing) is ready, so a listener
 * acts on the first word it gets. If the wait is announced (src/wait/first.ts), its `gameable-wait` comes first
 * so a picture over this page can fade into it. Nothing when this page is the top page.
 */
export const SHOWN = 'gameable-shown';

/**
 * Tell the page this one is framed by that its character now stands.
 *
 * @param parent The page this one is framed by (itself when it is the top page).
 */
export function sayShown(parent: Window = window.parent): void {
  if (parent === window) return;
  parent.postMessage({ kind: SHOWN }, '*');
}

/** Make an endFrame hook that tells the parent once, after the thing's first render. */
export function shownAfterFirstFrame(parent: Window = window.parent): () => void {
  let shown = false;
  return () => {
    if (shown) return;
    shown = true;
    sayShown(parent);
  };
}

/**
 * Tell the page this one is framed by that the character could NOT be drawn: this page now shows its own words for
 * that. The same word with `drawn: false`, so a listener that reads only `kind` takes the page as it is (as before),
 * and one that reads `drawn` may keep its own picture instead (the studio's Home shows no message).
 *
 * @param parent The page this one is framed by (itself when it is the top page).
 */
export function sayNotDrawn(parent: Window = window.parent): void {
  if (parent === window) return;
  parent.postMessage({ kind: SHOWN, drawn: false }, '*');
}
