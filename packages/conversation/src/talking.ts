/**
 * Talking characters on the page, in one call: what a game needs so its characters talk through the hosted
 * conversation service (Convorcher, through a relay) while the game itself decides what the talk means.
 *
 * The page side of the conversation lives here: the socket, the voice, the face moving with it, the subtitles, a talk
 * box to type or speak into. The game (the guest) drives it with `conversation.command(entity, ...)` and hears back
 * `conversation-event`s:
 *
 * | kind | text |
 * | --- | --- |
 * | `input` | what the player typed or said in the talk box: the game decides whether to `ask` it |
 * | `subtitle` | each sentence the character says, as it is spoken |
 * | `story` | the story snapshot JSON (phase, completed objectives, player state) after each turn |
 * | `status` | `connecting`, `ready` (a reply finished: the next question may go), `thinking`, `speaking`, `closed` |
 * | `error` | `retry: …` (the session is still open; ask again, it costs the player nothing) or `closed: …` |
 *
 * The game owns every outcome: it reads `story` snapshots and decides, and it may have the character say its verdict
 * word for word with {@link TalkingCharacters.say}.
 */
import { conversation, type ConversationModule, type ConversationSocket } from './conversation';
import { createSpeechPlayer, type SpeechFaceSpace } from './playback';

/** The part of the page's character bridge a talking character uses (`gameable/host/characters`). */
export interface TalkingCharacterBridge {
  setExpression(entity: number, space: SpeechFaceSpace, weights: Float32Array): void;
  entryOf?(entity: number):
    | {
        clips: readonly string[];
        animator?: { gesture: { play(id: string): void; stop(): void } } | null;
      }
    | undefined;
}

/** A conversation event for the game, as the host's event queue takes it. */
export interface TalkEvent {
  tag: 'conversation-event';
  val: { entity: number; kind: 'input' | 'status' | 'subtitle' | 'error' | 'story'; text: string };
}

/** A command from the game (`conversation.command`), as the engine adapter hands it on. */
export interface TalkCommand {
  entity: number;
  action: 'start' | 'end' | 'ask' | 'interrupt' | 'microphone-on' | 'microphone-off';
  character: string;
  text: string;
}

/** What {@link talkingCharacters} needs. */
export interface TalkingCharactersOptions {
  /** The engine's audio module (`engine.get('audio')`): the voice plays on its `voice` bus. */
  audio: { context: AudioContext; buses: { voice: AudioNode } };
  /** The page's character bridge, for the face and gestures. Without it the character only speaks. */
  characters?: TalkingCharacterBridge;
  /** Where events for the game go: usually `(event) => adapter.events.push(event)`. */
  emit(event: TalkEvent): void;
  /**
   * The name the talk box shows for each character id (`elora: 'Elora'`). An id not named here is shown as itself;
   * the relay decides which ids exist (its `src/<id>.story.yaml` files).
   */
  names?: Readonly<Record<string, string>>;
  /**
   * The relay, as a URL the page can reach. An explicit URL takes precedence over the page fragment's
   * absolute HTTP(S) `gameable-talk` URL. The fallback is `talk/` under the page's own address.
   */
  url?: string | URL;
  /**
   * The talk box: a subtitle line and a field to type (and a button to speak) into, shown while a conversation is
   * open. `true` (the default) puts it at the bottom of the page; an element puts it in there; `false` leaves the
   * page's own UI to call {@link TalkingCharacters.input}.
   */
  panel?: boolean | HTMLElement;
  /** Open the socket another way (tests). */
  connect?: (url: string) => ConversationSocket;
}

/** The page's handle on its talking characters. */
export interface TalkingCharacters {
  /** Run one of the game's commands: `conversation: (command) => talk.handle(command)` in the engine adapter. */
  handle(command: TalkCommand): void;
  /** Give the game something the player said, as the talk box does (an `input` event). */
  input(text: string): void;
  /** Have the open conversation's character say this line word for word. */
  say(text: string): boolean;
  /** Close the conversation, stop the microphone and remove the talk box. */
  dispose(): void;
}

function fragmentRelayUrl(): URL | undefined {
  if (typeof location === 'undefined') return;
  const value = new URLSearchParams(location.hash.slice(1)).get('gameable-talk');
  if (value === null) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url;
  } catch {
    // Ignore a fragment value that is not an absolute URL.
  }
}

