import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getDependencyReleaseLine, getReleaseLine } from './changelog.mjs';
import { packages, publishPackages } from './packages.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const config = read(join(root, '.changeset/config.json'));
const core = [
  '@gameable/core',
  '@gameable/sdk',
  '@gameable/wasm-host',
  '@gameable/assets',
  '@gameable/input',
  '@gameable/audio',
  '@gameable/physics-jolt',
  '@gameable/splat',
];
const cli = fileURLToPath(import.meta.resolve('@changesets/cli/bin.js'));
// Use the planner dependencies resolved by the pinned CLI, without depending on
// CLI status's git comparison or creating commits in tests.
const cliRequire = createRequire(cli);
const load = (name) => import(pathToFileURL(cliRequire.resolve(name)).href);
const { getPackages } = await load('@manypkg/get-packages');
const { readConfig } = await load('@changesets/config');
const { readChangesets } = await load('@changesets/read');
const { readPreState } = await load('@changesets/pre');
const { assembleReleasePlan } = await load('@changesets/assemble-release-plan');

// Only package manifests/configuration are copied. Versioning never sees source,
// assets, the real lockfile, git history, or a publish lifecycle script.
function fixture(t, { version = '0.0.0', peers } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gameable-changesets-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.changeset'));
  mkdirSync(join(dir, 'tools/release'), { recursive: true });
  copyFileSync(join(root, 'tools/release/changelog.mjs'), join(dir, 'tools/release/changelog.mjs'));
  write(join(dir, '.changeset/config.json'), config);
  write(join(dir, 'package.json'), {
    name: 'release-fixture',
    private: true,
    type: 'module',
    workspaces: read(join(root, 'package.json')).workspaces,
  });
  // Presence of an npm lock identifies the workspace root to @manypkg.
  write(join(dir, 'package-lock.json'), { lockfileVersion: 3, packages: {} });
  for (const pkg of packages) {
    const manifest = read(join(root, pkg.path, 'package.json'));
    delete manifest.scripts;
    if (version) {
      manifest.version = version;
      for (const kind of [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ]) {
        for (const name of Object.keys(manifest[kind] ?? {})) {
          if (!packages.some((item) => item.name === name)) continue;
          manifest[kind][name] = kind === 'peerDependencies' ? (peers ?? `^${version}`) : version;
        }
      }
    }
    const path = join(dir, pkg.path, 'package.json');
    mkdirSync(dirname(path), { recursive: true });
    write(path, manifest);
  }
  const run = (...args) =>
    execFileSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, CI: 'true', NO_COLOR: '1' },
      timeout: 60_000,
      stdio: 'pipe',
    });
  return {
    dir,
    run,
    manifest: (name) =>
      read(join(dir, packages.find((pkg) => pkg.name === name).path, 'package.json')),
    changeset(name, type) {
      writeFileSync(
        join(dir, '.changeset/fixture.md'),
        `---\n"${name}": ${type}\n---\n\nImprove the engine.\n`,
      );
    },
    async plan() {
      const workspaces = await getPackages(dir);
      const parsed = await readConfig(dir, workspaces);
      assert.equal(parsed.errors, undefined);
      const plan = assembleReleasePlan(
        await readChangesets(dir),
        workspaces,
        parsed.config,
        await readPreState(dir),
      );
      return plan.releases.filter((release) => release.type !== 'none');
    },
  };
}

test('config follows publication intent and exactly one explicit eight-package fixed group', () => {
  assert.deepEqual(config.fixed, [core]);
  assert.deepEqual(
    config.fixed[0].toSorted(),
    packages
      .filter((pkg) => pkg.cohort === 'core')
      .map((pkg) => pkg.name)
      .sort(),
  );
  assert.deepEqual(config.linked, []);
  assert.deepEqual(
    config.ignore.toSorted(),
    packages
      .filter((pkg) => !pkg.publish)
      .map((pkg) => pkg.name)
      .sort(),
  );
  assert.equal(config.commit, false);
  assert.equal(config.baseBranch, 'main');
  assert.equal(config.access, 'restricted');
  assert.equal(config.updateInternalDependencies, 'patch');
  assert.deepEqual(config.privatePackages, { version: true, tag: false });
  assert.equal(read(join(root, 'package.json')).devDependencies['@changesets/cli'], '3.0.3');
});

test('optional modules declare core support as peers and exact development pins', () => {
  for (const pkg of packages.filter((pkg) => pkg.category === 'optional')) {
    const manifest = read(join(root, pkg.path, 'package.json'));
    assert.ok(manifest.peerDependencies['@gameable/core'], pkg.name);
    for (const name of core) {
      assert.equal(manifest.dependencies?.[name], undefined, `${pkg.name}: core must be a peer`);
      if (!manifest.peerDependencies[name]) continue;
      const actual = read(
        join(root, packages.find((item) => item.name === name).path, 'package.json'),
      ).version;
      assert.equal(manifest.peerDependencies[name], `^${actual}`, `${pkg.name}: ${name}`);
      assert.equal(manifest.devDependencies[name], actual, `${pkg.name}: ${name}`);
    }
  }
});

