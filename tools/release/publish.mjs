#!/usr/bin/env node
// Registry-neutral archive/probe orchestration. A private registry gets an ordinary npm publish,
// without npmjs staging or provenance; `--public` selects the packages public npm gets, and
// `--stage` stages those on npmjs, with provenance, for an owner to approve. Credentials belong in NPM_CONFIG_USERCONFIG.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packedPackage } from './pack-output.mjs';
import { PRIVATE_REGISTRY_ENV, publicPackages, publishPackages } from './packages.mjs';

/** The registry an `--offline` run reports, when no `--registry` is given: nothing is sent. */
const OFFLINE_REGISTRY = 'https://offline.invalid/';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
};
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const safeCodes = new Set([
  'E404',
  'E401',
  'E403',
  'E429',
  'E500',
  'E502',
  'E503',
  'ENOTFOUND',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'NPM_FAILED',
  'INVALID_STAGE_LIST',
  'INVALID_PACK_OUTPUT',
  'LFS_POINTER',
  'ARCHIVE_CHANGED',
]);
// npm's own error codes (E400, EPRIVATE, ENEEDAUTH...) carry no secrets, so any of that shape is
// reported; everything else npm prints stays discarded.
const npmCodeShape = /^E[A-Z0-9]{2,24}$/;
const isSafeCode = (value) => safeCodes.has(value) || npmCodeShape.test(value ?? '');
const errorCode = (error) => (isSafeCode(error?.code) ? error.code : 'NPM_FAILED');
const failure = (message, code) => Object.assign(new Error(message), { code });

export function registryUrl(value) {
  const url = new URL(value);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('Registry must be an HTTP(S) URL without credentials, query or fragment');
  return `${url.href.replace(/\/+$/, '')}/`;
}

// create-gameable pins every released package into a new game (versions.json), though its
// manifest names none of them: it goes last, and only when nothing before it failed.
const SCAFFOLDER = 'create-gameable';

// Runtime/optional dependencies determine publication order; peers may cycle.
// Include build-only edges too so each workspace is built just once in this order.
export function publicationPlan(versions, inventory = publishPackages, repository = root) {
  if (
    !versions ||
    Array.isArray(versions) ||
    typeof versions !== 'object' ||
    !Object.keys(versions).length
  )
    throw new Error('Publish manifest must contain a nonempty packages object');
  const allowed = new Map(inventory.map((pkg) => [pkg.name, pkg]));
  const selected = new Map();
  for (const [name, version] of Object.entries(versions)) {
    const pkg = allowed.get(name);
    if (!pkg) throw new Error(`Package is not on the publish allow-list: ${name}`);
    const manifest = json(join(repository, pkg.path, 'package.json'));
    if (typeof version !== 'string' || manifest.version !== version || manifest.name !== name)
      throw new Error(`Publish manifest disagrees with workspace: ${name}`);
    selected.set(name, { ...pkg, manifest, version });
  }
  const visiting = new Set();
  const visited = new Set();
  const ordered = [];
  function visit(pkg) {
    if (visited.has(pkg.name)) return;
    if (visiting.has(pkg.name)) throw new Error(`Release dependency cycle: ${pkg.name}`);
    visiting.add(pkg.name);
    for (const name of Object.keys({
      ...pkg.manifest.dependencies,
      ...pkg.manifest.optionalDependencies,
      ...pkg.manifest.devDependencies,
    })) {
      if (selected.has(name)) visit(selected.get(name));
    }
    visiting.delete(pkg.name);
    visited.add(pkg.name);
    ordered.push(pkg);
  }
  for (const pkg of selected.values()) if (pkg.name !== SCAFFOLDER) visit(pkg);
  if (selected.has(SCAFFOLDER)) visit(selected.get(SCAFFOLDER));
  return ordered;
}

function npmCommand() {
  return (
    process.env.npm_execpath ??
    [
      join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
      ...process.env.PATH.split(delimiter).map((dir) => join(dir, 'npm')),
    ].filter(existsSync)[0]
  );
}

