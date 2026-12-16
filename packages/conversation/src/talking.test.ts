import { describe, expect, it, vi } from 'vitest';
import { asAudioContext, createFakeAudioContext } from '@gameable/audio/testing';
import type { ConversationSocket } from './conversation';
import { talkingCharacters, toPcm16, type TalkEvent } from './talking';

class Socket implements ConversationSocket {
  readyState = 1;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  sent: string[] = [];
  url = '';
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.readyState = 3;
  }
  receive(type: string, data: unknown = {}, extra: Record<string, unknown> = {}): void {
    this.onmessage?.({ data: JSON.stringify({ type, data, ...extra }) } as MessageEvent<unknown>);
  }
}

describe('talking characters', () => {
  const setup = ({ url }: { url?: string } = { url: 'http://localhost:7900/game/talk/' }) => {
    const socket = new Socket();
    const events: TalkEvent['val'][] = [];
    const audioClock = createFakeAudioContext();
    const context = asAudioContext(audioClock);
    const talk = talkingCharacters({
      audio: { context, buses: { voice: context.destination } },
      emit: (event) => {
        events.push(event.val);
      },
      names: { elora: 'Elora' },
      url,
      panel: false,
      connect: (url) => {
        socket.url = url;
        return socket;
      },
    });
    return { socket, events, talk, audioClock };
  };
  it.each([
    ['https://relay.test/talk/game/1.0.0', 'wss://relay.test/talk/game/1.0.0/'],
    ['http://relay.test/talk/', 'ws://relay.test/talk/'],
    ['/services/games/talk', 'wss://site.test/game/talk/'],
    ['//relay.test/talk/', 'wss://site.test/game/talk/'],
    ['https://[', 'wss://site.test/game/talk/'],
    ['wss://relay.test/talk/', 'wss://site.test/game/talk/'],
    ['', 'wss://site.test/game/talk/'],
    [undefined, 'wss://site.test/game/talk/'],
  ])('resolves gameable-talk=%s to the expected relay', (fragmentBase, socketBase) => {
    const params = new URLSearchParams({ 'gameable-parent': 'https://play.test' });
    if (fragmentBase !== undefined) params.set('gameable-talk', fragmentBase);
    const page = new URL(`https://site.test/game/#${params}`);
    vi.stubGlobal('location', page);
    vi.stubGlobal('document', { baseURI: page.href });
    const { socket, talk } = setup({});
    try {
      talk.handle({ entity: 7, action: 'start', character: 'elora', text: '' });
      expect(socket.url).toBe(`${socketBase}conversation?character=elora`);
    } finally {
      talk.dispose();
      vi.unstubAllGlobals();
    }
  });
  it('uses an explicit URL when the fragment also configures a relay', () => {
    vi.stubGlobal('location', new URL('https://site.test/#gameable-talk=https://relay.test/talk/'));
    const { socket, talk } = setup();
    try {
      talk.handle({ entity: 7, action: 'start', character: 'elora', text: '' });
      expect(socket.url).toBe('ws://localhost:7900/game/talk/conversation?character=elora');
    } finally {
      talk.dispose();
      vi.unstubAllGlobals();
    }
  });
  it('runs the game’s commands and tells the game what happened, on the entity it named', () => {
    const { socket, events, talk } = setup();
    talk.handle({ entity: 7, action: 'start', character: 'elora', text: '' });
    expect(socket.url).toBe('ws://localhost:7900/game/talk/conversation?character=elora');
    socket.receive('session', {}, { message: 'session-1', story: 'eot-elora' });
    socket.receive('StoryState', {
      schemaVersion: 1,
      sessionId: 'session-1',
      storyId: 'eot-elora',
      revision: 1,
      currentPhase: 'gate',
      completedObjectives: [],
      playerState: {},
      transitionCause: 'join',
    });
    talk.input('  I need medicine for Leta.  ');
    talk.handle({
      entity: 7,
      action: 'ask',
      character: 'elora',
      text: 'I need medicine for Leta.',
    });
    expect(JSON.parse(socket.sent[0]) as unknown).toEqual({
      type: 'TextIn',
      message: 'I need medicine for Leta.',
    });
    talk.handle({ entity: 7, action: 'end', character: 'elora', text: '' });
    expect(events.every((e) => e.entity === 7)).toBe(true);
    expect(events.map((e) => `${e.kind}:${e.kind === 'story' ? 'snapshot' : e.text}`)).toEqual([
      'status:connecting',
      'status:ready',
      'story:snapshot',
      'input:I need medicine for Leta.',
      'status:thinking',
      'status:closed',
    ]);
    expect(JSON.parse(events[2].text)).toMatchObject({
      storyId: 'eot-elora',
      currentPhase: 'gate',
    });
    expect(events[3].text).toBe('I need medicine for Leta.');
    expect(events.at(-1)?.text).toBe('closed');
    talk.dispose();
  });
  it('says plainly when the game names a character the relay does not serve', () => {
    const { events, talk } = setup();
    talk.handle({ entity: 3, action: 'start', character: 'vaelmor', text: '' });
    expect(events).toEqual([
      { entity: 3, kind: 'error', text: 'closed: no talking character "vaelmor" (names: elora)' },
    ]);
    talk.dispose();
  });
  it('sends one game subtitle event for a streamed sentence', () => {
    let nextFrame: FrameRequestCallback | undefined;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      nextFrame = callback;
      return 1;
    });
    const { socket, events, talk, audioClock } = setup();
    try {
      talk.handle({ entity: 7, action: 'start', character: 'elora', text: '' });
      socket.receive('session', {}, { message: 'session-1' });
      talk.handle({ entity: 7, action: 'ask', character: 'elora', text: 'Hello?' });
      socket.receive('NewResponse');
      socket.receive('TextOut', { id: 10, sentenceNum: 0, text: 'Take this.' });
      for (const done of [false, true]) {
        socket.receive('StreamChunk', {
          id: 10,
          sentenceNum: 0,
          audio: Buffer.alloc(16000).toString('base64'),
          encoding: 'pcm16',
          done,
        });
      }
      for (const time of [0.1, 0.6]) {
        audioClock.currentTime = time;
        nextFrame?.(time * 1000);
      }
      expect(
        events.filter((event) => event.kind === 'subtitle').map((event) => event.text),
      ).toEqual(['Take this.']);
    } finally {
      talk.dispose();
      vi.unstubAllGlobals();
    }
  });
  it('turns recorded audio into 16 kHz PCM16', () => {
    const tone = new Float32Array(48000).map((_, i) => Math.sin(i / 10));
    const pcm = toPcm16([tone.subarray(0, 20000), tone.subarray(20000)], 48000, 48000);
    expect(pcm.length).toBe(16000 * 2);
    const samples = new Int16Array(pcm.buffer);
    // every third sample of the 48 kHz tone, scaled to 16 bits
    expect(samples[3]).toBe(Math.trunc(Math.sin(0.9) * 0x7fff));
  });
});
