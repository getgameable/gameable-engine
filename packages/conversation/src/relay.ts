import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { inflateRawSync } from 'node:zlib';
import { WebSocket, WebSocketServer } from 'ws';
import { record } from './protocol';
import type { RelayServices } from './services';

export {
  GAMEABLE_CONVERSATION_URL,
  GAMEABLE_TRANSCRIPTION_URL,
  servicesFromEnv,
  type RelayServices,
  type ServiceEnv,
} from './services';

/**
 * Server-only credentials and explicit service/character allow-lists. The
 * services usually come from {@link servicesFromEnv}.
 */
export interface RelayOptions extends RelayServices {
  /** Allowed browser origins; never wildcard this credential-bearing relay. */
  origins: readonly string[];
  /**
   * Game id to upstream character and story. Without a `story` the session is the plain brain, as the studio's own
   * chat opens it (its persona and voice): a story the service does not hold makes the brain answer as a generic
   * assistant. `a2f` names the lip-sync model the service animates this character's face with (`isaac-gnm`: the
   * head model's own 383 expression codes per frame, which `createSpeechPlayer` plays given `gnmVoice`); without it
   * the service sends ARKit-52 weights.
   */
  characters: Readonly<Record<string, { character: string; story?: string; a2f?: string }>>;
}
/** A lip-sync model name as the service takes it: letters, digits, `.`, `_` and `-`. */
const A2F_MODEL = /^[A-Za-z0-9._-]{1,64}$/;
/**
 * Normalize Convorcher's legacy raw-or-deflate payload with a bounded inflate.
 *
 * @param encoded Base64 audio.
 * @returns Little-endian mono PCM16.
 */
export function decodeConvorcherAudio(encoded: string): Buffer {
  if (encoded.length > 1_280_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))
    throw new Error('Invalid audio');
  const bytes = Buffer.from(encoded, 'base64');
  let pcm = bytes;
  try {
    const inflated = inflateRawSync(bytes, { maxOutputLength: 960000 });
    if (inflated.length > bytes.length + 64) pcm = inflated;
  } catch (error) {
    // Legacy service sends incompressible PCM unmarked. Size-limit errors are
    // never a reason to play compressed bytes as raw samples.
    if (record(error).code === 'ERR_BUFFER_TOO_LARGE')
      throw new Error('Audio exceeds limit', { cause: error });
  }
  if (pcm.length > 960000 || pcm.length % 2 !== 0) throw new Error('Invalid PCM length');
  return pcm;
}
/**
 * Transcribe one complete bounded utterance; credentials never leave this entry point.
 *
 * @param options Service configuration.
 * @param pcm Raw mono PCM16 at 16 kHz.
 * @param signal Abort when the browser disconnects or interrupts.
 * @returns Transcript text.
 */
export function transcribeParlay(
  options: RelayOptions,
  pcm: Uint8Array,
  signal: AbortSignal,
): Promise<string> {
  if (pcm.length < 2 || pcm.length > 960000 || pcm.length % 2 !== 0)
    return Promise.reject(new Error('Invalid utterance'));
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Cancelled'));
      return;
    }
    const ws = new WebSocket(options.parlayUrl, { maxPayload: 65536, handshakeTimeout: 10000 });
    let done = false;
    const finish = (error?: Error, text = ''): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      ws.close();
      if (error !== undefined) reject(error);
      else resolve(text);
    };
    const abort = (): void => {
      finish(new Error('Cancelled'));
    };
    const timer = setTimeout(() => {
      finish(new Error('Transcription timed out'));
    }, 40000);
    signal.addEventListener('abort', abort, { once: true });
    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          api_key: options.parlayKey,
          audio: Buffer.from(pcm).toString('base64'),
          sample_rate: 16000,
          channels: 1,
        }),
      );
    });
    ws.on('message', (raw) => {
      try {
        const msg = record(
          JSON.parse(
            (Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw as ArrayBuffer)).toString(
              'utf8',
            ),
          ),
        );
        if (msg.error !== undefined) finish(new Error('Transcription service error'));
        else if (
          typeof msg.text === 'string' &&
          typeof msg.provider === 'string' &&
          msg.provider.trim() !== ''
        )
          finish(undefined, msg.text.slice(0, 4096));
      } catch {
        finish(new Error('Invalid transcription response'));
      }
    });
    ws.on('error', () => {
      finish(new Error('Transcription connection failed'));
    });
    ws.on('close', () => {
      finish(new Error('Transcription connection closed'));
    });
  });
}
/** How deep a message from the conversation service may nest. */
const MSGPACK_DEPTH = 32;
/**
 * One msgpack value. The conversation service sends a reply's pieces (`StreamChunk`, its streamed mode) as binary
 * msgpack: `{ type, data: { id, sentenceNum, audio (bytes), frames, done } }`. Maps, arrays, strings, bytes,
 * integers, floats, booleans and nil; anything else, or bytes left over, throws.
 *
 * @param bytes The message as it came.
 * @returns The value, bytes as Uint8Array.
 */