/**
 * Wire talking characters to the page and the game.
 *
 * @param options The audio, the character bridge, where game events go, and the characters' names.
 * @returns The handle the engine adapter's `conversation` option calls.
 * @example
 * ```ts
 * import { talkingCharacters } from 'gameable/conversation';
 *
 * declare const engine: { get(id: 'audio'): { context: AudioContext; buses: { voice: AudioNode } } };
 * declare const events: { tag: 'conversation-event'; val: { entity: number; kind: 'input' | 'status' | 'subtitle' | 'error' | 'story'; text: string } }[];
 *
 * const talk = talkingCharacters({
 *   audio: engine.get('audio'),
 *   emit: (event) => events.push(event),
 *   names: { elora: 'Elora' },
 * });
 * // createEngineAdapter(engine, { ..., conversation: (command) => talk.handle(command) })
 * ```
 */
export function talkingCharacters(options: TalkingCharactersOptions): TalkingCharacters {
  const base = new URL(
    options.url ?? fragmentRelayUrl() ?? 'talk/',
    typeof document === 'undefined' ? 'http://localhost/' : document.baseURI,
  );
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  let entity = 0;
  let character = '';
  let disposed = false;
  /** while a start resets the last session: its "closed" is not the game's news */
  let resetting = false;
  const send = (kind: TalkEvent['val']['kind'], text: string, to = entity): void => {
    if (to !== 0) options.emit({ tag: 'conversation-event', val: { entity: to, kind, text } });
  };
  const panel =
    options.panel === false || typeof document === 'undefined' ? null : createPanel(options.panel);
  const player = createSpeechPlayer(
    options.audio.context,
    {
      subtitle(text, continuation) {
        if (!text) return;
        panel?.subtitle(nameOf(character), text);
        if (!continuation) send('subtitle', text);
      },
      expression(weights, space) {
        if (entity !== 0) options.characters?.setExpression(entity, space, weights);
      },
      gesture(id) {
        const entry = options.characters?.entryOf?.(entity);
        if (entry?.clips.includes(id)) entry.animator?.gesture.play(id);
      },
      speaking(active) {
        send('status', active ? 'speaking' : 'ready');
      },
      reset() {
        options.characters?.entryOf?.(entity)?.animator?.gesture.stop();
      },
    },
    options.audio.buses.voice,
  );
  const names = options.names ?? {};
  /**
   * The display name of a character id: its name, or the id with a capital.
   *
   * @param id The character id.
   * @returns The name the talk box shows.
   */
  const nameOf = (id: string): string => names[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
  // filled in as the game starts each character: the relay decides which ids exist
  const characters: Record<string, { storyId: string; url: string }> = {};
  const ensure = (id: string): void => {
    if (Object.hasOwn(characters, id)) return;
    const socket = new URL(`conversation?character=${encodeURIComponent(id)}`, base);
    socket.protocol = socket.protocol === 'https:' ? 'wss:' : 'ws:';
    // the story is the relay's to name: its hello carries it
    characters[id] = { storyId: '', url: socket.href };
  };
  const talk: ConversationModule = conversation({
    characters,
    player,
    ...(options.connect ? { connect: options.connect } : {}),
    onStory(_id, snapshot) {
      send('story', JSON.stringify(snapshot));
    },
    onStatus(status) {
      if (resetting && status === 'closed') return;
      panel?.status(status);
      send('status', status);
    },
    onError(message, detail) {
      panel?.error(message);
      send('error', `${detail?.retryable === false ? 'closed' : 'retry'}: ${message}`);
    },
  });
  // the face follows the voice every frame
  let frame = 0;
  const tick = (): void => {
    if (disposed) return;
    talk.update?.(0, 0);
    frame = requestAnimationFrame(tick);
  };
  if (typeof requestAnimationFrame !== 'undefined') frame = requestAnimationFrame(tick);

  const mic = createPushToTalk(
    base,
    (text) => {
      handle.input(text);
    },
    (message) => {
      panel?.error(message);
    },
  );
  if (panel) {
    panel.onSubmit = (text) => {
      // a browser plays sound only after a gesture: this is one
      void options.audio.context.resume();
      handle.input(text);
    };
    panel.onMic = () => {
      void options.audio.context.resume();
      void mic.toggle().then((state) => {
        panel.mic(state);
      });
    };
  }

  const handle: TalkingCharacters = {
    handle(command) {
      if (disposed) return;
      switch (command.action) {
        case 'start':
          if (
            !/^[a-z0-9][a-z0-9-]{0,63}$/.test(command.character) ||
            (options.names !== undefined && !Object.hasOwn(names, command.character))
          ) {
            send(
              'error',
              `closed: no talking character "${command.character}" (names: ${Object.keys(names).join(', ')})`,
              command.entity,
            );
            return;
          }
          ensure(command.character);
          entity = command.entity;
          character = command.character;
          void options.audio.context.resume();
          panel?.open(nameOf(character));
          resetting = true;
          try {
            // `start` with text `fresh`: the story over from the beginning (a retry), not the last session's
            talk.start(character, { fresh: command.text === 'fresh' });
          } finally {
            resetting = false;
          }
          break;
        case 'end':
          talk.end();
          panel?.close();
          void mic.stop().then((state) => {
            panel?.mic(state);
          });
          break;
        case 'ask':
          if (!talk.ask(command.text)) send('error', 'retry: the conversation is not open yet');
          break;
        case 'interrupt':
          talk.interrupt();
          break;
        case 'microphone-on':
          void mic.start().then((state) => {
            panel?.mic(state);
          });
          break;
        case 'microphone-off':
          void mic.stop().then((state) => {
            panel?.mic(state);
          });
          break;
      }
    },
    input(text) {
      const t = text.trim();
      if (t) send('input', t);
    },
    say(text) {
      return talk.say(text);
    },
    dispose() {
      disposed = true;
      if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame);
      void mic.stop();
      talk.dispose();
      panel?.remove();
    },
  };
  return handle;
}

