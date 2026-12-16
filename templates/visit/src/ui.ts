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

/**
 * A page in a frame never sees a phone's keyboard: its own `visualViewport` is its frame's box, and only the top
 * window's visible area shrinks for the keyboard. On a published page this page is in the studio's frame (once more in
 * the studio's own when opened from Explore), so its field would stay under the keys and the phone would slide the
 * whole top page up to reach it. The framing of the character must stay right (the head never pushed out of frame),
 * with the native keyboard overlapping the screen. In a frame the page says when its field has the cursor (`TYPING`)
 * and is told by its parent how much of its own foot the keyboard covers (`COVERED`); the studio's
 * `lib/keyboardInset.ts` is the other end.
 */
/** The root's class on a page told not to talk (`?chat=0`): the stylesheet hides the talk's controls. */
export const NO_CHAT = 'visit-no-chat';
export const TYPING = 'gameable-typing';
export const COVERED = 'gameable-keyboard';

/**
 * The covered height a parent's message names, or null for any other message.
 *
 * @param data The message's data.
 * @returns Px of this page's foot under the keyboard (0 when it is down), or null.
 */
export function coveredFrom(data: unknown): number | null {
  const m = data as { kind?: unknown; px?: unknown } | null;
  if (!m || typeof m !== 'object' || m.kind !== COVERED || typeof m.px !== 'number') return null;
  return Number.isFinite(m.px) && m.px >= 0 && m.px <= 4000 ? Math.round(m.px) : null;
}

/**
 * Keep the stage still while a phone keyboard raises only the typing field.
 *
 * @param parent The page this one is framed by (itself when it is the top page).
 * @returns A call that stops watching.
 */
export function watchKeyboard(parent: Window = window.parent): () => void {
  const viewport = window.visualViewport;
  if (!viewport || navigator.maxTouchPoints === 0) return () => {};
  const root = document.documentElement;
  const framed = parent !== window;
  /** what the parent last said (in a frame) */
  let told = 0;
  let saidTyping = false;
  const editing = (): boolean =>
    document.activeElement?.classList.contains('page-ask-text') === true;
  const update = (): void => {
    const inset = !editing()
      ? 0
      : framed
        ? told
        : keyboardInset(window.innerHeight, viewport.height, viewport.offsetTop);
    root.style.setProperty('--keyboard-inset', `${String(inset)}px`);
    root.toggleAttribute('data-keyboard', inset > 0);
    if (editing() && inset > 0 && window.scrollY !== 0) window.scrollTo(0, 0);
  };
  const say = (on: boolean): void => {
    if (!framed || saidTyping === on) return;
    saidTyping = on;
    parent.postMessage({ kind: TYPING, on }, '*');
  };
  // (in a frame the height comes from the parent alone: it answers the moment this says it is typing, with the height it
  // remembers, and takes it back when the keyboard goes; a height kept here as well could stay up with nobody to take it
  // back, as the studio's chat bar's did on an iPhone)
  const focusIn = (): void => {
    say(editing());
    update();
  };
  // (the cursor may be moving on: look once it has landed)
  const focusOut = (): void => {
    setTimeout(focusIn, 0);
  };
  // A touch on the field while it already has the cursor (its keyboard put away by its own key, the cursor left in it)
  // brings the keyboard back with no focusin: it is said again, so the parent puts its remembered height in place
  // before the keys, as for the first tap, or the phone slides the whole page up to the field.
  const touchedField = (event: Event): void => {
    if (!framed || !editing() || event.target !== document.activeElement) return;
    saidTyping = true;
    parent.postMessage({ kind: TYPING, on: true }, '*');
  };
  const onMessage = (event: MessageEvent): void => {
    if (!framed || event.source !== parent) return;
    const px = coveredFrom(event.data);
    if (px === null) return;
    told = px;
    update();
  };
  viewport.addEventListener('resize', update);
  document.addEventListener('focusin', focusIn);
  document.addEventListener('focusout', focusOut);
  document.addEventListener('touchstart', touchedField, { capture: true, passive: true });
  window.addEventListener('message', onMessage);
  return () => {
    viewport.removeEventListener('resize', update);
    document.removeEventListener('focusin', focusIn);
    document.removeEventListener('focusout', focusOut);
    document.removeEventListener('touchstart', touchedField, { capture: true });
    window.removeEventListener('message', onMessage);
  };
}