function unpackMsgpack(bytes: Uint8Array): unknown {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const need = (n: number): void => {
    if (n < 0 || at + n > bytes.length) throw new Error('Invalid msgpack: truncated');
  };
  const text = (n: number): string => {
    need(n);
    const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(at, at + n));
    at += n;
    return s;
  };
  const read = (depth: number): unknown => {
    if (depth > MSGPACK_DEPTH) throw new Error('Invalid msgpack: too deep');
    need(1);
    const b = bytes[at++];
    const many = (n: number, pairs: boolean): unknown => {
      if (pairs) {
        const out: Record<string, unknown> = {};
        for (let i = 0; i < n; i++) {
          const key = read(depth + 1);
          out[String(key)] = read(depth + 1);
        }
        return out;
      }
      const out: unknown[] = [];
      for (let i = 0; i < n; i++) out.push(read(depth + 1));
      return out;
    };
    const len = (size: 1 | 2 | 4): number => {
      need(size);
      const n =
        size === 1 ? view.getUint8(at) : size === 2 ? view.getUint16(at) : view.getUint32(at);
      at += size;
      return n;
    };
    if (b <= 0x7f) return b;
    if (b >= 0xe0) return b - 0x100;
    if (b >= 0x80 && b <= 0x8f) return many(b & 0x0f, true);
    if (b >= 0x90 && b <= 0x9f) return many(b & 0x0f, false);
    if (b >= 0xa0 && b <= 0xbf) return text(b & 0x1f);
    switch (b) {
      case 0xc0:
        return null;
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xc4:
      case 0xc5:
      case 0xc6: {
        const n = len(b === 0xc4 ? 1 : b === 0xc5 ? 2 : 4);
        need(n);
        const out = bytes.slice(at, at + n);
        at += n;
        return out;
      }
      case 0xd9:
        return text(len(1));
      case 0xda:
        return text(len(2));
      case 0xdb:
        return text(len(4));
      case 0xdc:
        return many(len(2), false);
      case 0xdd:
        return many(len(4), false);
      case 0xde:
        return many(len(2), true);
      case 0xdf:
        return many(len(4), true);
    }
    const fixed: Partial<Record<number, [number, (o: number) => number]>> = {
      0xca: [4, (o) => view.getFloat32(o)],
      0xcb: [8, (o) => view.getFloat64(o)],
      0xcc: [1, (o) => view.getUint8(o)],
      0xcd: [2, (o) => view.getUint16(o)],
      0xce: [4, (o) => view.getUint32(o)],
      0xcf: [8, (o) => Number(view.getBigUint64(o))],
      0xd0: [1, (o) => view.getInt8(o)],
      0xd1: [2, (o) => view.getInt16(o)],
      0xd2: [4, (o) => view.getInt32(o)],
      0xd3: [8, (o) => Number(view.getBigInt64(o))],
    };
    const f = fixed[b];
    if (f === undefined) throw new Error(`Invalid msgpack: type 0x${b.toString(16)} not taken`);
    need(f[0]);
    const value = f[1](at);
    at += f[0];
    return value;
  };
  const value = read(0);
  if (at !== bytes.length) throw new Error('Invalid msgpack: bytes left over');
  return value;
}
/** What a browser may send up a conversation socket; anything else closes it. */
const CLIENT_MESSAGES = new Set(['TextIn', 'TextOut', 'Interrupt']);

