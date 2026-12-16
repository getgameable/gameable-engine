#!/usr/bin/env node
/**
 * Gzip copies of a built site's character files, beside them, for nginx's `gzip_static`
 * (the docs site's nginx): compressed once at build time at level 9 and sent as they are to
 * every browser that takes gzip, so no visit costs the server any compressing and each file keeps
 * its length (Content-Length) for the page's progress bar.
 *
 *   node tools/precompress.mjs <dir> [--dry]
 *
 * The files: a character package's points, binding, head, skeleton, meshes and their JSON (the
 * extensions in TYPES), 1 KB and up, and only when the copy saves 5 %. `--dry` writes nothing and
 * says what it would save. The docs site's image build runs it over the built games
 * (docs/.vitepress/dist/play).
 */
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const gzipAsync = promisify(gzip);

/** The extensions of a character package's files that compress. */
export const TYPES = new Set(['.ply', '.psp', '.pbn', '.aosrig', '.bin', '.glb', '.json']);
const MIN_BYTES = 1024;
const KEEP = 0.95;

/**
 * Every file under a folder.
 *
 * @param {string} dir The folder.
 * @returns {AsyncGenerator<string>} The files' paths.
 */
async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

/**
 * Write `<file>.gz` beside every character file under `dir` that shrinks by 5 %.
 *
 * @param {string} dir The built site's folder (or any folder of packages).
 * @param {{ dry?: boolean, level?: number, jobs?: number }} [options] `dry`: write nothing.
 * @returns {Promise<{ files: number, written: number, plainBytes: number, wireBytes: number }>}
 *   How many character files there were, how many got a copy, and their bytes before and on the wire.
 */
export async function precompress(dir, options = {}) {
  const { dry = false, level = 9, jobs = 4 } = options;
  /** @type {string[]} */
  const files = [];
  for await (const path of walk(dir)) if (TYPES.has(extname(path).toLowerCase())) files.push(path);
  let next = 0;
  let written = 0;
  let plainBytes = 0;
  let wireBytes = 0;
  const work = async () => {
    while (next < files.length) {
      const path = files[next++];
      const data = await readFile(path);
      plainBytes += data.length;
      const packed = data.length >= MIN_BYTES ? await gzipAsync(data, { level }) : null;
      if (packed && packed.length <= data.length * KEEP) {
        wireBytes += packed.length;
        written++;
        if (!dry) {
          await writeFile(`${path}.gz.part`, packed);
          await rename(`${path}.gz.part`, `${path}.gz`);
        }
      } else {
        wireBytes += data.length;
      }
    }
  };
  await Promise.all(Array.from({ length: jobs }, work));
  return { files: files.length, written, plainBytes, wireBytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) {
    console.error('usage: node tools/precompress.mjs <dir> [--dry]');
    process.exit(2);
  }
  const started = Date.now();
  const r = await precompress(dir, { dry: args.includes('--dry') });
  const mb = (/** @type {number} */ n) => (n / 1e6).toFixed(1);
  console.log(
    `precompress: ${String(r.written)} of ${String(r.files)} character files in ${dir}: ` +
      `${mb(r.plainBytes)} MB -> ${mb(r.wireBytes)} MB on the wire, ${((Date.now() - started) / 1000).toFixed(1)} s` +
      (args.includes('--dry') ? ' (dry run, nothing written)' : ''),
  );
}
