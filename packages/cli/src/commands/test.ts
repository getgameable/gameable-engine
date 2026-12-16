import { flagBool, flagString, parseArgs } from '../lib/args.js';

/**
 * Run this game's authored gameplay tests using deterministic mock hosts.
 *
 * @param argv Arguments after test.
 * @param cwd Game directory.
 * @returns Zero on success, one on load errors, two on test failures.
 * @example await testCommand(['--filter', 'door'], process.cwd());
 */
export async function testCommand(argv: readonly string[], cwd: string): Promise<number> {
  let json = false;
  try {
    const { flags, unknown, positionals } = parseArgs(argv, {
      value: ['filter'],
      boolean: ['json', 'help'],
      alias: { h: 'help' },
    });
    json = flagBool(flags, 'json', false);
    if (unknown.length || positionals.length)
      throw new Error(`Unexpected arguments: ${[...unknown, ...positionals].join(', ')}`);
    if (flagBool(flags, 'help', false)) {
      console.log('gameable test [--json] [--filter <substring>]');
      return 0;
    }
    const { discoverGameTests, runGameTests } = await import('@gameable/test-harness/node');
    const tests = discoverGameTests(cwd);
    const filter = flagString(flags, 'filter', '');
    const result = await runGameTests(cwd, { filter });
    if (json) console.log(JSON.stringify(result));
    else {
      if (!tests.length) console.log('no game tests (src/**/*.gametest.ts)');
      for (const test of tests.filter((test) => test.name.includes(filter))) {
        const failure = result.failed.find(
          (failed) => failed.name === test.name && failed.file === test.file,
        );
        console.log(failure ? `FAIL ${test.name}: ${failure.message}` : `PASS ${test.name}`);
      }
    }
    return result.failed.length ? 2 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json) console.log(JSON.stringify({ error: message }));
    else console.error(message);
    return 1;
  }
}
