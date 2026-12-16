/**
 * A plain HTTP file server for the emulator rig on one machine (127.0.0.1 is a secure origin, so a headset view opens
 * on it without a certificate): folders or single files mounted at paths. No proxy, no reload. For a real device on
 * the local network use `serve.mjs` (HTTPS).
 *
 *   node serve-plain.mjs <port> <path>=<folder or file> [<path>=<folder or file> ...]
 *   e.g. node serve-plain.mjs 5399 /=../../templates/visit/dist /characters/vesper_ogs256=/w/with/vesper
 *        /characters/soma_ready_clips.json=/w/with/clips/soma_ready_clips.json
 *
 * A folder mount serves its files (index.html for the folder itself); a file mount serves that one file at its path.
 * Every answer carries the two headers a page with a worker and shared memory asks for.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
const port = Number(args[0]);
// `--relay host:port`: /services/visit/... is handed to a conversation relay there (HTTP and WebSocket, the prefix
// stripped), as the page's own `talk` default asks for (the talk address must be the page's own origin).
const relayAt = args.indexOf('--relay');
const relay =
  relayAt >= 0 && args[relayAt + 1]
    ? { host: args[relayAt + 1].split(':')[0], port: Number(args[relayAt + 1].split(':')[1] || 8788) }
    : null;
// `--carry host:port`: POST /motion/carry is handed to a stand-in for the companion's open carry there
// (tools/xr-emu/carry-server.py): the page derives the carry's address from its `talk` base, as it does beside a
// companion (`/companion/public/<org>/<slug>/` -> `/companion/motion/carry`; here `/services/visit/` -> `/motion/carry`).
const carryAt = args.indexOf('--carry');
const carry =
  carryAt >= 0 && args[carryAt + 1]
    ? { host: args[carryAt + 1].split(':')[0], port: Number(args[carryAt + 1].split(':')[1] || 8790) }
    : null;
const mounts = args
  .slice(1)
  .filter((a, i, all) => a.includes('=') && all[i - 1] !== '--relay' && all[i - 1] !== '--carry' && !a.startsWith('--'));
if (!port || mounts.length === 0) {
  console.error('node serve-plain.mjs <port> [--relay host:port] [--carry host:port] <path>=<folder or file> ...');
  process.exit(1);
}
const RELAY_PREFIX = '/services/visit';
const CARRY_PATH = '/motion/carry';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.ply': 'application/octet-stream',
  '.spz': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.aosrig': 'application/octet-stream',
  '.onnx': 'application/octet-stream',
  '.woff2': 'font/woff2',
};
const mounted = mounts
  .map((m) => {
    const at = m.indexOf('=');
    const target = resolve(m.slice(at + 1));
    return {
      path: m.slice(0, at).replace(/\/+$/, '') || '',
      target,
      file: existsSync(target) && statSync(target).isFile(),
    };
  })
  .sort((a, b) => b.path.length - a.path.length);

function send(res, file) {
  const st = statSync(file);
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
  });
  createReadStream(file).pipe(res);
}

/**
 * Hand a request to the relay over plain HTTP, the prefix stripped, the answer passed back as it comes.
 *
 * @param {import('node:http').IncomingMessage} req The page's request.
 * @param {import('node:http').ServerResponse} res Its answer.
 */
function toRelay(req, res) {
  const path = (req.url ?? '/').replace(new RegExp(`^${RELAY_PREFIX}`), '') || '/';
  const up = httpRequest(
    { host: relay.host, port: relay.port, method: req.method, path, headers: { ...req.headers, host: `${relay.host}:${String(relay.port)}` } },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    },
  );
  up.on('error', () => {
    res.writeHead(502);
    res.end('the relay is not answering');
  });
  req.pipe(up);
}

/**
 * Hand a carry request to the stand-in over plain HTTP, the answer passed back as it comes.
 *
 * @param {import('node:http').IncomingMessage} req The page's request.
 * @param {import('node:http').ServerResponse} res Its answer.
 */
function toCarry(req, res) {
  const up = httpRequest(
    { host: carry.host, port: carry.port, method: req.method, path: CARRY_PATH, headers: { ...req.headers, host: `${carry.host}:${String(carry.port)}` } },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    },
  );
  up.on('error', () => {
    res.writeHead(502);
    res.end('the carry is not answering');
  });
  req.pipe(up);
}

const server = createServer((req, res) => {
  const raw = req.url ?? '/';
  if (relay !== null && (raw === RELAY_PREFIX || raw.startsWith(`${RELAY_PREFIX}/`) || raw.startsWith(`${RELAY_PREFIX}?`)))
    return toRelay(req, res);
  if (carry !== null && raw.split('?')[0] === CARRY_PATH) return toCarry(req, res);
  const url = decodeURIComponent(raw.split('?')[0]);
  for (const m of mounted) {
    if (m.file) {
      if (url === m.path) return send(res, m.target);
      continue;
    }
    if (url !== m.path && !url.startsWith(`${m.path}/`)) continue;
    const rel = url.slice(m.path.length) || '/';
    let file = normalize(join(m.target, rel));
    if (!file.startsWith(m.target + sep) && file !== m.target) break;
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (existsSync(file) && statSync(file).isFile()) return send(res, file);
    // A page address with its own path (the app's routes): the folder's index.
    if (!extname(rel)) {
      const index = join(m.target, 'index.html');
      if (existsSync(index)) return send(res, index);
    }
    break;
  }
  res.writeHead(404);
  res.end('not found');
});
// The relay's WebSocket: the upgrade handed through as a raw tunnel, the prefix stripped.
server.on('upgrade', (req, socket, head) => {
  const raw = req.url ?? '/';
  if (relay === null || !raw.startsWith(RELAY_PREFIX)) {
    socket.destroy();
    return;
  }
  const path = raw.replace(new RegExp(`^${RELAY_PREFIX}`), '') || '/';
  const up = netConnect(relay.port, relay.host, () => {
    const lines = [`${req.method} ${path} HTTP/1.1`];
    for (const [k, v] of Object.entries(req.headers))
      if (k !== 'host') lines.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
    lines.push(`host: ${relay.host}:${String(relay.port)}`, '', '');
    up.write(lines.join('\r\n'));
    if (head.length > 0) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});
server.listen(port, '127.0.0.1', () => {
  console.log(
    `plain on http://127.0.0.1:${String(port)}/ : ${mounted.map((m) => `${m.path || '/'} -> ${m.target}`).join(', ')}${relay ? `; ${RELAY_PREFIX} -> ${relay.host}:${String(relay.port)}` : ''}`,
  );
});
