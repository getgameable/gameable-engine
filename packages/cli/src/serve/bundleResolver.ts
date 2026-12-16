import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { isBundleVersion, validateBundleIdentity, validateBundleManifest } from '@gameable/bundle';
import { validateBundleDirectory } from '@gameable/bundle/node';

import { BundleCache } from './bundleCache.js';

/** Storage contract shared by HTTP storage and a local storage-layout directory. */
export interface BundleSource {
  resolveLive(gameId: string): Promise<string>;
  fetchBundle(gameId: string, version: string): Promise<string>;
}

/**
 * Validate the trusted storage prefix; requests cannot supply their own URL.
 *
 * @param value Configured storage base URL.
 * @returns Normalized directory URL.
 */
export function bundleBaseUrl(value: string): URL {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'Bundle storage requires an HTTP(S) base URL without credentials, query or fragment',
    );
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

/**
 * Validate a live pointer before it can become a path or URL.
 *
 * @param value Parsed live.json.
 * @returns Exact version.
 */
function liveVersion(value: unknown): string {
  if ((value as { state?: unknown } | null)?.state === 'unpublished')
    throw new Error('This game is unavailable: unpublished');
  const version = (value as { version?: unknown } | null)?.version;
  if (!isBundleVersion(version)) throw new Error('Invalid live bundle version');
  return version;
}

/**
 * Select only the server bundle location defined by the site publishing contract.
 *
 * @param value Parsed version manifest.
 * @returns The room manifest path for a site, or undefined for a normal bundle.
 */
function roomManifestPath(value: unknown): 'room/manifest.json' | undefined {
  const manifest = value as { kind?: unknown; room?: unknown } | null;
  if (manifest?.kind !== 'site') return undefined;
  if (manifest.room === undefined) throw new Error('This game is solo only');
  if (manifest.room !== 'room/manifest.json') throw new Error('Invalid site room manifest path');
  return manifest.room;
}

/** HTTP GET storage with integrity verification and atomic local caching. */
export class HttpBundleResolver implements BundleSource {
  private readonly base: URL;
  private readonly cache: BundleCache;

  /**
   * @param baseUrl Trusted storage prefix, preceding games/.
   * @param cacheDirectory Local cache root.
   */
  constructor(baseUrl: string, cacheDirectory: string) {
    this.base = bundleBaseUrl(baseUrl);
    this.cache = new BundleCache(cacheDirectory);
  }

  /**
   * @param gameId Game id to resolve.
   * @returns Current published version; pointers are never cached.
   */
  async resolveLive(gameId: string): Promise<string> {
    validateBundleIdentity({ gameId, version: '0.0.0', slug: gameId });
    return liveVersion(JSON.parse((await this.get(`games/${gameId}/live.json`)).toString('utf8')));
  }

  /**
   * @param gameId Manifest game id.
   * @param version Exact version, never a client URL.
   * @returns Verified local directory, suitable for file-based guest imports.
   */
  async fetchBundle(gameId: string, version: string): Promise<string> {
    return this.cache.get(gameId, version, async (stage) => {
      let prefix = `games/${gameId}/${encodeURIComponent(version)}/`;
      let bytes = await this.get(`${prefix}manifest.json`);
      let value: unknown = JSON.parse(bytes.toString('utf8'));
      const room = roomManifestPath(value);
      if (room !== undefined) {
        bytes = await this.get(prefix + room);
        value = JSON.parse(bytes.toString('utf8'));
        prefix += 'room/';
      }
      const manifest = validateBundleManifest(value);
      if (manifest.gameId !== gameId || manifest.version !== version)
        throw new Error('Bundle identity mismatch');
      await writeFile(join(stage, 'manifest.json'), bytes);
      for (const file of manifest.files) {
        const payload = await this.get(
          (file.from
            ? `games/${gameId}/${encodeURIComponent(file.from)}/${room ? 'room/' : ''}`
            : prefix) + file.path.split('/').map(encodeURIComponent).join('/'),
        );
        if (payload.length !== file.bytes) throw new Error(`Size mismatch: ${file.path}`);
        if (createHash('sha256').update(payload).digest('hex') !== file.sha256)
          throw new Error(`SHA-256 mismatch: ${file.path}`);
        const target = join(stage, file.path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, payload);
      }
    });
  }

  /**
   * @param path Validated storage-relative path.
   * @returns Complete response body, rejecting HTTP errors and redirects.
   */
  private async get(path: string): Promise<Buffer> {
    const response = await fetch(new URL(path, this.base), {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Bundle GET failed (${String(response.status)}): ${path}`);
    return Buffer.from(await response.arrayBuffer());
  }
}

/** Local development source with the same games/id/version storage layout and verification. */
export class LocalBundleResolver implements BundleSource {
  private readonly directory: string;

  /**
   * @param directory Root preceding games/.
   */
  constructor(directory: string) {
    this.directory = resolve(directory);
  }

  /**
   * @param gameId Game to resolve.
   * @returns Validated published version.
   */
  async resolveLive(gameId: string): Promise<string> {
    validateBundleIdentity({ gameId, version: '0.0.0', slug: gameId });
    return liveVersion(
      JSON.parse(await readFile(join(this.directory, 'games', gameId, 'live.json'), 'utf8')),
    );
  }

  /**
   * @param gameId Manifest game id.
   * @param version Exact version.
   * @returns Validated source directory without copying.
   */
  async fetchBundle(gameId: string, version: string): Promise<string> {
    validateBundleIdentity({ gameId, version, slug: gameId });
    let directory = join(this.directory, 'games', gameId, version);
    let value: unknown = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
    const room = roomManifestPath(value);
    if (room !== undefined) {
      value = JSON.parse(await readFile(join(directory, room), 'utf8'));
      directory = join(directory, 'room');
    }
    const remote = validateBundleManifest(value);
    if (remote.files.some((file) => file.from)) {
      const cache = new BundleCache(join(this.directory, '.gameable/resolved'));
      return cache.get(gameId, version, async (stage) => {
        if (remote.gameId !== gameId || remote.version !== version)
          throw new Error('Bundle identity mismatch');
        await writeFile(join(stage, 'manifest.json'), JSON.stringify(remote));
        for (const file of remote.files) {
          const source = file.from
            ? join(this.directory, 'games', gameId, file.from, ...(room ? ['room'] : []), file.path)
            : join(directory, file.path);
          const target = join(stage, file.path);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, await readFile(source));
        }
      });
    }
    const manifest = validateBundleDirectory(directory, value);
    if (manifest.gameId !== gameId || manifest.version !== version)
      throw new Error('Bundle identity mismatch');
    return directory;
  }
}
