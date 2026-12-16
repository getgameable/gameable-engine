import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';

import { parseManifest, resolvePackagedAssetPath } from '@gameable/assets/node';
import {
  compositionId,
  validateEngineComposition,
  validateBundleIdentity,
  validateBundleManifest,
} from '@gameable/bundle';
import { inventoryBundle, runtimeDigest, validateBundleDirectory } from '@gameable/bundle/node';
import {
  assertDefinitionSettings,
  definitionSettings,
  parseSettings,
  type PlayerSettings,
} from '@gameable/presentation/settings';

import { checkGame, formatDiagnostic } from '@gameable/sdk/check';
import { readGameFiles } from '@gameable/sdk/check/node';

import { inclusionFiles } from './inclusion.js';
import { pinRemotePackage } from './remotePackage.js';
import { isLiveServiceUrl } from './remoteAsset.js';
import { buildGuestForGame } from './build.js';
import { assertBundleSource, createBundlePackageCopier } from './bundlePackage.js';
import { GuestBuildError } from '../lib/guestBuild.js';
import { flagBool, flagString, parseArgs } from '../lib/args.js';
import { relativeSpecifier, resolveFrom, resolvePackageDir } from '../lib/paths.js';
import { gameNameOf } from '../serve/gameName.js';
import { loadGameModule } from '../serve/gameModule.js';
import { readRawManifest } from '../serve/manifestFiles.js';

const HELP =
  'gameable bundle --id <gameId> --version <semver> [--slug <slug>] [--out <dir>] [--untrusted] [--describe-settings] [--skip-typecheck]\nWrites an immutable local bundle to <out>/games/<gameId>/<version> (out defaults to dist).\n--describe-settings requires --untrusted and writes a diagnostic-only guest for settings discovery.\n--skip-typecheck is for a caller that already type-checked this exact source.';

/**
 * Build and validate an immutable portable bundle without building a game page.
 *
 * @param argv Arguments following bundle.
 * @param cwd Game directory.
 * @returns Zero on success, one on validation or build failure.
 */
