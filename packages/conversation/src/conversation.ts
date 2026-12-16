import type { EngineModule } from '@gameable/core';
import { parseActions, parseClip, type ServerAction, type ServerClip } from './actions';
import { acceptStorySnapshot, parseStorySnapshot, record, type StorySnapshot } from './protocol';
import type { FaceFrame, SpeechPlayer, SpeechChunk } from './playback';

/** Browser connection surface; injectable for service replay tests. */
export interface ConversationSocket {
  readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send(text: string): void;
  close(): void;
}
/** Story configuration is host-owned; game code names only a character id. */
export interface ConversationCharacter {
  /** The story whose snapshots are this character's. Empty: the one the relay names in its hello. */
  storyId: string;
  url: string;
  /** This character's prepared performances, selected by the service. */
  prefabs?: Readonly<Record<string, readonly SpeechChunk[] | undefined>>;
}
/** Optional conversation dependencies and callbacks. */
export interface ConversationOptions {
  characters: Readonly<Record<string, ConversationCharacter | undefined>>;
  connect?(url: string): ConversationSocket;
  player: SpeechPlayer;
  /** Prepared performances keyed by Convorcher prefab id; no story mutations. */
  prefabs?: Readonly<Record<string, readonly SpeechChunk[] | undefined>>;
  onStory(character: string, snapshot: StorySnapshot): void;
  onStatus(status: string): void;
  /**
   * Something went wrong. `retryable`: the session is still open and the same question can be asked again (a reply
   * that took too long, a service error); false: the session closed and `start` must be called again. A game must
   * not count either as the player's attempt.
   */
  onError(message: string, detail?: { retryable: boolean }): void;
  /** The session's hello (`features.gesture_gen` says whether the service sends its own action clips). */
  onHello?(data: Readonly<Record<string, unknown>>): void;
  /**
   * A motion that was still being made when its sentence came (its action marked `pending`) has come, as a
   * pre-made one, or will not (an `ActionTracks` message): the page plays it with its sentence as the studio does.
   */
  onAction?(clip: ServerClip): void;
}
/** Session control. Ending an interview retains its session and story revision. */
export interface ConversationModule extends EngineModule {
  /**
   * Open a conversation. A character met before resumes its session (its story where it was), unless `fresh`: then
   * the service starts the story over from its first phase.
   */
  start(character: string, options?: { fresh?: boolean }): void;
  end(): void;
  ask(text: string): boolean;
  /**
   * Have the character say this line word for word (the service's `TextOut`): a verdict the game decided, a scripted
   * beat. It is spoken in the character's voice and kept in the conversation's history.
   *
   * @returns False when there is no open session or the text is empty or too long.
   */
  say(text: string): boolean;
  /** Stop the character talking, here and at the service. */
  interrupt(): void;
}
interface Session {
  id: string;
  story: StorySnapshot | null;
  /** The story the relay said this session runs, when it says. */
  storyId: string;
}
interface Sentence {
  text: string;
  gesture?: string;
  actions?: ServerAction[];
  frames?: FaceFrame[];
  pcm?: Uint8Array;
  id: number;
  /** A sentence that comes in pieces (`StreamChunk`): the pieces in hand, not yet given to the player. */
  pieces?: SpeechChunk[];
  /** Seconds of sound in hand before it started (the lead). */
  inHand?: number;
  /** Its first piece went to the player: the rest go as they come. */
  started?: boolean;
  /** Its last piece came. */
  done?: boolean;
}
/**
 * A sentence that comes in pieces starts once this much of its sound is in hand, or all of it (seconds). The service
 * sends a sentence's first quarter second, then a half or a whole second at a time, each piece with its own lip-sync
 * frames as soon as they are made (Convorcher's `mode=bsstream`: `StreamChunk`), where the whole sentence used to wait
 * for all its frames (`AudioAnimation`). Started on the first quarter second the voice stopped between pieces; with a
 * second in hand it did not (the studio's `sentenceOrder.ts` PIECE_LEAD_S, measured on its characters). Each
 * piece plays with its own frames: no sound before the frames for that moment.
 */
export const PIECE_LEAD_S = 1;
/**
 * A sentence in pieces that sends nothing more for this long starts with what it has; one that sends nothing at all
 * while a later one does is let go (the studio's PieceOrder wait).
 */
