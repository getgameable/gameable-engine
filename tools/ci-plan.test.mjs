import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('./ci-plan.mjs', import.meta.url));
const tasks = [
  { label: 'typecheck', command: ['tsc', '-b'] },
  { label: 'sdk-report', command: ['sdk-report'] },
  { label: 'docs-lint', command: ['docs-lint'] },
  { label: 'typecheck-apps', command: ['apps'], after: ['typecheck'] },
  { label: 'lint', command: ['lint'], after: ['sdk-report'] },
  { label: 'cheap-tests', command: ['node', '--test', 'cheap.test.mjs'] },
  { label: 'game-api', command: ['game-api'] },
  { label: 'future-check', command: ['future'], after: ['typecheck', 'cheap-tests'] },
  { label: 'constructor', command: ['unknown-label'] },
  {
    label: 'vitest',
    command: ['vitest'],
    after: ['typecheck-apps', 'lint', 'docs-lint', 'sdk-report'],
  },
];

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'ci-plan-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function write(file, text) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
  }
  function json(file, value) {
    write(file, `${JSON.stringify(value, null, 2)}\n`);
  }
  function git(...args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  function commit() {
    git('add', '.');
    git(
      '-c', 'user.name=CI Planner Test',
      '-c', 'user.email=ci-plan@example.invalid',
      '-c', 'commit.gpgsign=false',
      'commit', '-qm', 'fixture',
    );
    return git('rev-parse', 'HEAD');
  }
  function change(files) {
    for (const file of files) write(file, `changed ${file}\n`);
    return commit();
  }
  json('package.json', {
    private: true,
    workspaces: ['packages/*', 'templates/*', 'examples/*', 'fixtures/*'],
  });
  const members = {
    'packages/a': {},
    'packages/a-foo': {},
    'packages/b': { dependencies: { '@test/a': '*' } },
    'packages/sdk': {},
    'examples/x': { dependencies: { '@test/b': '*' } },
    'examples/play': {},
    'templates/t': {},
    'fixtures/f': {},
  };
  for (const [dir, deps] of Object.entries(members)) {
    json(`${dir}/package.json`, { name: `@test/${dir.split('/')[1]}`, ...deps });
    json(`${dir}/tsconfig.json`, {});
    write(`${dir}/src/main.ts`, 'initial\n');
  }
  write('docs/guide.md', 'initial\n');
  json('tools/ci-check.json', tasks);
  git('init', '-q', '--initial-branch=main');
  const base = commit();
  function run(args = [], { summary = true, defaults = true, runCwd = cwd } = {}) {
    const out = join(cwd, 'plan.json');
    const summaryFile = join(cwd, 'summary.json');
    const result = spawnSync(process.execPath, [
      script,
      ...(defaults ? ['--base', base, '--out', out] : []),
      ...(summary ? ['--summary', summaryFile] : []),
      ...args,
    ], { cwd: runCwd, encoding: 'utf8' });
    if (result.status !== 0) return result;
    return {
      ...result,
      plan: JSON.parse(readFileSync(out, 'utf8')),
      summary: summary ? JSON.parse(readFileSync(summaryFile, 'utf8')) : undefined,
      raw: readFileSync(out, 'utf8'),
    };
  }
  return { cwd, base, write, json, git, commit, change, run };
}

function success(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^(full|partial): .*; \d+ changed files; affected: .*; dropped: /);
}

const task = (result, label) => result.plan.find((entry) => entry.label === label);
const command = (result, label) => task(result, label)?.command;

function full(result, reason) {
  success(result);
  assert.equal(result.summary.mode, 'full');
  assert.match(result.summary.reason, reason);
  assert.deepEqual(result.plan, tasks);
  assert.equal(result.raw, `${JSON.stringify(tasks, null, 2)}\n`);
  assert.deepEqual(result.summary.dropped, []);
  assert.equal(result.summary.boundary, true);
  assert.equal(result.summary.raceOnline, true);
}