/** The relay's two halves, for a server the caller already has (a Vite dev server, an Express app). */
export interface RelayHandlers {
  /**
   * Answer `POST <prefix>/transcribe` (and its CORS preflight).
   *
   * @returns False when the request is not the relay's, for the next handler.
   */
  request(req: IncomingMessage, res: ServerResponse): boolean;
  /**
   * Take a `<prefix>/conversation` websocket upgrade.
   *
   * @returns False when the upgrade is not the relay's; the socket is left alone (Vite's own HMR socket shares the server).
   */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  /** Close every open conversation. */
  close(): void;
}

/** Where the handlers listen, and who may call them. */
export interface RelayMount {
  /** Path prefix, e.g. `/talk` (no trailing slash). Default: none, `/transcribe` and `/conversation`. */
  prefix?: string;
  /**
   * Who may call, by the request's `Origin`. Default: `options.origins`. A dev server passes a test that accepts its
   * own loopback pages, which reach it under more than one host and port (a proxy in front of it).
   */
  allowOrigin?: (origin: string) => boolean;
}

/**
 * The relay's handlers, to mount on a server the caller owns. {@link createConversationRelay} is the same pair on a
 * server of its own.
 *
 * @param options Server-only keys, upstream addresses, allowed origins and characters.
 * @param mount The path prefix and an origin test.
 * @returns The request and upgrade handlers.
 * @example
 * ```ts
 * import { createServer } from 'node:http';
 * import { createRelayHandlers, servicesFromEnv } from 'gameable/conversation/relay';
 *
 * const services = servicesFromEnv(process.env);
 * if (services) {
 *   const relay = createRelayHandlers(
 *     { ...services, origins: ['http://localhost:5173'], characters: { guide: { character: 'guide', story: 'guide' } } },
 *     { prefix: '/talk' },
 *   );
 *   const server = createServer((req, res) => {
 *     if (!relay.request(req, res)) res.writeHead(404).end();
 *   });
 *   server.on('upgrade', (req, socket, head) => {
 *     if (!relay.upgrade(req, socket, head)) socket.destroy();
 *   });
 * }
 * ```
 */
