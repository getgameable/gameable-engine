import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  createFakeRegistry,
  createNpmAdapter,
  publicationPlan,
  publishRelease,
  registryUrl,
} from './publish.mjs';
import { packedPackage } from './pack-output.mjs';

const REGISTRY = 'https://registry.test/npm/';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'publish-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inventory = ['dependency', 'consumer', 'independent'].map((name) => ({ name, path: name }));
  for (const pkg of inventory) {
    mkdirSync(join(directory, pkg.path));
    writeFileSync(
      join(directory, pkg.path, 'package.json'),
      JSON.stringify({
        name: pkg.name,
        version: '1.2.3',
        ...(pkg.name === 'consumer' ? { dependencies: { dependency: '1.2.3' } } : {}),
      }),
    );
  }
  const versions = { consumer: '1.2.3', independent: '1.2.3', dependency: '1.2.3' };
  const plan = publicationPlan(versions, inventory, directory);
  return { directory: join(directory, 'output'), plan, inventory, versions, repository: directory };
}
const run = (f, adapter, options = {}) =>
  publishRelease({
    ...f,
    adapter,
    registry: REGISTRY,
    ...options,
  });

test('manifest is an exact allow-list and orders dependencies before consumers', (t) => {
  const f = fixture(t);
  assert.deepEqual(
    f.plan.map((p) => p.name),
    ['dependency', 'consumer', 'independent'],
  );
  for (const versions of [{ unknown: '1.0.0' }, { consumer: '9.0.0' }, {}, []]) {
    assert.throws(() => publicationPlan(versions, f.inventory, f.repository));
  }
  writeFileSync(
    join(f.repository, 'dependency/package.json'),
    JSON.stringify({
      name: 'dependency',
      version: '1.2.3',
      dependencies: { consumer: '1.2.3' },
    }),
  );
  assert.throws(() => publicationPlan(f.versions, f.inventory, f.repository), /cycle/);
});

test('dry run only probes and does not create output or build/pack/upload', async (t) => {
  const f = fixture(t);
  const adapter = createFakeRegistry({ present: ['dependency@1.2.3'] });
  const result = await run(f, adapter, { dryRun: true });
  assert.equal(result.outcomes.dependency.status, 'existing');
  assert.equal(result.outcomes.consumer.status, 'would-publish');
  assert.deepEqual(
    adapter.calls,
    f.plan.map((p) => `probe ${p.name}`),
  );
  assert.equal(existsSync(f.directory), false);
});

test('builds and packs once, publishes missing versions in dependency order, saves manifest/outcomes', async (t) => {
  const f = fixture(t);
  const adapter = createFakeRegistry({ present: ['independent@1.2.3'] });
  assert.equal((await run(f, adapter)).failed, 0);
  assert.deepEqual(
    adapter.calls.filter((c) => !c.startsWith('probe')),
    [
      'build dependency',
      'pack dependency',
      'publish dependency',
      'build consumer',
      'pack consumer',
      'publish consumer',
    ],
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(f.directory, 'manifest.json'))).packages,
    Object.fromEntries(f.plan.map((p) => [p.name, p.version])),
  );
  assert.equal(
    JSON.parse(readFileSync(join(f.directory, 'outcomes.json'))).outcomes.consumer.status,
    'published',
  );
});

test('partial failure blocks dependents, continues independent packages and retries saved archive', async (t) => {
  const f = fixture(t);
  const errors = { dependency: 'upload timeout' };
  const adapter = createFakeRegistry({ publishErrors: errors });
  const first = await run(f, adapter);
  assert.equal(first.failed, 2);
  assert.equal(first.outcomes.consumer.status, 'blocked');
  assert.equal(first.outcomes.independent.status, 'published');
  assert.equal(first.outcomes.dependency.phase, 'publish');
  delete errors.dependency;
  adapter.calls.length = 0;
  const retried = await run(f, adapter);
  assert.equal(retried.failed, 0);
  assert.equal(adapter.calls.filter((c) => c === 'pack dependency').length, 0);
  assert.equal(adapter.calls.filter((c) => c === 'publish independent').length, 0);
  assert.ok(
    adapter.calls.indexOf('publish dependency') < adapter.calls.indexOf('publish consumer'),
  );
});

