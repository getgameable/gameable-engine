#!/usr/bin/env node
/**
 * Lay the day's script out for reading: one spoken line (speaker, id, words) per line of the file, small sets on one
 * line. The data does not change. Run: node scripts/tidy-script.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src/day/script.json');
const data = JSON.parse(readFileSync(file, 'utf8'));
const inline = (v) => JSON.stringify(v).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{"/, '{ "').replace(/\}$/, ' }');
/** Whether a value is small enough for one line. */
const small = (v) =>
  Array.isArray(v)
    ? v.every((x) => typeof x !== 'object')
    : v !== null && typeof v === 'object' && Object.values(v).every((x) => typeof x !== 'object' || (Array.isArray(x) && x.every((y) => typeof y !== 'object')));
function write(v, pad) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (small(v) && inline(v).length + pad.length < 118) return inline(v);
  const inner = `${pad}  `;
  if (Array.isArray(v)) return `[\n${v.map((x) => inner + write(x, inner)).join(',\n')}\n${pad}]`;
  return `{\n${Object.entries(v)
    .map(([k, x]) => `${inner}${JSON.stringify(k)}: ${write(x, inner)}`)
    .join(',\n')}\n${pad}}`;
}
const out = `${write(data, '')}\n`;
if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(data)) throw new Error('the tidy changed the data');
writeFileSync(file, out);
console.log(`${String(out.split('\n').length)} lines`);
