#!/usr/bin/env node
/**
 * `npm run test:game-api` (part of `npm run check`): the hosted game service's tests,
 * `deploy/game-api/*.test.mjs`. A checkout without `deploy/` has no hosted service, so
 * there is nothing to test and the step passes with a note.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = [
  'talk-relay',
  'server',
  'deploy',
  'source-rules',
  'sandbox',
  'storage',
  'sandbox-s3',
  'uploads',
  'site-smoke',
  'gametest',
  'gametest-api',
].map((name) => `deploy/game-api/${name}.test.mjs`);

if (!existsSync(join(ROOT, 'deploy', 'game-api'))) {
  console.log('test:game-api: no deploy/game-api in this checkout; nothing to test.');
  process.exit(0);
}

/** Run one command from the repository root; exit with its status if it fails. */
function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: command === 'npm',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// talk-relay.mjs imports the conversation package's built output.
run('npm', ['run', 'build', '-w', 'packages/conversation']);
run(process.execPath, ['--test', ...TESTS]);
