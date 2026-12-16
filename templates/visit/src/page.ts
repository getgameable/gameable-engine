/**
 * The published page's controls (the look "Nothing but her", the page's one look; the dock answers the tap): nothing
 * drawn over the character but the dock at the foot, the room controls kept at the surface and plenty of space left at
 * the bottom; her spoken lines are not written on the page.
 *
 * - The site's own microphone button, minimised to the mic alone (one tap and it listens, and the talk goes back and
 *   forth the whole time until it is tapped again): grey at rest; mint in the tap itself, the
 *   turning arc round it while the microphone is being got, mint while it listens, a ring while it hears; struck
 *   through in pink when refused or missing; its words on the button for hover and screen readers (the studio's
 *   `MicButton.tsx`, `micLook.ts`, `micButton.css`, ported). A press while it is off opens the microphone (and the
 *   conversation, when none is open); a press while it is on ends the talk.
 * - Under the dock, while the microphone is on, the studio's own waveform of what it hears (its chat bar's: green while
 *   it listens, blue while it hears you), drawn by the talk wiring on the canvas this page gives it (`wave`).
 * - A keyboard button left of the mic that opens the studio's phone chat field ("Say something to <name>…", Send) over
 *   the dock, so the phone's own keyboard comes up; Send or the keyboard's return key sends, its down key closes it.
 *   While the keyboard is up the field alone stands just above the keys; the character does not move.
 * - The room view or Enter VR right of the mic (the headset module's buttons, by device; inside a view the same place
 *   holds Leave with an exit icon: the one way out); a chip at the top of a room view ("Tap the floor and she walks
 *   there") until the first walk.
 * - Every button of the dock goes mint the moment it is touched (`page-down`), before the finger lifts.
 * - A quiet line for a failure of the connection. (The page's one sign of loading is the wait: `src/wait/`.)
 *
 * Nothing here talks to the relay: the talk wiring (`talk.ts`) sets `handlers.talk` and `handlers.ask`, and the
 * headset part (`xr.ts`) sets `handlers.prepare` where a device must ask something before the first press (a
 * headset's microphone).
 */
import { createMicWave } from './micWave';

/** What the page's controls call: set by the talk wiring and the headset part after the controls exist. */
export interface PageHandlers {
  /** A press of the mic button: open the microphone (`true`: the conversation too, when none is open), or end the talk. */
  talk: ((open: boolean) => void) | null;
  /** A typed line, sent. */
  ask: ((text: string) => void) | null;
  /** Before the first press, where a device must ask something first (a headset's microphone). */
  prepare: (() => Promise<void>) | null;
}

/** The mic button's looks, the site's own (`micLook.ts`). */
export type MicLook = 'off' | 'starting' | 'on' | 'hearing' | 'refused' | 'failed';

/** Draw the open microphone's waveform on this canvas; returns the teardown. */
export type WaveDrawing = (canvas: HTMLCanvasElement) => () => void;

/** The page's controls as the talk wiring and the headset part drive them. */
export interface PageControls {
  /** Where the headset module's buttons go. */
  readonly roomSlot: HTMLElement;
  readonly handlers: PageHandlers;
  /**
   * Whether the mic button takes a press (the character on screen; in hangout, the visitor near or talking).
   *
   * @param on Whether it takes a press now.
   * @param early Off only because the character is not ready yet: it looks unavailable, but a press is kept (its
   *   starting look) and acted on the moment it is on; a second press lets it go. Off for any other reason (far, a
   *   page told not to talk), a press does nothing and one kept is let go.
   */
  enable(on: boolean, early?: boolean): void;
  /** A line said, kept in the log (`lines`): nothing of it is drawn on the page. */
  said(speaker: string, text: string): void;
  /** The connection's state (`talk.ts`'s words). */
  connection(state: string): void;
  /** The microphone's state (`gameable/voice`'s words): the button's look, and the waveform while it is on. */
  mic(state: string): void;
  /** The microphone was refused or is missing (`null`: it is fine again). */
  micFault(kind: 'refused' | 'failed' | null): void;
  /** The waveform of the microphone just opened (the talk wiring's drawing), or none. */
  wave(drawing: WaveDrawing | null): void;
  /** The microphone's level now (its own measure), for the graphic on the button in a short picture (`micWave.ts`). */
  heard(amplitude: number, gated: boolean): void;
  /** The loudness of the character's voice now, for the same graphic; null while she is silent. */
  voice(amplitude: number | null): void;
  /** Once a frame: the graphic on the button moves on. */
  frame(now: number): void;
  /** A failure of the connection: the quiet line under the button ('' clears it). */
  fail(message: string): void;
  /** The chip at the top in a room view, or none. */
  chip(words: string | null): void;
  /** Tag the headset module's buttons by what they say, so the stylesheet can shape each (round, close, hidden). */
  tagButtons(): void;
  /** Press the mic button as a finger would (the headset panel's talk button, a test). */
  pressTalk(): void;
  /** Send a line as typed (a test rig). */
  ask(text: string): void;
  /** The last lines said, oldest first, `Name: words`. */
  lines(): string[];
  /** The mic button's look now. */
  look(): MicLook;
  /** Hold the button at one look for a picture (a test rig); `null` lets it go. */
  forceLook(look: MicLook | null): void;
  /** The button's words for the headset panel: Stop while the microphone is open or opening, else Talk. */
  talkWords(): string;
  /** Whether the button takes a press now. */
  talkEnabled(): boolean;
  dispose(): void;
}

