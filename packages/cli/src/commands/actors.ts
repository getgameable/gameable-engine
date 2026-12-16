/** Inspect premade actor metadata without executing game code. */
import { actorCatalog, suggestActorClass } from '@gameable/sdk';

import { flagBool, parseArgs } from '../lib/args.js';

const HELP = `gameable actors [Class] [--json]

List premade classes, or inspect one class's props, events and components.
--json prints the raw actor catalog (or the requested entry).
Game-defined classes are not loaded; this command does not execute src/game.ts.`;

/**
 * Print the SDK's premade actor catalog.
 *
 * @param argv Arguments after `actors`.
 * @returns Exit code, nonzero for invalid arguments or an unknown class.
 */
export function actorsCommand(argv: readonly string[]): number {
  const { flags, positionals, unknown } = parseArgs(argv, {
    boolean: ['json', 'help'],
    alias: { h: 'help' },
  });
  if (unknown.length || positionals.length > 1) {
    console.error(`Invalid actors arguments: ${[...unknown, ...positionals.slice(1)].join(', ')}`);
    console.error(HELP);
    return 1;
  }
  if (flagBool(flags, 'help', false)) {
    console.log(HELP);
    return 0;
  }
  const catalog = actorCatalog();
  catalog.classes = catalog.classes.filter((actor) => actor.premade);
  const name = positionals.at(0);
  const actor =
    name === undefined ? undefined : catalog.classes.find((entry) => entry.name === name);
  if (name !== undefined && actor === undefined) {
    const close = suggestActorClass(name);
    const hint = close.length > 0 ? ` Did you mean ${close.join(' or ')}?` : '';
    console.error(
      `Unknown actor "${name}".${hint} Known classes: ${catalog.classes.map((entry) => entry.name).join(', ')}`,
    );
    return 1;
  }
  if (flagBool(flags, 'json', false)) {
    console.log(JSON.stringify(actor ?? catalog, null, 2));
    return 0;
  }
  if (actor) {
    console.log(
      `${actor.name} (${actor.category ?? 'uncategorized'}) — ${actor.description ?? ''}`,
    );
    console.log(`Props:\n${JSON.stringify(actor.props, null, 2)}`);
    console.log(`Events:\n${JSON.stringify(actor.events, null, 2)}`);
    console.log(`Components:\n${JSON.stringify(actor.components, null, 2)}`);
    return 0;
  }
  const width = Math.max(5, ...catalog.classes.map((entry) => entry.name.length));
  const categoryWidth = Math.max(
    8,
    ...catalog.classes.map((entry) => (entry.category ?? '').length),
  );
  console.log(`${'Class'.padEnd(width)}  ${'Category'.padEnd(categoryWidth)}  Description`);
  for (const entry of catalog.classes) {
    console.log(
      `${entry.name.padEnd(width)}  ${(entry.category ?? '').padEnd(categoryWidth)}  ${(entry.description ?? '').replace(/\s+/g, ' ').trim()}`,
    );
  }
  return 0;
}