test('core minor moves all eight together and updates out-of-range zero-major peers', async (t) => {
  const f = fixture(t);
  f.changeset('@gameable/sdk', 'minor');
  const plan = await f.plan();
  assert.deepEqual(
    plan
      .filter((p) => core.includes(p.name))
      .map((p) => [p.name, p.type, p.newVersion])
      .sort(),
    core.map((name) => [name, 'minor', '0.1.0']).sort(),
  );
  for (const pkg of packages.filter((pkg) => pkg.category === 'optional' && pkg.publish)) {
    assert.equal(plan.find((p) => p.name === pkg.name)?.type, 'patch', pkg.name);
  }
  assert.ok(plan.every((p) => !config.ignore.includes(p.name)));
  f.run('version');
  for (const pkg of packages.filter((pkg) => pkg.category === 'optional' && pkg.publish)) {
    const before = read(join(root, pkg.path, 'package.json'));
    const after = f.manifest(pkg.name);
    for (const name of core.filter((name) => before.peerDependencies[name])) {
      assert.equal(after.peerDependencies[name], '^0.1.0', `${pkg.name}: ${name}`);
      assert.equal(after.devDependencies[name], '0.1.0', `${pkg.name}: ${name}`);
    }
  }
  const changelog = readFileSync(join(f.dir, 'packages/sdk/CHANGELOG.md'), 'utf8');
  assert.match(changelog, /Improve the engine\./);
  assert.doesNotMatch(changelog, /https?:|commit|pull\//);
});

test('an optional bump does not release core or unrelated optional modules', async (t) => {
  const f = fixture(t);
  f.changeset('@gameable/voice', 'minor');
  assert.deepEqual(
    (await f.plan()).map((p) => [p.name, p.newVersion]),
    [['@gameable/voice', '0.1.0']],
  );
  f.run('version');
  for (const name of core) assert.equal(f.manifest(name).version, '0.0.0');
});

test('compatible stable peers advance their floor without an optional release', async (t) => {
  const f = fixture(t, { version: '1.0.0', peers: '^1.0.0' });
  f.changeset('@gameable/core', 'minor');
  const plan = await f.plan();
  for (const name of core) assert.equal(plan.find((p) => p.name === name).newVersion, '1.1.0');
  const optional = packages.filter((pkg) => pkg.category === 'optional');
  assert.ok(plan.every((p) => !optional.some((pkg) => pkg.name === p.name)));
  f.run('version');
  assert.equal(f.manifest('@gameable/voice').peerDependencies['@gameable/core'], '^1.1.0');
  assert.equal(f.manifest('@gameable/voice').devDependencies['@gameable/core'], '1.1.0');
  assert.equal(f.manifest('@gameable/voice').version, '1.0.0');
});

test('a major core release advances the fixed cohort and patches out-of-range peers', async (t) => {
  const f = fixture(t, { version: '1.0.0' });
  f.changeset('@gameable/core', 'major');
  const plan = await f.plan();
  for (const name of core) assert.equal(plan.find((p) => p.name === name).newVersion, '2.0.0');
  assert.equal(plan.find((p) => p.name === '@gameable/voice').type, 'patch');
  f.run('version');
  assert.equal(f.manifest('@gameable/voice').peerDependencies['@gameable/core'], '^2.0.0');
});

test('prerelease planning keeps all eight core versions together', async (t) => {
  const f = fixture(t);
  f.run('pre', 'enter', 'next');
  f.changeset('@gameable/core', 'minor');
  const plan = await f.plan();
  for (const name of core)
    assert.equal(plan.find((p) => p.name === name).newVersion, '0.1.0-next.0');
  f.run('version');
  assert.equal(f.manifest('@gameable/voice').peerDependencies['@gameable/core'], '^0.1.0-next.0');
});

test('public changelog generator ignores internal commit metadata', () => {
  assert.equal(
    getReleaseLine({ summary: 'Improve playback.\nMore detail.', commit: 'internal-sha' }),
    '- Improve playback.\n  More detail.',
  );
  assert.equal(
    getDependencyReleaseLine(
      [{ commit: 'internal-sha' }],
      [{ name: '@gameable/core', newVersion: '0.1.0' }],
    ),
    '- Updated dependencies:\n  - @gameable/core@0.1.0',
  );
  assert.equal(getDependencyReleaseLine([], []), '');
});

test('exact release manifest matches only the intended publish set', () => {
  const expected = Object.fromEntries(
    publishPackages.map(({ name, path }) => [name, read(join(root, path, 'package.json')).version]),
  );
  assert.deepEqual(read(join(root, 'tools/release/versions.json')), { packages: expected });
  execFileSync(process.execPath, [join(root, 'tools/release/pins.mjs'), '--check']);
});