/** The site's mic glyph (`icons.tsx` `mic`). */
const MIC_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
/** The site's struck-through mic (`icons.tsx` `micOff`): refused, or none found. */
const MIC_OFF_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l16 16"/><path d="M9 9v3a3 3 0 0 0 5.1 2.1M15 10.5V6a3 3 0 0 0-5.7-1.3"/><path d="M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3"/></svg>';
const KEYBOARD_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/></svg>';
/** The studio's send arrow (its canvas parts' `Icon.send`). */
const SEND_ICON =
  '<svg width="12" height="12" viewBox="0 0 11 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 11V1.5M1.5 5.5l4-4 4 4"/></svg>';

/**
 * The looks a press ends: the microphone open or being got.
 *
 * @param look The button's look.
 * @returns True when a press ends the talk.
 */
export function isOpenLook(look: MicLook): boolean {
  return look === 'starting' || look === 'on' || look === 'hearing';
}

/**
 * The words on the button (hover, and what a screen reader says): the site's (`micWords`).
 *
 * @param look The button's look.
 * @returns Its words.
 */
export function micWords(look: MicLook): string {
  switch (look) {
    case 'starting':
      return 'Getting the microphone ready… allow it if your browser asks';
    case 'on':
      return 'Listening · press to stop';
    case 'hearing':
      return 'Hearing you · press to stop';
    case 'refused':
      return 'The microphone was refused. Allow it for this page in the address bar, then press again';
    case 'failed':
      return 'The mic is not available. Press to try again';
    default:
      return 'Talk';
  }
}

/**
 * Build the page's controls over the picture.
 *
 * @param name The character's name, for the typing field.
 * @returns The controls.
 */