export function createRelayHandlers(options: RelayOptions, mount: RelayMount = {}): RelayHandlers {
  for (const [id, config] of Object.entries(options.characters))
    if (config.a2f !== undefined && !A2F_MODEL.test(config.a2f))
      throw new Error(`Invalid lip-sync model for ${id}`);
  const prefix = (mount.prefix ?? '').replace(/\/+$/, '');
  const test = mount.allowOrigin ?? ((origin: string) => options.origins.includes(origin));
  const allowed = (origin: string | undefined): boolean => origin !== undefined && test(origin);
  /** A request's URL, or null when it does not parse (`//[`): never the relay's, and never a throw in a listener. */
  const urlOf = (req: IncomingMessage): URL | null => {
    try {
      return new URL(req.url ?? '/', 'http://localhost');
    } catch {
      return null;
    }
  };
  const pathOf = (req: IncomingMessage): string | undefined => urlOf(req)?.pathname;
  let transcriptionCount = 0;
  const request = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (pathOf(req) !== `${prefix}/transcribe`) return false;
    const origin = req.headers.origin;
    if (!allowed(origin)) {
      res.writeHead(403).end();
      return true;
    }
    res.setHeader('Access-Control-Allow-Origin', origin ?? '');
    res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.writeHead(204).end();
      return true;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return true;
    }
    if (transcriptionCount >= 2) {
      res.writeHead(429).end();
      return true;
    }
    transcriptionCount++;
    let finished = false;
    const release = (): void => {
      if (!finished) {
        finished = true;
        transcriptionCount--;
      }
    };
    const controller = new AbortController();
    res.on('close', () => {
      controller.abort();
      release();
    });
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (data: Buffer) => {
      size += data.length;
      if (size > 960000) {
        res.writeHead(413).end();
        req.destroy();
        release();
        return;
      }
      chunks.push(data);
    });
    req.on('error', () => {
      controller.abort();
      release();
    });
    req.on('end', () => {
      if (size > 960000 || controller.signal.aborted) return;
      void transcribeParlay(options, Buffer.concat(chunks), controller.signal)
        .then((text) => {
          if (!res.destroyed) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ text }));
          }
        })
        .catch(() => {
          if (!res.destroyed) res.writeHead(502).end('{"error":"Transcription unavailable"}');
        })
        .finally(release);
    });
    return true;
  };
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  const peers = new Set<WebSocket>();
  const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): boolean => {
    const url = urlOf(req);
    if (url === null || url.pathname !== `${prefix}/conversation`) return false;
    const id = url.searchParams.get('character') ?? '';
    const config = Object.hasOwn(options.characters, id) ? options.characters[id] : undefined;
    const session = url.searchParams.get('session_id');
    if (
      !allowed(req.headers.origin) ||
      config === undefined ||
      peers.size >= 8 ||
      (session !== null && !/^[a-zA-Z0-9-]{1,128}$/.test(session))
    ) {
      socket.destroy();
      return true;
    }
    wss.handleUpgrade(req, socket, head, (client) => {
      const upstreamUrl = new URL('/ws', options.convorcherUrl);
      upstreamUrl.searchParams.set('api_key', options.convorcherKey);
      upstreamUrl.searchParams.set('character', config.character);
      // The session as the studio's own chat opens it (the companion's `convorcher.ws_url`): the
      // service's own action clips with a reply (`gesture_gen`), a motion still being made sent after its
      // sentence (`gesture_gen_async`), and one speech model for the whole reply (`fast_sentences=0`: on a
      // cloned voice the fast first sentence sounds like another person). A character with a story keeps the
      // storyteller too (the engine's own story games).
      const story = config.story !== undefined && config.story !== '';
      if (story) upstreamUrl.searchParams.set('story', config.story as string);
      upstreamUrl.searchParams.set(
        'features',
        story ? 'storyteller,ttsaf,gesture_gen,gesture_gen_async' : 'gesture_gen,gesture_gen_async',
      );
      // The reply in pieces as it is made (`bsstream`): each piece of a sentence's voice with its own lip-sync frames as
      // soon as they are made (`StreamChunk`), where a whole sentence waited for all its frames (`AudioAnimation`); the
      // page starts a sentence once PIECE_LEAD_S of it is in hand (conversation.ts), as the studio's chat does.
      upstreamUrl.searchParams.set('mode', 'bsstream');
      upstreamUrl.searchParams.set('transmission', 'json');
      upstreamUrl.searchParams.set('fast_sentences', '0');
      if (config.a2f !== undefined) upstreamUrl.searchParams.set('a2f', config.a2f);
      if (session !== null) upstreamUrl.searchParams.set('session_id', session);
      const upstream = new WebSocket(upstreamUrl, {
        maxPayload: 4_000_000,
        handshakeTimeout: 10000,
      });
      peers.add(client);
      peers.add(upstream);
      const close = (): void => {
        client.close();
        upstream.close();
        peers.delete(client);
        peers.delete(upstream);
      };
      client.on('error', close);
      upstream.on('error', close);
      client.on('close', close);
      upstream.on('close', close);
      client.on('message', (raw) => {
        try {
          const msg = record(
            JSON.parse(
              (Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw as ArrayBuffer)).toString(
                'utf8',
              ),
            ),
          );
          const type = typeof msg.type === 'string' ? msg.type : '';
          // A question, a line said word for word, or "stop talking": nothing else reaches the service.
          const text = type === 'Interrupt' ? '' : msg.message;
          if (
            !CLIENT_MESSAGES.has(type) ||
            typeof text !== 'string' ||
            text.length > 4096 ||
            upstream.readyState !== WebSocket.OPEN ||
            upstream.bufferedAmount > 8192
          ) {
            close();
            return;
          }
          upstream.send(JSON.stringify(type === 'Interrupt' ? { type } : { type, message: text }));
        } catch {
          close();
        }
      });
      upstream.on('message', (raw, isBinary) => {
        try {
          const bytes = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw as ArrayBuffer);
          // a reply's pieces come binary (msgpack); every other message is text: both go to the page as text
          const msg = record(isBinary ? unpackMsgpack(bytes) : JSON.parse(bytes.toString('utf8')));
          if (
            msg.type === 'AudioOut' ||
            msg.type === 'AudioAnimation' ||
            msg.type === 'StreamChunk'
          ) {
            const data = record(msg.data);
            // (a sentence's last piece often carries no sound, only its `done`)
            const audio =
              data.audio instanceof Uint8Array
                ? Buffer.from(data.audio).toString('base64')
                : typeof data.audio === 'string'
                  ? data.audio
                  : '';
            const pcm =
              msg.type === 'StreamChunk' && audio === ''
                ? Buffer.alloc(0)
                : decodeConvorcherAudio(audio);
            msg.data = { ...data, audio: pcm.toString('base64'), encoding: 'pcm16' };
          }
          // The page names the character, the relay the story: the hello says which, for the story snapshots' check.
          if (msg.type === 'session') msg.story = config.story;
          // Error details may contain an upstream URL with credentials.
          if (msg.type === 'Error') msg.message = 'Conversation service error';
          if (msg.type === 'Error') msg.data = {};
          if (client.readyState !== WebSocket.OPEN || client.bufferedAmount > 4_000_000) {
            close();
            return;
          }
          client.send(JSON.stringify(msg));
        } catch {
          close();
        }
      });
    });
    return true;
  };
  return {
    request,
    upgrade,
    close() {
      for (const peer of peers) peer.terminate();
      peers.clear();
      wss.close();
    },
  };
}

