#!/usr/bin/env node
/**
 * Make a new game the way a user does, from a registry: publish the release to a throwaway
 * local registry, run create-gameable from it, install the game, build it,
 * type-check it and run its tests.
 *
 *   node tools/release/registry-smoke.mjs [--template fps] [--template third-person]
 *
 * The registry holds only the packages public npm gets (publish.mjs --public). Every other
 * `gameable`, `create-gameable` or `@gameable/*` name is a 404, never a fall-through to
 * npmjs, so a game that needs a package the release does not publish fails to install
 * here instead of on a user's machine. Third-party packages come from npmjs.
 * pack-smoke.mjs installs archives by path and cannot see that.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const UPSTREAM = 'https://registry.npmjs.org';
const ours = (name) =>
  name === 'gameable' || name === 'create-gameable' || name.startsWith('@gameable/');

/**
 * An npm registry in memory: accepts `npm publish`, serves what was published, sends
 * other names on to npmjs and refuses the engine's names it does not hold.
 *
 * @returns {Promise<{ url: string, published: Map<string, object>, close: () => Promise<void> }>}
 */
export async function startRegistry() {
  const packuments = new Map();
  const tarballs = new Map();
  let base = '';
  const server = createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://registry').pathname.slice(1));
      if (req.method === 'PUT') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const doc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const current = packuments.get(doc.name) ?? {
          name: doc.name,
          versions: {},
          'dist-tags': {},
        };
        // A scoped package's attachment is named `@scope/name-x.y.z.tgz`: keep the file name.
        for (const [file, { data }] of Object.entries(doc._attachments ?? {}))
          tarballs.set(`${doc.name}/-/${file.split('/').pop()}`, Buffer.from(data, 'base64'));
        for (const [version, manifest] of Object.entries(doc.versions ?? {})) {
          const file = manifest.dist.tarball.split('/').pop();
          current.versions[version] = {
            ...manifest,
            dist: { ...manifest.dist, tarball: `${base}/${doc.name}/-/${file}` },
          };
        }
        Object.assign(current['dist-tags'], doc['dist-tags']);
        packuments.set(doc.name, current);
        return send(201, { ok: true });
      }
      // npm asks this registry for third-party archives too: it rewrites npmjs's
      // tarball addresses to the registry it is configured with.
      const [name, file] = path.split('/-/');
      if (file !== undefined) {
        const tarball = tarballs.get(path);
        if (tarball) return send(200, tarball, 'application/octet-stream');
        if (ours(name)) return send(404, { error: 'not found' });
        const upstream = await fetch(`${UPSTREAM}/${name}/-/${file}`);
        return send(
          upstream.status,
          Buffer.from(await upstream.arrayBuffer()),
          'application/octet-stream',
        );
      }
      if (packuments.has(path)) return send(200, packuments.get(path));
      if (ours(path)) return send(404, { error: 'not found' });
      const upstream = await fetch(`${UPSTREAM}/${path.replace('/', '%2f')}`, {
        headers: { accept: req.headers.accept ?? 'application/json' },
      });
      return send(upstream.status, Buffer.from(await upstream.arrayBuffer()));
    } catch (error) {
      return send(500, { error: String(error) });
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    url: `${base}/`,
    published: packuments,
    close: () => new Promise((done) => server.close(() => done())),
  };
}

/** Run a command without blocking the registry in this process; reject on a non-zero exit. */
function run(command, args, cwd, env) {
  return new Promise((done, fail) => {
    console.log(`$ ${[command, ...args].join(' ')}  (in ${cwd})`);
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('error', fail);
    child.on('exit', (code) =>
      code === 0 ? done() : fail(new Error(`${command} ${args.join(' ')} exited ${code}`)),
    );
  });
}

async function main(args) {
  const templates = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--template' && args[i + 1]) templates.push(args[++i]);
    else throw new Error(`Unknown or incomplete argument: ${args[i]}`);
  }
  if (templates.length === 0) templates.push('fps');
  const version = JSON.parse(
    readFileSync(join(root, 'packages/create-gameable/package.json'), 'utf8'),
  ).version;
  const temp = mkdtempSync(join(tmpdir(), 'gameable-registry-'));
  const registry = await startRegistry();
  try {
    const host = registry.url.replace(/^http:/, '');
    const userconfig = join(temp, '.npmrc');
    writeFileSync(userconfig, `registry=${registry.url}\n${host}:_authToken=smoke\n`);
    const env = {
      NPM_CONFIG_USERCONFIG: userconfig,
      npm_config_registry: registry.url,
      npm_config_cache: join(temp, 'cache'),
    };
    await run(
      process.execPath,
      [
        'tools/release/publish.mjs',
        '--public',
        '--registry',
        registry.url,
        '--output',
        join(temp, 'publish'),
      ],
      root,
      env,
    );
    console.log(`published: ${[...registry.published.keys()].join(', ')}`);
    for (const template of templates) {
      // Outside the checkout: create-gameable links a checkout's packages instead of pinning.
      const game = `game-${template}`;
      await run(
        'npm',
        [
          'exec',
          '--yes',
          `--package=create-gameable@${version}`,
          '--',
          'create-gameable',
          game,
          '--template',
          template,
          '--no-git',
          '--no-install',
        ],
        temp,
        env,
      );
      await run('npm', ['install', '--no-audit', '--no-fund'], join(temp, game), env);
      await run('npm', ['run', 'build'], join(temp, game), env);
      // The installed declarations and test harness, which the checkout resolves from source.
      await run('npm', ['exec', '--', 'tsc', '--noEmit'], join(temp, game), env);
      await run('npm', ['run', 'test', '--if-present'], join(temp, game), env);
      console.log(
        `${template}: created, installed, built, type-checked and tested from the registry`,
      );
    }
  } finally {
    await registry.close();
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
