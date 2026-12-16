/**
 * Copy the games' character packages into `public/lessons/` for the lessons page
 * (`lessons.html`): Hollow Reign's four heroes and Millennial's Meg, with the shared clip
 * pack beside them, read only from the games' folders. The copies are gitignored (about
 * 900 MB); run this once on a machine that has the games.
 *
 *   node scripts/copy-lessons-characters.mjs [--heroes D:/path/characters] [--meg D:/path/Meg_claude]
 *
 * Meg's copy gets the studio's `holds` entry added to its `character.json` (both collar
 * bones and every joint below them, in the skeleton's order, the rule of the studio's
 * arms_hold.py), because her package was exported before the studio wrote it; a second
 * copy, `Meg_asis`, keeps her descriptor as exported, for the side by side.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'public', 'lessons', 'characters');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const heroes = arg('--heroes', 'D:/GitHub/Hallow Reign/characters');
const meg = arg('--meg', 'D:/GitHub/Millennial/characters/Meg_claude');

mkdirSync(out, { recursive: true });

/**
 * Copy one package folder, skipping what the page never reads.
 *
 * @param from The package folder.
 * @param name The folder name under `public/lessons/characters/`.
 */
function copyPackage(from, name) {
  const to = join(out, name);
  if (existsSync(join(to, 'character.json'))) {
    console.log(`${name}: already there`);
    return to;
  }
  cpSync(from, to, {
    recursive: true,
    filter: (src) => !/\.(md|ts)$/i.test(src),
  });
  console.log(`${name}: copied from ${from}`);
  return to;
}

for (const hero of ['Ari', 'Bastian', 'Jomo', 'Vesper'])
  copyPackage(join(heroes, `${hero}_claude`), hero);
const pack = join(out, 'soma_ready_clips.json');
if (!existsSync(pack)) cpSync(join(heroes, 'soma_ready_clips.json'), pack);

if (existsSync(meg)) {
  copyPackage(meg, 'Meg_asis');
  const to = copyPackage(meg, 'Meg');
  const descriptorPath = join(to, 'character.json');
  const descriptor = JSON.parse(readFileSync(descriptorPath, 'utf8'));
  if (!descriptor.holds) {
    const skeleton = JSON.parse(readFileSync(join(to, 'skeleton.json'), 'utf8'));
    const joints = skeleton.joints;
    const names = joints.map((j) => j.name);
    const tops = new Set(
      ['LeftShoulder', 'RightShoulder'].map((n) => names.indexOf(n)).filter((i) => i >= 0),
    );
    const held = [];
    for (let i = 0; i < joints.length; i++) {
      let k = i;
      let seen = 0;
      while (k >= 0 && seen <= joints.length) {
        if (tops.has(k)) {
          held.push(names[i]);
          break;
        }
        k = joints[k].parent;
        seen += 1;
      }
    }
    descriptor.holds = { arms: true, at: 'rest', joints: held };
    writeFileSync(descriptorPath, JSON.stringify(descriptor, null, 1) + '\n');
    console.log(`Meg: holds added, ${String(held.length)} joints`);
  }
} else console.log(`Meg: not found at ${meg}`);
