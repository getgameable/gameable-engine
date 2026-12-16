import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ts from 'typescript';

import { ENTRIES } from '../entries.mjs';

const PKG = fileURLToPath(new URL('..', import.meta.url));
const BUILD_TYPES = join(PKG, 'scripts', 'build-types.mjs');
const ROOT = join(PKG, '..', '..');
let scratch = '';
let fixture = '';
let output = '';
const require = createRequire(import.meta.url);
const TSC = require.resolve('typescript/bin/tsc');
const TSDOWN_PACKAGE = require.resolve('tsdown/package.json');
const TSDOWN = join(
  dirname(TSDOWN_PACKAGE),
  JSON.parse(readFileSync(TSDOWN_PACKAGE, 'utf8')).bin.tsdown,
);

// A game that imports the core types from both `@gameable/core` and the
// published `gameable` declarations, as the templates do.
const SOURCE = `
import type * as Core from '@gameable/core';
import type * as Umbrella from 'gameable/core';
import type * as Headless from 'gameable/core/headless';
import type { InputService } from 'gameable/input';

declare const coreModule: Core.EngineModule;
declare const umbrellaModule: Umbrella.EngineModule;
export const modules: readonly Core.EngineModule[] = [coreModule, umbrellaModule];
export const umbrellaModules: readonly Umbrella.EngineModule[] = [coreModule, umbrellaModule];

declare const coreServices: Core.EngineServices;
declare const umbrellaServices: Umbrella.EngineServices;
export const services: Core.EngineServices = umbrellaServices;
export const umbrellaServicesBack: Umbrella.EngineServices = coreServices;

declare const coreCtx: Core.HostContext;
declare const umbrellaCtx: Umbrella.HostContext;
export const ctx: Core.HostContext = umbrellaCtx;
export const umbrellaCtxBack: Umbrella.HostContext = coreCtx;

export const input: InputService = coreCtx.get('input');
export const umbrellaInput: InputService = umbrellaCtx.get('input');
declare const headlessCtx: Headless.HostContext;
export const headlessInput: InputService = headlessCtx.get('input');
`;

