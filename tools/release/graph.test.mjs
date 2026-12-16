import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ENTRIES } from '../../packages/gameable/entries.mjs';
import { ALLOWED_TODAY, packages, publicPackages, publishPackages } from './packages.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const toPosix = (path) => path.replaceAll('\\', '/');
// Glob results use native separators. Keep inventory keys relative and portable,
// including absolute Windows paths when testing discovery on another platform.
const workspaceKey = (manifestPath, repoRoot = root) => {
  const path = toPosix(manifestPath);
  const relativePath =
    posix.isAbsolute(path) || /^[a-z]:\//i.test(path)
      ? posix.relative(toPosix(repoRoot), path)
      : posix.normalize(path);
  return relativePath.slice(0, -'/package.json'.length);
};
const workspacePaths = globSync(
  read('package.json').workspaces.map((path) => `${path}/package.json`),
  { cwd: root },
).sort();
const manifests = new Map(workspacePaths.map((path) => [workspaceKey(path), read(path)]));
const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
const kinds = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const edgeKey = ({ from, to, kind }) => `${from} -> ${to} (${kind})`;

// All declared kinds count for the core boundary, even development/type inputs.
const edges = packages.flatMap((pkg) =>
  kinds.flatMap((kind) =>
    Object.keys(manifests.get(pkg.path)?.[kind] ?? {}).map((to) => ({ from: pkg.name, to, kind })),
  ),
);

test('workspace discovery uses the same keys for POSIX and Windows paths', () => {
  const paths = workspacePaths.map(toPosix);
  const expected = paths.map((path) => workspaceKey(path));
  assert.deepEqual(
    paths.map((path) => workspaceKey(path.replaceAll('/', '\\'))),
    expected,
  );
  assert.deepEqual(
    paths.map((path) => workspaceKey(`D:\\repo\\${path.replaceAll('/', '\\')}`, 'D:\\repo')),
    expected,
  );
  assert.deepEqual(
    paths.map((path) => workspaceKey(`/repo/${path}`, '/repo')),
    expected,
  );
});

test('inventory declares every workspace exactly once with valid metadata', () => {
  assert.equal(byName.size, packages.length, 'duplicate package names');
  assert.equal(new Set(packages.map((pkg) => pkg.path)).size, packages.length, 'duplicate paths');
  assert.deepEqual(
    packages.map((pkg) => pkg.path).sort(),
    [...manifests.keys()].sort(),
    'undeclared or missing workspace',
  );
  for (const pkg of packages) {
    assert.equal(manifests.get(pkg.path).name, pkg.name, pkg.path);
    assert.ok(
      ['core', 'optional', 'tooling', 'asset-pack', 'app'].includes(pkg.category),
      pkg.name,
    );
    assert.equal(typeof pkg.publish, 'boolean', pkg.name);
    assert.equal(pkg.cohort, pkg.category === 'core' ? 'core' : pkg.name, pkg.name);
    if (pkg.category === 'app') assert.equal(pkg.publish, false, pkg.name);
  }
});

test('core is exactly the decided shared-version cohort', () => {
  const core = packages.filter((pkg) => pkg.cohort === 'core');
  assert.deepEqual(
    core.map((pkg) => pkg.name).sort(),
    [
      '@gameable/core',
      '@gameable/sdk',
      '@gameable/wasm-host',
      '@gameable/assets',
      '@gameable/input',
      '@gameable/audio',
      '@gameable/physics-jolt',
      '@gameable/splat',
    ].sort(),
  );
  assert.equal(
    new Set(core.map((pkg) => manifests.get(pkg.path).version)).size,
    1,
    'core versions must match',
  );
});

test('core never depends on optional modules in any dependency kind', () => {
  assert.deepEqual(ALLOWED_TODAY, [], 'optional integration exceptions must stay empty');
  const violations = edges.filter(
    ({ from, to }) =>
      byName.get(from).category === 'core' && byName.get(to)?.category === 'optional',
  );
  assert.deepEqual(violations.map(edgeKey), [], 'core -> optional dependency');
});

// Parse syntax instead of searching prose: type-only imports, re-exports and
// dynamic imports all count, including imports appearing only in core tests.
function importsOf(source) {
  const imports = [];
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    let specifier;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      specifier = node.moduleSpecifier;
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      specifier = node.argument.literal;
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      specifier = node.arguments[0];
    if (specifier && ts.isStringLiteralLike(specifier)) imports.push(specifier.text);
    ts.forEachChild(node, visit);
  }
  visit(file);
  return imports;
}

// Source-mode tsc resolves both names to the same source. Installed packages
// have separate declarations, so catch mixed template imports before packing.
for (const template of ['action', 'fps', 'third-person', 'visit']) {
  test(`${template} uses one engine declaration family across main and XR`, () => {
    const publicModules = new Set(
      // The guest SDK entry has no host EngineServices registry.
      ENTRIES.filter(({ from }) => !from.startsWith('@gameable/sdk')).map(
        ({ subpath }) => `gameable${subpath.slice(1)}`,
      ),
    );
    const families = new Map();
    for (const path of globSync(`templates/${template}/src/**/*.ts`, { cwd: root })) {
      for (const name of importsOf(readFileSync(resolve(root, path), 'utf8'))) {
        const isGuestSdk = name === '@gameable/sdk' || name.startsWith('@gameable/sdk/');
        const family =
          name.startsWith('@gameable/') && !isGuestSdk
            ? '@gameable'
            : publicModules.has(name)
              ? 'gameable'
              : null;
        if (family) families.set(family, `${path}: ${name}`);
      }
    }
    assert.equal(
      families.size,
      1,
      `Mixed declarations split EngineServices, including xr: ${[...families.values()].join(', ')}`,
    );
  });
}

