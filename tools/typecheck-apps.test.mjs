import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { typecheckApps } from './typecheck-apps.mjs';

function fixture(t, apps = []) {
  const cwd = mkdtempSync(join(tmpdir(), 'typecheck-apps-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const app of apps) {
    mkdirSync(join(cwd, app), { recursive: true });
    writeFileSync(join(cwd, app, 'tsconfig.json'), '{}');
  }
  const tscPath = join(cwd, 'fake-tsc.mjs');
  writeFileSync(tscPath, `
import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const app = dirname(process.argv[3]).replaceAll('\\\\', '/');
const record = (event) =>
  appendFileSync(join(process.cwd(), 'events'), JSON.stringify({ app, event }) + '\\n');
record('start');
console.log(app + ': stdout start');
await new Promise((resolve) => setTimeout(resolve, app.includes('fail-a') ? 400 : 200));
console.error(app + ': stderr end');
record('finish');
process.exitCode = app.includes('fail') ? 1 : 0;
`);
  mkdirSync(join(cwd, 'tools'));
  copyFileSync(new URL('./typecheck-apps.mjs', import.meta.url), join(cwd, 'tools/typecheck-apps.mjs'));
  mkdirSync(join(cwd, 'node_modules/typescript/bin'), { recursive: true });
  writeFileSync(
    join(cwd, 'node_modules/typescript/bin/tsc'),
    `import(${JSON.stringify(pathToFileURL(tscPath).href)});`,
  );
  const events = () =>
    existsSync(join(cwd, 'events'))
      ? readFileSync(join(cwd, 'events'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
      : [];
  const cli = (args = [], jobs = '2') =>
    spawnSync(process.execPath, [join(cwd, 'tools/typecheck-apps.mjs'), ...args], {
      cwd: tmpdir(),
      env: { ...process.env, TYPECHECK_APPS_JOBS: jobs },
      encoding: 'utf8',
    });
  return { cwd, tscPath, events, cli };
}

for (const jobs of [1, 2, 3]) {
  test(`concurrency is bounded by ${jobs}`, async (t) => {
    const apps = ['examples/a', 'examples/b', 'examples/c', 'templates/d', 'templates/e'];
    const f = fixture(t, apps);
    const blocks = [];
    const result = await typecheckApps({ ...f, apps, jobs, write: (block) => blocks.push(block) });
    assert.deepEqual(result.failures, []);
    let active = 0;
    let maximum = 0;
    for (const { event } of f.events()) {
      active += event === 'start' ? 1 : -1;
      maximum = Math.max(maximum, active);
      assert.ok(active >= 0 && active <= jobs);
    }
    assert.equal(active, 0);
    assert.ok(maximum > 1 || jobs === 1, 'compiler processes overlap');
    assert.equal(blocks.length, apps.length);
    for (const app of apps) {
      const block = blocks.find((value) => value.startsWith(`[${app}]\n`));
      assert.match(
        block,
        new RegExp(
          `^\\[${app}\\]\\n${app}: stdout start\\n${app}: stderr end\\n` +
            `typecheck ok  ${app}  \\d+\\.\\d+s\\n$`,
        ),
      );
    }
  });
}

test('all apps run and failures are sorted even when they finish out of order', async (t) => {
  const apps = ['examples/fail-z', 'examples/pass', 'examples/fail-a'];
  const f = fixture(t, apps);
  const blocks = [];
  const { failures } = await typecheckApps({ ...f, apps, jobs: 3, write: (block) => blocks.push(block) });
  assert.deepEqual(failures, ['examples/fail-a', 'examples/fail-z']);
  const finished = f.events().filter(({ event }) => event === 'finish').map(({ app }) => app);
  assert.deepEqual(finished.sort(), [...apps].sort());
  assert.equal(blocks.filter((block) => block.includes('typecheck FAILED')).length, 2);
});

test('CLI validates every explicit app before running anything', (t) => {
  const f = fixture(t, ['examples/valid']);
  const result = f.cli(['examples/valid', 'examples/missing']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Missing tsconfig.json: examples[/\\]missing/);
  assert.equal(result.stdout, '');
  assert.deepEqual(f.events(), []);
});

test('CLI rejects invalid job limits before running anything', (t) => {
  const f = fixture(t, ['examples/valid']);
  for (const value of ['0', '-1', '1.5', 'abc', '', 'Infinity', '9007199254740992']) {
    const result = f.cli(['examples/valid'], value);
    assert.equal(result.status, 2, value);
    assert.match(result.stderr, /TYPECHECK_APPS_JOBS must be a positive integer/);
  }
  assert.deepEqual(f.events(), []);
});

test('CLI checks only explicit apps and checks duplicates once', (t) => {
  const f = fixture(t, ['examples/selected', 'examples/other']);
  const result = f.cli(['examples/selected', './examples/selected', 'examples/selected']);
  assert.equal(result.status, 0, result.stderr);
  const started = f.events().filter(({ event }) => event === 'start').map(({ app }) => app);
  assert.deepEqual(started, ['examples/selected']);
});

test('CLI discovers apps in path order and reports sorted failures', (t) => {
  const apps = ['templates/fail-z', 'examples/pass', 'examples/fail-a'];
  const f = fixture(t, apps);
  mkdirSync(join(f.cwd, 'examples/ignored'));
  const result = f.cli([], '1');
  assert.equal(result.status, 1);
  assert.equal(result.stderr, 'typecheck failed in: examples/fail-a, templates/fail-z\n');
  const started = f.events().filter(({ event }) => event === 'start').map(({ app }) => app);
  assert.deepEqual(started, [...apps].sort());
});

test('CLI handles no discovered apps', (t) => {
  const f = fixture(t);
  const result = f.cli();
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'typecheck-apps: nothing to check\n');
  assert.deepEqual(f.events(), []);
});

test('spawn errors fail each app without crashing the pool', async (t) => {
  const f = fixture(t, ['examples/a', 'examples/b']);
  const apps = ['examples/b', 'examples/a'].map((app) => resolve(f.cwd, app));
  const blocks = [];
  const { failures } = await typecheckApps({
    ...f,
    cwd: join(f.cwd, 'missing'),
    apps,
    jobs: 2,
    write: (block) => blocks.push(block),
  });
  assert.deepEqual(failures, apps.map((app) => app.replaceAll('\\', '/')).sort());
  assert.equal(blocks.length, 2);
  assert.ok(blocks.every((block) => block.includes('ENOENT') && block.includes('typecheck FAILED')));
});
