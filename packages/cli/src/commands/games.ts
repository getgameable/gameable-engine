/** Look up researched game cards without executing game code. */
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findGames } from '@gameable/bundle';

import { parseArgs } from '../lib/args.js';

const HELP = `gameable games find "<request>" [--limit <n>] [--threshold <x>] [--games-dir <dir>]

Find researched game cards by name or mechanics, printing JSON.
--games-dir and GAMEABLE_GAMES_DIR locate the card folder; otherwise search ancestors.
gameable games --help prints this usage.`;

/**
 * Find a catalog folder by walking from a starting directory.
 *
 * @param start First ancestor to inspect.
 * @returns Card directory, if found.
 */
function walk(start: string): string | undefined {
  let current = resolve(start);
  for (;;) {
    const candidate = join(current, 'games');
    if (valid(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/**
 * A readable card collection has both its index and catalog.
 *
 * @param path Candidate card directory.
 * @returns Whether both markers exist.
 */
function valid(path: string): boolean {
  return existsSync(join(path, 'INDEX.md')) && existsSync(join(path, 'catalog.json'));
}

/**
 * Print ranked cards as JSON; return 2 for usage errors.
 *
 * @param argv Arguments after `games`.
 * @param cwd Directory from which to discover cards.
 * @returns Exit code.
 */
export function gamesCommand(argv: readonly string[], cwd = process.cwd()): number {
  const { flags, positionals, unknown } = parseArgs(argv, {
    value: ['limit', 'threshold', 'games-dir'],
    boolean: ['help'],
    alias: { h: 'help' },
  });
  if (flags.help === true) {
    console.log(HELP);
    return 0;
  }
  const limit = Object.hasOwn(flags, 'limit') ? Number(flags.limit) : 3;
  const threshold = Object.hasOwn(flags, 'threshold') ? Number(flags.threshold) : 0.5;
  if (
    unknown.length ||
    positionals.length !== 2 ||
    positionals[0] !== 'find' ||
    !positionals[1].trim() ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1 ||
    flags.threshold === '' ||
    flags.limit === ''
  ) {
    console.error(HELP);
    return 2;
  }
  const result = findGames(positionals[1], { limit, threshold });
  const explicit =
    typeof flags['games-dir'] === 'string' ? resolve(cwd, flags['games-dir']) : undefined;
  const environment = process.env.GAMEABLE_GAMES_DIR
    ? resolve(cwd, process.env.GAMEABLE_GAMES_DIR)
    : undefined;
  const folder =
    [explicit, environment].find((path) => path !== undefined && valid(path)) ??
    walk(cwd) ??
    walk(dirname(realpathSync(fileURLToPath(import.meta.url))));
  const withPath = (card: string): { cardPath?: string } =>
    folder ? { cardPath: join(folder, card.slice('games/'.length)) } : {};
  console.log(
    JSON.stringify(
      {
        ...result,
        matches: result.matches.map((match) => ({ ...match, ...withPath(match.card) })),
        start: result.start ? { ...result.start, ...withPath(result.start.card) } : null,
      },
      null,
      2,
    ),
  );
  return 0;
}