export async function bundleCommand(argv: readonly string[], cwd: string): Promise<number> {
  let staging: string | undefined;
  try {
    const { flags, unknown, positionals } = parseArgs(argv, {
      value: ['id', 'version', 'slug', 'out'],
      boolean: ['help', 'untrusted', 'describe-settings', 'skip-typecheck'],
      alias: { h: 'help' },
    });
    if (unknown.length || positionals.length)
      throw new Error(`Unexpected arguments: ${[...unknown, ...positionals].join(', ')}`);
    if (flagBool(flags, 'help', false)) {
      console.log(HELP);
      return 0;
    }
    const gameId = flagString(flags, 'id', '');
    const version = flagString(flags, 'version', '');
    const slug = flagString(flags, 'slug', gameId);
    const gameDir = resolve(cwd);
    const diagnostics = checkGame({ files: readGameFiles(gameDir) });
    for (const warning of diagnostics.filter((d) => d.severity === 'warning'))
      console.warn(formatDiagnostic(warning));
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (errors.length) throw new Error(errors.map(formatDiagnostic).join('\n'));
    const packageDir = resolvePackageDir(gameDir, 'gameable');
    if (!packageDir) throw new Error('Cannot resolve the gameable package used by this game');
    const identity = validateBundleIdentity({ gameId, version, slug });
    const installedMetadata = join(packageDir, 'runtime-composition.json');
    if (!existsSync(installedMetadata))
      throw new Error(
        'Built runtime metadata is missing: build the runtime and gameable package before bundling',
      );
    const composition = validateEngineComposition(
      JSON.parse(readFileSync(installedMetadata, 'utf8')),
    );
    if (
      !composition.runtimeDigest ||
      (await compositionId(composition)) !== composition.compositionId
    )
      throw new Error(
        'Engine composition mismatch: rebuild the runtime and gameable package before bundling',
      );
    const output = resolve(gameDir, flagString(flags, 'out', 'dist'));
    const runtimeMetadata = join(output, 'engine', composition.compositionId, 'composition.json');
    if (existsSync(join(output, 'engine'))) {
      if (!existsSync(runtimeMetadata))
        throw new Error(
          `Engine composition mismatch: built runtime ${composition.compositionId} is missing from ${output}/engine`,
        );
      const built = validateEngineComposition(JSON.parse(readFileSync(runtimeMetadata, 'utf8')));
      if (
        built.compositionId !== composition.compositionId ||
        (await compositionId(built)) !== composition.compositionId ||
        built.guestContract !== composition.guestContract ||
        runtimeDigest(dirname(runtimeMetadata)) !== composition.runtimeDigest
      )
        throw new Error(
          'Engine composition mismatch: installed runtime metadata differs from the built runtime',
        );
    }
    const target = resolve(gameDir, flagString(flags, 'out', 'dist'), 'games', gameId, version);
    if (existsSync(target)) throw new Error(`Immutable bundle already exists: ${target}`);
    mkdirSync(dirname(target), { recursive: true });
    const bundleDir = mkdtempSync(join(dirname(target), '.bundle-'));
    staging = bundleDir;
    const untrusted = flagBool(flags, 'untrusted', false);
    const describe = flagBool(flags, 'describe-settings', false);
    if (describe && !untrusted) throw new Error('--describe-settings requires --untrusted');
    // Never open Vite or import any authored module on the untrusted path.
    // Consistency is checked by a trusted wrapper inside the compiled guest.
    let settings: PlayerSettings;
    if (untrusted) {
      settings = parseSettings(JSON.parse(readFileSync(join(gameDir, 'settings.json'), 'utf8')));
    } else {
      const { definition, physics, settings: authored } = await loadGameModule(gameDir);
      // A settings.json wins; its lighting falls back to the definition's (checked to agree below):
      // the start level's block, else the game's, as `definitionSettings` and the page read it.
      const lit =
        authored?.lighting ?? definitionSettings(definition, authored?.physics ?? physics).lighting;
      settings = authored
        ? lit !== undefined && authored.lighting === undefined
          ? { ...authored, lighting: lit }
          : authored
        : { name: gameNameOf(gameDir), ...definitionSettings(definition, physics) };
      assertDefinitionSettings(settings, definition);
    }
    const raw = readRawManifest(gameDir) ?? { version: 1 as const, assets: [] };
    const parsedManifest = parseManifest(raw);
    parseSettings(
      settings,
      parsedManifest.assets.flatMap((asset) => [asset.id, ...(asset.aliases ?? [])]),
    );
    writeJson(join(bundleDir, 'settings.json'), settings);
    // Omitting baseUrl lets browser and room loaders use the document's directory.
    const { baseUrl, ...assetDocument } = raw;
    delete assetDocument.include;
    delete assetDocument.exclude;
    let serial = 0;
    const manifestFile =
      ['src/assets.json', 'assets.json', 'public/assets.json'].find((file) =>
        existsSync(join(gameDir, file)),
      ) ?? 'src/assets.json';
    const inclusion = inclusionFiles(gameDir, manifestFile, raw);
    const copyPackage = createBundlePackageCopier(
      bundleDir,
      join(gameDir, 'public'),
      inclusion.excluded,
    );
    for (const path of inclusion.files) {
      // Preserve page-visible addresses for dynamic gameUrl() loads.
      const publicPath = relative(join(gameDir, 'public'), path).replaceAll('\\', '/');
      const local =
        publicPath === '..' || publicPath.startsWith('../')
          ? relative(gameDir, path).replaceAll('\\', '/')
          : publicPath;
      if (['assets.json', 'settings.json', 'manifest.json', 'guest'].includes(local.split('/')[0]))
        throw new Error(`Included file conflicts with bundle metadata: ${local}`);
      copyPackage(path, local, gameDir);
    }
    const copied = new Map<string, string>();
    const copySource = (src: string, anchor?: string): string => {
      if (
        anchor &&
        !/^(https?:|data:)/i.test(src) &&
        !src.startsWith('//') &&
        !src.startsWith('@')
      ) {
        if (/^https?:/i.test(anchor) || anchor.startsWith('//'))
          return new URL(src, anchor.startsWith('//') ? `https:${anchor}` : anchor).href;
        if (!src.startsWith('/')) src = posix.join(posix.dirname(anchor), src);
      }
      if (/^(https?:|data:)/i.test(src) || src.startsWith('//')) return src;
      if (/^[a-z][a-z0-9+.-]*:/i.test(src)) throw new Error(`Unsupported asset URL: ${src}`);
      let source = src;
      if (!src.startsWith('@') && !src.startsWith('/') && baseUrl) {
        if (/^https?:/i.test(baseUrl) || baseUrl.startsWith('//'))
          return new URL(
            src,
            `${baseUrl.startsWith('//') ? 'https:' : ''}${baseUrl.replace(/\/$/, '')}/`,
          ).href;
        source = `${baseUrl.replace(/\/$/, '')}/${src}`;
      }
      if (source.includes('\\') || source.split('/').includes('..'))
        throw new Error(`Asset path escapes source root or is unsupported: ${source}`);
      let path: string;
      try {
        path = resolvePackagedAssetPath(source, gameDir);
      } catch (error) {
        const packaged = /^@(placeholder|aosrig)\/(.+)$/.exec(source);
        const published = packaged
          ? resolveFrom(gameDir, `gameable/assets/${packaged[2]}`)
          : undefined;
        if (!published) throw error;
        path = published;
      }
      if (!source.startsWith('@')) {
        assertBundleSource(join(gameDir, 'public'), path);
        const local = relative(join(gameDir, 'public'), path);
        if (local === '..' || local.startsWith('../') || local.startsWith('..\\'))
          throw new Error(`Asset escapes public/: ${source}`);
      }
      const existing = copied.get(path);
      if (existing) return existing;
      const file = `assets/${String(serial++)}/${path.split(/[\\/]/).pop() ?? 'payload.bin'}`;
      copyPackage(path, file, source.startsWith('@') ? dirname(path) : undefined);
      copied.set(path, file);
      return file;
    };
    let remoteBytes = 0;
    let remoteCount = 0;
    const pinned = new Map<string, Awaited<ReturnType<typeof pinRemotePackage>>>();
    const assets = {
      ...assetDocument,
      assets: await mapSequential(raw.assets, async (entry) => {
        let src = copySource(entry.src);
        let sha256 = entry.sha256;
        if (
          (/^https?:/i.test(src) || src.startsWith('//')) &&
          entry.mutable !== true &&
          !isLiveServiceUrl(src)
        ) {
          let remote = pinned.get(src);
          if (!remote) {
            remote = await pinRemotePackage(src, bundleDir, untrusted, (bytes) => {
              remoteBytes += bytes;
              remoteCount++;
              if (remoteBytes > 1024 ** 3 || remoteCount > 2048)
                throw new Error('Remote assets exceed 1 GiB or 2048 files');
            });
            pinned.set(src, remote);
          }
          src = remote.src;
          sha256 = remote.sha256;
        }
        // Rig files resolve beside the visual source, rather than beside assets.json.
        const rigSource = (path: string): string => {
          const copiedPath = copySource(path, entry.src);
          if (/^(https?:|data:)/i.test(copiedPath) || copiedPath.startsWith('//'))
            return copiedPath;
          return posix.relative(posix.dirname(src), copiedPath);
        };
        const rewriteRig = (value: unknown): unknown => {
          if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
          return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
              key,
              ['pack', 'light', 'motion', 'arkitMap'].includes(key) && typeof item === 'string'
                ? rigSource(item)
                : key === 'clips' && Array.isArray(item)
                  ? item.map((path: unknown) => (typeof path === 'string' ? rigSource(path) : path))
                  : rewriteRig(item),
            ]),
          );
        };
        return {
          ...entry,
          src,
          ...(sha256 ? { sha256 } : {}),
          ...(typeof entry.poster === 'string' ? { poster: copySource(entry.poster) } : {}),
          ...(entry.collider?.src
            ? { collider: { ...entry.collider, src: copySource(entry.collider.src) } }
            : {}),
          ...(typeof entry.bakedLighting === 'string'
            ? { bakedLighting: copySource(entry.bakedLighting) }
            : {}),
          ...(entry.rig ? { rig: rewriteRig(entry.rig) } : {}),
        };
      }),
    };
    parseManifest(assets);
    writeJson(join(bundleDir, 'assets.json'), assets);
    const workDir = join(bundleDir, '.work');
    let entry: string | undefined;
    if (untrusted) {
      mkdirSync(workDir, { recursive: true });
      entry = join(workDir, 'checked-game.ts');
      const validator = join(packageDir, 'dist/presentation/settings.js');
      writeFileSync(
        entry,
        describe
          ? `import definition from ${JSON.stringify(relativeSpecifier(workDir, join(gameDir, 'src/game.ts')))};
import { definitionSettings } from ${JSON.stringify(relativeSpecifier(workDir, validator))};
${existsSync(join(gameDir, 'src/physicsOptions.ts')) ? `import { PHYSICS_OPTIONS } from ${JSON.stringify(relativeSpecifier(workDir, join(gameDir, 'src/physicsOptions.ts')))};` : ''}
export function describeSettings() {
  const gravity = definition.world?.gravity;
  const physics = ${existsSync(join(gameDir, 'src/physicsOptions.ts')) ? 'PHYSICS_OPTIONS' : `{ ...${JSON.stringify(settings.physics)}, ...(gravity === undefined ? {} : { gravity: typeof gravity === 'number' ? [0, gravity, 0] : gravity }) }`};
  if (!physics || typeof physics !== 'object') throw new Error('Invalid PHYSICS_OPTIONS');
  return JSON.stringify({ ...definitionSettings(definition, physics), gameplay: definition.rules?.gameplay }, (_key, value) => {
    if (typeof value === 'function' || typeof value === 'bigint' || typeof value === 'symbol')
      throw new Error('Non-declarative definition setting');
    return value;
  });
}
export default definition;
`
          : `import definition from ${JSON.stringify(relativeSpecifier(workDir, join(gameDir, 'src/game.ts')))};
import { assertDefinitionSettings } from ${JSON.stringify(relativeSpecifier(workDir, validator))};
const settings = ${JSON.stringify(settings)};
assertDefinitionSettings(settings, definition);
export default definition;
`,
      );
    }
    const result = await buildGuestForGame(gameDir, {
      guestDir: join(bundleDir, 'guest'),
      workDir,
      ...(entry ? { entry, lazyEntry: true, describeEntry: describe } : {}),
      skipTypecheck: flagBool(flags, 'skip-typecheck', false),
    });
    const wit = readFileSync(join(result.toolchain.wit, 'world.wit'), 'utf8');
    const guestContract = /\bpackage\s+([^;\s]+)\s*;/.exec(wit)?.[1];
    if (!guestContract) throw new Error('Cannot read guestContract from world.wit');
    if (guestContract !== composition.guestContract)
      throw new Error('Engine guest contract mismatch');
    rmSync(join(bundleDir, '.work'), { recursive: true, force: true });
    const manifest = validateBundleManifest({
      schemaVersion: 2,
      ...identity,
      guest: { entry: 'guest/game.js' },
      settings: 'settings.json',
      assets: 'assets.json',
      engine: composition,
      files: inventoryBundle(bundleDir),
    });
    writeJson(join(bundleDir, 'manifest.json'), manifest);
    validateBundleDirectory(bundleDir);
    if (existsSync(target)) throw new Error(`Immutable bundle already exists: ${target}`);
    renameSync(bundleDir, target);
    staging = undefined;
    console.log(`Bundle -> ${target} (${String(manifest.files.length)} files)`);
    return 0;
  } catch (error) {
    console.error(`bundle failed: ${error instanceof Error ? error.message : String(error)}`);
    if (error instanceof GuestBuildError && error.output) console.error(error.output);
    return 1;
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
  }
}

/**
 * Copy in authored order so download timing cannot change local filenames.
 *
 * @param entries Authored manifest entries.
 * @param copy Copy one entry.
 * @returns Entries in the same order.
 */
async function mapSequential<T, U>(
  entries: readonly T[],
  copy: (entry: T) => Promise<U>,
): Promise<U[]> {
  const output: U[] = [];
  for (const entry of entries) output.push(await copy(entry));
  return output;
}

/**
 *
 * Write declarative JSON settings or metadata.
 *
 * @param path Output file path.
 * @param value Serializable data.
 */
function writeJson(path: string, value: unknown): void {
  writeFileSync(
    path,
    `${JSON.stringify(
      value,
      (_key, item: unknown) => {
        if (typeof item === 'function' || typeof item === 'bigint' || typeof item === 'symbol')
          throw new Error(`Non-declarative setting in ${path}`);
        return item;
      },
      2,
    )}\n`,
  );
}
