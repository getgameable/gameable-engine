#!/usr/bin/env node
/**
 * Set the version of every published package, together.
 *
 *   npm run release:version -- 0.2.0
 *
 * `gameable`, `create-gameable` and every `@gameable/*` package that
 * tools/release/packages.mjs publishes carry the same version. The workspace
 * references between them follow: a dependency names that version exactly, a
 * peer `^` it, because npm publishes each manifest as the workspace has it.
 * Unpublished workspaces (templates, examples, fixtures) name every engine
 * package `"*"`, as they name `gameable` and `create-gameable`.
 * tools/release/versions.json and the lockfile are regenerated. Commit the
 * result; the release workflow publishes when it reaches the public main.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { publishPackages } from './release/packages.mjs';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
  console.error('usage: npm run release:version -- <x.y.z>');
  process.exit(1);
}
const root = resolve(import.meta.dirname, '..');
const UMBRELLAS = ['gameable', 'create-gameable'];
const scoped = new Set(
  publishPackages.map(({ name }) => name).filter((n) => !UMBRELLAS.includes(n)),
);
const manifests = execFileSync('git', ['ls-files', '*package.json'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => file !== '' && !file.endsWith('package-lock.json'));

// A workspace that pins `gameable` to an exact version stops matching the
// workspace when the version moves, and npm goes to the registry for it.
const pinned = manifests.filter((file) => {
  const pkg = JSON.parse(readFileSync(resolve(root, file), 'utf8'));
  return ['dependencies', 'devDependencies', 'peerDependencies'].some((field) =>
    UMBRELLAS.some((name) => (pkg[field]?.[name] ?? '*') !== '*'),
  );
});
if (pinned.length > 0) {
  console.error(`depend on gameable as "*" inside the workspace: ${pinned.join(', ')}`);
  process.exit(1);
}

const published = new Set(publishPackages.map(({ path }) => `${path}/package.json`));
const SEMVER = /^\^?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
let references = 0;
for (const file of manifests) {
  const path = resolve(root, file);
  const text = readFileSync(path, 'utf8');
  const pkg = JSON.parse(text);
  if (published.has(file)) pkg.version = version;
  for (const field of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
      // `*`, `file:` and `workspace:` specifiers already follow the workspace.
      if (!scoped.has(name) || !SEMVER.test(spec)) continue;
      // An unpublished workspace (a template, an example, a fixture) names the engine by `*`:
      // it matches whatever version the workspace has, and create-gameable pins a new game
      // from versions.json.
      const next = !published.has(file)
        ? '*'
        : field === 'peerDependencies'
          ? `^${version}`
          : version;
      if (spec !== next) {
        pkg[field][name] = next;
        references++;
      }
    }
  }
  const out = `${JSON.stringify(pkg, null, 2)}\n`;
  if (out !== text) writeFileSync(path, out);
}
console.log(`${publishPackages.length} packages at ${version}; ${references} references moved`);

const run = (command, args, shell = false) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
// The release manifest create-gameable pins new games from, then the lockfile's workspace versions.
run(process.execPath, ['tools/release/pins.mjs']);
run('npm', ['install', '--package-lock-only', '--ignore-scripts'], process.platform === 'win32');