export const PIECE_WAIT_MS = 3000;
/** Pieces go to the player while less than this much sound is ahead of it, so it never holds more than a few. */
const FEED_AHEAD_S = 2;
/**
 * Build an optional session manager. Construction does not connect to any service.
 *
 * @param options Explicit character allow-list, playback and callbacks.
 * @returns An engine module. Call start only after an interview is requested.
 */
export function conversation(options: ConversationOptions): ConversationModule {
  const sessions = new Map<string, Session>();
  const sentences = new Map<number, Sentence>();
  let socket: ConversationSocket | undefined;
  let character = '';
  let generation = 0;
  let accepting = false;
  let awaitingResponse = true;
  let disposed = false;
  let nextSentence = 0;
  let lastId = -1;
  let responseFloor = -1;
  let inFlight = false;
  let pendingQuestion: { type: 'TextIn' | 'TextOut'; text: string } | null = null;
  let expectedSentences: number | undefined;
  const receivedAudio = new Set<number>();
  let responseTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the sound given to the player ends, on its clock (how much is ahead of it: the pieces are fed by it). */
  let scheduledEnd = 0;
  /** The sentence in turn's wait for its lead (or for any piece at all). */
  let leadTimer: ReturnType<typeof setTimeout> | undefined;
  const clearLead = (): void => {
    clearTimeout(leadTimer);
    leadTimer = undefined;
  };
  const sendQuestion = (text: string, type: 'TextIn' | 'TextOut' = 'TextIn'): void => {
    inFlight = true;
    accepting = true;
    awaitingResponse = true;
    responseFloor = lastId;
    expectedSentences = undefined;
    receivedAudio.clear();
    clearTimeout(responseTimer);
    responseTimer = setTimeout(timedOut, 45_000);
    socket?.send(JSON.stringify({ type, message: text }));
    options.onStatus('thinking');
  };
  const finishResponse = (): void => {
    if (expectedSentences === undefined || receivedAudio.size < expectedSentences) return;
    inFlight = false;
    clearTimeout(responseTimer);
    if (pendingQuestion !== null) {
      const next = pendingQuestion;
      pendingQuestion = null;
      sendQuestion(next.text, next.type);
    } else options.onStatus('ready');
  };
  /** Stop playing what came; the service may still be sending it. */
  const stopLocal = (): void => {
    accepting = false;
    sentences.clear();
    clearLead();
    scheduledEnd = 0;
    options.player.stop();
  };
  /**
   * One chunk to the player, and when the sound it holds now ends.
   *
   * @param chunk The sound and its frames.
   */
  const handOver = (chunk: SpeechChunk): void => {
    options.player.enqueue(chunk);
    scheduledEnd = Math.max(options.player.clock() + 0.02, scheduledEnd) + chunk.pcm.length / 32000;
  };
  /** Stop here and tell the service to stop generating. */
  const interrupt = (): void => {
    stopLocal();
    if (inFlight && socket?.readyState === 1) socket.send(JSON.stringify({ type: 'Interrupt' }));
  };
  /**
   * The reply never came in time. The session stays: the service is told to stop, the turn is dropped and the game
   * hears a retryable error, so a slow service never costs the player an attempt.
   */
  const timedOut = (): void => {
    interrupt();
    inFlight = false;
    pendingQuestion = null;
    receivedAudio.clear();
    options.onError('The reply took too long. Ask again.', { retryable: true });
    options.onStatus('ready');
  };
  const end = (): void => {
    generation++;
    clearTimeout(responseTimer);
    inFlight = false;
    pendingQuestion = null;
    receivedAudio.clear();
    stopLocal();
    if (socket !== undefined) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      socket.close();
      socket = undefined;
    }
    options.onStatus('closed');
  };
  const fail = (): void => {
    end();
    options.onError('Conversation unavailable; retry the interview or continue exploring', {
      retryable: false,
    });
  };
  /**
   * The sentence in turn waits for its lead: PIECE_WAIT_MS after its last piece it starts with what it has. One with no
   * piece at all while a later sentence has some is let go (better a skipped sentence than a character that stops).
   */
  const armLead = (): void => {
    if (leadTimer !== undefined) return;
    const ownGeneration = generation;
    leadTimer = setTimeout(() => {
      leadTimer = undefined;
      if (ownGeneration !== generation) return;
      const sentence = sentences.get(nextSentence);
      if (sentence?.pieces !== undefined && sentence.pieces.length > 0) sentence.started = true;
      else if (
        [...sentences.keys()].some(
          (n) => n > nextSentence && sentences.get(n)?.pieces !== undefined,
        )
      ) {
        receivedAudio.add(nextSentence);
        sentences.delete(nextSentence++);
      }
      flush();
      finishResponse();
    }, PIECE_WAIT_MS);
  };
  const flush = (): void => {
    for (;;) {
      const sentence = sentences.get(nextSentence);
      if (sentence?.pieces !== undefined) {
        // in pieces: it starts with its lead in hand (or all of it), then its pieces go as they come, fed while less
        // than FEED_AHEAD_S of sound is ahead of the player
        if (sentence.started !== true) {
          if (sentence.done !== true && (sentence.inHand ?? 0) < PIECE_LEAD_S) {
            armLead();
            return;
          }
          sentence.started = true;
          clearLead();
        }
        while (sentence.pieces.length > 0 && scheduledEnd - options.player.clock() < FEED_AHEAD_S)
          handOver(sentence.pieces.shift() as SpeechChunk);
        if (sentence.pieces.length > 0 || sentence.done !== true) return;
        sentences.delete(nextSentence++);
        continue;
      }
      if (sentence?.pcm === undefined) {
        // a later sentence's pieces wait for this one: it has PIECE_WAIT_MS to send any
        if (
          [...sentences.keys()].some(
            (n) => n > nextSentence && sentences.get(n)?.pieces !== undefined,
          )
        )
          armLead();
        return;
      }
      clearLead();
      if (sentence.pcm.length > 0)
        handOver({
          pcm: sentence.pcm,
          text: sentence.text,
          frames: sentence.frames ?? [],
          gesture: sentence.gesture,
          ...(sentence.actions !== undefined ? { actions: sentence.actions } : {}),
          sentenceNum: nextSentence,
        });
      sentences.delete(nextSentence++);
    }
  };
  /**
   * A frame list as the wire has it, checked.
   *
   * @param raw The message's `frames`.
   * @returns The frames.
   */
  const framesOf = (raw: unknown): FaceFrame[] => {
    const frames = raw ?? [];
    if (!Array.isArray(frames) || frames.length > 1800) throw new Error('Invalid facial frames');
    return frames.map((value: unknown) => {
      const f = record(value);
      if (
        typeof f.timeCode !== 'number' ||
        !Array.isArray(f.blendshapeWeights) ||
        !f.blendshapeWeights.every((v: unknown) => typeof v === 'number')
      )
        throw new Error('Invalid facial frame');
      return { timeCode: f.timeCode, blendshapeWeights: f.blendshapeWeights };
    });
  };
  /**
   * PCM16 the relay normalized (`encoding: 'pcm16'`), base64.
   *
   * @param data The message's `data`.
   * @returns The sound.
   */
  const pcmOf = (data: Record<string, unknown>): Uint8Array => {
    if (
      typeof data.audio !== 'string' ||
      data.audio.length > 1_280_000 ||
      data.encoding !== 'pcm16'
    )
      throw new Error('Relay did not normalize PCM');
    const binary = atob(data.audio);
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  };
  const receive = (raw: unknown): void => {
    if (typeof raw !== 'string' || raw.length > 4_000_000)
      throw new Error('Invalid conversation message');
    const message = record(JSON.parse(raw));
    const data = record(message.data);
    const session = sessions.get(character);
    const config = options.characters[character];
    if (session === undefined || config === undefined) return;
    if (message.type === 'session') {
      if (typeof message.message !== 'string' || message.message.length > 256)
        throw new Error('Missing session identity');
      if (session.id !== message.message) session.story = null;
      session.id = message.message;
      if (typeof message.story === 'string' && message.story.length <= 256)
        session.storyId = message.story;
      options.onHello?.(data);
      options.onStatus('ready');
    } else if (message.type === 'ActionTracks') {
      // A motion made after its sentence went out: the page's to play with that sentence (or to let go), as the
      // studio does; nothing of a reply that was stopped.
      if (accepting) {
        const clip = parseClip(data);
        if (clip !== null) options.onAction?.(clip);
      }
    } else if (message.type === 'StoryState') {
      const next = parseStorySnapshot(data);
      if (next === null) throw new Error('Invalid story snapshot');
      const accepted = acceptStorySnapshot(
        session.story,
        next,
        session.id,
        config.storyId || session.storyId,
      );
      if (accepted !== session.story && accepted !== null) {
        session.story = accepted;
        options.onStory(character, accepted);
      }
    } else if (message.type === 'NewResponse') {
      if (!inFlight) return;
      options.player.stop();
      scheduledEnd = 0;
      clearLead();
      awaitingResponse = false;
      sentences.clear();
      nextSentence = 0;
      responseFloor = lastId;
      if (accepting && typeof data.prefab === 'string' && data.prefab !== '') {
        const performance = config.prefabs?.[data.prefab] ?? options.prefabs?.[data.prefab];
        if (performance === undefined) {
          options.onError('The selected performance is unavailable');
        } else {
          for (const chunk of performance) options.player.enqueue(chunk);
        }
        awaitingResponse = true;
      }
    } else if (message.type === 'ResponseComplete' && inFlight) {
      if (
        !Number.isInteger(data.sentenceCount) ||
        (data.sentenceCount as number) < 0 ||
        (data.sentenceCount as number) > 64
      )
        throw new Error('Invalid response length');
      expectedSentences = data.sentenceCount as number;
      finishResponse();
    } else if (message.type === 'Error') {
      // Once this turn's reply is under way (its NewResponse came and it is being played), an Error is the service
      // reporting a failed attempt while the reply still arrives: the reply plays to its ResponseComplete, and the
      // response timer still ends a turn that never completes.
      if (inFlight && accepting && !awaitingResponse) return;
      clearTimeout(responseTimer);
      inFlight = false;
      pendingQuestion = null;
      stopLocal();
      options.onError('The conversation service returned an error. Ask again.', {
        retryable: true,
      });
      options.onStatus('ready');
    } else if (inFlight && !awaitingResponse && message.type === 'StreamChunk') {
      // one piece of a sentence: its sound and the lip-sync frames made for it, as soon as they are made
      if (!Number.isSafeInteger(data.id) || !Number.isSafeInteger(data.sentenceNum))
        throw new Error('Missing sentence identity');
      const id = data.id as number;
      const number = data.sentenceNum as number;
      if (id <= responseFloor || number < nextSentence) return;
      if (number < 0 || number >= nextSentence + 64) throw new Error('Sentence queue full');
      lastId = Math.max(id, lastId);
      const pcm = pcmOf(data);
      const raw = framesOf(data.frames);
      const done = data.done === true;
      if (done) receivedAudio.add(number);
      if (!accepting) {
        finishResponse();
        return;
      }
      const sentence = sentences.get(number);
      if (sentence === undefined || sentence.id !== id) {
        finishResponse();
        return;
      }
      sentence.pieces ??= [];
      // (a piece with no sound, often the last, carries only its `done`; frames with no sound to play are let go)
      if (pcm.length > 0) {
        const first = sentence.inHand === undefined && sentence.started !== true;
        // the piece's frames from its own start: their times run on from the sentence's earlier pieces
        const t0 = raw.length > 0 ? raw[0].timeCode : 0;
        sentence.pieces.push({
          pcm,
          text: sentence.text,
          ...(first ? {} : { continuation: true }),
          frames: raw.map((f) => ({
            timeCode: Math.max(0, f.timeCode - t0),
            blendshapeWeights: f.blendshapeWeights,
          })),
          sentenceNum: number,
          ...(first && sentence.gesture !== undefined ? { gesture: sentence.gesture } : {}),
          ...(first && sentence.actions !== undefined ? { actions: sentence.actions } : {}),
        });
        sentence.inHand = (sentence.inHand ?? 0) + pcm.length / 32000;
      }
      if (done) sentence.done = true;
      // Only new pieces for the waiting sentence renew its deadline.
      if (number === nextSentence && sentence.started !== true) clearLead();
      flush();
      finishResponse();
    } else if (
      inFlight &&
      !awaitingResponse &&
      (message.type === 'TextOut' ||
        message.type === 'AudioOut' ||
        message.type === 'AudioAnimation')
    ) {
      if (!Number.isSafeInteger(data.id) || !Number.isSafeInteger(data.sentenceNum))
        throw new Error('Missing sentence identity');
      const id = data.id as number;
      const number = data.sentenceNum as number;
      if (id <= responseFloor || number < nextSentence) return;
      if (number < 0 || number >= nextSentence + 64) throw new Error('Sentence queue full');
      lastId = Math.max(id, lastId);
      if (message.type !== 'TextOut') receivedAudio.add(number);
      if (!accepting) {
        finishResponse();
        return;
      }
      let sentence = sentences.get(number);
      if (message.type === 'TextOut') {
        if (typeof data.text !== 'string' || data.text.length > 8192)
          throw new Error('Invalid subtitle');
        sentence = { id, text: data.text };
        // The sentence's actions as the studio reads them (the service's own clips, stock tags, a motion still
        // being made); the first one's name is the older `gesture` too.
        const actions = parseActions(data.animations);
        if (actions.length > 0) {
          sentence.actions = actions;
          if (actions[0].name !== '') sentence.gesture = actions[0].name;
        }
        sentences.set(number, sentence);
      } else {
        if (sentence === undefined || sentence.id !== id) return;
        sentence.pcm = pcmOf(data);
        sentence.frames = framesOf(data.frames);
        // Empty audio denotes a skipped/failed sentence on Convorcher.
        flush();
        finishResponse();
      }
    }
  };
  /**
   * A question (TextIn) or a line to say (TextOut), one wire turn at a time.
   *
   * @param text What to send.
   * @param type Which message.
   * @returns False when there is no open session or the text is empty or too long.
   */
  const turn = (text: string, type: 'TextIn' | 'TextOut'): boolean => {
    if (
      socket?.readyState !== 1 ||
      sessions.get(character)?.id === '' ||
      text.trim() === '' ||
      text.length > 4096
    )
      return false;
    stopLocal();
    // Legacy Convorcher has no per-request identity. Serialize wire turns,
    // retaining only the latest interrupted question, so an old NewResponse
    // cannot be mistaken for the answer to a newer question.
    if (inFlight) {
      pendingQuestion = { type, text: text.trim() };
      options.onStatus('waiting for interrupted response');
    } else sendQuestion(text.trim(), type);
    return true;
  };
  return {
    id: 'conversation',
    init() {
      return this;
    },
    start(id, how) {
      if (disposed) throw new Error('Conversation module disposed');
      const config = options.characters[id];
      if (config === undefined) throw new Error('Unknown conversation character');
      end();
      if (how?.fresh === true) sessions.delete(id);
      character = id;
      lastId = -1;
      responseFloor = -1;
      const ownGeneration = generation;
      let session = sessions.get(id);
      if (session === undefined) {
        session = { id: '', story: null, storyId: '' };
        sessions.set(id, session);
      }
      const url = new URL(config.url);
      if (session.id !== '') url.searchParams.set('session_id', session.id);
      options.onStatus('connecting');
      try {
        const fresh = options.connect?.(url.href) ?? new WebSocket(url.href);
        socket = fresh;
        fresh.onopen = () => {
          if (ownGeneration === generation) options.onStatus('connected');
        };
        fresh.onmessage = (event: MessageEvent<unknown>) => {
          if (ownGeneration === generation) {
            try {
              receive(event.data);
            } catch {
              fail();
            }
          }
        };
        fresh.onerror = () => {
          if (ownGeneration === generation) fail();
        };
        fresh.onclose = () => {
          if (ownGeneration === generation) fail();
        };
      } catch {
        fail();
      }
    },
    end,
    ask(text) {
      return turn(text, 'TextIn');
    },
    say(text) {
      return turn(text, 'TextOut');
    },
    interrupt,
    update() {
      // a sentence in pieces is fed to the player as its sound runs low (FEED_AHEAD_S)
      const sentence = accepting ? sentences.get(nextSentence) : undefined;
      if (sentence?.started === true && sentence.pieces?.length) flush();
      options.player.update();
    },
    dispose() {
      end();
      disposed = true;
      sessions.clear();
      options.player.dispose();
    },
  };
}