test('source boundary detects static, type, re-export and lazy imports', () => {
  assert.deepEqual(
    importsOf(`
    // import { prose } from '@gameable/voice';
    import type { A } from '@gameable/character';
    export { B } from '@gameable/animation';
    const load = () => import('@gameable/net/client');
    type C = import('@gameable/rooms/client').C;
  `),
    [
      '@gameable/character',
      '@gameable/animation',
      '@gameable/net/client',
      '@gameable/rooms/client',
    ],
  );
});

test('core source never imports optional packages, including through public aliases or relative paths', () => {
  const optional = packages.filter((pkg) => pkg.category === 'optional');
  const publicEntries = new Map(
    ENTRIES.map((e) => [e.subpath === '.' ? 'gameable' : `gameable${e.subpath.slice(1)}`, e.from]),
  );
  const violations = [];
  for (const pkg of packages.filter((pkg) => pkg.category === 'core')) {
    for (const file of globSync(`${pkg.path}/src/**/*.ts`, { cwd: root })) {
      for (const specifier of importsOf(readFileSync(resolve(root, file), 'utf8'))) {
        const target = publicEntries.get(specifier) ?? specifier;
        const targetPath = target.startsWith('.')
          ? toPosix(relative(root, resolve(dirname(resolve(root, file)), target)))
          : '';
        if (
          optional.some(
            (candidate) =>
              target === candidate.name ||
              target.startsWith(`${candidate.name}/`) ||
              targetPath.startsWith(`${candidate.path}/`),
          ) ||
          specifier === 'gameable/host/features'
        )
          violations.push(`${toPosix(file)} -> ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, [], 'core -> optional source import');
});

test('every package for a public registry is MIT', () => {
  for (const pkg of publishPackages.filter(({ privateRegistry }) => !privateRegistry))
    assert.equal(manifests.get(pkg.path).license, 'MIT', pkg.name);
});

test('packages intended for publishing depend only on intended published workspaces', () => {
  const published = new Set(publishPackages.map((pkg) => pkg.name));
  // Publication intent comes exclusively from packages.mjs. Manifest private flags
  // remain accidental-publication guards until publish readiness is a later task.
  // devDependencies are build/test inputs, not installed package dependencies.
  // The migration umbrella still bundles private world/adapter development inputs.
  for (const edge of edges.filter(
    ({ from, kind }) => published.has(from) && kind !== 'devDependencies',
  )) {
    const target = byName.get(edge.to);
    if (!target) continue; // Third-party dependencies have no workspace manifest.
    assert.ok(target.publish, `${edgeKey(edge)} targets an unpublished workspace`);
  }
});

test('public npm gets everything an installed package or a new game needs from the engine', () => {
  const names = new Set(publicPackages.map((pkg) => pkg.name));
  assert.ok(names.has('gameable') && names.has('create-gameable'));
  for (const pkg of publicPackages) {
    const manifest = manifests.get(pkg.path);
    const needed = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}).filter(
        (name) => !manifest.peerDependenciesMeta?.[name]?.optional,
      ),
    ].filter((name) => byName.has(name));
    assert.deepEqual(
      needed.filter((name) => !names.has(name)),
      [],
      pkg.name,
    );
  }
  // create-gameable copies a template's manifest and source into the new game.
  for (const pkg of packages.filter(({ path }) => path.startsWith('templates/'))) {
    const manifest = manifests.get(pkg.path);
    const listed = kinds.flatMap((kind) => Object.keys(manifest[kind] ?? {}));
    assert.deepEqual(
      listed.filter((name) => byName.has(name)),
      ['gameable'],
      pkg.name,
    );
    const imported = globSync(`${pkg.path}/{src,tests,scripts}/**/*.{ts,mjs}`, { cwd: root })
      .flatMap((path) => importsOf(readFileSync(resolve(root, path), 'utf8')))
      .filter((name) => name.startsWith('@gameable/'));
    assert.deepEqual(imported, [], `${pkg.name} imports the engine from gameable alone`);
  }
});

test('plain-Node import exemptions contain only the two WIT component entries', () => {
  // Parse the actual smoke check's list without importing its build/install side effects.
  const source = ts.createSourceFile(
    'pack-smoke.mjs',
    readFileSync(resolve(root, 'tools/release/pack-smoke.mjs'), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const declarations = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations]);
  const list = declarations.find((node) => node.name.getText(source) === 'WIT_COMPONENT_ENTRIES');
  assert.ok(list && ts.isArrayLiteralExpression(list.initializer));
  assert.ok(list.initializer.elements.every(ts.isStringLiteral));
  assert.deepEqual(list.initializer.elements.map((node) => node.text).sort(), [
    '@gameable/sdk/wit/entry',
    'gameable/sdk/wit/entry',
  ]);
  // The umbrella exemption must remain an alias of the SDK's component factory.
  assert.equal(
    ENTRIES.find((entry) => entry.subpath === './sdk/wit/entry')?.from,
    '@gameable/sdk/wit/entry',
  );
  const sdk = read('packages/sdk/package.json');
  const entry = resolve(root, 'packages/sdk', sdk.exports['./wit/entry']['gameable-source']);
  const componentImports = importsOf(readFileSync(entry, 'utf8')).filter((name) =>
    name.startsWith('gameable:engine/'),
  );
  assert.ok(componentImports.length > 0, 'SDK exemption must import WIT host interfaces');
});