test('independent app narrows commands, keeps unknown checks and prunes after lists', (t) => {
  const repo = fixture(t);
  repo.change(['templates/t/src/main.ts']);
  const result = repo.run();
  success(result);
  assert.deepEqual(result.summary, {
    mode: 'partial', reason: 'changed workspaces and dependents', base: repo.base,
    changed: ['templates/t/src/main.ts'], affected: ['templates/t'],
    dropped: ['docs-lint', 'sdk-report', 'typecheck'], boundary: false, raceOnline: false,
  });
  assert.deepEqual(command(result, 'typecheck-apps'), ['node', 'tools/typecheck-apps.mjs', 'templates/t']);
  assert.deepEqual(command(result, 'lint'), [
    'node',
    'node_modules/eslint/bin/eslint.js',
    '--no-error-on-unmatched-pattern',
    'templates/t',
  ]);
  assert.deepEqual(command(result, 'vitest'), [
    'node', 'node_modules/vitest/vitest.mjs', 'run', '--passWithNoTests', 'templates/t/',
  ]);
  for (const label of ['cheap-tests', 'game-api', 'constructor']) {
    assert.deepEqual(task(result, label), tasks.find((entry) => entry.label === label));
  }
  assert.deepEqual(task(result, 'future-check'), {
    label: 'future-check', command: ['future'], after: ['cheap-tests'],
  });
  assert.deepEqual(task(result, 'typecheck-apps').after, []);
  assert.deepEqual(task(result, 'lint').after, []);
  assert.deepEqual(task(result, 'vitest').after, ['typecheck-apps', 'lint']);
  assert.deepEqual(result.plan.map(({ label }) => label),
    tasks.map(({ label }) => label).filter((label) => !result.summary.dropped.includes(label)));
});

test('package changes include transitive dependents and boundary tests', (t) => {
  const repo = fixture(t);
  repo.change(['packages/a/src/main.ts']);
  const result = repo.run();
  success(result);
  assert.equal(result.summary.mode, 'partial');
  assert.deepEqual(result.summary.affected, ['examples/x', 'packages/a', 'packages/b']);
  assert.deepEqual(command(result, 'typecheck'), [
    'node', 'node_modules/typescript/bin/tsc', '-b', '--noEmit',
    'packages/a/tsconfig.json', 'packages/b/tsconfig.json',
  ]);
  assert.deepEqual(command(result, 'typecheck-apps'), ['node', 'tools/typecheck-apps.mjs', 'examples/x']);
  assert.deepEqual(command(result, 'lint').slice(3), result.summary.affected);
  assert.deepEqual(command(result, 'vitest').slice(4), [
    'examples/x/', 'packages/a/', 'packages/b/', 'tests/',
  ]);
  assert.deepEqual(task(result, 'docs-lint'), tasks[2]);
  assert.equal(task(result, 'sdk-report'), undefined);
  assert.equal(result.summary.boundary, true);
  assert.equal(result.summary.raceOnline, false);
});

test('all dependency fields contribute and cycles terminate', (t) => {
  const repo = fixture(t);
  repo.json('packages/a/package.json', { name: '@test/a', devDependencies: { '@test/b': '*' } });
  repo.json('packages/b/package.json', { name: '@test/b', peerDependencies: { '@test/a': '*' } });
  repo.json('examples/x/package.json', { name: '@test/x', optionalDependencies: { '@test/b': '*' } });
  const base = repo.commit();
  repo.change(['packages/a/src/main.ts']);
  const actual = repo.run(['--base', base, '--out', join(repo.cwd, 'plan.json')], { defaults: false });
  success(actual);
  assert.deepEqual(actual.summary.affected, ['examples/x', 'packages/a', 'packages/b']);
});

for (const file of ['docs/guide.md', 'adr/decision.md', 'README.md', 'llms-fps.txt',
  '.changeset/small-fix.md', 'specs/nested/plan.json']) {
  test(`docs-only ${file} keeps docs lint and always-run checks`, (t) => {
    const repo = fixture(t);
    repo.change([file]);
    const result = repo.run();
    success(result);
    assert.equal(result.summary.mode, 'partial');
    assert.deepEqual(result.summary.affected, []);
    assert.deepEqual(task(result, 'docs-lint'), tasks[2]);
    assert.deepEqual(result.summary.dropped, ['lint', 'sdk-report', 'typecheck', 'typecheck-apps', 'vitest']);
    assert.equal(result.summary.boundary, false);
    assert.equal(result.summary.raceOnline, false);
  });
}

for (const file of ['package-lock.json', 'tools/helper.mjs', 'tests/a.test.ts', '.config', 'misc/notes.md',
  '.changeset/config.json']) {
  test(`core file ${file} preserves full plan`, (t) => {
    const repo = fixture(t);
    repo.change([file]);
    full(repo.run(), new RegExp(`^core file ${file.replaceAll('.', '\\.')}$`));
  });
}

