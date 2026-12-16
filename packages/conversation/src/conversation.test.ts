import { describe, expect, it, vi } from 'vitest';
import { conversation, PIECE_WAIT_MS, type ConversationSocket } from './conversation';
import { acceptStorySnapshot, parseStorySnapshot } from './protocol';
import { createSpeechPlayer, type ScheduledSentence, type SpeechChunk } from './playback';
import { asAudioContext, createFakeAudioContext } from '@gameable/audio/testing';
import { decodeConvorcherAudio } from './relay';
import { deflateRawSync } from 'node:zlib';
const snapshot = {
  schemaVersion: 1,
  sessionId: 'session-1',
  storyId: 'case',
  revision: 0,
  currentPhase: 'alibi',
  completedObjectives: [],
  playerState: {},
  transitionCause: 'connection',
};
class Socket implements ConversationSocket {
  readyState = 1;
  onopen: ConversationSocket['onopen'] = null;
  onmessage: ConversationSocket['onmessage'] = null;
  onclose: ConversationSocket['onclose'] = null;
  onerror: ConversationSocket['onerror'] = null;
  sent: string[] = [];
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.readyState = 3;
  }
  receive(type: string, data: unknown = {}, message?: string): void {
    this.onmessage?.({ data: JSON.stringify({ type, data, message }) } as MessageEvent<unknown>);
  }
}
describe('conversation', () => {
  it('validates full snapshots and ignores duplicate, stale and wrong-session updates', () => {
    const first = parseStorySnapshot(snapshot)!;
    expect(acceptStorySnapshot(null, first, 'session-1', 'case')).toEqual(first);
    const next = parseStorySnapshot({
      ...snapshot,
      revision: 2,
      completedObjectives: ['log'],
      playerState: { key: 'missing' },
    })!;
    expect(acceptStorySnapshot(next, first, 'session-1', 'case')).toBe(next);
    expect(acceptStorySnapshot(next, next, 'session-1', 'case')).toBe(next);
    expect(acceptStorySnapshot(null, next, 'other', 'case')).toBeNull();
    expect(parseStorySnapshot({ ...snapshot, revision: -1 })).toBeNull();
    expect(parseStorySnapshot({ ...snapshot, completedObjectives: [{}] })).toBeNull();
  });
  it('keeps sessions on revisits and rejects disconnected callbacks and interrupted audio', () => {
    const sockets: Socket[] = [];
    const urls: string[] = [];
    const onStory = vi.fn();
    const enqueue = vi.fn();
    const mod = conversation({
      characters: {
        steward: { storyId: 'case', url: 'ws://localhost/conversation?character=steward' },
      },
      connect: (url) => {
        urls.push(url);
        const s = new Socket();
        sockets.push(s);
        return s;
      },
      player: {
        enqueue,
        stop: vi.fn(),
        update: vi.fn(),
        dispose: vi.fn(),
        level: () => 0,
        levelAhead: () => 0,
        clock: () => 0,
      },
      onStory,
      onStatus: vi.fn(),
      onError: vi.fn(),
    });
    expect(sockets).toHaveLength(0);
    mod.start('steward');
    const s = sockets[0];
    s.receive('session', {}, 'session-1');
    s.receive('StoryState', snapshot);
    s.receive('StoryState', snapshot);
    expect(onStory).toHaveBeenCalledOnce();
    expect(mod.ask('Where were you?')).toBe(true);
    s.receive('NewResponse');
    s.receive('TextOut', { id: 1, sentenceNum: 0, text: 'The kitchen.' });
    mod.interrupt();
    s.receive('AudioOut', { id: 1, sentenceNum: 0, audio: 'AAA=', encoding: 'pcm16' });
    expect(enqueue).not.toHaveBeenCalled();
    const late = s.onmessage!;
    mod.end();
    mod.start('steward');
    expect(new URL(urls[1]).searchParams.get('session_id')).toBe('session-1');
    late({
      data: JSON.stringify({ type: 'StoryState', data: { ...snapshot, revision: 99 } }),
    } as MessageEvent<unknown>);
    expect(onStory).toHaveBeenCalledOnce();
    mod.dispose();
  });
  it('serializes interrupted wire turns and retains only the newest question', () => {
    const socket = new Socket();
    const enqueue = vi.fn();
    const mod = conversation({
      characters: { npc: { storyId: 'case', url: 'ws://localhost' } },
      connect: () => socket,
      player: {
        enqueue,
        stop: vi.fn(),
        update: vi.fn(),
        dispose: vi.fn(),
        level: () => 0,
        levelAhead: () => 0,
        clock: () => 0,
      },
      onStory: vi.fn(),
      onError: vi.fn(),
      onStatus: vi.fn(),
    });
    mod.start('npc');
    socket.receive('session', {}, 'session-1');
    mod.ask('old');
    mod.ask('superseded');
    mod.ask('newest');
    expect(socket.sent).toHaveLength(1);
    socket.receive('NewResponse');
    socket.receive('TextOut', { id: 1, sentenceNum: 0, text: 'stale' });
    socket.receive('ResponseComplete', { sentenceCount: 1 });
    expect(socket.sent).toHaveLength(1);
    socket.receive('AudioOut', { id: 1, sentenceNum: 0, audio: 'AAA=', encoding: 'pcm16' });
    expect(enqueue).not.toHaveBeenCalled();
    expect(socket.sent).toHaveLength(2);
    expect(JSON.parse(socket.sent[1]) as unknown).toEqual({ type: 'TextIn', message: 'newest' });
    socket.receive('NewResponse');
    socket.receive('TextOut', { id: 2, sentenceNum: 0, text: 'current' });
    socket.receive('AudioOut', { id: 2, sentenceNum: 0, audio: 'AAA=', encoding: 'pcm16' });
    expect(enqueue).toHaveBeenCalledOnce();
    mod.dispose();
  });
  it('keeps prepared performances separate from authoritative story updates', () => {
    const socket = new Socket();
    const onStory = vi.fn();
    const enqueue = vi.fn();
    const performance = { pcm: new Uint8Array(32), text: 'Denial', gesture: 'deny', frames: [] };
    const mod = conversation({
      characters: {
        npc: { storyId: 'case', url: 'ws://localhost', prefabs: { deny: [performance] } },
      },
      connect: () => socket,
      player: {
        enqueue,
        stop: vi.fn(),
        update: vi.fn(),
        dispose: vi.fn(),
        level: () => 0,
        levelAhead: () => 0,
        clock: () => 0,
      },
      onStory,
      onError: vi.fn(),
      onStatus: vi.fn(),
    });
    mod.start('npc');
    socket.receive('session', {}, 'session-1');
    mod.ask('Question');
    socket.receive('NewResponse', { prefab: 'deny' });
    socket.receive('ResponseComplete', { sentenceCount: 0 });
    expect(enqueue).toHaveBeenCalledWith(performance);
    expect(onStory).not.toHaveBeenCalled();
    socket.receive('StoryState', snapshot);
    expect(onStory).toHaveBeenCalledOnce();
    mod.dispose();
  });
  it('normalizes raw and compressed service PCM and bounds inflation', () => {
    const pcm = Buffer.alloc(32000);
    pcm.writeInt16LE(1234, 10);
    expect(decodeConvorcherAudio(deflateRawSync(pcm).toString('base64'))).toEqual(pcm);
    expect(decodeConvorcherAudio(Buffer.from([1, 2, 3, 4]).toString('base64'))).toEqual(
      Buffer.from([1, 2, 3, 4]),
    );
    expect(() =>
      decodeConvorcherAudio(deflateRawSync(Buffer.alloc(1_000_000)).toString('base64')),
    ).toThrow('limit');
  });
  it('drives subtitles, expressions and gestures by the playback clock, then resets', () => {
    const fake = createFakeAudioContext();
    const subtitle = vi.fn();
    const gesture = vi.fn();
    const speaking = vi.fn();
    const expression = vi.fn<(weights: Float32Array) => void>();
    const scheduled = vi.fn<(sentence: ScheduledSentence) => void>();
    const context = asAudioContext(fake);
    context.createBuffer = (_channels, length, sampleRate) =>
      ({
        duration: length / sampleRate,
        getChannelData: () => new Float32Array(length),
      }) as unknown as AudioBuffer;
    const player = createSpeechPlayer(context, {
      subtitle,
      gesture,
      speaking,
      expression,
      scheduled,
      reset: vi.fn(),
    });
    player.enqueue({
      pcm: new Uint8Array(32000),
      text: 'An alibi',
      gesture: 'deny',
      frames: [
        { timeCode: 0, blendshapeWeights: new Array<number>(52).fill(0) },
        { timeCode: 1, blendshapeWeights: new Array<number>(52).fill(1) },
      ],
    });
    // told ahead, with its whole face track: a drawn mouth plans the sentence before it sounds
    expect(scheduled.mock.calls[0][0].frames.map((f) => f.timeCode)).toEqual([0, 1]);
    player.update();
    expect(subtitle).not.toHaveBeenCalled();
    fake.currentTime = 0.52;
    player.update();
    expect(subtitle).toHaveBeenCalledWith('An alibi');
    expect(gesture).toHaveBeenCalledWith('deny');
    expect(expression.mock.calls[0][0][0]).toBeCloseTo(0.5);
    player.stop();
    expect(subtitle).toHaveBeenLastCalledWith('');
    expect(fake.sources[0].stopCount).toBe(1);
    expect(speaking).toHaveBeenLastCalledWith(false);
    expect(() => {
      player.enqueue({ pcm: new Uint8Array(960002), text: '', frames: [] });
    }).toThrow();
  });
});