/** Read the talk switch from the address so host upgrades also work with an older visit.ts. */
export function chatFromAddress(address = location.href): boolean {
  return new URL(address).searchParams.get('chat') !== '0';
}

/**
 * Build the page's controls.
 *
 * @param name The character's name.
 * @param mode The owner's mode.
 * @param touch Whether this is a touch screen.
 * @param credit The publish lookup's credit for the badge, or null (the badge stays as it is).
 * @param chat Whether the page offers talk at all (`?chat=0` turns it off).
 * @returns The controls and the calls that update them.
 */
export function createUi(
  name: string,
  mode: VisitMode,
  touch: boolean,
  credit: VisitBadge | null = null,
  chat = true,
) {
  const page = createPageControls(name);
  // (an older `page.ts`, kept by a game that takes this host, may still have a loading line of its own to feed)
  const older = page as {
    progress?: (share: number, bytes?: { loaded: number; total: number }) => void;
  };
  // (and an older `page.ts` has no graphic on its microphone button: `micWave.ts`)
  const sound: Partial<Pick<typeof page, 'heard' | 'voice' | 'frame'>> = page;
  // A page told not to talk shows no talk button, keyboard button, typing field or waveform (style.css), and its
  // buttons never take a press: no conversation is opened.
  document.documentElement.classList.toggle(NO_CHAT, !chat);
  // Older stylesheets retained by a host-only upgrade do not have the no-chat rule.
  if (!chat) {
    const controls = page.roomSlot
      .closest('.page')
      ?.querySelectorAll<HTMLElement>('.page-mic, .page-type, .page-ask, .page-wave');
    controls?.forEach((control) => control.style.setProperty('display', 'none', 'important'));
  }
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

  /** Talking is open when the character is on screen and (in hangout) the visitor is near; before he is on screen a
   * press is kept for then (src/page.ts `enable`). */
  const gate = (): void => {
    page.enable(chat && ready && (near || active), chat && !ready);
  };
  gate();

  return {
    /** Where the headset module's buttons go. */
    roomSlot: page.roomSlot,
    /** Whether this page offers talk. */
    offersTalk: chat,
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
      page.handlers.ask = chat ? handler : null;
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
    /**
     * Download progress for an OLDER page's own loading line, 0..1 (1 hides it): a game that takes this host keeps its
     * own `page.ts` and html, which may still have that line. This page has none (its one sign of loading is the
     * wait, `src/wait/`), and nothing happens here. Its share alone, never the bytes: such a line said "of 80 MB"
     * from the package's size, which counts files the page never asks for.
     */
    progress(share: number) {
      older.progress?.(share);
    },
    /** The character is on screen. */
    characterReady() {
      ready = true;
      older.progress?.(1);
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
      if (chat) page.said(name, text);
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
    /** The microphone's level now, for the graphic on its button (`micWave.ts`). */
    heard(amplitude: number, gated: boolean) {
      sound.heard?.(amplitude, gated);
    },
    /** The loudness of the character's voice now, for the same graphic; null while she is silent. */
    voice(amplitude: number | null) {
      sound.voice?.(amplitude);
    },
    /** Once a frame: the graphic on the microphone button moves on (the one thing this page draws by hand). */
    frame() {
      sound.frame?.(performance.now());
    },
    dispose: () => {
      document.documentElement.classList.remove(NO_CHAT);
      unwatch();
      badge.dispose();
      page.dispose();
    },
  };
}

export type VisitUi = ReturnType<typeof createUi>;