export function createPageControls(name: string): PageControls {
  const root = document.createElement('div');
  root.className = 'page';
  root.innerHTML =
    '<div class="page-chip" hidden></div>' +
    '<div class="page-ask" hidden>' +
    // the app's own field (the studio's canvas chat bar, v6/parts/chatbar/ChatBar.tsx: a plain text field, nothing more):
    // the phone brings up the same native keyboard for both
    '<input class="page-ask-text" type="text" maxlength="4096" />' +
    `<button type="button" class="page-ask-send" aria-label="Send" title="Send" disabled>${SEND_ICON}</button>` +
    '</div>' +
    '<div class="page-dock">' +
    `<button type="button" class="page-type" aria-label="Type instead" disabled>${KEYBOARD_ICON}</button>` +
    '<button type="button" class="page-mic" data-look="off" aria-label="Talk" aria-pressed="false" disabled>' +
    '<span class="disc" aria-hidden="true"></span><span class="arc" aria-hidden="true"></span>' +
    // the sound on the button itself, in a short picture (micWave.ts; style.css draws it there and nowhere else)
    '<canvas class="page-mic-wave" aria-hidden="true"></canvas>' +
    `<span class="ico" aria-hidden="true">${MIC_ICON}</span>` +
    '</button>' +
    '<div class="page-room"></div>' +
    '<div class="page-wave" role="status" aria-label="Listening" hidden><canvas aria-hidden="true"></canvas></div>' +
    '<p class="page-fail" role="alert" hidden></p>' +
    '</div>';
  document.body.append(root);
  const chipEl = root.querySelector<HTMLElement>('.page-chip')!;
  const askBox = root.querySelector<HTMLElement>('.page-ask')!;
  const askText = askBox.querySelector<HTMLInputElement>('.page-ask-text')!;
  const askSend = askBox.querySelector<HTMLButtonElement>('.page-ask-send')!;
  const typeButton = root.querySelector<HTMLButtonElement>('.page-type')!;
  const mic = root.querySelector<HTMLButtonElement>('.page-mic')!;
  const micWave = createMicWave(mic.querySelector<HTMLCanvasElement>('.page-mic-wave')!);
  const micIcon = mic.querySelector<HTMLElement>('.ico')!;
  const roomSlot = root.querySelector<HTMLElement>('.page-room')!;
  const waveBox = root.querySelector<HTMLElement>('.page-wave')!;
  const waveCanvas = waveBox.querySelector<HTMLCanvasElement>('canvas')!;
  const failEl = root.querySelector<HTMLElement>('.page-fail')!;
  const handlers: PageHandlers = { talk: null, ask: null, prepare: null };
  const placeholder = name.trim() ? `Say something to ${name}…` : 'Say something…';
  askText.placeholder = placeholder;
  askText.setAttribute('aria-label', placeholder);

  // The lines said, kept for a test rig and a measurement: nothing of them is drawn.
  const log: string[] = [];

  // The mic button's look, from what the microphone is (the site's mapping); the press's wish for the microphone shows
  // as `starting` (mint, the arc turning) from the press itself until it listens, and the press that ends the talk
  // shows grey at once (`closing`) until the microphone has stopped.
  let enabled = false;
  let active = false;
  let wanting = false;
  let closing = false;
  let micOn = false;
  let hearing = false;
  let micStarting = false;
  let fault: 'refused' | 'failed' | null = null;
  let forced: MicLook | null = null;
  const look = (): MicLook => {
    if (forced !== null) return forced;
    if (fault !== null) return fault;
    if (closing) return 'off';
    if (micOn) return hearing ? 'hearing' : 'on';
    if (micStarting || wanting) return 'starting';
    return 'off';
  };
  let lastLook: MicLook | null = null;
  const show = (): void => {
    const l = look();
    mic.dataset.look = l;
    mic.setAttribute('aria-pressed', String(l === 'on' || l === 'hearing'));
    mic.setAttribute('aria-busy', String(l === 'starting'));
    const words = micWords(l);
    mic.setAttribute('aria-label', words);
    mic.title = words;
    if (l !== lastLook) {
      micIcon.innerHTML = l === 'refused' || l === 'failed' ? MIC_OFF_ICON : MIC_ICON;
      lastLook = l;
    }
    waveBox.hidden = !(l === 'on' || l === 'hearing');
    micWave.listening(l === 'on' || l === 'hearing');
  };

  // The tap itself: a button of the dock goes mint the moment it is touched, before the finger lifts (`page-down`);
  // its own press takes over on the click, in the same moment, and a touch that slides away lets it go.
  const pressed = new Set<HTMLElement>();
  const letGo = (): void => {
    for (const b of pressed) b.classList.remove('page-down');
    pressed.clear();
  };
  let letGoTimer: ReturnType<typeof setTimeout> | null = null;
  const onDown = (event: PointerEvent): void => {
    const b = (event.target as Element | null)?.closest<HTMLButtonElement>('.page-dock button');
    if (!b || b.disabled) return;
    b.classList.add('page-down');
    pressed.add(b);
  };
  const onUp = (): void => {
    // the click comes after the finger lifts: the press shows its own look then; no click (it slid away), the mint goes
    if (letGoTimer !== null) clearTimeout(letGoTimer);
    letGoTimer = setTimeout(letGo, 400);
  };
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('click', letGo);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', letGo);

  // One press: off, it opens the microphone (the conversation too when none is open: the talk wiring opens the
  // microphone once the relay is ready); open or opening, it ends the talk. Where a device must ask something first (a
  // headset's microphone), that comes before the first.
  let prepared = false;
  const prepare = async (): Promise<void> => {
    if (prepared || handlers.prepare === null) return;
    prepared = true;
    try {
      await handlers.prepare();
    } catch {
      // the device said no; the talk goes on without the microphone
    }
  };
  // Typing: the keyboard button opens the studio's phone chat field over the dock and puts the cursor in it, so the
  // phone's own keyboard comes up; the keyboard button stays mint while it is open.
  let typing = false;
  const openTyping = (): void => {
    if (typeButton.disabled) return;
    typing = true;
    askBox.hidden = false;
    typeButton.classList.add('page-on');
    askText.focus();
  };
  const closeTyping = (): void => {
    if (!typing) return;
    typing = false;
    askText.value = '';
    askSend.disabled = true;
    askText.blur();
    askBox.hidden = true;
    typeButton.classList.remove('page-on');
  };
  // A press before he is ready (`enable(false, true)`): kept, shown in the press's own starting look, and acted on
  // the moment the button is on; a second press lets it go.
  let takesEarly = false;
  let kept = false;
  const press = (): void => {
    if (!enabled) {
      if (!takesEarly) return;
      kept = !kept;
      wanting = kept;
      show();
      return;
    }
    closeTyping();
    const open = !isOpenLook(look());
    fault = null;
    wanting = open;
    closing = !open;
    show();
    if (open) void prepare().then(() => handlers.talk?.(true));
    else handlers.talk?.(false);
  };
  mic.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  mic.addEventListener('click', press);
  typeButton.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  typeButton.addEventListener('click', () => {
    if (typing) closeTyping();
    else openTyping();
  });
  const send = (text: string): void => {
    const line = text.trim();
    closeTyping();
    if (!line) return;
    handlers.ask?.(line);
  };
  askText.addEventListener('input', () => {
    askSend.disabled = askText.value.trim() === '';
  });
  askText.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      send(askText.value);
    } else if (event.key === 'Escape') closeTyping();
  });
  // Send keeps the cursor in the field until it sends (the field closes when it loses the cursor).
  askSend.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  askSend.addEventListener('click', () => {
    send(askText.value);
  });
  // The keyboard's own down key: the field loses the cursor and goes, nothing sent.
  askText.addEventListener('blur', () => {
    if (typing) closeTyping();
  });

  // The open microphone's waveform: the talk wiring's drawing on this page's canvas, one at a time.
  let waveOff: (() => void) | null = null;

  const tagButtons = (): void => {
    for (const b of roomSlot.querySelectorAll<HTMLButtonElement>('button')) {
      const said = b.textContent?.trim() ?? '';
      b.dataset.page = /^(View in your room|Enter VR)$/.test(said)
        ? 'room'
        : said === 'Leave'
          ? 'leave'
          : said === 'Place here'
            ? 'place'
            : /menu/i.test(said)
              ? 'menu'
              : 'other';
      if (b.dataset.page === 'room' || b.dataset.page === 'leave')
        b.setAttribute('aria-label', said);
    }
  };
  const observer = new MutationObserver(tagButtons);
  observer.observe(roomSlot, { childList: true, subtree: true, characterData: true });
  show();

  return {
    roomSlot,
    handlers,
    enable(on, early = false) {
      enabled = on;
      takesEarly = !on && early;
      mic.disabled = !on && !takesEarly;
      mic.toggleAttribute('data-unready', takesEarly);
      typeButton.disabled = !on;
      if (!on) closeTyping();
      if (!on && !takesEarly && kept) {
        kept = false;
        wanting = false;
      }
      show();
      if (on && kept) {
        kept = false;
        wanting = false;
        press();
      }
    },
    said(speaker, text) {
      if (!text) return;
      log.push(`${speaker}: ${text}`);
      while (log.length > 32) log.shift();
    },
    connection(state) {
      // A start closes any earlier session first (`closed` before `connecting`): the press's wish is kept through it;
      // only a talk that was open and closes lets it go.
      const was = active;
      active = state !== 'closed';
      if (was && !active) wanting = false;
      if (!active) closing = false;
      show();
    },
    mic(state) {
      micStarting = state === 'STARTING';
      micOn = state !== 'IDLE' && state !== 'STARTING' && state !== 'ERROR';
      hearing = state === 'USER_SPEAKING';
      if (!micOn && !micStarting) closing = false;
      if (micOn) {
        wanting = false;
        fault = null;
      }
      show();
    },
    micFault(kind) {
      fault = kind;
      if (kind !== null) wanting = false;
      show();
    },
    wave(drawing) {
      waveOff?.();
      waveOff = drawing === null ? null : drawing(waveCanvas);
    },
    heard(amplitude, gated) {
      micWave.heard(amplitude, gated);
    },
    voice(amplitude) {
      // (the button says whose sound it shows: in a short picture the stylesheet turns its face while she speaks)
      const her = amplitude !== null;
      if (her !== (mic.dataset.voice === 'her')) {
        if (her) mic.dataset.voice = 'her';
        else delete mic.dataset.voice;
      }
      micWave.voice(amplitude);
    },
    frame(now) {
      micWave.frame(now);
    },
    fail(message) {
      failEl.textContent = message;
      failEl.hidden = message === '';
      if (message !== '') {
        wanting = false;
        closing = false;
        show();
      }
    },
    chip(text) {
      chipEl.textContent = text ?? '';
      chipEl.hidden = text === null;
    },
    tagButtons,
    pressTalk: press,
    ask: send,
    lines: () => [...log],
    look,
    forceLook(l) {
      forced = l;
      show();
    },
    talkWords: () => (isOpenLook(look()) ? 'Stop' : 'Talk'),
    talkEnabled: () => enabled,
    dispose() {
      observer.disconnect();
      if (letGoTimer !== null) clearTimeout(letGoTimer);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', letGo);
      waveOff?.();
      micWave.dispose();
      root.remove();
    },
  };
}