/** The talk box: a subtitle line, a status, a field and a microphone button. */
interface Panel {
  open(name: string): void;
  close(): void;
  subtitle(name: string, text: string): void;
  status(text: string): void;
  error(text: string): void;
  mic(state: 'off' | 'listening' | 'unavailable'): void;
  remove(): void;
  onSubmit: (text: string) => void;
  onMic: () => void;
}

/**
 * Build the talk box and put it on the page.
 *
 * @param parent Where to put it; the page's body when not an element.
 * @returns The box's controls.
 */
function createPanel(parent: HTMLElement | true | undefined): Panel {
  const root = document.createElement('div');
  root.className = 'gameable-talk';
  root.style.cssText =
    'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);width:min(640px,calc(100vw - 32px));display:none;flex-direction:column;gap:8px;z-index:20;font:15px/1.4 system-ui,sans-serif;color:#f4f1ea';
  if (parent instanceof HTMLElement) root.style.position = 'absolute';
  const line = document.createElement('div');
  line.setAttribute('aria-live', 'polite');
  line.style.cssText =
    'min-height:1.4em;padding:10px 14px;border-radius:10px;background:rgba(10,10,14,.72);text-shadow:0 1px 2px #000';
  const form = document.createElement('form');
  form.style.cssText = 'display:flex;gap:8px';
  const field = document.createElement('input');
  field.type = 'text';
  field.placeholder = 'Say something…';
  field.autocomplete = 'off';
  field.maxLength = 1000;
  field.style.cssText =
    'flex:1;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.25);background:rgba(10,10,14,.72);color:inherit;font:inherit';
  const mic = document.createElement('button');
  mic.type = 'button';
  mic.textContent = '🎤';
  mic.title = 'Click to speak, click again to send';
  const sendButton = document.createElement('button');
  sendButton.type = 'submit';
  sendButton.textContent = 'Say';
  for (const b of [mic, sendButton])
    b.style.cssText =
      'padding:10px 14px;border-radius:10px;border:0;background:#e8dcc2;color:#1b1a17;font:inherit;cursor:pointer';
  const status = document.createElement('div');
  status.style.cssText = 'font-size:12px;opacity:.75;text-align:center';
  form.append(field, mic, sendButton);
  root.append(line, form, status);
  (parent instanceof HTMLElement ? parent : document.body).append(root);
  // typing into the box must not move the player
  for (const type of ['keydown', 'keyup', 'keypress'])
    field.addEventListener(type, (event) => {
      event.stopPropagation();
    });
  const panel: Panel = {
    onSubmit: () => undefined,
    onMic: () => undefined,
    open(name) {
      line.textContent = `Talking to ${name}`;
      status.textContent = '';
      root.style.display = 'flex';
      if (document.pointerLockElement) document.exitPointerLock();
      field.focus();
    },
    close() {
      root.style.display = 'none';
      field.blur();
    },
    subtitle(name, text) {
      line.textContent = `${name}: ${text}`;
    },
    status(text) {
      status.textContent = text === 'ready' ? '' : text;
    },
    error(text) {
      status.textContent = text;
    },
    mic(state) {
      mic.textContent = state === 'listening' ? '⏺ Send' : '🎤';
      if (state === 'unavailable') mic.disabled = true;
    },
    remove() {
      root.remove();
    },
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = field.value.trim();
    if (!text) return;
    field.value = '';
    panel.onSubmit(text);
  });
  mic.addEventListener('click', () => {
    panel.onMic();
  });
  return panel;
}

