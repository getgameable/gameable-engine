import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

import { validateBundleManifest, type BundleFile, type BundleManifest } from './manifest.js';

/**
 * Inventory every regular payload file, rejecting symlinks. manifest.json is excluded.
 *
 * @param directory Bundle root directory.
 * @returns Sorted payload inventory with sizes and SHA-256 hashes.
 * @example
 * ```ts
 * import { inventoryBundle } from 'gameable/bundle/node';
 * console.log(inventoryBundle('./bundle'));
 * ```
 */
export function inventoryBundle(directory: string): BundleFile[] {
  const files: BundleFile[] = [];
  /**
   *
   * Traverse one payload subtree.
   *
   * @param prefix Relative directory path.
   */
  function walk(prefix: string): void {
    for (const entry of readdirSync(join(directory, prefix)).sort()) {
      const path = prefix ? `${prefix}/${entry}` : entry;
      const stat = lstatSync(join(directory, path));
      if (stat.isDirectory()) walk(path);
      else if (!stat.isFile()) throw new Error(`Not a regular bundle file: ${path}`);
      else if (path !== 'manifest.json') {
        const bytes = readFileSync(join(directory, path));
        files.push({
          path,
          bytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          contentType: contentType(path),
        });
      }
    }
  }
  walk('');
  return files;
}

/**
 * Validate structure, complete inventory, byte sizes and SHA-256 against a local directory.
 *
 * @param directory Bundle root directory.
 * @param value Optional parsed manifest; defaults to manifest.json on disk.
 * @returns The manifest after structural and integrity validation.
 * @example
 * ```ts
 * import { validateBundleDirectory } from 'gameable/bundle/node';
 * console.log(validateBundleDirectory('./bundle').gameId);
 * ```
 */
export function validateBundleDirectory(directory: string, value?: unknown): BundleManifest {
  const manifest = validateBundleManifest(
    value ?? JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')),
  );
  const actual = new Map(inventoryBundle(directory).map((file) => [file.path, file]));
  for (const file of manifest.files) {
    const found = actual.get(file.path);
    if (!found) throw new Error(`Missing file: ${file.path}`);
    if (found.bytes !== file.bytes) throw new Error(`Size mismatch: ${file.path}`);
    if (found.sha256 !== file.sha256) throw new Error(`SHA-256 mismatch: ${file.path}`);
    actual.delete(file.path);
  }
  if (actual.size) throw new Error(`Unlisted files: ${[...actual.keys()].join(', ')}`);
  return manifest;
}

/**
 * MIME type for bundle payloads; unknown binary formats use application/octet-stream.
 *
 * @param path Payload file name.
 * @returns Its MIME type.
 * @example
 * ```ts
 * import { contentType } from 'gameable/bundle/node';
 * console.log(contentType('guest/game.core.wasm'));
 * ```
 */
export function contentType(path: string): string {
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
  };
  return types[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

export { runtimeDigest } from './runtimeDigest.js';