/**
 * Create an internal desktop relay. Caller binds it to loopback and owns shutdown.
 *
 * @param options Server-only keys, upstream addresses and allowed origins.
 * @returns An unbound Node HTTP server; close() also tears down WebSockets.
 * @example
 * ```ts
 * import { createConversationRelay } from 'gameable/conversation/relay';
 * const server = createConversationRelay(options);
 * server.listen(8787, '127.0.0.1');
 * ```
 */
export function createConversationRelay(options: RelayOptions): Server {
  const relay = createRelayHandlers(options);
  const server = createServer((req, res) => {
    if (relay.request(req, res)) return;
    if (!options.origins.includes(req.headers.origin ?? '')) res.writeHead(403).end();
    else res.writeHead(404).end();
  });
  server.requestTimeout = 45000;
  server.on('upgrade', (req, socket, head) => {
    if (!relay.upgrade(req, socket, head)) socket.destroy();
  });
  const closeServer = server.close.bind(server);
  server.close = (callback) => {
    relay.close();
    return closeServer(callback);
  };
  return server;
}

/** The names a story file declares, and the character's gender when it says (`story.character.gender`). */
export interface StoryNames {
  readonly story: string;
  readonly character: string;
  /** `female` or `male`: picks the default face (see {@link DEFAULT_FACES}). Convorcher itself ignores the key. */
  readonly gender?: 'female' | 'male';
}

/**
 * The lip-sync models a character without a face model of its own is animated with: `myra` for women, `isaac` for
 * men. Both answer ARKit-52 weights, which any studio head plays. Without one the service sends audio only and the face
 * rests.
 *
 * @example
 * ```ts
 * import { DEFAULT_FACES, faceFor } from 'gameable/conversation/relay';
 *
 * faceFor('female'); // 'myra'
 * faceFor(undefined, { male: 'isaac-gnm' }); // undefined: nothing to go on
 * console.log(DEFAULT_FACES.male); // 'isaac'
 * ```
 */
export const DEFAULT_FACES = { female: 'myra', male: 'isaac' } as const;

/**
 * The default lip-sync model for a character's gender.
 *
 * @param gender The story's `story.character.gender`.
 * @param faces Other models to use than {@link DEFAULT_FACES}.
 * @param faces.female The model for women.
 * @param faces.male The model for men.
 * @returns The model to ask for, or undefined when the gender is not known.
 * @example
 * ```ts
 * import { faceFor } from 'gameable/conversation/relay';
 * faceFor('male'); // 'isaac'
 * ```
 */
