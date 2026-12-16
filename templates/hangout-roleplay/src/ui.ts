/**
 * The page's controls, as the rest of the page sees them. No game rules and no service keys live here: the game
 * says whether talking is open (`near`), the talk wiring says what the connection and the microphone are doing,
 * and this shows it through `page.ts` (the one look of the published page).
 */
import { BADGE_MARK_DATA_URL, createBadge, type Badge } from 'gameable/core';
import { createPageControls, type WaveDrawing } from './page';
import { applyBadge, type VisitBadge, type VisitMode } from './visit';
import './style.css';

/**
 * The engine's "Made with Gameable" badge as a glass pill top left, dressed with the credit the publish lookup
 * gives when there is one (its words, linking to its address in a new tab; hidden when the owner hid it); without
 * one the badge stays as it is. The favicon is the same mark. A character's page and a thing's page alike.
 *
 * @param touch Whether this is a touch screen (the badge sits closer to the edge).
 * @param badge The lookup's credit, or null.
 * @returns The badge; `dispose()` takes it off.
 */
export function mountBadge(touch: boolean, badge: VisitBadge | null): Badge {
  const mounted = createBadge({ corner: 'top-left', edge: touch ? 14 : 28 });
  const favicon = document.getElementById('favicon') as HTMLLinkElement | null;
  if (favicon) favicon.href = BADGE_MARK_DATA_URL;
  const link = mounted.element;
  // The badge's words are its last node (after the mark).
  if (link) applyBadge({ link, label: link.lastChild ?? link }, badge);
  return mounted;
}

/** Ignore browser toolbar motion: only a keyboard-sized inset moves the typing field (`page-ask-text`). */
export function keyboardInset(
  layoutHeight: number,
  visibleHeight: number,
  offsetTop: number,
): number {
  const inset = Math.round(layoutHeight - visibleHeight - offsetTop);
  return inset >= 120 ? inset : 0;
}

/** Keep the stage still while a phone keyboard raises only the typing field. */
function watchKeyboard(): () => void {
  const viewport = window.visualViewport;
  if (!viewport || navigator.maxTouchPoints === 0) return () => {};
  const root = document.documentElement;
  const update = (): void => {
    const editing = document.activeElement?.classList.contains('page-ask-text') === true;
    const inset = editing
      ? keyboardInset(window.innerHeight, viewport.height, viewport.offsetTop)
      : 0;
    root.style.setProperty('--keyboard-inset', `${String(inset)}px`);
    root.toggleAttribute('data-keyboard', inset > 0);
    if (editing && inset > 0 && window.scrollY !== 0) window.scrollTo(0, 0);
  };
  viewport.addEventListener('resize', update);
  document.addEventListener('focusin', update);
  document.addEventListener('focusout', update);
  return () => {
    viewport.removeEventListener('resize', update);
    document.removeEventListener('focusin', update);
    document.removeEventListener('focusout', update);
  };
}

/**
 * Build the page's controls.
 *
 * @param name The character's name.
 * @param mode The owner's mode.
 * @param touch Whether this is a touch screen.
 * @param credit The publish lookup's credit for the badge, or null (the badge stays as it is).
 * @returns The controls and the calls that update them.
 */
