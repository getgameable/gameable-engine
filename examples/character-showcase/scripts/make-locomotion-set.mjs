/**
 * Join looping clips read from recordings into one locomotion set the lessons page plays
 * (`lessons.html?mode=run&set=<name>`): a `soma-clips` file with a clip per forward gait,
 * each carrying its gait, its speed and, when the reading has them, its feet's contacts
 * (`contacts: { left, right }`, one 0 or 1 per frame). The set is written under
 * `public/lessons/locomotion/` (gitignored); the sources are only read.
 *
 *   node scripts/make-locomotion-set.mjs <name> <gait>=<tracks.json> [<gait>=<tracks.json> ...]
 *
 * A source is a loop cut in place, facing +Z: `fps`, `frames`, `bones` (joint to parent-local
 * quaternions, xyzw per frame), `root` (the Hips, xyz per frame), `speed` (m/s) and, optional,
 * `contacts`. A contact track that never touches the ground is left out (and said): the
 * engine then reads the feet's contacts from their height, as it does for a clip without one.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAITS = ['walk', 'jog', 'run', 'sprint'];
const here = dirname(fileURLToPath(import.meta.url));
const [name, ...sources] = process.argv.slice(2);
if (!name || sources.length === 0) {
  console.error(
    'node scripts/make-locomotion-set.mjs <name> <gait>=<tracks.json> [<gait>=<tracks.json> ...]',
  );
  process.exit(1);
}

const clips = [];
for (const source of sources) {
  const at = source.indexOf('=');
  const gait = source.slice(0, at);
  const file = source.slice(at + 1);
  if (at < 0 || !GAITS.includes(gait)) {
    console.error(`${source}: name the gait first (${GAITS.join(', ')}), as walk=<file>`);
    process.exit(1);
  }
  const take = JSON.parse(readFileSync(file, 'utf8'));
  const frames = take.frames;
  const clip = {
    name: gait,
    loop: true,
    fps: take.fps,
    frames,
    duration: frames / take.fps,
    speed: take.speed,
    locomotion: true,
    gait,
    floor: true,
    bones: take.bones,
    root: take.root,
  };
  const contacts = take.contacts;
  if (contacts && Array.isArray(contacts.left) && Array.isArray(contacts.right)) {
    const down = (track) => track.reduce((n, v) => n + (v ? 1 : 0), 0);
    if (down(contacts.left) === 0 && down(contacts.right) === 0)
      console.log(`${gait}: its contacts never touch the ground; left out`);
    else clip.contacts = { left: contacts.left, right: contacts.right };
  }
  clips.push(clip);
  console.log(
    `${gait}: ${String(frames)} frames at ${String(take.fps)} a second, ${String(take.speed)} m/s` +
      `${clip.contacts ? ', with contacts' : ''}`,
  );
}

const out = join(here, '..', 'public', 'lessons', 'locomotion', `${name}.clips.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ format: 'soma-clips', version: 1, space: 'soma', clips }));
console.log(`wrote ${out}`);