// Never forward npm output: it may contain authentication configuration. Report
// only a validated error code, package identity and outcome to logs/state.
//
// `stage` is for npmjs (npm 12's `npm stage`): each version is staged, public and with provenance,
// and is installable only once an owner approves it. A version already waiting for approval counts
// as present, so a re-run before the approval does not stage it again.
export function createNpmAdapter(
  registry,
  run = (args, cwd = root, env = {}) => {
    const npm = npmCommand();
    if (!npm) throw new Error('Cannot locate npm');
    return spawnSync(process.execPath, [npm, ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      timeout: 600_000,
      env: { ...process.env, ...env },
    });
  },
  { stage = false } = {},
) {
  function code(result) {
    for (const output of [result.stdout, result.stderr]) {
      try {
        const value = JSON.parse(output).error?.code;
        if (isSafeCode(value)) return value;
      } catch {
        /* Non-JSON npm diagnostics are deliberately discarded. */
      }
    }
    return 'NPM_FAILED';
  }
  const checked = (args, cwd, env) => {
    const result = run(args, cwd, env);
    if (result.error || result.status !== 0)
      throw failure(`npm operation failed (${code(result)})`, code(result));
    return result.stdout;
  };
  return {
    kind: 'npm',
    async probe(pkg) {
      const result = run([
        'view',
        `${pkg.name}@${pkg.version}`,
        'version',
        '--json',
        '--registry',
        registry,
      ]);
      if (!result.error && result.status === 0) {
        if (JSON.parse(result.stdout) !== pkg.version)
          throw new Error('Registry returned an unexpected version');
        return true;
      }
      if (result.error || code(result) !== 'E404')
        throw failure(`Registry probe failed (${code(result)})`, code(result));
      if (!stage) return false;
      // The answer is a list, empty when nothing is staged. Any failure stops the release:
      // taking it for "not staged" would stage again what already waits for approval.
      const staged = run(['stage', 'list', pkg.name, '--json', '--registry', registry]);
      if (staged.error || staged.status !== 0)
        throw failure(`Staging lookup failed (${code(staged)})`, code(staged));
      let items;
      try {
        items = JSON.parse(staged.stdout);
      } catch {
        /* Not a list: refused below. */
      }
      if (!Array.isArray(items))
        throw failure('Staging lookup returned no list', 'INVALID_STAGE_LIST');
      for (const item of items) {
        if (
          typeof item?.packageName !== 'string' ||
          !item.packageName.trim() ||
          typeof item.version !== 'string' ||
          !item.version.trim()
        )
          throw failure('Staging lookup returned an invalid entry', 'INVALID_STAGE_LIST');
      }
      return items.some((item) => item.packageName === pkg.name && item.version === pkg.version);
    },
    async build(pkg) {
      checked(['run', 'build'], join(root, pkg.path));
    },
    async pack(pkg, destination) {
      const dir = join(root, pkg.path);
      try {
        const output = checked(['pack', '--json', '--pack-destination', destination], dir, {
          GAMEABLE_PACK_BUILT: '1',
        });
        let packed;
        try {
          packed = packedPackage(output);
        } catch (error) {
          throw failure(error.message, 'INVALID_PACK_OUTPUT');
        }
        for (const { path } of packed.files) {
          const file = join(dir, path);
          // Pointer headers fit in the first 100 bytes; avoid reading large assets.
          const fd = openSync(file, 'r');
          const header = Buffer.alloc(100);
          try {
            readSync(fd, header, 0, 100, 0);
          } finally {
            closeSync(fd);
          }
          if (header.toString().startsWith('version https://git-lfs.github.com/spec/v1'))
            throw failure(`Git LFS pointer in ${pkg.name}: ${path}`, 'LFS_POINTER');
        }
        return join(destination, packed.filename);
      } finally {
        const saved = join(dir, 'package.json.workspace');
        if (existsSync(saved)) renameSync(saved, join(dir, 'package.json'));
      }
    },
    async publish(pkg, archive) {
      checked(
        stage
          ? [
              'stage',
              'publish',
              archive,
              '--ignore-scripts',
              '--json',
              '--registry',
              registry,
              '--provenance',
              '--access',
              'public',
            ]
          : [
              'publish',
              archive,
              '--ignore-scripts',
              '--json',
              '--registry',
              registry,
              '--provenance=false',
            ],
      );
    },
  };
}