export function faceFor(
  gender: 'female' | 'male' | undefined,
  faces: { readonly female?: string; readonly male?: string } = {},
): string | undefined {
  if (gender === undefined) return undefined;
  return faces[gender] ?? DEFAULT_FACES[gender];
}

/** What Convorcher answered for a story it took. */
export interface ProvisionedStory extends StoryNames {
  /** The service's own answer. */
  readonly detail: Readonly<Record<string, unknown>>;
}

/**
 * Upload a story to the conversation service (`POST /api/stories/import`): its character, voice, knowledge, phases
 * and objectives. Uploading the same story id again makes a new version; a session started after it uses the new one.
 *
 * @param services The services and key, usually from {@link servicesFromEnv}.
 * @param yaml The story file's text (Convorcher's story YAML).
 * @param fetchImpl The fetch to use; the global one by default.
 * @returns The story and character names a session connects with.
 * @example
 * ```ts
 * import { readFile } from 'node:fs/promises';
 * import { provisionStory, servicesFromEnv } from 'gameable/conversation/relay';
 *
 * const services = servicesFromEnv(process.env);
 * if (services) {
 *   const { story, character } = await provisionStory(services, await readFile('stories/elora.yaml', 'utf8'));
 *   console.log(`talk to ${character} in ${story}`);
 * }
 * ```
 */
export async function provisionStory(
  services: RelayServices,
  yaml: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProvisionedStory> {
  const names = storyNames(yaml);
  const base = services.convorcherUrl.replace(/^ws/, 'http');
  const response = await fetchImpl(new URL('/api/stories/import', base), {
    method: 'POST',
    headers: { 'X-API-Key': services.convorcherKey, 'Content-Type': 'application/yaml' },
    body: yaml,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `The conversation service refused story ${names.story} (HTTP ${String(response.status)}): ${text.slice(0, 400).trim()}`,
    );
  }
  let detail: Record<string, unknown> = {};
  try {
    detail = record(JSON.parse(text));
  } catch {
    // an answer that is not JSON still means the story was taken
  }
  return { ...names, detail };
}

/**
 * The story id and character name a story file declares (`story.id`, `story.character.name`). A small reader, not a
 * YAML parser: the two keys must be plain scalars, as Convorcher's own examples write them.
 *
 * @param yaml The story file's text.
 * @returns The names; throws when either is missing.
 * @example
 * ```ts
 * import { storyNames } from 'gameable/conversation/relay';
 *
 * storyNames('story:\n  id: eot-elora\n  character:\n    name: elora\n'); // { story: 'eot-elora', character: 'elora' }
 * ```
 */
export function storyNames(yaml: string): StoryNames {
  const lines = yaml.split(/\r?\n/);
  const indentOf = (line: string): number => line.length - line.trimStart().length;
  const scalar = (line: string): string =>
    line
      .slice(line.indexOf(':') + 1)
      .replace(/\s#.*$/, '')
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2');
  let story = '';
  let character = '';
  let gender = '';
  let inStory = -1;
  let inCharacter = -1;
  for (const line of lines) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const indent = indentOf(line);
    if (inCharacter >= 0 && indent <= inCharacter) inCharacter = -1;
    if (inStory >= 0 && indent <= inStory) inStory = -1;
    const key = line.trim().split(':')[0];
    if (indent === 0) {
      if (key === 'story') inStory = 0;
      continue;
    }
    if (inStory < 0) continue;
    if (inCharacter < 0 && key === 'id' && story === '') story = scalar(line);
    else if (inCharacter < 0 && key === 'character') inCharacter = indent;
    else if (inCharacter >= 0 && key === 'name' && character === '') character = scalar(line);
    else if (inCharacter >= 0 && key === 'gender' && gender === '')
      gender = scalar(line).toLowerCase();
  }
  if (story === '' || character === '')
    throw new Error('A story file needs story.id and story.character.name');
  return {
    story,
    character,
    ...(gender === 'female' || gender === 'male' ? { gender } : {}),
  };
}
