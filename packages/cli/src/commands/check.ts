import { inclusionFiles } from './inclusion.js';
import { testCommand } from './test.js';
import { resolve } from 'node:path';
import { checkGame, formatDiagnostic } from '@gameable/sdk/check';
import { readGameFiles } from '@gameable/sdk/check/node';
import { flagBool, flagString, parseArgs } from '../lib/args.js';

/**
 * Check static game content, optionally executing authored gameplay tests.
 *
 * @param argv Arguments following check.
 * @param cwd Default project directory.
 * @returns One on static/load errors, two on test failures, zero otherwise.
 * @example
 * ```ts
 * import { checkCommand } from 'gameable/cli';
 * await checkCommand(['--json'], process.cwd());
 * ```
 */
export async function checkCommand(argv: readonly string[], cwd: string): Promise<number> {
  try {
    const { flags, unknown, positionals } = parseArgs(argv, {
      value: ['root'],
      boolean: ['json', 'help', 'tests'],
      alias: { h: 'help' },
    });
    if (unknown.length || positionals.length)
      throw new Error(`Unexpected arguments: ${[...unknown, ...positionals].join(', ')}`);
    if (flagBool(flags, 'help', false)) {
      console.log('gameable check [--json] [--root <dir>] [--tests]');
      return 0;
    }
    const root = resolve(cwd, flagString(flags, 'root', '.'));
    const files = readGameFiles(root);
    const diagnostics = checkGame({ files });
    const manifestFile = ['src/assets.json', 'assets.json', 'public/assets.json'].find((file) =>
      files.has(file),
    );
    let inclusion: { included: number; include: number; exclude: number } | undefined;
    if (manifestFile && !diagnostics.some((d) => d.code === 'GAMEABLE_ASSET_MANIFEST')) {
      const rules = JSON.parse(files.get(manifestFile) ?? '{}') as {
        include?: string[];
        exclude?: string[];
      };
      inclusion = {
        included: inclusionFiles(root, manifestFile, rules).files.length,
        include: rules.include?.length ?? 0,
        exclude: rules.exclude?.length ?? 0,
      };
    }
    const errors = diagnostics.filter((d) => d.severity === 'error');
    const warnings = diagnostics.filter((d) => d.severity === 'warning');
    if (flagBool(flags, 'json', false)) {
      const tests =
        !errors.length && flagBool(flags, 'tests', false)
          ? await (
              await import('@gameable/test-harness/node')
            ).runGameTests(resolve(cwd, flagString(flags, 'root', '.')))
          : undefined;
      console.log(
        JSON.stringify({
          ok: errors.length === 0 && !tests?.failed.length,
          diagnostics,
          tests,
          inclusion,
        }),
      );
      return errors.length ? 1 : tests?.failed.length ? 2 : 0;
    } else
      for (const diagnostic of [...errors, ...warnings]) console.log(formatDiagnostic(diagnostic));
    if (inclusion)
      console.log(
        `Inclusion: ${String(inclusion.included)} extra files, ${String(inclusion.include)} include / ${String(inclusion.exclude)} exclude rules`,
      );
    if (errors.length) return 1;
    if (flagBool(flags, 'tests', false))
      return await testCommand([], resolve(cwd, flagString(flags, 'root', '.')));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
