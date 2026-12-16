import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compositionId, type EngineComposition } from '@gameable/bundle';

/**
 * Copy a game and install isolated runtime metadata without changing the workspace package.
 *
 * @param game Directory for the isolated game, below the repository root.
 * @param fixture Source fixture directory.
 * @param composition Built runtime metadata, or synthetic metadata for tests without a runtime.
 * @returns Resolves after the game and installed runtime metadata are ready.
 * @example
 * ```ts
 * import { buildPlayer } from '../../../../examples/play/scripts/build.mjs';
 * const runtime = await buildPlayer('./.test-storage');
 * await installRuntimeGame('./.test-game', './fixtures/tiny-game', runtime.composition);
 * ```
 */
export async function installRuntimeGame(
  game: string,
  fixture: string,
  composition?: EngineComposition,
): Promise<void> {
  const repository = fileURLToPath(new URL('../../../../', import.meta.url));
  await mkdir(game, { recursive: true });
  for (const file of [
    'src',
    'package.json',
    'vite.config.ts',
    'tsconfig.json',
    'settings.json',
    'public',
  ]) {
    if (existsSync(join(fixture, file)))
      await cp(join(fixture, file), join(game, file), { recursive: true });
  }
  if (!composition) {
    const versions = {
      core: '0.0.0',
      modules: [],
      runtimeDigest: createHash('sha256').update('test runtime').digest('hex'),
    };
    composition = {
      ...versions,
      compositionId: await compositionId(versions),
      guestContract: 'gameable:engine@0.2.0',
    };
  }
  const installed = join(game, 'node_modules/gameable');
  await mkdir(installed, { recursive: true });
  await cp(join(repository, 'packages/gameable/package.json'), join(installed, 'package.json'));
  for (const directory of ['src', 'dist', 'wit'])
    await symlink(
      join(repository, 'packages/gameable', directory),
      join(installed, directory),
      'junction',
    );
  await writeFile(join(installed, 'runtime-composition.json'), JSON.stringify(composition));
}