test('create-gameable goes last and is blocked while any package has failed', async (t) => {
  const f = fixture(t);
  const name = 'create-gameable';
  mkdirSync(join(f.repository, name));
  writeFileSync(
    join(f.repository, name, 'package.json'),
    JSON.stringify({ name, version: '1.2.3' }),
  );
  // First in the manifest, and naming no dependency of its own.
  const plan = publicationPlan(
    { [name]: '1.2.3', ...f.versions },
    [{ name, path: name }, ...f.inventory],
    f.repository,
  );
  assert.equal(plan.at(-1).name, name);
  const errors = { independent: 'upload timeout' };
  const adapter = createFakeRegistry({ publishErrors: errors });
  const first = await run({ ...f, plan }, adapter);
  assert.equal(first.outcomes[name].status, 'blocked');
  assert.equal(first.outcomes.consumer.status, 'published');
  assert.ok(!adapter.calls.includes(`publish ${name}`));
  delete errors.independent;
  const retried = await run({ ...f, plan }, adapter);
  assert.equal(retried.failed, 0);
  assert.equal(retried.outcomes[name].status, 'published');
});

test('probe errors stop all mutation and record failure without sensitive diagnostics', async (t) => {
  const f = fixture(t);
  const adapter = createFakeRegistry({ probeErrors: { consumer: 'secret diagnostic' } });
  await assert.rejects(run(f, adapter), /probe failed for consumer/);
  assert.ok(adapter.calls.every((c) => c.startsWith('probe')));
  const saved = readFileSync(join(f.directory, 'outcomes.json'), 'utf8');
  assert.equal(saved.includes('secret diagnostic'), false);
  assert.equal(JSON.parse(saved).outcomes.consumer.phase, 'probe');
});

test('accepts upload races only when a fresh probe confirms the version', async (t) => {
  const f = fixture(t);
  const adapter = createFakeRegistry();
  const publish = adapter.publish;
  adapter.publish = async (pkg) => {
    await publish(pkg);
    throw new Error('response lost');
  };
  const result = await run(f, adapter);
  assert.equal(result.failed, 0);
  assert.ok(Object.values(result.outcomes).every((o) => o.status === 'existing'));
});

test('rejects changed archives and retry destinations for other manifests/registries', async (t) => {
  const f = fixture(t);
  const adapter = createFakeRegistry({ publishErrors: { dependency: 'failed' } });
  const first = await run(f, adapter);
  writeFileSync(first.outcomes.dependency.artifact.path, 'changed');
  adapter.calls.length = 0;
  assert.equal((await run(f, adapter)).outcomes.dependency.status, 'error');
  assert.equal(adapter.calls.includes('publish dependency'), false);
  await assert.rejects(run(f, adapter, { registry: 'https://other.test/' }), /different registry/);
  await assert.rejects(
    run({ ...f, plan: f.plan.slice(1) }, adapter),
    /different registry or publish manifest/,
  );
});

test('private world cannot be sent to a different registry', async (t) => {
  const f = fixture(t);
  f.plan[0].privateRegistry = true;
  const adapter = createFakeRegistry();
  await assert.rejects(
    run(f, adapter, { registry: 'https://public.test/', privateRegistry: REGISTRY }),
    /private registry/,
  );
  await assert.rejects(run(f, adapter, { privateRegistry: '' }), /GAMEABLE_PRIVATE_REGISTRY/);
  assert.deepEqual(adapter.calls, []);
});

test("npm reports npm's own error code, never its other output", async () => {
  const pkg = { name: '@gameable/xr', version: '0.0.0' };
  const failing = (stdout) => createNpmAdapter(REGISTRY, () => ({ status: 1, stdout }));
  await assert.rejects(
    failing(JSON.stringify({ error: { code: 'EPRIVATE', summary: 'token=secret' } })).probe(pkg),
    /^Error: Registry probe failed \(EPRIVATE\)$/,
  );
  for (const junk of ['//registry/:_authToken=abc', 'E400 and more', 'npm_xyz']) {
    await assert.rejects(
      failing(JSON.stringify({ error: { code: junk } })).probe(pkg),
      /^Error: Registry probe failed \(NPM_FAILED\)$/,
    );
  }
});