/** The microphone's state, as the talk box shows it. */
type MicState = 'off' | 'listening' | 'unavailable';

/**
 * Push to talk without extra packages: record while on, then send the utterance (16 kHz mono PCM16) to the relay's
 * transcriber and hand back the text. (`gameable/voice` with `@getgameable/voxy` is the hands-free alternative.)
 *
 * @param base The relay.
 * @param onText What the player said.
 * @param onError A problem, in words for the player.
 * @returns Start, stop (and send) and toggle.
 */
function createPushToTalk(
  base: URL,
  onText: (text: string) => void,
  onError: (message: string) => void,
): { start(): Promise<MicState>; stop(): Promise<MicState>; toggle(): Promise<MicState> } {
  let recording: { stop(): Promise<Uint8Array> } | null = null;
  // Bumped by every start and stop: a start whose permission prompt answers after a stop (or a dispose) closes the
  // microphone it was given instead of leaving it on.
  let turn = 0;
  const start = async (): Promise<MicState> => {
    if (recording) return 'listening';
    const mine = ++turn;
    if (
      typeof navigator === 'undefined' ||
      !('mediaDevices' in navigator) ||
      !window.isSecureContext
    ) {
      onError('The microphone needs a secure page (https or localhost). You can still type.');
      return 'unavailable';
    }
    try {
      const opened = await record();
      if (mine !== turn) {
        await opened.stop();
        return 'off';
      }
      recording = opened;
      return 'listening';
    } catch {
      onError('The microphone could not start. You can still type.');
      return 'unavailable';
    }
  };
  const stop = async (): Promise<MicState> => {
    turn++;
    const r = recording;
    recording = null;
    if (!r) return 'off';
    const pcm = await r.stop();
    if (pcm.length < 3200) return 'off'; // under a tenth of a second: a misclick
    try {
      const response = await fetch(new URL('transcribe', base), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Blob([pcm.slice()]),
      });
      if (!response.ok) throw new Error(String(response.status));
      const data = (await response.json()) as { text?: unknown };
      if (typeof data.text === 'string' && data.text.trim()) onText(data.text);
    } catch {
      onError('Listening is not available right now. You can still type.');
    }
    return 'off';
  };
  return { start, stop, toggle: () => (recording ? stop() : start()) };
}

/** The recorder's worklet: it hands each block of the first channel to the page. */
const RECORDER = `registerProcessor('gameable-talk-recorder', class extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage(c.slice()); return true; }
});`;

/**
 * Record the microphone until stopped, as 16 kHz mono PCM16 (at most 30 s).
 *
 * @returns The recording; `stop()` ends it and gives its PCM.
 */
async function record(): Promise<{ stop(): Promise<Uint8Array> }> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  const context = new AudioContext();
  const url = URL.createObjectURL(new Blob([RECORDER], { type: 'text/javascript' }));
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, 'gameable-talk-recorder');
  const chunks: Float32Array[] = [];
  let samples = 0;
  const limit = context.sampleRate * 30;
  node.port.onmessage = (event: MessageEvent<Float32Array>) => {
    if (samples >= limit) return;
    chunks.push(event.data);
    samples += event.data.length;
  };
  source.connect(node);
  return {
    async stop() {
      node.disconnect();
      source.disconnect();
      for (const track of stream.getTracks()) track.stop();
      const rate = context.sampleRate;
      await context.close();
      return toPcm16(chunks, samples, rate);
    },
  };
}

/**
 * Float samples at `rate` to 16 kHz mono little-endian PCM16.
 *
 * @param chunks The recorded blocks.
 * @param samples How many samples they hold.
 * @param rate Their sample rate.
 * @returns PCM16 bytes.
 */
export function toPcm16(
  chunks: readonly Float32Array[],
  samples: number,
  rate: number,
): Uint8Array {
  const step = rate / 16000;
  const out = new Int16Array(Math.floor(samples / step));
  let chunk = 0;
  let consumed = 0;
  for (let i = 0; i < out.length; i++) {
    const at = Math.floor(i * step);
    while (chunk < chunks.length && at >= consumed + chunks[chunk].length) {
      consumed += chunks[chunk].length;
      chunk++;
    }
    if (chunk >= chunks.length) break;
    const v = Math.max(-1, Math.min(1, chunks[chunk][at - consumed]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return new Uint8Array(out.buffer);
}
