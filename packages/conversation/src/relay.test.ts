import { once } from 'node:events';
import { deflateRawSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  createConversationRelay,
  createRelayHandlers,
  faceFor,
  provisionStory,
  storyNames,
  transcribeParlay,
  type RelayOptions,
} from './relay';
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});
function options(url: string): RelayOptions {
  return {
    convorcherUrl: url,
    convorcherKey: 'server-secret',
    parlayUrl: url,
    parlayKey: 'transcriber-secret',
    origins: ['http://game.local'],
    characters: { steward: { character: 'blackthorn-steward', story: 'blackthorn-steward' } },
  };
}
/**
 * msgpack of a value, as the conversation service sends a reply's pieces (test helper).
 *
 * @param v The value.
 * @returns Its bytes.
 */
function mp(v: unknown): Buffer {
  if (v === null) return Buffer.from([0xc0]);
  if (typeof v === 'boolean') return Buffer.from([v ? 0xc3 : 0xc2]);
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0x7f) return Buffer.from([v]);
  if (typeof v === 'number') {
    const b = Buffer.alloc(9);
    b[0] = 0xcb;
    b.writeDoubleBE(v, 1);
    return b;
  }
  if (typeof v === 'string') {
    const s = Buffer.from(v, 'utf8');
    return Buffer.concat([
      s.length < 32 ? Buffer.from([0xa0 | s.length]) : Buffer.from([0xd9, s.length]),
      s,
    ]);
  }
  if (v instanceof Uint8Array) {
    const head = Buffer.alloc(5);
    head[0] = 0xc6;
    head.writeUInt32BE(v.length, 1);
    return Buffer.concat([head, Buffer.from(v)]);
  }
  if (Array.isArray(v)) {
    const head =
      v.length < 16
        ? Buffer.from([0x90 | v.length])
        : Buffer.from([0xdc, v.length >> 8, v.length & 0xff]);
    return Buffer.concat([head, ...v.map(mp)]);
  }
  const entries = Object.entries(v as Record<string, unknown>);
  return Buffer.concat([
    Buffer.from([0x80 | entries.length]),
    ...entries.flatMap(([k, x]) => [mp(k), mp(x)]),
  ]);
}
it('forwards complete mono PCM16 utterances and cancels pending transcription', async () => {
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const config = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  const received = new Promise<unknown>((resolve) =>
    upstream.once('connection', (peer) => {
      peer.once('message', (raw) => {
        resolve(JSON.parse((raw as Buffer).toString()) as unknown);
        peer.send(
          JSON.stringify({ text: 'Transcription: starting', provider: '', duration_ms: 0 }),
        );
        peer.send(JSON.stringify({ text: 'Where were you?', provider: 'test' }));
      });
    }),
  );
  expect(
    await transcribeParlay(config, new Uint8Array([0, 0, 1, 0]), new AbortController().signal),
  ).toBe('Where were you?');
  expect(await received).toEqual({
    api_key: 'transcriber-secret',
    audio: 'AAABAA==',
    sample_rate: 16000,
    channels: 1,
  });
  const controller = new AbortController();
  const pending = transcribeParlay(config, new Uint8Array(32), controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow('Cancelled');
});
it('isolates credentials, rejects other origins and closes active websocket peers', async () => {
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const config = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  let query: URLSearchParams | undefined;
  upstream.on('connection', (peer, request) => {
    query = new URL(request.url!, 'http://localhost').searchParams;
    peer.send(JSON.stringify({ type: 'session', message: 'session-1' }));
    peer.on('message', () => {
      peer.send(
        JSON.stringify({ type: 'Error', message: 'server-secret', data: { key: 'server-secret' } }),
      );
    });
  });
  const relay = createConversationRelay(config);
  cleanup.push(() => relay.close());
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = `http://127.0.0.1:${String((relay.address() as AddressInfo).port)}`;
  expect(
    (
      await fetch(`${url}/transcribe`, {
        method: 'POST',
        headers: { Origin: 'http://evil.local' },
        body: 'x',
      })
    ).status,
  ).toBe(403);
  const client = new WebSocket(`${url.replace('http', 'ws')}/conversation?character=steward`, {
    origin: 'http://game.local',
  });
  cleanup.push(() => {
    client.terminate();
  });
  const [hello] = (await once(client, 'message')) as [Buffer];
  // the relay names the story the session runs, for the page's story-snapshot check
  expect(JSON.parse(hello.toString()) as unknown).toEqual({
    type: 'session',
    message: 'session-1',
    story: 'blackthorn-steward',
  });
  expect(query?.get('api_key')).toBe('server-secret');
  const error = once(client, 'message');
  client.send(JSON.stringify({ type: 'TextIn', message: 'Question' }));
  const [raw] = (await error) as [Buffer];
  expect(raw.toString()).not.toContain('server-secret');
  const closed = once(client, 'close');
  relay.close();
  await closed;
});
it('asks for the reply in pieces and hands each piece on with its sound as PCM16', async () => {
  // the voice in pieces as it is made, each with its own lip-sync frames (Convorcher mode=bsstream, StreamChunk); a
  // piece's sound may come deflated, as a whole sentence's may; a sentence's last piece often has no sound at all
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const config = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  const pcm = Buffer.alloc(3200);
  for (let i = 0; i < 1600; i++) pcm.writeInt16LE(i % 7 === 0 ? 1200 : 0, i * 2);
  let query: URLSearchParams | undefined;
  upstream.on('connection', (peer, request) => {
    query = new URL(request.url!, 'http://localhost').searchParams;
    peer.send(JSON.stringify({ type: 'session', message: 'session-1' }));
    peer.on('message', () => {
      const frames = [{ timeCode: 0.4, blendshapeWeights: new Array<number>(52).fill(0.1) }];
      // as the service sends them: binary msgpack, the sound as bytes; and, as text, a piece with deflated sound
      peer.send(mp({ type: 'StreamChunk', data: { id: 3, sentenceNum: 0, audio: pcm, frames } }), {
        binary: true,
      });
      peer.send(
        JSON.stringify({
          type: 'StreamChunk',
          data: { id: 3, sentenceNum: 0, audio: deflateRawSync(pcm).toString('base64'), frames },
        }),
      );
      peer.send(
        mp({
          type: 'StreamChunk',
          data: { id: 3, sentenceNum: 0, audio: new Uint8Array(0), done: true },
        }),
        {
          binary: true,
        },
      );
    });
  });
  const relay = createConversationRelay(config);
  cleanup.push(() => relay.close());
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = `ws://127.0.0.1:${String((relay.address() as AddressInfo).port)}`;
  const client = new WebSocket(`${url}/conversation?character=steward`, {
    origin: 'http://game.local',
  });
  cleanup.push(() => {
    client.terminate();
  });
  await once(client, 'message');
  expect(query?.get('mode')).toBe('bsstream');
  expect(query?.get('fast_sentences')).toBe('0');
  const got: Record<string, unknown>[] = [];
  const both = new Promise<void>((resolve) => {
    client.on('message', (raw: Buffer) => {
      got.push(JSON.parse(raw.toString()) as Record<string, unknown>);
      if (got.length === 3) resolve();
    });
  });
  client.send(JSON.stringify({ type: 'TextIn', message: 'Hello' }));
  await both;
  const [binary, text, last] = got.map((m) => m.data as Record<string, unknown>);
  for (const piece of [binary, text]) {
    expect(piece.encoding).toBe('pcm16');
    expect(Buffer.from(piece.audio as string, 'base64').equals(pcm)).toBe(true);
    expect((piece.frames as { timeCode: number }[])[0].timeCode).toBe(0.4);
  }
  expect(last).toMatchObject({ audio: '', encoding: 'pcm16', done: true });
});
it("asks for a character's own lip-sync model when one is named, and only then", async () => {
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const base = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  const config: RelayOptions = {
    ...base,
    characters: {
      steward: base.characters.steward,
      host: { character: 'gameable-tala-game', story: 'tala-me-this', a2f: 'isaac-gnm' },
    },
  };
  const queries: URLSearchParams[] = [];
  upstream.on('connection', (peer, request) => {
    queries.push(new URL(request.url!, 'http://localhost').searchParams);
    peer.send(JSON.stringify({ type: 'session', message: 'session-1' }));
  });
  const relay = createConversationRelay(config);
  cleanup.push(() => relay.close());
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = `ws://127.0.0.1:${String((relay.address() as AddressInfo).port)}`;
  for (const id of ['host', 'steward']) {
    const client = new WebSocket(`${url}/conversation?character=${id}`, {
      origin: 'http://game.local',
    });
    cleanup.push(() => {
      client.terminate();
    });
    await once(client, 'message');
  }
  expect(queries[0].get('character')).toBe('gameable-tala-game');
  expect(queries[0].get('a2f')).toBe('isaac-gnm');
  expect(queries[1].get('character')).toBe('blackthorn-steward');
  expect(queries[1].has('a2f')).toBe(false);
  expect(() =>
    createConversationRelay({
      ...base,
      characters: { bad: { character: 'x', story: 'y', a2f: 'isaac-gnm&api_key=stolen' } },
    }),
  ).toThrow('Invalid lip-sync model');
});
it('opens the plain brain when a character names no story (the persona and voice as the studio holds them)', async () => {
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const base = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  const config: RelayOptions = {
    ...base,
    characters: {
      steward: base.characters.steward,
      vesper: { character: 'gameable-lane', a2f: 'isaac-gnm' },
      blank: { character: 'gameable-lane', story: '' },
    },
  };
  const queries: URLSearchParams[] = [];
  upstream.on('connection', (peer, request) => {
    queries.push(new URL(request.url!, 'http://localhost').searchParams);
    peer.send(JSON.stringify({ type: 'session', message: 'session-1' }));
  });
  const relay = createConversationRelay(config);
  cleanup.push(() => relay.close());
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = `ws://127.0.0.1:${String((relay.address() as AddressInfo).port)}`;
  for (const id of ['vesper', 'blank', 'steward']) {
    const client = new WebSocket(`${url}/conversation?character=${id}`, {
      origin: 'http://game.local',
    });
    cleanup.push(() => {
      client.terminate();
    });
    await once(client, 'message');
  }
  expect(queries[0].get('character')).toBe('gameable-lane');
  expect(queries[0].has('story')).toBe(false);
  expect(queries[1].has('story')).toBe(false);
  expect(queries[2].get('story')).toBe('blackthorn-steward');
});

it('forwards a question, a line said word for word and an interrupt, and nothing else', async () => {
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const config = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  const got: unknown[] = [];
  upstream.on('connection', (peer) => {
    peer.send(JSON.stringify({ type: 'session', message: 'session-1' }));
    peer.on('message', (raw) => {
      got.push(JSON.parse((raw as Buffer).toString()) as unknown);
    });
  });
  const relay = createConversationRelay(config);
  cleanup.push(() => relay.close());
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const url = `ws://127.0.0.1:${String((relay.address() as AddressInfo).port)}`;
  const client = new WebSocket(`${url}/conversation?character=steward`, {
    origin: 'http://game.local',
  });
  cleanup.push(() => {
    client.terminate();
  });
  await once(client, 'message');
  client.send(JSON.stringify({ type: 'TextIn', message: 'Where were you?' }));
  client.send(JSON.stringify({ type: 'Interrupt', message: 'ignored' }));
  client.send(JSON.stringify({ type: 'TextOut', message: 'You may go.' }));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(got).toEqual([
    { type: 'TextIn', message: 'Where were you?' },
    { type: 'Interrupt' },
    { type: 'TextOut', message: 'You may go.' },
  ]);
  const closed = once(client, 'close');
  client.send(JSON.stringify({ type: 'DEBUG', message: 'dump' }));
  await closed;
  expect(got).toHaveLength(3);
});
it('passes on a request or an upgrade whose URL does not parse, instead of throwing in the server', () => {
  const relay = createRelayHandlers(options('ws://127.0.0.1:9'), { prefix: '/game/talk' });
  cleanup.push(() => {
    relay.close();
  });
  const req = {
    url: '//[',
    headers: { origin: 'http://game.local' },
  } as unknown as IncomingMessage;
  expect(relay.upgrade(req, {} as Duplex, Buffer.alloc(0))).toBe(false);
  expect(relay.request(req, {} as ServerResponse)).toBe(false);
});
it('mounts under a prefix on a server it shares, and leaves other upgrades alone', async () => {
  const upstream = new WebSocketServer({ port: 0 });
  cleanup.push(() => {
    for (const peer of upstream.clients) peer.terminate();
    upstream.close();
  });
  await once(upstream, 'listening');
  const config = options(`ws://127.0.0.1:${String((upstream.address() as AddressInfo).port)}`);
  upstream.on('connection', (peer) => {
    peer.send(JSON.stringify({ type: 'session', message: 's' }));
  });
  const relay = createRelayHandlers(config, {
    prefix: '/game/talk',
    allowOrigin: (origin) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin),
  });
  const others: string[] = [];
  const server = createServer((req, res) => {
    if (!relay.request(req, res)) res.writeHead(404).end('not the relay');
  });
  server.on('upgrade', (req, socket, head) => {
    if (!relay.upgrade(req, socket, head)) {
      others.push(req.url ?? '');
      socket.destroy();
    }
  });
  cleanup.push(() => {
    relay.close();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = String((server.address() as AddressInfo).port);
  expect((await fetch(`http://127.0.0.1:${port}/elsewhere`)).status).toBe(404);
  expect(
    (
      await fetch(`http://127.0.0.1:${port}/game/talk/transcribe`, {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:7900' },
      })
    ).status,
  ).toBe(204);
  const client = new WebSocket(`ws://127.0.0.1:${port}/game/talk/conversation?character=steward`, {
    origin: 'http://localhost:7900',
  });
  cleanup.push(() => {
    client.terminate();
  });
  const [hello] = (await once(client, 'message')) as [Buffer];
  expect(JSON.parse(hello.toString())).toEqual({
    type: 'session',
    message: 's',
    story: 'blackthorn-steward',
  });
  const hmr = new WebSocket(`ws://127.0.0.1:${port}/game/`, { origin: 'http://localhost:7900' });
  // a socket that is not the relay's is the other handler's: here it is destroyed, which ws reports as an error
  await new Promise<void>((resolve) => {
    hmr.on('error', () => undefined);
    hmr.on('close', () => {
      resolve();
    });
  });
  expect(others).toEqual(['/game/']);
});
it('reads the story and character names a story file declares', () => {
  expect(
    storyNames(
      "spec_version: '1.0'\nstory:\n  id: eot-elora # the slug\n  title: 'Elora'\n  character:\n    name: 'elora'\n    voice_id: abc\nphases:\n  gate:\n    id: not-this\n",
    ),
  ).toEqual({ story: 'eot-elora', character: 'elora' });
  expect(() => storyNames('story:\n  title: x\n')).toThrow('story.id');
});
it('uploads a story and says plainly when the service refuses it', async () => {
  const yaml = 'story:\n  id: eot-elora\n  character:\n    name: elora\n';
  const seen: { url: string; key: string | null; body: string }[] = [];
  const ok = ((url: URL, init: RequestInit) => {
    seen.push({
      url: String(url),
      key: new Headers(init.headers).get('X-API-Key'),
      body: init.body as string,
    });
    return Promise.resolve(
      new Response(JSON.stringify({ id: 'eot-elora', version: 3 }), { status: 200 }),
    );
  }) as unknown as typeof fetch;
  const services = {
    convorcherUrl: 'https://talk.example',
    convorcherKey: 'aos_k',
    parlayUrl: '',
    parlayKey: '',
  };
  expect(await provisionStory(services, yaml, ok)).toEqual({
    story: 'eot-elora',
    character: 'elora',
    detail: { id: 'eot-elora', version: 3 },
  });
  expect(seen).toEqual([
    { url: 'https://talk.example/api/stories/import', key: 'aos_k', body: yaml },
  ]);
  const refused = (() =>
    Promise.resolve(
      new Response('phase gate: unknown objective type', { status: 422 }),
    )) as unknown as typeof fetch;
  await expect(provisionStory(services, yaml, refused)).rejects.toThrow(
    'refused story eot-elora (HTTP 422): phase gate: unknown objective type',
  );
});

it("reads a character's gender, and picks Myra's face for women and Isaac's for men", () => {
  expect(storyNames('story:\n  id: s\n  character:\n    name: n\n    gender: male\n')).toEqual({
    story: 's',
    character: 'n',
    gender: 'male',
  });
  expect(storyNames('story:\n  id: s\n  character:\n    name: n\n    gender: other\n')).toEqual({
    story: 's',
    character: 'n',
  });
  expect(faceFor('female')).toBe('myra');
  expect(faceFor('male')).toBe('isaac');
  expect(faceFor('male', { male: 'isaac-gnm' })).toBe('isaac-gnm');
  expect(faceFor(undefined)).toBeUndefined();
});