describe('a conversation that goes wrong, and one the game steers', () => {
  const open = () => {
    const socket = new Socket();
    const onError = vi.fn();
    const onStatus = vi.fn();
    const stop = vi.fn();
    const enqueue = vi.fn();
    const mod = conversation({
      characters: { elora: { storyId: 'eot-elora', url: 'ws://localhost' } },
      connect: () => socket,
      player: {
        enqueue,
        stop,
        update: vi.fn(),
        dispose: vi.fn(),
        level: () => 0,
        levelAhead: () => 0,
        clock: () => 0,
      },
      onStory: vi.fn(),
      onError,
      onStatus,
    });
    mod.start('elora');
    socket.receive('session', {}, 'session-1');
    return { socket, mod, onError, onStatus, stop, enqueue };
  };
  it('turns a reply that never comes into a retryable error, and keeps the session', () => {
    vi.useFakeTimers();
    try {
      const { socket, mod, onError, onStatus } = open();
      expect(mod.ask('I am fetching medicine for Leta.')).toBe(true);
      vi.advanceTimersByTime(45_000);
      expect(onError).toHaveBeenCalledWith('The reply took too long. Ask again.', {
        retryable: true,
      });
      expect(onStatus).toHaveBeenLastCalledWith('ready');
      expect(JSON.parse(socket.sent.at(-1)!) as unknown).toEqual({ type: 'Interrupt' });
      expect(socket.readyState).toBe(1);
      // a late answer to the dropped turn is not played as the answer to the next one
      socket.receive('NewResponse');
      expect(mod.ask('Leta is ill.')).toBe(true);
      expect(JSON.parse(socket.sent.at(-1)!) as unknown).toEqual({
        type: 'TextIn',
        message: 'Leta is ill.',
      });
      mod.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
  it('hears a service error as retryable, and a lost connection as not', () => {
    const { socket, mod, onError, onStatus } = open();
    mod.ask('hello');
    socket.receive('Error');
    expect(onError).toHaveBeenLastCalledWith(expect.any(String), { retryable: true });
    expect(onStatus).toHaveBeenLastCalledWith('ready');
    socket.onclose?.({} as CloseEvent);
    expect(onError).toHaveBeenLastCalledWith(expect.any(String), { retryable: false });
    mod.dispose();
  });
  it('plays a reply the service had started when an Error comes in the middle of it', () => {
    // Convorcher's order when a retry answered or the turn fell back to its own line: NewResponse, TextOut, Error,
    // audio, ResponseComplete (seen in production). The reply is whole; the Error must not throw it away.
    const { socket, mod, onError, onStatus, enqueue } = open();
    mod.ask('hi');
    socket.receive('NewResponse');
    socket.receive('TextOut', { id: 1, sentenceNum: 0, text: 'Hello there.' });
    socket.receive('Error', {}, 'Failed to handle message');
    socket.receive('AudioOut', { id: 1, sentenceNum: 0, audio: 'AAA=', encoding: 'pcm16' });
    socket.receive('ResponseComplete', { sentenceCount: 1 });
    expect(enqueue).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith('ready');
    mod.dispose();
  });
  it('still ends a reply that never completes after a mid-reply Error', () => {
    vi.useFakeTimers();
    try {
      const { socket, mod, onError, onStatus } = open();
      mod.ask('hi');
      socket.receive('NewResponse');
      socket.receive('Error', {}, 'Failed to handle message');
      expect(onError).not.toHaveBeenCalled();
      vi.advanceTimersByTime(45_000);
      expect(onError).toHaveBeenCalledWith('The reply took too long. Ask again.', {
        retryable: true,
      });
      expect(onStatus).toHaveBeenLastCalledWith('ready');
      mod.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
  it('tells the service to stop when interrupted mid-reply, and says a line word for word', () => {
    const { socket, mod, stop } = open();
    mod.interrupt();
    expect(socket.sent).toHaveLength(0); // nothing in flight: nothing to stop upstream
    mod.ask('Why are you here?');
    mod.interrupt();
    expect(stop).toHaveBeenCalled();
    expect(JSON.parse(socket.sent.at(-1)!) as unknown).toEqual({ type: 'Interrupt' });
    socket.receive('NewResponse');
    socket.receive('ResponseComplete', { sentenceCount: 0 });
    expect(mod.say('Go, then. Quickly.')).toBe(true);
    expect(JSON.parse(socket.sent.at(-1)!) as unknown).toEqual({
      type: 'TextOut',
      message: 'Go, then. Quickly.',
    });
    mod.dispose();
  });
});

describe('starting over', () => {
  it('resumes a character’s session, or starts the story fresh when asked', () => {
    const sockets: { url: string }[] = [];
    const mod = conversation({
      characters: {
        elora: { storyId: '', url: 'ws://localhost/talk/conversation?character=elora' },
      },
      connect: (url) => {
        const s = new Socket();
        sockets.push({ url });
        queueMicrotask(() => {
          s.receive('session', {}, 'session-9');
        });
        return s;
      },
      player: {
        enqueue: vi.fn(),
        stop: vi.fn(),
        update: vi.fn(),
        dispose: vi.fn(),
        level: () => 0,
        levelAhead: () => 0,
        clock: () => 0,
      },
      onStory: vi.fn(),
      onError: vi.fn(),
      onStatus: vi.fn(),
    });
    mod.start('elora');
    return Promise.resolve().then(() => {
      mod.start('elora');
      expect(sockets[1].url).toContain('session_id=session-9');
      mod.start('elora', { fresh: true });
      expect(sockets[2].url).not.toContain('session_id');
      mod.dispose();
    });
  });
});

describe('a reply in pieces', () => {
  /**
   * Sound as the relay hands it on (PCM16, base64).
   *
   * @param seconds How long.
   * @returns Base64.
   */
  const sound = (seconds: number): string =>
    Buffer.alloc(Math.round(seconds * 32000)).toString('base64');
  const frames = (from: number, n: number): { timeCode: number; blendshapeWeights: number[] }[] =>
    Array.from({ length: n }, (_, i) => ({
      timeCode: from + i / 30,
      blendshapeWeights: new Array<number>(52).fill(0),
    }));
  function setup() {
    const socket = new Socket();
    const enqueue = vi.fn();
    const clock = { now: 0 };
    const onStatus = vi.fn();
    const onError = vi.fn();
    const mod = conversation({
      characters: { npc: { storyId: '', url: 'ws://localhost' } },
      connect: () => socket,
      player: {
        enqueue,
        stop: vi.fn(),
        update: vi.fn(),
        dispose: vi.fn(),
        level: () => 0,
        levelAhead: () => 0,
        clock: () => clock.now,
      },
      onStory: vi.fn(),
      onStatus,
      onError,
    });
    mod.start('npc');
    socket.receive('session', {}, 'session-1');
    expect(mod.ask('Hello?')).toBe(true);
    socket.receive('NewResponse');
    const piece = (
      sentenceNum: number,
      seconds: number,
      extra: Record<string, unknown> = {},
    ): void => {
      socket.receive('StreamChunk', {
        id: 10 + sentenceNum,
        sentenceNum,
        audio: sound(seconds),
        encoding: 'pcm16',
        ...extra,
      });
    };
    const seconds = (): number[] =>
      enqueue.mock.calls.map(([c]) => (c as SpeechChunk).pcm.length / 32000);
    return { socket, enqueue, clock, onStatus, onError, mod, piece, seconds };
  }

  it('starts a sentence once a second of it is in hand; each piece plays with its own frames, from its own start', () => {
    const { socket, enqueue, onStatus, piece, seconds } = setup();
    socket.receive('TextOut', {
      id: 10,
      sentenceNum: 0,
      text: 'Hello there.',
      animations: [{ name: 'wave' }],
    });
    piece(0, 0.25, { frames: frames(0, 7) });
    expect(enqueue).not.toHaveBeenCalled(); // a quarter second: held
    piece(0, 1, { frames: frames(0.25, 30) });
    expect(seconds()).toEqual([0.25, 1]); // 1.25 s in hand: both, in order
    const [first, second] = enqueue.mock.calls.map(([c]) => c as SpeechChunk);
    expect(first.text).toBe('Hello there.');
    expect(first.gesture).toBe('wave'); // the sentence's action goes with its first piece only
    expect(second.text).toBe('Hello there.');
    expect(first.continuation).toBeUndefined();
    expect(second.continuation).toBe(true);
    expect(second.gesture).toBeUndefined();
    expect(second.frames[0].timeCode).toBe(0); // the second piece's frames from its own start
    expect(second.frames[29].timeCode).toBeCloseTo(29 / 30);
    piece(0, 0, { done: true });
    expect(onStatus).not.toHaveBeenLastCalledWith('ready');
    socket.receive('ResponseComplete', { sentenceCount: 1 });
    expect(onStatus).toHaveBeenLastCalledWith('ready'); // the sentence counted at its last piece
  });

  it('feeds the player as its sound runs low, never more than two seconds ahead', () => {
    const { socket, clock, mod, piece, seconds } = setup();
    socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'A long one.' });
    for (let i = 0; i < 6; i++) piece(0, 1);
    expect(seconds()).toEqual([1, 1]); // started on the first second; the rest wait
    clock.now = 1.5; // half a second ahead: fed until two or more are
    mod.update?.(0, 0);
    expect(seconds()).toEqual([1, 1, 1, 1]);
    clock.now = 10;
    mod.update?.(0, 0);
    expect(seconds()).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('a sentence shorter than the lead starts at its last piece; one that stalls starts with what it has after the wait', () => {
    vi.useFakeTimers();
    try {
      const a = setup();
      a.socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'Hi.' });
      a.piece(0, 0.25);
      a.piece(0, 0.25, { done: true });
      expect(a.seconds()).toEqual([0.25, 0.25]);
      const b = setup();
      b.socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'Well...' });
      b.piece(0, 0.25);
      vi.advanceTimersByTime(PIECE_WAIT_MS - 1);
      expect(b.enqueue).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(b.seconds()).toEqual([0.25]);
      b.piece(0, 0.5); // started: straight on
      expect(b.seconds()).toEqual([0.25, 0.5]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a later sentence waits for the one before; one that sends nothing at all is let go after the wait', () => {
    vi.useFakeTimers();
    try {
      const a = setup();
      a.socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'One.' });
      a.socket.receive('TextOut', { id: 11, sentenceNum: 1, text: 'Two.' });
      a.piece(1, 1.5);
      expect(a.enqueue).not.toHaveBeenCalled(); // sentence 0 is in turn
      a.piece(0, 1);
      a.piece(0, 0, { done: true });
      a.piece(1, 0, { done: true });
      expect(a.enqueue.mock.calls.map(([c]) => (c as SpeechChunk).text)).toEqual(['One.', 'Two.']);
      const b = setup();
      b.socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'Lost.' });
      b.socket.receive('TextOut', { id: 11, sentenceNum: 1, text: 'Found.' });
      b.piece(1, 1.5);
      vi.advanceTimersByTime(PIECE_WAIT_MS);
      expect(b.enqueue.mock.calls.map(([c]) => (c as SpeechChunk).text)).toEqual(['Found.']);
    } finally {
      vi.useRealTimers();
    }
  });

  // Advance both the wall clock and the render loop, as the visit template does.
  function advanceFrames({ mod, clock }: ReturnType<typeof setup>, elapsed: number): void {
    for (let remaining = elapsed; remaining > 0;) {
      const step = Math.min(16, remaining);
      remaining -= step;
      clock.now += step / 1000;
      vi.advanceTimersByTime(step);
      mod.update?.(step / 1000, clock.now);
    }
  }

  it.each([false, true])(
    'keeps the lead deadline through frame updates (first sentence missing: %s)',
    (missing) => {
      vi.useFakeTimers();
      const chat = setup();
      try {
        chat.socket.receive('TextOut', {
          id: 10,
          sentenceNum: 0,
          text: 'First.',
        });
        chat.socket.receive('TextOut', {
          id: 11,
          sentenceNum: 1,
          text: 'Second.',
        });
        if (missing) chat.piece(1, 0.25, { done: true });
        else chat.piece(0, 0.25);

        advanceFrames(chat, PIECE_WAIT_MS - 1);
        expect(chat.seconds()).toEqual([]);
        advanceFrames(chat, 1);
        expect(chat.seconds()).toEqual([0.25]);
        expect(chat.enqueue).toHaveBeenCalledWith(
          expect.objectContaining({ sentenceNum: missing ? 1 : 0 }),
        );
      } finally {
        chat.mod.dispose();
        vi.useRealTimers();
      }
    },
  );

  it.each([false, true])(
    'only a piece for the waiting sentence renews its lead deadline (current: %s)',
    (current) => {
      vi.useFakeTimers();
      const chat = setup();
      try {
        chat.socket.receive('TextOut', {
          id: 10,
          sentenceNum: 0,
          text: 'First.',
        });
        chat.socket.receive('TextOut', {
          id: 11,
          sentenceNum: 1,
          text: 'Second.',
        });
        chat.piece(0, 0.25);
        const halfway = PIECE_WAIT_MS / 2;
        advanceFrames(chat, halfway);

        chat.piece(current ? 0 : 1, 0.5);
        advanceFrames(chat, halfway - 1);
        expect(chat.seconds()).toEqual([]);
        advanceFrames(chat, 1);
        if (current) {
          expect(chat.seconds()).toEqual([]);
          advanceFrames(chat, halfway - 1);
          expect(chat.seconds()).toEqual([]);
          advanceFrames(chat, 1);
          expect(chat.seconds()).toEqual([0.25, 0.5]);
        } else {
          expect(chat.seconds()).toEqual([0.25]);
        }
      } finally {
        chat.mod.dispose();
        vi.useRealTimers();
      }
    },
  );

  it('gives a replacement reply its own lead deadline after an interruption', () => {
    vi.useFakeTimers();
    const chat = setup();
    try {
      chat.socket.receive('TextOut', {
        id: 10,
        sentenceNum: 0,
        text: 'Old reply.',
      });
      chat.piece(0, 0.25);
      const halfway = PIECE_WAIT_MS / 2;
      advanceFrames(chat, halfway);
      expect(chat.mod.ask('Next question?')).toBe(true);
      chat.piece(0, 0, { done: true });
      chat.socket.receive('ResponseComplete', { sentenceCount: 1 });
      chat.socket.receive('NewResponse');
      chat.socket.receive('TextOut', {
        id: 11,
        sentenceNum: 0,
        text: 'New reply.',
      });
      chat.piece(0, 0.5, { id: 11 });

      advanceFrames(chat, PIECE_WAIT_MS - 1);
      expect(chat.seconds()).toEqual([]);
      advanceFrames(chat, 1);
      expect(chat.seconds()).toEqual([0.5]);
      expect(chat.enqueue).toHaveBeenCalledWith(expect.objectContaining({ text: 'New reply.' }));
    } finally {
      chat.mod.dispose();
      vi.useRealTimers();
    }
  });

  it('refuses a piece whose sound the relay did not hand on as PCM16', () => {
    const { socket, onError, piece } = setup();
    socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'Hm.' });
    piece(0, 1, { encoding: undefined });
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Conversation unavailable'), {
      retryable: false,
    });
  });
});
describe('independent streaming regressions', () => {
  function reply() {
    const socket = new Socket();
    const fake = createFakeAudioContext();
    const audio = asAudioContext(fake);
    const subtitle = vi.fn<(text: string, continuation?: boolean) => void>();
    const scheduled = vi.fn<(sentence: ScheduledSentence) => void>();
    const player = createSpeechPlayer(
      audio,
      {
        subtitle,
        scheduled,
        gesture: vi.fn(),
        speaking: vi.fn(),
        expression: vi.fn(),
        reset: vi.fn(),
      },
      audio.destination,
    );
    const mod = conversation({
      characters: { npc: { storyId: '', url: 'ws://localhost' } },
      connect: () => socket,
      player,
      onStory: vi.fn(),
      onStatus: vi.fn(),
      onError: vi.fn(),
    });
    mod.start('npc');
    socket.receive('session', {}, 'session-1');
    expect(mod.ask('Test?')).toBe(true);
    socket.receive('NewResponse');
    for (const sentenceNum of [0, 1]) {
      socket.receive('TextOut', {
        id: sentenceNum + 10,
        sentenceNum,
        text: `Line ${String(sentenceNum)}`,
      });
    }
    const chunk = (sentenceNum: number, seconds: number, done = false) => {
      socket.receive('StreamChunk', {
        id: sentenceNum + 10,
        sentenceNum,
        encoding: 'pcm16',
        audio: Buffer.alloc(seconds * 32000).toString('base64'),
        done,
      });
    };
    const advance = (ms: number) => {
      for (let left = ms; left > 0;) {
        const step = Math.min(left, 16);
        vi.advanceTimersByTime(step);
        fake.currentTime += step / 1000;
        mod.update?.(step / 1000, fake.currentTime);
        left -= step;
      }
    };
    return { mod, subtitle, scheduled, chunk, advance };
  }

  it.each([false, true])(
    'starts on the three-second deadline with frame updates (missing: %s)',
    (missing) => {
      vi.useFakeTimers();
      const turn = reply();
      try {
        turn.chunk(missing ? 1 : 0, 0.25, missing);
        turn.advance(2999);
        expect(turn.scheduled).toHaveBeenCalledTimes(0);
        turn.advance(1);
        expect(turn.scheduled.mock.calls.map(([event]) => event.text)).toEqual([
          missing ? 'Line 1' : 'Line 0',
        ]);
      } finally {
        turn.mod.dispose();
        vi.useRealTimers();
      }
    },
  );

  it('presents two audio pieces as one visit transcript entry and retains scheduling text', () => {
    vi.useFakeTimers();
    const turn = reply();
    try {
      turn.chunk(0, 0.5);
      turn.chunk(0, 0.5, true);
      turn.advance(900);
      const transcript = turn.subtitle.mock.calls
        .filter(([text, continuation]) => text && !continuation)
        .map(([text]) => text);
      expect(turn.scheduled.mock.calls.map(([event]) => event.text)).toEqual(['Line 0', 'Line 0']);
      expect(transcript).toEqual(['Line 0']);
    } finally {
      turn.mod.dispose();
      vi.useRealTimers();
    }
  });
});