test('npm probe treats only E404 as absence and keeps auth/network failures fatal', async () => {
  const pkg = { name: '@gameable/sdk', version: '1.2.3' };
  for (const code of ['E404', 'E401', 'E403', 'ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT']) {
    const adapter = createNpmAdapter(REGISTRY, () => ({
      status: 1,
      stdout: JSON.stringify({ error: { code, summary: 'sensitive' } }),
    }));
    if (code === 'E404') assert.equal(await adapter.probe(pkg), false);
    else
      await assert.rejects(
        adapter.probe(pkg),
        new RegExp(`^Error: Registry probe failed \\(${code}\\)$`),
      );
  }
  await assert.rejects(
    createNpmAdapter(REGISTRY, () => ({
      status: 1,
      error: new Error('spawn failed'),
      stdout: '{"error":{"code":"E404"}}',
    })).probe(pkg),
  );
  assert.equal(
    await createNpmAdapter(REGISTRY, () => ({ status: 0, stdout: '"1.2.3"' })).probe(pkg),
    true,
  );
  await assert.rejects(
    createNpmAdapter(REGISTRY, () => ({ status: 0, stdout: '"9.9.9"' })).probe(pkg),
  );
});

test('npm pack output is read from npm 11 and npm 12, after lifecycle lines', () => {
  const packed = { name: '@gameable/core', filename: 'gameable-core-0.2.0.tgz', files: [] };
  const lines = '\n> @gameable/core@0.2.0 prepack\n> node pack.mjs\n\n[info] packing\n';
  for (const value of [[packed], { '@gameable/core': packed }])
    for (const before of ['', lines])
      assert.deepEqual(packedPackage(`${before}${JSON.stringify(value, null, 2)}\n`), packed);
  for (const output of ['', 'npm notice\n', '[\n]\n', '{\n  "error": {}\n}\n'])
    assert.throws(() => packedPackage(output));
});

test('npm pack output can follow formatted JSON from a lifecycle script', () => {
  const packed = { name: '@gameable/core', filename: 'gameable-core-0.2.0.tgz', files: [] };
  const lifecycle = JSON.stringify({ step: 'packing' }, null, 2);
  for (const value of [[packed], { '@gameable/core': packed }]) {
    const report = JSON.stringify(value, null, 2);
    assert.deepEqual(packedPackage(`${lifecycle}\n${report}\n`), packed);
  }
});

test('npm publish uses the archive, selected registry and disables scripts/provenance', async () => {
  let args;
  const adapter = createNpmAdapter(REGISTRY, (value) => {
    args = value;
    return { status: 0, stdout: '{}' };
  });
  await adapter.publish({ name: 'gameable' }, '/tmp/archive.tgz');
  assert.deepEqual(args, [
    'publish',
    '/tmp/archive.tgz',
    '--ignore-scripts',
    '--json',
    '--registry',
    REGISTRY,
    '--provenance=false',
  ]);
});

test('stage mode stages the archive on npmjs, public and with provenance', async () => {
  let args;
  const adapter = createNpmAdapter(
    REGISTRY,
    (value) => {
      args = value;
      return { status: 0, stdout: '{}' };
    },
    { stage: true },
  );
  await adapter.publish({ name: '@gameable/core' }, '/tmp/archive.tgz');
  assert.deepEqual(args, [
    'stage',
    'publish',
    '/tmp/archive.tgz',
    '--ignore-scripts',
    '--json',
    '--registry',
    REGISTRY,
    '--provenance',
    '--access',
    'public',
  ]);
});