test('every partial plan runs the tests that read the whole tree, docs-only changes included', (t) => {
  for (const [file, tests] of [
    ['docs/guide.md', []],
    ['templates/t/src/main.ts', ['templates/t/']],
  ]) {
    const repo = fixture(t);
    repo.write('tools/games/host.test.mjs', 'initial\n');
    repo.write('tools/public/denylist.test.mjs', 'initial\n');
    const base = repo.commit();
    repo.change([file]);
    const result = repo.run(['--base', base, '--out', join(repo.cwd, 'plan.json')], { defaults: false });
    success(result);
    assert.equal(result.summary.mode, 'partial');
    assert.deepEqual(command(result, 'vitest').slice(4), [
      ...tests, 'tools/games/host.test.mjs', 'tools/public/denylist.test.mjs',
    ]);
  }
});

test('docs tooling keeps only docs lint, its Vitest directory and always-run checks', (t) => {
  const repo = fixture(t);
  repo.change(['tools/docs/x.mjs']);
  const result = repo.run();
  success(result);
  assert.equal(result.summary.mode, 'partial');
  assert.deepEqual(result.summary.affected, []);
  assert.deepEqual(task(result, 'docs-lint'), tasks[2]);
  assert.deepEqual(command(result, 'vitest').slice(4), ['tools/docs/']);
  assert.deepEqual(result.summary.dropped, ['lint', 'sdk-report', 'typecheck', 'typecheck-apps']);
  assert.deepEqual(task(result, 'vitest').after, ['docs-lint']);
  assert.equal(result.summary.boundary, false);
  assert.equal(result.summary.raceOnline, false);
});

test('docs tooling and an app combine their checks without adding workspaces', (t) => {
  const repo = fixture(t);
  repo.change(['tools/docs/x.mjs', 'templates/t/src/main.ts']);
  const result = repo.run();
  success(result);
  assert.equal(result.summary.mode, 'partial');
  assert.deepEqual(result.summary.affected, ['templates/t']);
  assert.deepEqual(task(result, 'docs-lint'), tasks[2]);
  assert.deepEqual(command(result, 'typecheck-apps'), ['node', 'tools/typecheck-apps.mjs', 'templates/t']);
  assert.deepEqual(command(result, 'lint').slice(3), ['templates/t']);
  assert.deepEqual(command(result, 'vitest').slice(4), ['templates/t/', 'tools/docs/']);
  assert.deepEqual(result.summary.dropped, ['sdk-report', 'typecheck']);
  assert.equal(result.summary.boundary, false);
  assert.equal(result.summary.raceOnline, false);
});

for (const count of [10, 12]) {
  test(`human summary caps ${count} affected dirs while JSON retains all`, (t) => {
    const repo = fixture(t);
    const dirs = Array.from({ length: 18 }, (_, i) => `examples/app-${String(i).padStart(2, '0')}`);
    for (const dir of dirs) repo.json(`${dir}/package.json`, { name: `@test/${dir.split('/')[1]}` });
    const base = repo.commit();
    const affected = dirs.slice(0, count);
    repo.change(affected.map((dir) => `${dir}/src/main.ts`));
    const result = repo.run(['--base', base, '--out', join(repo.cwd, 'plan.json')], { defaults: false });
    success(result);
    assert.equal(result.summary.mode, 'partial');
    assert.deepEqual(result.summary.affected, affected);
    const expected = affected.slice(0, 10).join(', ') + (count > 10 ? ` (+${count - 10} more)` : '');
    assert.equal(result.stdout.split('affected: ')[1].split(';')[0], expected);
    assert.deepEqual(command(result, 'lint').slice(3), affected);
    if (count > 10) {
      const forced = repo.run(['--base', base, '--full', '--out', join(repo.cwd, 'plan.json')], { defaults: false });
      full(forced, /^forced$/);
      assert.deepEqual(forced.summary.affected, affected);
      assert.equal(forced.stdout.split('affected: ')[1].split(';')[0], expected);
    }
  });
}

test('exactly half of workspaces affected gives full plan', (t) => {
  const repo = fixture(t);
  repo.change(['packages/a/src/main.ts', 'templates/t/src/main.ts']);
  full(repo.run(), /^4 of 8 workspaces affected$/);
});

test('unknown base falls back to full', (t) => {
  const repo = fixture(t);
  const result = repo.run(['--base', 'missing-base', '--out', join(repo.cwd, 'plan.json')], { defaults: false });
  full(result, /^base missing-base not found$/);
  assert.equal(result.summary.base, null);
});

test('forced full preserves full plan and takes precedence over git fallback', (t) => {
  const repo = fixture(t);
  repo.change(['templates/t/src/main.ts']);
  full(repo.run(['--full']), /^forced$/);
  full(repo.run(['--full', '--base', 'missing', '--out', join(repo.cwd, 'plan.json')], { defaults: false }), /^forced$/);
});

