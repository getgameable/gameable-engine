#!/usr/bin/env node
// Build and inspect real archives in an isolated consumer; never publishes.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { publishPackages } from './packages.mjs';

// These entries import versioned gameable:engine/* modules supplied only by
// the WIT component runtime; plain Node cannot resolve those host imports.
// Validate these through the same QuickJS componentize flags as tests/boundary.
const WIT_COMPONENT_ENTRIES = ['@gameable/sdk/wit/entry', 'gameable/sdk/wit/entry'];

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temp = mkdtempSync(join(tmpdir(), 'gameable-pack-'));
const npm =
  process.env.npm_execpath ??
  [
    join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
    ...process.env.PATH.split(delimiter).map((dir) => join(dir, 'npm')),
  ]
    .filter(existsSync)
    .map((path) => realpathSync(path))[0];
if (!npm) throw new Error('Cannot locate npm; run npm run release:pack-smoke');
const run = (command, args, cwd = root, env = {}) => {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 600_000,
    env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', ...env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
};
const npmRun = (args, cwd, env) => run(process.execPath, [npm, ...args], cwd, env);
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
const pointer = (file) => {
  // LFS pointers are tiny text files, never read full binary payloads.
  return (
    statSync(file).size < 1024 &&
    readFileSync(file, 'utf8').startsWith('version https://git-lfs.github.com/spec/v1')
  );
};
const inventory = new Map(
  publishPackages.map((p) => [
    p.name,
    {
      ...p,
      manifest: JSON.parse(readFileSync(join(root, p.path, 'package.json'), 'utf8')),
    },
  ]),
);
const ordered = [];
const visiting = new Set();
const visited = new Set();
function visit(pkg) {
  if (visited.has(pkg.name)) return;
  if (visiting.has(pkg.name)) throw new Error(`Build dependency cycle: ${pkg.name}`);
  visiting.add(pkg.name);
  // Peers can form integration cycles; builds require dependency/dev sources only.
  for (const name of Object.keys({
    ...pkg.manifest.dependencies,
    ...pkg.manifest.devDependencies,
  })) {
    if (inventory.has(name)) visit(inventory.get(name));
  }
  visiting.delete(pkg.name);
  visited.add(pkg.name);
  ordered.push(pkg);
}
for (const pkg of inventory.values()) visit(pkg);
const reports = [];
console.log(`Isolated consumer: ${temp}`);
for (const pkg of ordered) {
  const report = {
    package: pkg.name,
    size: 0,
    files: 0,
    missing: [],
    importErrors: [],
    typeErrors: [],
    importCount: 0,
    typeCount: 0,
    componentCount: 0,
  };
  reports.push(report);
  const dir = join(root, pkg.path);
  try {
    npmRun(['run', 'build'], dir);
    const output = npmRun(['pack', '--json', '--pack-destination', temp], dir, {
      GAMEABLE_PACK_BUILT: '1',
    });
    // npm may forward lifecycle stdout before its JSON result.
    const start = output.search(/^\[\s*\{/m);
    const packed = JSON.parse(output.slice(start))[0];
    report.size = packed.size;
    report.files = packed.files.length;
    report.archive = join(temp, packed.filename);
    // Inspect only files included by npm pack, regardless of package category.
    // Keep the archive available to local dependencies, but defer validation to
    // CI with materialised LFS objects when any packed payload is a pointer.
    if (packed.files.some(({ path }) => pointer(join(dir, path)))) report.skipped = 'LFS pointer';
  } catch (error) {
    report.buildError = error.message;
  } finally {
    const saved = join(dir, 'package.json.workspace');
    if (existsSync(saved)) renameSync(saved, join(dir, 'package.json'));
  }
  console.log(
    `${pkg.name}: ${report.size} bytes, ${report.files} files${report.skipped ? `; skipped: ${report.skipped}` : ''}${report.buildError ? `; ${report.buildError}` : ''}`,
  );
}
const archives = reports.filter((r) => r.archive);
const dependencies = Object.fromEntries(
  archives.map((r) => [r.package, `file:${r.archive.replaceAll('\\', '/')}`]),
);
// Install optional peers too: every public server/tool entry is exercised.
for (const pkg of inventory.values()) {
  for (const [name, version] of Object.entries(pkg.manifest.peerDependencies ?? {})) {
    if (!inventory.has(name)) dependencies[name] = version;
  }
}
for (const name of ['typescript', '@types/node', '@types/three']) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  dependencies[name] = manifest.devDependencies[name];
}
writeFileSync(
  join(temp, 'package.json'),
  JSON.stringify({ private: true, type: 'module', dependencies }),
);
let installError;
try {
  npmRun(
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--fetch-retries=0',
      '--fetch-timeout=60000',
    ],
    temp,
  );
} catch (error) {
  installError = error.message;
  console.error(installError);
}
function targets(value) {
  if (typeof value === 'string') return [value];
  return Object.values(value ?? {}).flatMap(targets);
}
// Run even when the umbrella contains LFS pointers: this guest needs no assets.
// Separate successful imports cannot detect two copies of the SDK's singleton.
const umbrella = archives.find((report) => report.package === 'gameable');
if (!installError && umbrella) {
  try {
    run(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import assert from 'node:assert/strict';
         import * as gameable from 'gameable';
         import * as sdk from '@gameable/sdk';
         import { createMockHost } from 'gameable/test';
         assert.equal(gameable.createGuest, sdk.createGuest, 'shared createGuest');
         assert.equal(gameable.activeRuntime, sdk.activeRuntime, 'shared activeRuntime');
         for (const [creator, observer] of [[gameable, sdk], [sdk, gameable]]) {
           let observed;
           const guest = creator.createGuest(createMockHost(), {
             init() { observed = observer.activeRuntime(); },
           });
           try {
             guest.init({ seed: 1, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: false });
             assert.equal(observed, guest.state, 'guest visible through the other import');
           } finally {
             guest.shutdown();
           }
         }`,
      ],
      temp,
    );
    // Cover the node build and worker chunks too, even if their public entry
    // does not re-export createGuest. None may define a private SDK runtime.
    for (const file of walk(join(temp, 'node_modules/gameable/dist'))) {
      if (
        file.endsWith('.js') &&
        readFileSync(file, 'utf8').includes('No gameable guest is running')
      )
        throw new Error(`Bundled SDK guest state in ${file}`);
    }
    console.log('SDK singleton: shared functions and guest state; no embedded runtime');
  } catch (error) {
    umbrella.importErrors.push({ entry: 'SDK singleton', error: error.message });
    console.error(`SDK singleton: ${error.message}`);
  }
}
if (!installError)
  for (const report of archives.filter((r) => !r.skipped)) {
    const dir = join(temp, 'node_modules', report.package);
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const files = walk(dir).map((f) => f.slice(dir.length + 1).replaceAll('\\', '/'));
    for (const file of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
      if (!files.includes(file)) report.missing.push(file);
    }
    if (JSON.stringify(manifest.exports).includes('gameable-source'))
      report.missing.push('unstripped gameable-source');
    for (const file of files) {
      if (!file.endsWith('.js') && !file.endsWith('.d.ts')) continue;
      const text = readFileSync(join(dir, file), 'utf8');
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const checkPath = (path, declaration = false) => {
        const target = resolve(dirname(join(dir, file)), path);
        const candidates = declaration
          ? [target, target.replace(/\.js$/, '.d.ts'), `${target}.d.ts`, join(target, 'index.d.ts')]
          : [target];
        if (!candidates.some(existsSync)) report.missing.push(`${file}: ${path}`);
      };
      const scan = (node) => {
        if (
          ts.isNewExpression(node) &&
          node.expression.getText(source) === 'URL' &&
          node.arguments?.length === 2 &&
          ts.isStringLiteral(node.arguments[0]) &&
          node.arguments[1].getText(source) === 'import.meta.url' &&
          node.arguments[0].text.startsWith('.')
        )
          checkPath(node.arguments[0].text);
        if (
          file.endsWith('.d.ts') &&
          (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
          node.moduleSpecifier &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text.startsWith('.')
        )
          checkPath(node.moduleSpecifier.text, true);
        ts.forEachChild(node, scan);
      };
      scan(source);
    }

    const bins =
      typeof manifest.bin === 'string' ? [manifest.bin] : Object.values(manifest.bin ?? {});
    for (const path of [manifest.main, manifest.module, manifest.types, ...bins].filter(Boolean)) {
      if (!files.includes(path.replace(/^\.\//, ''))) report.missing.push(path);
    }
    // Importing the server alone does not exercise its worker URL. Boot an
    // authority from the isolated install and reach a guest module, without
    // depending on compiled fixtures or LFS assets.
    if (report.package === '@gameable/rooms') {
      try {
        const probe = join(temp, 'authority-consumer.mjs');
        writeFileSync(
          probe,
          `import { rejects } from 'node:assert/strict';
           import { engineGame } from '@gameable/rooms/server';
           const game = engineGame({
             definition: { features: { multiplayer: { maxPlayers: 2 } } },
             guest: {
               guestModuleUrl: 'data:text/javascript,throw new Error("packed authority reached guest")',
               getCoreModule: async () => { throw new Error('unexpected core load'); },
               getCoreBytes: async () => { throw new Error('unexpected core byte load'); },
             },
           });
           await rejects(game.create({ maxPlayers: 2 }), /packed authority reached guest/);`,
        );
        run(process.execPath, [probe], temp);
      } catch (error) {
        report.importErrors.push({ entry: 'authority worker', error: error.message });
      }
    }
    const typeImports = [];
    for (const [key, target] of Object.entries(manifest.exports ?? {})) {
      for (const path of targets(target)) {
        const relative = path.replace(/^\.\//, '');
        if (
          path.includes('*')
            ? !files.some(
                (f) => f.startsWith(relative.split('*')[0]) && f.endsWith(relative.split('*')[1]),
              )
            : !files.includes(relative)
        )
          report.missing.push(path);
      }
      // Resource exports (WIT, Python, assets, JSON) are checked for existence.
      if (key.includes('*') || (typeof target === 'string' && !target.endsWith('.js'))) continue;
      const specifier = report.package + (key === '.' ? '' : key.slice(1));
      try {
        if (WIT_COMPONENT_ENTRIES.includes(specifier)) {
          const entry = join(temp, 'component-entry.mjs');
          writeFileSync(
            entry,
            `import { createGuestExports } from ${JSON.stringify(specifier)};\n` +
              'export const game = createGuestExports({ systems: [] });\n',
          );
          // Resolve the factory and its dependencies exclusively from the
          // isolated install, and use that archive's own WIT contract.
          run(
            process.execPath,
            [
              join(temp, 'node_modules/@bytecodealliance/jco/dist/jco.js'),
              'componentize',
              '--backend',
              'qjs',
              '--backend-qjs-disable-async',
              '-n',
              'game-module',
              '--wit',
              join(dir, report.package === '@gameable/sdk' ? 'dist/wit' : 'wit'),
              '-o',
              join(temp, 'component.wasm'),
              entry,
            ],
            temp,
          );
          report.componentCount += 1;
        } else {
          report.importCount += 1;
          run(
            process.execPath,
            ['--input-type=module', '-e', `await import(${JSON.stringify(specifier)})`],
            temp,
          );
        }
      } catch (error) {
        report.importErrors.push({ entry: key, error: error.message });
      }
      if (typeof target === 'object' && target.types)
        typeImports.push(
          `import * as entry${typeImports.length} from ${JSON.stringify(specifier)};\nvoid entry${typeImports.length};`,
        );
    }
    report.typeCount = typeImports.length;
    if (typeImports.length) {
      writeFileSync(join(temp, 'consumer.mts'), typeImports.join('\n'));
      try {
        run(
          process.execPath,
          [
            join(temp, 'node_modules/typescript/bin/tsc'),
            '--noEmit',
            '--module',
            'NodeNext',
            '--target',
            'ES2022',
            '--strict',
            '--skipLibCheck',
            'true',
            '--types',
            'node',
            'consumer.mts',
          ],
          temp,
        );
      } catch (error) {
        report.typeErrors.push(error.message);
      }
    }
    console.log(JSON.stringify(report));
  }
if (installError)
  for (const report of archives.filter((r) => !r.skipped)) {
    report.importErrors.push({
      entry: '*',
      error: 'Consumer install failed; imports and types could not run',
    });
    console.log(JSON.stringify(report));
  }
writeFileSync(join(temp, 'report.json'), JSON.stringify({ reports, installError }, null, 2));
const failed = reports.filter(
  (r) => r.buildError || r.missing.length || r.importErrors.length || r.typeErrors.length,
);
console.log(
  `Checked ${reports.reduce((n, r) => n + r.importCount, 0)} imports and ${reports.reduce((n, r) => n + r.typeCount, 0)} typed entries and ${reports.reduce((n, r) => n + r.componentCount, 0)} WIT components`,
);
console.log(
  `Pack smoke: ${archives.length} packed, ${reports.filter((r) => r.skipped).length} skipped, ${failed.length} failed of ${reports.length} packages`,
);
process.exitCode = failed.length || installError ? 1 : 0;