// No subprocesses or network, even when offline is used without --dry-run.
export function createFakeRegistry(fixture = {}) {
  const versions = new Set(fixture.present ?? []);
  const calls = [];
  return {
    kind: 'offline',
    calls,
    async probe(pkg) {
      calls.push(`probe ${pkg.name}`);
      if (fixture.probeErrors?.[pkg.name]) throw new Error(fixture.probeErrors[pkg.name]);
      return versions.has(`${pkg.name}@${pkg.version}`);
    },
    async build(pkg) {
      calls.push(`build ${pkg.name}`);
    },
    async pack(pkg, destination) {
      calls.push(`pack ${pkg.name}`);
      const file = join(
        destination,
        `${pkg.name.replaceAll('/', '-').replace('@', '')}-${pkg.version}.tgz`,
      );
      writeFileSync(file, `fake archive ${pkg.name}@${pkg.version}`);
      return file;
    },
    async publish(pkg) {
      calls.push(`publish ${pkg.name}`);
      if (fixture.publishErrors?.[pkg.name]) throw new Error(fixture.publishErrors[pkg.name]);
      versions.add(`${pkg.name}@${pkg.version}`);
    },
  };
}

export async function publishRelease({
  plan,
  registry,
  adapter,
  directory,
  dryRun = false,
  privateRegistry = process.env[PRIVATE_REGISTRY_ENV],
}) {
  registry = registryUrl(registry);
  for (const pkg of plan) {
    if (!pkg.privateRegistry) continue;
    if (!privateRegistry)
      throw new Error(
        `Package requires its private registry (${PRIVATE_REGISTRY_ENV}): ${pkg.name}`,
      );
    if (registry !== registryUrl(privateRegistry))
      throw new Error(`Package requires its private registry: ${pkg.name}`);
  }
  const versions = Object.fromEntries(plan.map((pkg) => [pkg.name, pkg.version]));
  let state = { registry, adapter: adapter.kind, packages: versions, outcomes: {} };
  const stateFile = join(directory, 'outcomes.json');
  if (!dryRun && existsSync(stateFile)) {
    state = json(stateFile);
    if (
      state.registry !== registry ||
      state.adapter !== adapter.kind ||
      JSON.stringify(state.packages) !== JSON.stringify(versions)
    )
      throw new Error('Retry directory belongs to a different registry or publish manifest');
  }
  const save = () => {
    if (!dryRun) write(stateFile, state);
  };
  if (!dryRun) {
    mkdirSync(directory, { recursive: true });
    write(join(directory, 'manifest.json'), { packages: versions });
  }
  // Probe the entire selection before any build/upload. Only an explicit 404
  // permits publication; authentication/network failures fail the release.
  const present = new Map();
  for (const pkg of plan) {
    try {
      present.set(pkg.name, await adapter.probe(pkg));
    } catch (error) {
      const code = errorCode(error);
      state.outcomes[pkg.name] = {
        ...state.outcomes[pkg.name],
        status: 'error',
        phase: 'probe',
        code,
      };
      save();
      throw new Error(`Registry probe failed for ${pkg.name} (${code}); no packages published`, {
        cause: error,
      });
    }
  }
  const failed = new Set();
  const builds = new Map();
  const selected = new Map(plan.map((pkg) => [pkg.name, pkg]));
  function build(pkg) {
    if (!builds.has(pkg.name))
      builds.set(
        pkg.name,
        (async () => {
          for (const name of Object.keys({
            ...pkg.manifest.dependencies,
            ...pkg.manifest.optionalDependencies,
            ...pkg.manifest.devDependencies,
          })) {
            if (selected.has(name)) await build(selected.get(name));
          }
          await adapter.build(pkg);
        })(),
      );
    return builds.get(pkg.name);
  }
  for (const pkg of plan) {
    const prior = state.outcomes[pkg.name] ?? {};
    if (present.get(pkg.name)) {
      state.outcomes[pkg.name] = { ...prior, status: 'existing' };
      save();
      continue;
    }
    if (dryRun) {
      state.outcomes[pkg.name] = { status: 'would-publish' };
      continue;
    }
    const dependencies = Object.keys({
      ...pkg.manifest.dependencies,
      ...pkg.manifest.optionalDependencies,
      ...pkg.manifest.devDependencies,
    });
    if (
      dependencies.some((name) => failed.has(name)) ||
      (pkg.name === SCAFFOLDER && failed.size > 0)
    ) {
      failed.add(pkg.name);
      state.outcomes[pkg.name] = { ...prior, status: 'blocked' };
      save();
      continue;
    }
    let phase = 'pack';
    try {
      let artifact = prior.artifact;
      if (artifact) {
        if (!existsSync(artifact.path) || hash(artifact.path) !== artifact.sha256)
          throw failure('Retry archive is missing or changed', 'ARCHIVE_CHANGED');
      } else {
        await build(pkg);
        const path = await adapter.pack(pkg, directory);
        artifact = { path, sha256: hash(path) };
      }
      state.outcomes[pkg.name] = { status: 'packed', artifact };
      save();
      phase = 'publish';
      await adapter.publish(pkg, artifact.path);
      state.outcomes[pkg.name].status = 'published';
    } catch (error) {
      // A concurrent release may win, or an upload may succeed before a timeout.
      let exists = false;
      if (phase === 'publish') {
        try {
          exists = await adapter.probe(pkg);
        } catch {
          /* Retry will re-probe. */
        }
      }
      state.outcomes[pkg.name] = {
        ...state.outcomes[pkg.name],
        status: exists ? 'existing' : 'error',
        phase,
        code: errorCode(error),
      };
      if (!exists) failed.add(pkg.name);
    }
    save();
  }
  return { ...state, failed: failed.size };
}

