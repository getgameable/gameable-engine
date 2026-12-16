#!/usr/bin/env node
// Shared workspace pack lifecycle. Never included in the installed package.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { PRIVATE_REGISTRY_ENV, publishPackages } from './packages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** The public repository, as `gameable` and `create-gameable` name it. */
function repositoryOf(directory) {
  return {
    type: 'git',
    url: 'git+https://github.com/getgameable/gameable-engine.git',
    directory,
  };
}
const manifest = resolve('package.json');
const saved = `${manifest}.workspace`;
if (process.argv.includes('--restore')) {
  if (existsSync(saved)) renameSync(saved, manifest);
} else {
  if (existsSync(saved)) throw new Error('Unrestored pack manifest; run postpack first');
  const original = readFileSync(manifest, 'utf8');
  const pkg = JSON.parse(original);
  const run = (args) => {
    const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`Pack preparation failed: ${args.join(' ')}`);
  };
  if (!process.env.GAMEABLE_PACK_BUILT) run([process.env.npm_execpath, 'run', 'build']);
  if (pkg.name === '@gameable/cli') run(['scripts/sync-wit.mjs']);
  if (pkg.name === 'create-gameable') run(['scripts/sync-templates.mjs']);
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    if (file === 'LICENSE' && pkg.license === 'UNLICENSED')
      writeFileSync(resolve(file), 'UNLICENSED\n');
    else copyFileSync(resolve(root, file), resolve(file));
  }
  if (pkg.name === '@gameable/splat') {
    mkdirSync(resolve('dist/vendor'), { recursive: true });
    copyFileSync(
      resolve('src/three-fork/LICENSE-three.md'),
      resolve('dist/vendor/LICENSE-three.md'),
    );
    copyFileSync(
      resolve('src/sog/LICENSE-playcanvas.md'),
      resolve('dist/vendor/LICENSE-playcanvas.md'),
    );
  }
  const strip = (value) => {
    if (!value || typeof value !== 'object') return;
    delete value['gameable-source'];
    for (const child of Object.values(value)) strip(child);
  };
  strip(pkg.exports);
  const publication = publishPackages.find(({ name }) => name === pkg.name);
  // npm's provenance check compares this with the repository the release workflow runs in.
  if (publication && !pkg.repository) pkg.repository = repositoryOf(publication.path);
  if (publication) {
    if (!publication.privateRegistry) delete pkg.private;
    else if (process.env[PRIVATE_REGISTRY_ENV]) {
      // Pinned to the private registry. Without it, `private` stays and npm refuses the upload.
      delete pkg.private;
      pkg.publishConfig = { ...pkg.publishConfig, registry: process.env[PRIVATE_REGISTRY_ENV] };
    }
  }
  delete pkg.scripts;
  delete pkg.devDependencies;
  writeFileSync(saved, original);
  writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`);
}