test('empty diff keeps only always-run entries', (t) => {
  const repo = fixture(t);
  const result = repo.run();
  success(result);
  assert.equal(result.summary.mode, 'partial');
  assert.deepEqual(result.summary.changed, []);
  assert.deepEqual(result.summary.affected, []);
  assert.deepEqual(result.plan.map(({ label }) => label), ['cheap-tests', 'game-api', 'future-check', 'constructor']);
  assert.equal(result.summary.boundary, false);
  assert.equal(result.summary.raceOnline, false);
});

test('SDK and play flags follow affected directories', (t) => {
  const repo = fixture(t);
  repo.change(['packages/sdk/src/main.ts', 'examples/play/src/main.ts']);
  const result = repo.run();
  success(result);
  assert.equal(result.summary.mode, 'partial');
  assert.deepEqual(task(result, 'sdk-report'), tasks[1]);
  assert.equal(result.summary.boundary, true);
  assert.equal(result.summary.raceOnline, true);
});

test('fixture changes omit app typechecks and package-only checks', (t) => {
  const repo = fixture(t);
  repo.change(['fixtures/f/src/main.ts']);
  const result = repo.run();
  success(result);
  assert.equal(task(result, 'typecheck-apps'), undefined);
  assert.deepEqual(command(result, 'vitest').slice(4), ['fixtures/f/']);
  assert.equal(task(result, 'docs-lint'), undefined);
});

test('play alone enables raceOnline without boundary', (t) => {
  const repo = fixture(t);
  repo.change(['examples/play/src/main.ts']);
  const result = repo.run();
  success(result);
  assert.equal(result.summary.boundary, false);
  assert.equal(result.summary.raceOnline, true);
});

test('workspaces without tsconfig omit compiler commands but keep other checks', (t) => {
  const repo = fixture(t);
  rmSync(join(repo.cwd, 'packages/sdk/tsconfig.json'));
  rmSync(join(repo.cwd, 'templates/t/tsconfig.json'));
  repo.commit();
  const result = repo.run();
  success(result);
  assert.deepEqual(result.summary.affected, ['packages/sdk', 'templates/t']);
  assert.equal(task(result, 'typecheck'), undefined);
  assert.equal(task(result, 'typecheck-apps'), undefined);
  assert.ok(task(result, 'lint'));
  assert.ok(task(result, 'docs-lint'));
  assert.ok(task(result, 'vitest'));
});

test('merge-base excludes changes made only on the base branch; explicit head is honored', (t) => {
  const repo = fixture(t);
  repo.git('checkout', '-qb', 'topic');
  const head = repo.change(['templates/t/src/main.ts']);
  repo.git('checkout', '-q', 'main');
  const base = repo.change(['core-config.json']);
  const result = repo.run(['--base', base, '--head', head, '--out', join(repo.cwd, 'plan.json')], { defaults: false });
  success(result);
  assert.equal(result.summary.base, repo.base);
  assert.equal(result.summary.mode, 'partial');
  assert.deepEqual(result.summary.changed, ['templates/t/src/main.ts']);
});

test('rename accounts for both original and destination workspace', (t) => {
  const repo = fixture(t);
  repo.git('mv', 'templates/t/src/main.ts', 'examples/play/src/moved.ts');
  repo.commit();
  const result = repo.run();
  success(result);
  assert.deepEqual(result.summary.affected, ['examples/play', 'templates/t']);
  assert.deepEqual(result.summary.changed, ['examples/play/src/moved.ts', 'templates/t/src/main.ts']);
});

test('invalid head and unrelated history fall back to full', (t) => {
  const repo = fixture(t);
  full(repo.run(['--head', 'missing-head']), /^head missing-head not found$/);
  repo.git('checkout', '--orphan', 'unrelated');
  repo.commit();
  full(repo.run(), /^git merge-base failed$/);
});

test('custom check path and optional summary', (t) => {
  const repo = fixture(t);
  repo.json('custom.json', tasks);
  const result = repo.run(['--check', 'custom.json'], { summary: false });
  success(result);
  assert.equal(result.summary, undefined);
  assert.equal(result.plan.length, 4);
});

test('usage errors exit 2', (t) => {
  const repo = fixture(t);
  for (const args of [[], ['--base', 'HEAD'], ['--out', 'plan.json'],
    ['--base', 'HEAD', '--out'], ['--base', '--out', 'plan.json'],
    ['--base', 'HEAD', '--out', 'plan.json', '--wat'],
    ['--base', 'HEAD', '--base', 'HEAD', '--out', 'plan.json']]) {
    const result = repo.run(args, { defaults: false, summary: false });
    assert.equal(result.status, 2, JSON.stringify(args));
    assert.match(result.stderr, /usage:/);
  }
});
