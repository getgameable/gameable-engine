#!/usr/bin/env node
/**
 * Import an extracted Gameable studio export ZIP, preserving its files and notices.
 *
 * An optional folder name installs the export beside the bundled demo instead
 * of replacing it; `?character=<folder>` on the page picks which one loads, and
 * `greeter` stays the default in both places.
 *
 * Usage:
 *   node scripts/import-character.mjs /path/to/extracted-character
 *   node scripts/import-character.mjs /path/to/extracted-character my-character
 *   node scripts/import-character.mjs --check          verify every installed one
 *   node scripts/import-character.mjs --check my-character  verify just that one
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where installed characters live; Vite serves and copies all of them. */
const characters = fileURLToPath(new URL('../public/characters/', import.meta.url));
/** The folder names the page accepts, so also the only ones we write. */
const SLUG = /^[a-z0-9_-]+$/i;
/** What the page installs under when no folder is named. */
const DEFAULT = 'greeter';

/**
 * Verify one character folder: descriptor, every referenced file's hash, notices.
 *
 * @param {string} source Absolute path to a folder holding `character.json`.
 * @returns {Promise<number>} The descriptor's splat count.
 */
async function verify(source) {
  const descriptor = JSON.parse(await readFile(resolve(source, 'character.json'), 'utf8'));
  if (descriptor.format !== 'aosrig-splat' || descriptor.version !== 1) {
    throw new Error(
      'Expected a Gameable studio aosrig-splat v1 character.json. Extract the complete Export ZIP first.',
    );
  }
  // Check all descriptor references before changing the installed character.
  for (const name of ['character.ply', 'rig.glb', 'head.aosrig', 'bindings.bin']) {
    if (!descriptor.files?.[name]) throw new Error(`Export is missing ${name}`);
  }
  for (const [name, entry] of Object.entries(descriptor.files)) {
    if (typeof entry.src !== 'string' || isAbsolute(entry.src))
      throw new Error(`Invalid path for ${name}`);
    const file = await realpath(resolve(source, entry.src));
    const local = relative(source, file);
    if (local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local))
      throw new Error(`File outside export: ${name}`);
    const bytes = await readFile(file);
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      throw new Error(`Hash mismatch for ${name}; extract a fresh export before importing.`);
    }
  }
  await readFile(resolve(source, 'NOTICE.md'));
  await verifyCorrective(source, descriptor);
  return descriptor.splatCount;
}

/**
 * Verify the pose corrections when the export carries them (`corrective/index.json`, named by
 * the descriptor or found beside it): every listed file is there and matches its hash.
 *
 * @param {string} source Absolute path to a folder holding `character.json`.
 * @param {{ corrective?: { index?: string; sha256?: string } }} descriptor The parsed descriptor.
 * @returns {Promise<void>} Resolves when the corrections check out (or there are none).
 */
async function verifyCorrective(source, descriptor) {
  const indexPath = descriptor.corrective?.index ?? 'corrective/index.json';
  if (isAbsolute(indexPath) || indexPath.split(/[\\/]/).includes('..'))
    throw new Error('Invalid path for the corrective index');
  const bytes = await readFile(resolve(source, indexPath)).catch(() => null);
  if (bytes === null) {
    if (descriptor.corrective) throw new Error('Export names pose corrections that are not there');
    return;
  }
  if (
    descriptor.corrective?.sha256 &&
    createHash('sha256').update(bytes).digest('hex') !== descriptor.corrective.sha256
  )
    throw new Error('Hash mismatch for the corrective index');
  const index = JSON.parse(bytes.toString('utf8'));
  if (index.format !== 'aosrig-splat-corrective' || !Array.isArray(index.corrections))
    throw new Error('corrective/index.json is not a pose correction index');
  const folder = resolve(source, indexPath, '..');
  for (const correction of index.corrections) {
    if (correction.splatCount !== descriptor.splatCount)
      throw new Error(`Pose correction ${correction.name} was made for another character`);
    for (const [name, rel] of Object.entries(correction.files ?? {})) {
      if (typeof rel !== 'string' || isAbsolute(rel) || rel.split(/[\\/]/).includes('..'))
        throw new Error(`Invalid path for ${correction.name}/${name}`);
      const file = await readFile(resolve(folder, rel));
      const want = correction.sha256?.[name];
      if (want && createHash('sha256').update(file).digest('hex') !== want)
        throw new Error(`Hash mismatch for ${correction.name}/${name}`);
    }
  }
}

/**
 * Every installed character folder, sorted.
 *
 * @returns {Promise<string[]>} Folder names under `public/characters/`.
 */
async function installed() {
  const entries = await readdir(characters, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && SLUG.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

try {
  const args = process.argv.slice(2);
  const checkOnly = args[0] === '--check';
  if (args.length === 0 || args.length > 2) {
    throw new Error(
      'Usage: npm run import:character -w examples/wasm-hello -- /path/to/extracted-character [folder] (or --check [folder] to verify what is installed)',
    );
  }
  const folder = args[1];
  if (folder !== undefined && !SLUG.test(folder)) {
    throw new Error(`Invalid character folder name: ${folder}. Use letters, digits, - and _.`);
  }
  if (checkOnly) {
    const names = folder === undefined ? await installed() : [folder];
    if (names.length === 0) throw new Error('No character installed under public/characters/.');
    for (const name of names) {
      const count = await verify(await realpath(resolve(characters, name)));
      console.log(`Verified ${String(count)} splats in characters/${name}/`);
    }
  } else {
    const source = await realpath(resolve(args[0]));
    const destination = resolve(characters, folder ?? DEFAULT);
    const count = await verify(source);
    await mkdir(destination, { recursive: true });
    if (source !== (await realpath(destination))) {
      await cp(source, destination, { recursive: true });
      // The mouth's inside (teeth.json and the two files it names) rides beside the checked
      // files; an export without it must not keep the one it replaces.
      if (!(await readFile(resolve(source, 'teeth.json')).catch(() => null))) {
        for (const name of ['teeth.json', 'teeth.ply', 'teeth.bin'])
          await rm(resolve(destination, name), { force: true });
      }
      // So do the pose corrections (corrective/) and the closed mouth's inside points
      // (mouth_hidden.bin): an export without them drops what it replaces.
      if (!(await readFile(resolve(source, 'corrective', 'index.json')).catch(() => null)))
        await rm(resolve(destination, 'corrective'), { recursive: true, force: true });
      if (!(await readFile(resolve(source, 'mouth_hidden.bin')).catch(() => null)))
        await rm(resolve(destination, 'mouth_hidden.bin'), { force: true });
    }
    console.log(`Imported ${String(count)} splats in ${destination}`);
    const query = folder === undefined || folder === DEFAULT ? '' : `/?character=${folder}`;
    console.log(`Run npm run dev -w examples/wasm-hello and open http://localhost:5180${query}.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