test('stage mode counts a version waiting for approval as present, and only that version', async () => {
  const pkg = { name: '@gameable/core', version: '0.2.0' };
  const absent = { status: 1, stdout: JSON.stringify({ error: { code: 'E404' } }) };
  const adapter = (list) =>
    createNpmAdapter(REGISTRY, (args) => (args[0] === 'view' ? absent : list), { stage: true });
  const list = (...items) => ({ status: 0, stdout: JSON.stringify(items) });
  const item = (version, packageName = pkg.name) => ({ id: '7', packageName, version });
  assert.equal(await adapter(list(item('0.1.0'), item('0.2.0'))).probe(pkg), true);
  assert.equal(await adapter(list(item('0.1.0'))).probe(pkg), false);
  assert.equal(await adapter(list(item('0.2.0', '@gameable/sdk'))).probe(pkg), false);
  // An empty list is an answer: nothing is staged.
  assert.equal(await adapter(list()).probe(pkg), false);
  // A failed lookup is not an answer, whatever its reason.
  for (const error of ['E503', 'E401', 'E404'])
    await assert.rejects(
      adapter({ status: 1, stdout: JSON.stringify({ error: { code: error } }) }).probe(pkg),
      new RegExp(`Staging lookup failed \\(${error}\\)`),
    );
  await assert.rejects(
    adapter({ status: null, error: new Error('timeout'), stdout: '' }).probe(pkg),
    /Staging lookup failed \(NPM_FAILED\)/,
  );
  for (const stdout of ['', 'No staged packages found.', '{}'])
    await assert.rejects(adapter({ status: 0, stdout }).probe(pkg), /returned no list/);
  // Without stage mode the list is never asked.
  const calls = [];
  const plain = createNpmAdapter(REGISTRY, (args) => (calls.push(args[0]), absent));
  assert.equal(await plain.probe(pkg), false);
  assert.deepEqual(calls, ['view']);
});

test('--public selects exactly the public packages, and --stage never runs offline', async () => {
  const { publicPackages } = await import('./packages.mjs');
  const cli = (...args) =>
    spawnSync(process.execPath, ['tools/release/publish.mjs', '--offline', '--dry-run', ...args], {
      cwd: new URL('../../', import.meta.url),
      encoding: 'utf8',
    });
  assert.deepEqual(
    Object.keys(JSON.parse(cli('--public').stdout).packages).sort(),
    publicPackages.map(({ name }) => name).sort(),
  );
  assert.equal(cli('--stage').status, 1);
});

test('registry URL validation excludes credentials and CLI works offline', () => {
  assert.equal(registryUrl('https://registry.test/npm'), 'https://registry.test/npm/');
  for (const url of [
    'file:///tmp/npm',
    'https://user:password@registry.test/',
    'https://registry.test/?token=x',
  ])
    assert.throws(() => registryUrl(url));
  const result = spawnSync(
    process.execPath,
    ['tools/release/publish.mjs', '--dry-run', '--offline'],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).failed, 0);
});

test('offline artifacts cannot be reused by the real registry adapter', async (t) => {
  const f = fixture(t);
  await run(f, createFakeRegistry({ publishErrors: { dependency: 'failed' } }));
  const real = createNpmAdapter(REGISTRY, () => {
    throw new Error('must not run npm');
  });
  await assert.rejects(run(f, real), /different registry or publish manifest/);
});

test('probe outcomes retain safe auth and network error codes', async (t) => {
  const f = fixture(t);
  const adapter = createFakeRegistry();
  adapter.probe = async () => {
    throw Object.assign(new Error('hidden details'), { code: 'E403' });
  };
  await assert.rejects(run(f, adapter), /E403/);
  const state = JSON.parse(readFileSync(join(f.directory, 'outcomes.json'), 'utf8'));
  assert.equal(state.outcomes.dependency.code, 'E403');
  assert.ok(!JSON.stringify(state).includes('hidden details'));
});

test('every published package strips its private flag when packed', async () => {
  const { publishPackages } = await import('./packages.mjs');
  const missing = publishPackages.filter(({ path }) => {
    const manifest = JSON.parse(
      readFileSync(new URL(`../../${path}/package.json`, import.meta.url), 'utf8'),
    );
    const scripts = manifest.scripts ?? {};
    // Only a manifest marked private needs pack-package.mjs to clear the flag before npm sees it.
    return (
      manifest.private === true &&
      (!scripts.prepack?.includes('pack-package.mjs') ||
        !scripts.postpack?.includes('pack-package.mjs --restore'))
    );
  });
  // npm refuses a package whose packed manifest still says private (EPRIVATE).
  assert.deepEqual(
    missing.map(({ name }) => name),
    [],
  );
});
