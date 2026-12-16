import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runParallel } from './ci-parallel.mjs';

const task = (label, source, after = []) => ({
  label,
  command: [process.execPath, '-e', source],
  after,
});

async function capture(tasks, options = {}) {
  const blocks = [];
  const status = await runParallel(tasks, { ...options, write: (block) => blocks.push(block) });
  return { status, blocks, output: blocks.join('') };
}

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-parallel-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function cli(args, env = {}) {
  return new Promise((resolve, reject) => {
    const runner = fileURLToPath(new URL('./ci-parallel.mjs', import.meta.url));
    const child = spawn(process.execPath, [runner, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, output }));
  });
}

test('success includes numeric durations per command and overall', async () => {
  const { status, output } = await capture(
    [task('one', "console.log('hello')"), task('two', "console.error('world')")],
    { label: 'overall' },
  );
  assert.equal(status, 0);
  for (const label of ['one', 'two', 'overall']) {
    assert.match(output, new RegExp(`ci-duration stage=${label} seconds=\\d+\\.\\d status=0`));
  }
  assert.match(output, /hello/);
  assert.match(output, /world/);
});

test('failure waits for running, queued and dependent commands', async () => {
  const { status, output } = await capture(
    [
      task('bad', "console.log('failed'); process.exit(7)"),
      task('slow', "setTimeout(() => console.log('slow finished'), 150)"),
      task('queued', "console.log('queued finished')", ['bad']),
    ],
    { concurrency: 2 },
  );
  assert.equal(status, 1);
  assert.match(output, /stage=bad seconds=\d+\.\d status=7/);
  assert.match(output, /stage=check seconds=\d+\.\d status=1/);
  const summary = output.indexOf('Failed commands: bad\n');
  assert.ok(summary > output.indexOf('slow finished'));
  assert.ok(summary > output.indexOf('queued finished'));
  assert.ok(output.indexOf('[queued]') > output.indexOf('[bad]'));
});

test('each stdout/stderr stream is buffered into its command block', async () => {
  const commands = ['alpha', 'beta', 'gamma'].map((label) =>
    task(
      label,
      `
    console.log('${label} start');
    setTimeout(() => {
      console.error('${label} stderr');
      console.log('${label} end');
    }, 80);
  `,
    ),
  );
  const { blocks } = await capture(commands, { concurrency: 3 });
  assert.equal(blocks.length, 4);
  for (const label of ['alpha', 'beta', 'gamma']) {
    const block = blocks.find((value) => value.startsWith(`[${label}]\n`));
    assert.ok(block);
    for (const part of ['start', 'stderr', 'end']) assert.ok(block.includes(`${label} ${part}`));
    for (const other of ['alpha', 'beta', 'gamma'].filter((value) => value !== label)) {
      assert.ok(!block.includes(other));
    }
    assert.match(block, new RegExp(`ci-duration stage=${label} .* status=0\\n$`));
  }
});

test('CLI respects CI_PARALLEL cap while actually running concurrently', async (t) => {
  const dir = scratch(t);
  const events = join(dir, 'events');
  const commands = Array.from({ length: 5 }, (_, i) =>
    task(
      `job-${i}`,
      `
    const { appendFileSync } = require('node:fs');
    const record = (event) => appendFileSync(${JSON.stringify(events)}, event + '\\n');
    record('start');
    setTimeout(() => record('end'), 300);
  `,
    ),
  );
  const config = join(dir, 'commands.json');
  writeFileSync(config, JSON.stringify(commands));
  const result = await cli(['capped', config], { CI_PARALLEL: '2' });
  assert.equal(result.status, 0, result.output);
  let active = 0;
  let peak = 0;
  for (const event of readFileSync(events, 'utf8').trim().split('\n')) {
    active += event === 'start' ? 1 : -1;
    assert.ok(active >= 0 && active <= 2);
    peak = Math.max(peak, active);
  }
  assert.equal(active, 0);
  assert.equal(peak, 2);
});

test('default concurrency is three', async (t) => {
  const dir = scratch(t);
  const events = join(dir, 'events');
  const config = join(dir, 'commands.json');
  const commands = Array.from({ length: 4 }, (_, i) =>
    task(
      `job-${i}`,
      `
    const { appendFileSync } = require('node:fs');
    appendFileSync(${JSON.stringify(events)}, 'start\\n');
    setTimeout(() => appendFileSync(${JSON.stringify(events)}, 'end\\n'), 300);
  `,
    ),
  );
  writeFileSync(config, JSON.stringify(commands));
  // An absent override, rather than an empty string, exercises the default.
  const previous = process.env.CI_PARALLEL;
  delete process.env.CI_PARALLEL;
  t.after(() => {
    if (previous === undefined) delete process.env.CI_PARALLEL;
    else process.env.CI_PARALLEL = previous;
  });
  const result = await cli(['default-cap', config]);
  assert.equal(result.status, 0, result.output);
  let active = 0;
  let peak = 0;
  for (const event of readFileSync(events, 'utf8').trim().split('\n')) {
    active += event === 'start' ? 1 : -1;
    peak = Math.max(peak, active);
  }
  assert.equal(peak, 3);
  assert.equal(active, 0);
});

test('spawn errors are failures and do not prevent other commands', async () => {
  const { status, output } = await capture([
    { label: 'missing', command: ['this-ci-executable-does-not-exist'] },
    task('ok', "console.log('still ran')"),
  ]);
  assert.equal(status, 1);
  assert.match(output, /stage=missing seconds=\d+\.\d status=127/);
  assert.match(output, /still ran/);
  assert.match(output, /Failed commands: missing/);
});

test('invalid caps and dependency graphs fail before commands start', async () => {
  for (const concurrency of [0, -1, 1.5, NaN, Infinity]) {
    await assert.rejects(capture([task('ok', '')], { concurrency }), /positive integer/);
  }
  for (const tasks of [
    [task('same', ''), task('same', '')],
    [task('one', '', ['unknown'])],
    [task('one', '', ['two']), task('two', '', ['one'])],
  ]) {
    await assert.rejects(capture(tasks), /label|dependency/);
  }
});

test('CI plan retains every developer check and enforces reader/write ordering', () => {
  const plan = JSON.parse(readFileSync(new URL('./ci-check.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const original = manifest.scripts.check.split(' && ').flatMap((command) =>
    command === 'npm run typecheck' ? manifest.scripts.typecheck.split(' && ') : [command],
  );
  const actual = plan
    // CI-only additions: the runner's, the image-reuse helpers', the app typecheck's and the planner's own tests.
    .filter(
      ({ label }) =>
        !['ci-parallel-tests', 'ci-image-tests', 'typecheck-apps-tests', 'ci-plan-tests'].includes(label),
    )
    .map(({ label, command }) => (label === 'typecheck' ? 'tsc -b --noEmit' : command.join(' ')));
  assert.deepEqual(actual.sort(), original.sort());
  const dependencies = Object.fromEntries(plan.map(({ label, after }) => [label, after ?? []]));
  assert.deepEqual(dependencies['typecheck-apps'], ['typecheck']);
  assert.deepEqual(dependencies.lint, ['sdk-report']);
  for (const reader of ['typecheck-apps', 'lint', 'docs-lint', 'sdk-report']) {
    assert.ok(dependencies.vitest.includes(reader));
  }
});
