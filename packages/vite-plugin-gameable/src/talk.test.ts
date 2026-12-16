import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';

import { mountTalk, type TalkServer } from './talk';

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

/**
 * A conversation service: story import over HTTP, sessions over a websocket.
 *
 * @returns Its address and what it was sent.
 */
async function fakeService(): Promise<{
  url: string;
  imported: string[];
  queries: URLSearchParams[];
}> {
  const imported: string[] = [];
  const queries: URLSearchParams[] = [];
  const http = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      if (req.url === '/api/stories/import' && req.headers['x-api-key'] === 'aos_test') {
        imported.push(body);
        res.end(JSON.stringify({ id: 'eot-elora', version: imported.length }));
      } else res.writeHead(401).end('no');
    });
  });
  const wss = new WebSocketServer({ server: http });
  wss.on('connection', (peer, req) => {
    queries.push(new URL(req.url ?? '/', 'http://x').searchParams);
    peer.send(JSON.stringify({ type: 'session', message: 'session-1' }));
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  cleanup.push(() => {
    for (const peer of wss.clients) peer.terminate();
    wss.close();
    http.close();
  });
  return {
    url: `http://127.0.0.1:${String((http.address() as AddressInfo).port)}`,
    imported,
    queries,
  };
}

/**
 * A Vite-like server: a middleware chain on a node server.
 *
 * @param root The project root.
 * @returns The server, its port and its log.
 */
async function viteLike(
  root: string,
): Promise<{ server: TalkServer; http: Server; port: string; logs: string[] }> {
  const stack: ((req: IncomingMessage, res: ServerResponse, next: () => void) => void)[] = [];
  const http = createServer((req, res) => {
    let i = 0;
    const next = (): void => {
      if (i < stack.length) stack[i++](req, res, next);
      else res.writeHead(200).end('<!doctype html>the page fallback');
    };
    next();
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const logs: string[] = [];
  const logger = {
    info: (m: string) => logs.push(m),
    warn: (m: string) => logs.push(m),
    error: (m: string) => logs.push(m),
  };
  cleanup.push(() => http.close());
  return {
    server: {
      config: { base: '/game/', root, mode: 'development', logger },
      middlewares: { use: (fn) => stack.push(fn) },
      httpServer: http,
    },
    http,
    port: String((http.address() as AddressInfo).port),
    logs,
  };
}

it('uploads the story, then relays a conversation under <base>talk/', async () => {
  const service = await fakeService();
  const root = mkdtempSync(join(tmpdir(), 'talk-'));
  cleanup.push(() => {
    rmSync(root, { recursive: true, force: true });
  });
  writeFileSync(
    join(root, 'elora.yaml'),
    'story:\n  id: eot-elora\n  character:\n    name: elora\n',
  );
  const vite = await viteLike(root);
  await mountTalk(
    vite.server,
    { characters: { elora: 'elora.yaml' } },
    {
      GAMEABLE_API_KEY: 'aos_test',
      GAMEABLE_CONVERSATION_URL: service.url,
    },
  );
  expect(service.imported).toHaveLength(1);
  expect(vite.logs.join('\n')).toContain(
    'elora is ready (story eot-elora, character elora, no face',
  );
  const client = new WebSocket(
    `ws://127.0.0.1:${vite.port}/game/talk/conversation?character=elora`,
    {
      origin: 'http://localhost:7900',
    },
  );
  cleanup.push(() => {
    client.terminate();
  });
  const [hello] = (await once(client, 'message')) as [Buffer];
  expect(JSON.parse(hello.toString())).toEqual({
    type: 'session',
    message: 'session-1',
    story: 'eot-elora',
  });
  expect(service.queries[0].get('api_key')).toBe('aos_test');
  expect(service.queries[0].get('story')).toBe('eot-elora');
  // the rest of the site is Vite's
  expect(await (await fetch(`http://127.0.0.1:${vite.port}/game/`)).text()).toContain(
    'page fallback',
  );
});

it('says why talking is off when there is no key, and keeps the page', async () => {
  const vite = await viteLike(tmpdir());
  await mountTalk(vite.server, { characters: { elora: 'elora.yaml' } }, {});
  const res = await fetch(`http://127.0.0.1:${vite.port}/game/talk/transcribe`, { method: 'POST' });
  expect(res.status).toBe(503);
  expect(await res.text()).toContain('GAMEABLE_API_KEY');
  expect(vite.logs.join('\n')).toContain('talking characters are off');
  expect((await fetch(`http://127.0.0.1:${vite.port}/game/`)).status).toBe(200);
});

it('finds src/<id>.story.yaml by itself, and a new one when it is added', async () => {
  const service = await fakeService();
  const root = mkdtempSync(join(tmpdir(), 'talk-'));
  cleanup.push(() => {
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src', 'elora.story.yaml'),
    'story:\n  id: eot-elora\n  character:\n    name: elora\n',
  );
  writeFileSync(join(root, 'src', 'notes.yaml'), 'not a story');
  const vite = await viteLike(root);
  const listeners: Record<string, (file: string) => void> = {};
  vite.server.watcher = {
    add: () => undefined,
    on: (event, fn) => {
      listeners[event] = fn;
    },
  };
  await mountTalk(
    vite.server,
    {},
    { GAMEABLE_API_KEY: 'aos_test', GAMEABLE_CONVERSATION_URL: service.url },
  );
  expect(service.imported).toHaveLength(1);
  expect(vite.logs.join('\n')).toContain('elora is ready');
  const kian = join(root, 'src', 'kian.story.yaml');
  writeFileSync(kian, 'story:\n  id: eot-kian\n  character:\n    name: kian\n');
  listeners.add(kian);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(service.imported).toHaveLength(2);
  expect(vite.logs.join('\n')).toContain('kian is ready (story eot-kian, character kian, no face');
});

it('gives a character with a gender and no face of its own the default face', async () => {
  const service = await fakeService();
  const root = mkdtempSync(join(tmpdir(), 'talk-'));
  cleanup.push(() => {
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src', 'elora.story.yaml'),
    'story:\n  id: eot-elora\n  character:\n    name: elora\n    gender: Female\n',
  );
  const vite = await viteLike(root);
  await mountTalk(
    vite.server,
    {},
    {
      GAMEABLE_API_KEY: 'aos_test',
      GAMEABLE_CONVERSATION_URL: service.url,
    },
  );
  expect(vite.logs.join('\n')).toContain(
    'elora is ready (story eot-elora, character elora, face myra)',
  );
  const client = new WebSocket(
    `ws://127.0.0.1:${vite.port}/game/talk/conversation?character=elora`,
    {
      origin: 'http://localhost:7900',
    },
  );
  cleanup.push(() => {
    client.terminate();
  });
  await once(client, 'message');
  expect(service.queries[0].get('a2f')).toBe('myra');
});
