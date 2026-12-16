/**
 * A plain HTTPS file server for built pages on the local network (a headset or a phone opens a headset view only on
 * an HTTPS page): folders mounted at paths, an optional folder of character packages served read-only under
 * /characters/, a self-made certificate. No proxy, no reload.
 *
 *   node serve.mjs <port> --cert <folder with key.pem and cert.pem> [--characters <folder>] <path>=<folder> ...
 *   e.g. node serve.mjs 5360 --cert ./cert /=../../templates/visit/dist
 *
 * The certificate: `openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365
 * -subj "/CN=<this computer's address>"`; the device accepts it once (Advanced, Proceed).
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
const port = Number(args[0]);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const certFolder = flag('--cert');
const characters = flag('--characters');
const mounts = args.slice(1).filter((a, i, all) => a.includes('=') && !a.startsWith('--') && all[i - 1] !== '--cert' && all[i - 1] !== '--characters');
if (!port || !certFolder || mounts.length === 0) {
  console.error('node serve.mjs <port> --cert <folder> [--characters <folder>] <path>=<folder> ...');
  process.exit(1);
}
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
    return { path: m.slice(0, at).replace(/\/+$/, '') || '', dir: resolve(m.slice(at + 1)) };
  })
  .sort((a, b) => b.path.length - a.path.length);

function send(res, file) {
  const st = statSync(file);
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
  });
  createReadStream(file).pipe(res);
}

function characterFile(url) {
  const root = resolve(characters);
  const parts = url
    .slice('/characters/'.length)
    .split('/')
    .filter((p) => p.length > 0 && p !== '..' && p !== '.');
  const file = resolve(root, ...parts);
  if (!file.startsWith(root + sep)) return null;
  // A character without teeth files answers an empty record, as the studio does.
  if (parts[parts.length - 1] === 'teeth.json' && !existsSync(file)) return 'teeth-none';
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

const server = createServer(
  { key: readFileSync(join(certFolder, 'key.pem')), cert: readFileSync(join(certFolder, 'cert.pem')) },
  (req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (characters && url.startsWith('/characters/')) {
      const file = characterFile(url);
      if (file === 'teeth-none') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"none":"this character has no teeth files"}\n');
        return;
      }
      if (file === null) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      send(res, file);
      return;
    }
    for (const m of mounted) {
      if (url !== m.path && !url.startsWith(m.path + '/')) continue;
      const rel = normalize(url.slice(m.path.length)).replace(/^[\\/]+/, '');
      let file = join(m.dir, rel);
      if (!file.startsWith(m.dir)) break;
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) file = join(m.dir, 'index.html');
      if (!existsSync(file)) break;
      send(res, file);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  },
);
const addresses = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => a.address);
server.listen(port, '0.0.0.0', () => {
  console.log(
    `serving on ${addresses.map((a) => `https://${a}:${String(port)}/`).join(' or ')} : ${mounted.map((m) => `${m.path || '/'} -> ${m.dir}`).join(', ')}`,
  );
});
