import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { publishPackages } from './packages.mjs';

// Exact application pins come from publication intent, never private flags or
// library peer ranges. Run after a reviewed version change; this never publishes.
const root = new URL('../../', import.meta.url);
const target = new URL('./versions.json', import.meta.url);
const versions = Object.fromEntries(
  publishPackages.map(({ name, path }) => [
    name,
    JSON.parse(readFileSync(new URL(`${path}/package.json`, root), 'utf8')).version,
  ]),
);
const output = `${JSON.stringify({ packages: versions }, null, 2)}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== output) {
    console.error('Release pins are stale. Run node tools/release/pins.mjs after versioning.');
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, output);
  console.log(`Wrote ${fileURLToPath(target)}`);
}