describe('the published gameable declarations', () => {
  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'gameable-types-'));
    fixture = join(scratch, 'fixture');
    output = join(scratch, 'gameable');
    // Resolve third-party declarations without copying or modifying dependencies.
    symlinkSync(join(ROOT, 'node_modules'), join(scratch, 'node_modules'), 'junction');
    writeFileSync(join(scratch, 'package.json'), '{"type":"module"}');
    const coreBuild = spawnSync(process.execPath, [TSDOWN, '--out-dir', join(scratch, 'core')], {
      cwd: join(PKG, '..', 'core'),
      encoding: 'utf8',
    });
    expect(coreBuild.status, coreBuild.stdout + coreBuild.stderr).toBe(0);

    const sdkBuild = spawnSync(process.execPath, [TSDOWN, '--out-dir', join(scratch, 'sdk')], {
      cwd: join(PKG, '..', 'sdk'),
      encoding: 'utf8',
    });
    expect(sdkBuild.status, sdkBuild.stdout + sdkBuild.stderr).toBe(0);

    // Character shaders are prepared by npm install / CI generate, as for other suites.
    const build = spawnSync(process.execPath, [BUILD_TYPES, output], { encoding: 'utf8' });
    expect(build.status, build.stdout + build.stderr).toBe(0);
    expect(existsSync(join(output, 'types', 'core'))).toBe(false);
    expect(existsSync(join(output, 'types', 'sdk'))).toBe(false);

    rmSync(fixture, { recursive: true, force: true });
    mkdirSync(fixture, { recursive: true });
    // Reach every entry so removing the private core copy cannot silently
    // drop declarations from another part of the public surface.
    const imports = ENTRIES.map(
      (e) => `import '${e.subpath === '.' ? 'gameable' : `gameable/${e.subpath.slice(2)}`}';`,
    ).join('\n');
    writeFileSync(join(fixture, 'game.ts'), `${SOURCE}\n${imports}\n`);
    writeFileSync(
      join(fixture, 'tsconfig.json'),
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        compilerOptions: {
          composite: false,
          incremental: false,
          noEmit: true,
          noUnusedLocals: false,
          customConditions: [],
          // The published declarations, not the workspace sources.
          paths: {
            '@gameable/core': [join(scratch, 'core', 'index.d.ts')],
            '@gameable/core/*': [join(scratch, 'core', '*.d.ts')],
            '@gameable/sdk': [join(scratch, 'sdk', 'index.d.ts')],
            '@gameable/sdk/*': [join(scratch, 'sdk', '*.d.ts')],
            // One path per entry: subpaths and file names differ (./bundle/node -> bundle-node), and the
            // package's own exports map points at dist/, which CI does not build in place.
            ...Object.fromEntries(
              ENTRIES.map((e) => [
                e.subpath === '.' ? 'gameable' : `gameable/${e.subpath.slice(2)}`,
                [join(output, `${e.file}.d.ts`)],
              ]),
            ),
          },
        },
        files: ['game.ts'],
      }),
    );
  }, 600_000);

  it('share one EngineModule, EngineServices and HostContext with @gameable/core', () => {
    const manifest = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'));
    expect(manifest.dependencies['@gameable/core']).toBe(manifest.version);
    expect(manifest.devDependencies['@gameable/core']).toBeUndefined();

    const check = spawnSync(process.execPath, [TSC, '-p', join(fixture, 'tsconfig.json')], {
      encoding: 'utf8',
    });
    expect(check.stdout).toBe('');
    expect(check.status).toBe(0);

    const config = ts.getParsedCommandLineOfConfigFile(
      join(fixture, 'tsconfig.json'),
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
        },
      },
    );
    if (!config) throw new Error('Could not parse the consumer tsconfig');
    const program = ts.createProgram(config.fileNames, config.options);
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(join(fixture, 'game.ts'));
    if (!source) throw new Error('Could not load the consumer fixture');
    const namespaces = source.statements
      .filter(ts.isImportDeclaration)
      .slice(0, 2)
      .map((statement) => {
        const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier);
        if (!symbol) throw new Error('Could not resolve the imported module');
        return checker.getExportsOfModule(symbol);
      });
    // Assignability alone can pass for two structurally identical copies.
    for (const name of ['EngineModule', 'EngineServices', 'HostContext']) {
      const symbols = namespaces.map((exports) => {
        const symbol = exports.find((entry) => entry.name === name);
        if (!symbol) throw new Error(`Missing core export: ${name}`);
        return symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      });
      expect(symbols[1], name).toBe(symbols[0]);
    }
  }, 600_000);

  it('accept systems typed through gameable in a game defined through @gameable/sdk', () => {
    const manifest = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'));
    expect(manifest.dependencies['@gameable/sdk']).toBe(manifest.version);
    expect(manifest.devDependencies['@gameable/sdk']).toBeUndefined();

    // Mirror third-person's game.ts importing a quest system typed via gameable.
    writeFileSync(
      join(fixture, 'quest.ts'),
      `import type { GameContext, SidedSystem } from 'gameable';
export function questSystem(ctx: GameContext): void { ctx.hud.invalidate(); }
export const sidedQuest: SidedSystem = { on: 'both', run: questSystem };
`,
    );
    writeFileSync(
      join(fixture, 'sdk-game.ts'),
      `import { defineGame } from '@gameable/sdk';
import { questSystem, sidedQuest } from './quest';
export default defineGame({ systems: [questSystem, sidedQuest] });
`,
    );
    writeFileSync(
      join(fixture, 'tsconfig.sdk.json'),
      JSON.stringify({ extends: './tsconfig.json', files: ['sdk-game.ts'] }),
    );
    const check = spawnSync(process.execPath, [TSC, '-p', join(fixture, 'tsconfig.sdk.json')], {
      encoding: 'utf8',
    });
    expect(check.stdout + check.stderr).toBe('');
    expect(check.status).toBe(0);
  }, 600_000);

  it('name no engine package that installing gameable does not install', () => {
    const { dependencies } = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'));
    const types = join(output, 'types');
    const unknown = new Set();
    for (const file of readdirSync(types, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.d.ts')) continue;
      const text = readFileSync(join(types, file), 'utf8');
      for (const [, name] of text.matchAll(
        /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bdeclare\s+module\s+)['"](@gameable\/[^/'"]+)/g,
      )) {
        if (name && !(name in dependencies)) unknown.add(`${name} in ${file}`);
      }
    }
    expect([...unknown]).toEqual([]);
  });

  it('type the physics service for a game that imports only gameable', () => {
    // Mirror third-person: hostAssets.ts types PhysicsService and main.ts
    // passes engine.get('physics').
    writeFileSync(
      join(fixture, 'physics-game.ts'),
      `import type { HostContext } from 'gameable/core';
import { loadJolt, meshShapeFromGeometry, type PhysicsService } from 'gameable/physics';
declare function addEnvironmentCollider(physics: PhysicsService): void;
declare const engine: HostContext;
addEnvironmentCollider(engine.get('physics'));
export const used = [loadJolt, meshShapeFromGeometry];
`,
    );
    writeFileSync(
      join(fixture, 'tsconfig.physics.json'),
      JSON.stringify({ extends: './tsconfig.json', files: ['physics-game.ts'] }),
    );
    const check = spawnSync(process.execPath, [TSC, '-p', join(fixture, 'tsconfig.physics.json')], {
      encoding: 'utf8',
    });
    expect(check.stdout + check.stderr).toBe('');
    expect(check.status).toBe(0);
  }, 600_000);
});