export function createUi(
  name: string,
  mode: VisitMode,
  touch: boolean,
  credit: VisitBadge | null = null,
) {
  const page = createPageControls(name);
  let ready = false;
  let active = false;
  let micActive = false;
  /** The microphone's states as they came, with the page's clock (a test rig reads them). */
  const micLog: { t: number; state: string }[] = [];
  let near = mode !== 'hangout';
  const unwatch = watchKeyboard();
  // The engine's badge, top left, with the lookup's credit; the favicon is the same mark.
  const badge = mountBadge(touch, credit);
  document.title = `${name} · Made with Gameable`;

  /** Talking is open when the character is on screen and (in hangout) the visitor is near. */
  const gate = (): void => {
    page.enable(ready && (near || active));
  };
  gate();

  return {
    /** Where the headset module's buttons go. */
    roomSlot: page.roomSlot,
    get active() {
      return active;
    },
    get micActive() {
      return micActive;
    },
    /** The talk wiring's answer to a press of the talk button: open the microphone (`true`), or end the talk. */
    onTalk(handler: ((open: boolean) => void) | null) {
      page.handlers.talk = handler;
    },
    /** The talk wiring's answer to a typed line. */
    onAsk(handler: ((text: string) => void) | null) {
      page.handlers.ask = handler;
    },
    /** What a device must do before the first press (a headset asks for the microphone). */
    prepareTalk(handler: (() => Promise<void>) | null) {
      page.handlers.prepare = handler;
    },
    /** Press the talk button as a finger would (the headset panel, a test). */
    pressTalk: () => page.pressTalk(),
    /** Send a line as typed (a test). */
    ask: (text: string) => page.ask(text),
    /** The last lines said, oldest first. */
    lines: () => page.lines(),
    /** The mic button's look now (the site's words: off, starting, on, hearing, refused, failed). */
    state: () => page.look(),
    /** Hold the mic button at one look for a picture (a test rig); null lets it go. */
    forceLook: (look: Parameters<typeof page.forceLook>[0]) => page.forceLook(look),
    /** The talk button's words for the headset panel. */
    talkWords: () => page.talkWords(),
    /** Whether the talk button takes a press now. */
    talkEnabled: () => page.talkEnabled(),
    /** Download progress, 0..1 (1 hides the loading line). */
    progress(share: number) {
      page.progress(share);
    },
    /** The character is on screen. */
    characterReady() {
      ready = true;
      page.progress(1);
      gate();
    },
    /** A failure the visitor should know about ('' clears it). */
    fail(message: string) {
      page.fail(message);
    },
    /** The game's word on whether talking is open. */
    near(value: boolean) {
      near = value;
      gate();
    },
    /** A line the character says outside a conversation (the greeting). */
    say(text: string) {
      page.said(name, text);
    },
    connection(state: string) {
      active = state !== 'closed';
      page.connection(state);
      gate();
    },
    /** The character is speaking: nothing of it is drawn on the page; the headset's caption watches it (`xr.ts`). */
    speaking(value: boolean) {
      void value;
    },
    mic(state: string) {
      micActive = state !== 'IDLE' && state !== 'STARTING' && state !== 'ERROR';
      micLog.push({ t: Math.round(performance.now()), state });
      while (micLog.length > 64) micLog.shift();
      page.mic(state);
    },
    /** The open microphone's waveform under the dock (the talk wiring's drawing of its capture), or none. */
    wave(drawing: WaveDrawing | null) {
      page.wave(drawing);
    },
    /** The microphone could not start: the struck-through mic; refused when the browser says the permission is denied. */
    micFailed() {
      page.micFault('failed');
      const permissions = navigator.permissions as
        { query?: (d: { name: string }) => Promise<{ state: string }> } | undefined;
      permissions
        ?.query?.({ name: 'microphone' })
        .then((status) => {
          if (status.state === 'denied') page.micFault('refused');
        })
        .catch(() => undefined);
    },
    /** The microphone's states so far (a test rig). */
    micStates: () => [...micLog],
    message(speaker: string, text: string) {
      page.said(speaker, text);
    },
    /** A failure: the microphone's go on the button (the site's way); the connection's on the quiet line. */
    error(message: string) {
      if (/microphone|\bmic\b/i.test(message)) {
        if (/refus|permission|not ?allowed|denied/i.test(message)) page.micFault('refused');
        else this.micFailed();
      } else page.fail(message);
    },
    /** The chip at the top of a room view, or none. */
    chip(words: string | null) {
      page.chip(words);
    },
    /** Tag the headset module's buttons so the stylesheet can shape them. */
    tagButtons() {
      page.tagButtons();
    },
    /** Once a frame: nothing on this page is drawn by hand. */
    frame() {},
    dispose: () => {
      unwatch();
      badge.dispose();
      page.dispose();
    },
  };
}

export type VisitUi = ReturnType<typeof createUi>;
