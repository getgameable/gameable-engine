#!/usr/bin/env node
// Apps are outside the root tsc -b graph and need their own compiler processes.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultJobs = () => Math.min(4, availableParallelism());
const elapsed = (start) => (Number(process.hrtime.bigint() - start) / 1e9).toFixed(1);

function validateJobs(jobs) {
  if (!Number.isSafeInteger(jobs) || jobs < 1) {
    throw new Error('TYPECHECK_APPS_JOBS must be a positive integer');
  }
}

function execute(app, { tscPath, cwd, write }) {
  const started = process.hrtime.bigint();
  return new Promise((resolveApp) => {
    const chunks = [];
    let spawnError;
    const finish = (status) => {
      const output = Buffer.concat(chunks).toString('utf8');
      write(
        `[${app}]\n${output}${output && !output.endsWith('\n') ? '\n' : ''}` +
        `typecheck ${status === 0 ? 'ok' : 'FAILED'}  ${app}  ${elapsed(started)}s\n`,
      );
      resolveApp(status);
    };
    let child;
    try {
      child = spawn(process.execPath, [tscPath, '-p', join(app, 'tsconfig.json'), '--noEmit'], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
    } catch (error) {
      chunks.push(Buffer.from(`${error.message}\n`));
      finish(127);
      return;
    }
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (error) => {
      spawnError = error;
      chunks.push(Buffer.from(`${error.message}\n`));
    });
    // close waits for both output streams, unlike exit.
    child.on('close', (code, signal) => {
      if (signal) chunks.push(Buffer.from(`terminated by ${signal}\n`));
      finish(spawnError ? 127 : (code ?? 1));
    });
  });
}

/** Check apps with bounded concurrency, emitting one complete block per app. */
export async function typecheckApps({
  apps,
  jobs = defaultJobs(),
  tscPath = join(repoRoot, 'node_modules/typescript/bin/tsc'),
  cwd = repoRoot,
  write = (block) => process.stdout.write(block),
}) {
  validateJobs(jobs);
  const pending = [...new Set(apps.map((app) => normalize(app).split(sep).join('/')))].sort();
  const missing = pending.filter((app) => !existsSync(resolve(cwd, app, 'tsconfig.json')));
  if (missing.length) throw new Error(`Missing tsconfig.json: ${missing.join(', ')}`);
  if (!pending.length) {
    write('typecheck-apps: nothing to check\n');
    return { failures: [] };
  }
  const failures = [];
  let next = 0;
  async function worker() {
    while (next < pending.length) {
      const app = pending[next++];
      if ((await execute(app, { tscPath, cwd, write })) !== 0) failures.push(app);
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, pending.length) }, () => worker()));
  return { failures: failures.sort() };
}

function discoverApps(cwd) {
  const apps = [];
  for (const root of ['templates', 'examples']) {
    if (!existsSync(join(cwd, root))) continue;
    for (const name of readdirSync(join(cwd, root))) {
      const app = join(root, name);
      if (existsSync(join(cwd, app, 'tsconfig.json'))) apps.push(app);
    }
  }
  return apps.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const value = process.env.TYPECHECK_APPS_JOBS;
    const jobs = value === undefined ? defaultJobs() : /^\d+$/.test(value) ? Number(value) : NaN;
    validateJobs(jobs);
    const args = process.argv.slice(2);
    const { failures } = await typecheckApps({
      apps: args.length ? args : discoverApps(repoRoot),
      jobs,
    });
    if (failures.length) console.error(`typecheck failed in: ${failures.join(', ')}`);
    process.exitCode = failures.length ? 1 : 0;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
