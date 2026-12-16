#!/usr/bin/env node
/**
 * The lines files for the studio's line tool, made from the day's script.
 *
 * Reads src/day/script.json and writes lines/<character>.json: every spoken line of the day, one entry each
 * ({ id, text, scene }), in the order the day reaches them. A line said in two places (the same id) is one entry.
 * Run: node scripts/lines.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = JSON.parse(readFileSync(join(root, 'src/day/script.json'), 'utf8'));
const NAMES = {
  saskia: 'Saskia',
  meg: 'Meg',
  boss: 'Boss Man',
  betsy: 'Betsy',
  granny: 'Granny',
  jimmy: 'Jimmy',
  nigel: 'Nigel',
};
const SCENES = {
  s1: 'Late again (9:17)',
  s2: 'The phone is your problem (10:00)',
  s3: 'Lunch (12:00)',
  s4: 'Five minutes of peace (1:30)',
  s5: 'The proof is wrong (2:00)',
  s6: 'Have you got a second (3:55)',
  any: 'Warning or confrontation (any time)',
  end: 'Endings',
};
/** @type {Map<string, Map<string, {id: string, text: string, scene: string}>>} */
const byWho = new Map();
const add = (line, scene) => {
  const [who, id, text] = line;
  if (!(who in NAMES)) throw new Error(`unknown speaker ${who} on ${id}`);
  const lines = byWho.get(who) ?? new Map();
  byWho.set(who, lines);
  const had = lines.get(id);
  if (had !== undefined && had.text !== text) throw new Error(`line ${id} has two texts`);
  lines.set(id, { id, text, scene: SCENES[scene] ?? scene });
};
for (const node of Object.values(script.nodes)) {
  for (const line of node.say ?? []) add(line, node.scene);
  for (const choice of node.choices ?? []) for (const line of choice.say ?? []) add(line, node.scene);
  for (const line of Object.values(node.evidence ?? {})) add(line, node.scene);
}
mkdirSync(join(root, 'lines'), { recursive: true });
let total = 0;
for (const [who, lines] of byWho) {
  const list = [...lines.values()];
  total += list.length;
  writeFileSync(
    join(root, 'lines', `${who}.json`),
    `${JSON.stringify({ character: NAMES[who], game: 'Millennial', lines: list }, null, 1)}\n`,
  );
  console.log(`${NAMES[who].padEnd(9)} ${String(list.length).padStart(3)} lines, ${String(list.reduce((n, l) => n + l.text.length, 0)).padStart(5)} letters`);
}
console.log(`all       ${String(total).padStart(3)} lines`);