async function main(args) {
  let registry;
  let manifest = join(root, 'tools/release/versions.json');
  let directory;
  let offline = false;
  let dryRun = false;
  let stage = false;
  let publicOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--offline') offline = true;
    else if (args[i] === '--public') publicOnly = true;
    // npmjs only ever gets the public packages.
    else if (args[i] === '--stage') stage = publicOnly = true;
    else if (['--registry', '--manifest', '--output'].includes(args[i]) && args[i + 1]) {
      const option = args[i++];
      if (option === '--registry') registry = args[i];
      else if (option === '--manifest') manifest = resolve(args[i]);
      else directory = resolve(args[i]);
    } else throw new Error(`Unknown or incomplete argument: ${args[i]}`);
  }
  if (!registry && !offline) throw new Error('--registry <url> is required');
  if (stage && offline) throw new Error('--stage stages on npmjs; it has no offline form');
  registry = registryUrl(registry ?? OFFLINE_REGISTRY);
  directory ??= join(root, offline ? '.release/publish-offline' : '.release/publish');
  let versions = json(manifest).packages;
  if (publicOnly) {
    const names = new Set(publicPackages.map(({ name }) => name));
    versions = Object.fromEntries(Object.entries(versions).filter(([name]) => names.has(name)));
  }
  const plan = publicationPlan(versions);
  const result = await publishRelease({
    plan,
    registry,
    directory,
    dryRun,
    // Offline, nothing leaves this process: the private package may go to the fake registry.
    ...(offline ? { privateRegistry: registry } : {}),
    adapter: offline ? createFakeRegistry() : createNpmAdapter(registry, undefined, { stage }),
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.failed) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
