import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { validateBundleIdentity } from '@gameable/bundle';
import { validateBundleDirectory } from '@gameable/bundle/node';

const pending = new Map<string, Promise<string>>();

/** Atomic, immutable on-disk bundles, with shared in-flight work and retry on failure. */
export class BundleCache {
  /**
   * @param directory Cache root, independent of the working directory once constructed.
   */
  constructor(private readonly directory: string) {
    this.directory = resolve(directory);
  }

  /**
   * Reuse a verified directory or populate a private staging directory and publish it atomically.
   *
   * @param gameId Manifest game id.
   * @param version Exact semantic version.
   * @param populate Write the manifest and payloads into the staging directory.
   * @returns The verified local bundle directory.
   */
  get(
    gameId: string,
    version: string,
    populate: (stage: string) => Promise<void>,
  ): Promise<string> {
    validateBundleIdentity({ gameId, version, slug: gameId });
    const target = join(this.directory, 'games', gameId, version);
    const existing = pending.get(target);
    if (existing) return existing;
    const task = this.load(target, gameId, version, populate).finally(() => pending.delete(target));
    pending.set(target, task);
    return task;
  }

  /**
   * @param target Final directory.
   * @param gameId Expected id.
   * @param version Expected version.
   * @param populate Staging writer.
   * @returns Published directory.
   */
  private async load(
    target: string,
    gameId: string,
    version: string,
    populate: (stage: string) => Promise<void>,
  ): Promise<string> {
    try {
      const manifest = validateBundleDirectory(target);
      if (manifest.gameId === gameId && manifest.version === version) return target;
    } catch {
      // An absent or damaged cache entry is rebuilt, never trusted.
    }
    await rm(target, { recursive: true, force: true });
    await mkdir(dirname(target), { recursive: true });
    const stage = await mkdtemp(`${target}.tmp-`);
    try {
      await populate(stage);
      const manifest = validateBundleDirectory(stage);
      if (manifest.gameId !== gameId || manifest.version !== version)
        throw new Error('Bundle identity mismatch');
      try {
        await rename(stage, target);
      } catch (error) {
        // Another process may have published the same immutable version first.
        const winner = validateBundleDirectory(target);
        if (winner.gameId !== gameId || winner.version !== version) throw error;
      }
      return target;
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }
}
